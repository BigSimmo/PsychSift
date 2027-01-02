-- Draft migration: PsychSift RAG audit reindex cleanup, prune, and rollback hardening.
-- Covers: PS-DB-04 (cleanup_abandoned_document_index_generations), PS-DB-07 (snapshot
-- page_storage_mode guard, prune snapshot retention, accurate quality_restored, safe prune trigger).
--
-- Merging to main deploys directly to live PsychSift Production; keep as a draft PR until the
-- owner explicitly approves and merges by hand. No existing migration is modified.
-- All statements run inside a single transaction (no CREATE INDEX CONCURRENTLY); target role is
-- postgres. All SECURITY DEFINER functions pin search_path = ''.

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ---------------------------------------------------------------------------
-- PS-DB-07 (part 1): Record outgoing page_storage_mode in generation snapshots
-- so rollback_document_index_generation permits the legacy_unqualified fallback
-- ONLY when the snapshot explicitly attests the target generation predated typed pages.
-- ---------------------------------------------------------------------------
alter table public.document_index_generation_snapshots
  add column if not exists page_storage_mode text;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'document_index_generation_snapshots'
      and c.conname = 'document_index_generation_snapshots_page_storage_mode_check'
  ) then
    alter table public.document_index_generation_snapshots
      add constraint document_index_generation_snapshots_page_storage_mode_check
      check (page_storage_mode is null or page_storage_mode in ('legacy_unqualified', 'typed_exact'));
  end if;
end;
$$;

create or replace function public.capture_document_index_metadata_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_old_generation uuid;
  v_new_generation uuid;
  v_keys text[] := public.document_index_generation_metadata_keys();
  v_summary jsonb;
  v_labels jsonb;
begin
  if old.metadata->>'index_generation_id' ~ v_uuid then
    v_old_generation := (old.metadata->>'index_generation_id')::uuid;
  end if;
  if new.metadata->>'index_generation_id' ~ v_uuid then
    v_new_generation := (new.metadata->>'index_generation_id')::uuid;
  end if;
  if v_old_generation is not distinct from v_new_generation then
    return new;
  end if;
  if new.metadata->'index_generation_rolled_back_at' is not distinct from old.metadata->'index_generation_rolled_back_at' then
    new.metadata := new.metadata - array['index_generation_rolled_back_from', 'index_generation_rolled_back_at'];
  end if;
  if v_old_generation is not null then
    select to_jsonb(s) - array['id', 'document_id', 'owner_id', 'created_at', 'updated_at']
      into v_summary
      from public.document_summaries s
     where s.document_id = old.id
       and coalesce(s.metadata->>'index_generation_id', v_old_generation::text) = v_old_generation::text;
    if not exists (select 1 from public.document_labels l
                    where l.document_id = old.id and l.source = 'generated'
                      and coalesce(l.metadata->>'index_generation_id', v_old_generation::text)
                          <> v_old_generation::text) then
      select coalesce(pg_catalog.jsonb_agg(to_jsonb(l) - array['id', 'document_id', 'owner_id', 'created_at', 'updated_at']
                                           order by l.label_type, l.label), '[]'::jsonb)
        into v_labels
        from public.document_labels l
       where l.document_id = old.id and l.source = 'generated';
    end if;
    insert into public.document_index_generation_snapshots(
      document_id, index_generation_id, metadata, summary, labels, page_storage_mode, captured_at
    )
    values (
      old.id,
      v_old_generation,
      coalesce((select pg_catalog.jsonb_object_agg(e.key, e.value)
                  from pg_catalog.jsonb_each(old.metadata) e where e.key = any(v_keys)), '{}'::jsonb),
      v_summary,
      v_labels,
      old.page_storage_mode,
      pg_catalog.clock_timestamp()
    )
    on conflict (document_id, index_generation_id) do update
      set metadata = excluded.metadata,
          summary = excluded.summary,
          labels = excluded.labels,
          page_storage_mode = excluded.page_storage_mode,
          captured_at = excluded.captured_at;
  end if;
  delete from public.document_index_generation_snapshots s
   where s.document_id = old.id
     and s.index_generation_id is distinct from v_old_generation
     and s.index_generation_id is distinct from v_new_generation;
  return new;
end;
$$;

alter function public.capture_document_index_metadata_snapshot() owner to postgres;
revoke all on function public.capture_document_index_metadata_snapshot()
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- PS-DB-07 (part 2): Keep generations referenced by document_index_generation_snapshots
-- inside prune_superseded_document_index_generations so rollback targets never lose
-- stamped document_pages (or chunks/images) out from under them.
-- ---------------------------------------------------------------------------
create or replace function public.prune_superseded_document_index_generations(
  p_document_id uuid,
  p_keep_generation_ids uuid[],
  p_row_limit integer default 2000
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '100ms'
as $$
declare
  v_owner uuid;
  v_cover text;
  v_keep uuid[];
  v_keep_text text[];
  v_budget integer;
  v_batch integer;
  v_timeout_ms bigint;
  v_deadline timestamptz;
  v_step text;
  v_step_total integer;
  v_deleted integer;
  v_step_generations uuid[];
  v_step_paths text[];
  v_counts jsonb := '{}'::jsonb;
  v_generations uuid[] := '{}'::uuid[];
  v_paths text[] := '{}'::text[];
  v_stale_paths text[] := '{}'::text[];
  v_job uuid;
  v_cited_images uuid[];
  v_cited_chunks uuid[];
begin
  if p_document_id is null or p_row_limit is null or p_row_limit not between 1 and 50000 then
    raise exception 'invalid_index_generation_prune_request';
  end if;

  select s.setting::bigint into v_timeout_ms from pg_catalog.pg_settings s where s.name = 'statement_timeout';
  v_deadline := pg_catalog.clock_timestamp() + interval '500 milliseconds';
  if coalesce(v_timeout_ms, 0) > 0 then
    v_deadline := least(v_deadline,
      pg_catalog.statement_timestamp() + pg_catalog.make_interval(secs => v_timeout_ms / 2000.0));
  end if;
  if pg_catalog.clock_timestamp() >= v_deadline then
    return jsonb_build_object('ok', true, 'document_id', p_document_id, 'skipped', 'no_time_headroom');
  end if;

  select d.owner_id, d.metadata->>'cover_image_id'
  into v_owner, v_cover
  from public.documents d
  where d.id = p_document_id;
  if not found then
    return jsonb_build_object('ok', true, 'document_id', p_document_id, 'skipped', 'document_missing');
  end if;

  -- Protect caller keep set, live pointer, rollback snapshots, open ingestion/agent jobs,
  -- and uncommitted candidate evidence.
  select coalesce(array_agg(distinct k.generation_id), '{}'::uuid[])
  into v_keep
  from (
    select unnest(coalesce(p_keep_generation_ids, '{}'::uuid[])) as generation_id
    union all
    select d.index_generation_id from public.documents d where d.id = p_document_id
    union all
    select s.index_generation_id
    from public.document_index_generation_snapshots s
    where s.document_id = p_document_id
    union all
    select g.generation_id
    from public.ingestion_jobs j
    cross join lateral (values (j.lease_expected_generation_id), (j.lease_write_generation_id)) g(generation_id)
    where j.document_id = p_document_id and j.status in ('pending', 'processing')
    union all
    select g.generation_id
    from public.indexing_v3_agent_jobs j
    cross join lateral (values (j.lease_expected_generation_id), (j.lease_write_generation_id)) g(generation_id)
    where j.document_id = p_document_id and j.status in ('pending', 'processing')
    union all
    select c.generation_id
    from ingestion_generation_evidence.candidates c
    where c.document_id = p_document_id
      and not exists (select 1 from public.ingestion_jobs j where j.id = c.job_id and j.status = 'completed')
  ) k
  where k.generation_id is not null;

  if cardinality(v_keep) = 0 then
    return jsonb_build_object('ok', true, 'document_id', p_document_id, 'skipped', 'no_live_generation');
  end if;
  v_keep_text := array(select pg_catalog.lower(g::text) from unnest(v_keep) g);

  v_budget := p_row_limit;

  foreach v_step in array array[
    'document_embedding_fields', 'document_index_units', 'document_table_facts',
    'document_memory_cards', 'document_sections', 'document_pages', 'document_chunks',
    'document_images'
  ] loop
    v_step_total := 0;
    loop
      exit when v_budget <= 0 or pg_catalog.clock_timestamp() > v_deadline;
      v_batch := least(v_budget, 250);
      v_deleted := 0;
      v_step_generations := '{}'::uuid[];
      v_step_paths := '{}'::text[];

      if v_step = 'document_embedding_fields' then
        with victims as (
          select t.id from public.document_embedding_fields t
          where t.document_id = p_document_id and t.index_generation_id is not null
            and t.index_generation_id <> all(v_keep)
            and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
          order by t.index_generation_id, t.id
          limit v_batch
        ), gone as (
          delete from public.document_embedding_fields t using victims v where t.id = v.id
          returning t.index_generation_id
        )
        select count(*)::integer, coalesce(array_agg(distinct gone.index_generation_id), '{}'::uuid[])
        into v_deleted, v_step_generations from gone;

      elsif v_step = 'document_index_units' then
        with victims as (
          select t.id from public.document_index_units t
          where t.document_id = p_document_id and t.index_generation_id is not null
            and t.index_generation_id <> all(v_keep)
            and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
          order by t.index_generation_id, t.id
          limit v_batch
        ), gone as (
          delete from public.document_index_units t using victims v where t.id = v.id
          returning t.index_generation_id
        )
        select count(*)::integer, coalesce(array_agg(distinct gone.index_generation_id), '{}'::uuid[])
        into v_deleted, v_step_generations from gone;

      elsif v_step = 'document_table_facts' then
        with victims as (
          select t.id from public.document_table_facts t
          where t.document_id = p_document_id and t.index_generation_id is not null
            and t.index_generation_id <> all(v_keep)
            and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
          order by t.index_generation_id, t.id
          limit v_batch
        ), gone as (
          delete from public.document_table_facts t using victims v where t.id = v.id
          returning t.index_generation_id
        )
        select count(*)::integer, coalesce(array_agg(distinct gone.index_generation_id), '{}'::uuid[])
        into v_deleted, v_step_generations from gone;

      elsif v_step = 'document_memory_cards' then
        with victims as (
          select t.id from public.document_memory_cards t
          where t.document_id = p_document_id and t.index_generation_id is not null
            and t.index_generation_id <> all(v_keep)
            and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
          order by t.index_generation_id, t.id
          limit v_batch
        ), gone as (
          delete from public.document_memory_cards t using victims v where t.id = v.id
          returning t.index_generation_id
        )
        select count(*)::integer, coalesce(array_agg(distinct gone.index_generation_id), '{}'::uuid[])
        into v_deleted, v_step_generations from gone;

      elsif v_step = 'document_sections' then
        with victims as (
          select t.id from public.document_sections t
          where t.document_id = p_document_id and t.index_generation_id is not null
            and t.index_generation_id <> all(v_keep)
            and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
            and not exists (select 1 from public.document_memory_cards m where m.section_id = t.id)
          order by t.index_generation_id, t.id
          limit v_batch
        ), gone as (
          delete from public.document_sections t using victims v where t.id = v.id
          returning t.index_generation_id
        )
        select count(*)::integer, coalesce(array_agg(distinct gone.index_generation_id), '{}'::uuid[])
        into v_deleted, v_step_generations from gone;

      elsif v_step = 'document_images' then
        v_cited_images := array(
          select distinct r.image_id from (
            select pg_catalog.unnest(c.image_ids) as image_id
            from public.document_chunks c where c.document_id = p_document_id
            union all
            select pg_catalog.unnest(m.source_image_ids)
            from public.document_memory_cards m where m.document_id = p_document_id
            union all
            select pg_catalog.unnest(s.source_image_ids)
            from public.document_summaries s where s.document_id = p_document_id
          ) r
          where r.image_id is not null
        );
        with victims as (
          select t.id from public.document_images t
          where t.document_id = p_document_id and t.index_generation_id is not null
            and t.index_generation_id <> all(v_keep)
            and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
            and t.id::text is distinct from v_cover
            and t.id <> all(v_cited_images)
            and not exists (select 1 from public.document_table_facts f where f.source_image_id = t.id)
            and not exists (select 1 from public.document_index_units u where u.source_image_id = t.id)
          order by t.index_generation_id, t.id
          limit v_batch
        ), gone as (
          delete from public.document_images t using victims v where t.id = v.id
          returning t.index_generation_id, t.storage_path
        )
        select count(*)::integer, coalesce(array_agg(distinct gone.index_generation_id), '{}'::uuid[]),
          coalesce(array_agg(distinct gone.storage_path)
            filter (where gone.storage_path is not null and pg_catalog.btrim(gone.storage_path) <> ''), '{}'::text[])
        into v_deleted, v_step_generations, v_step_paths from gone;

      elsif v_step = 'document_pages' then
        with victims as (
          select t.id from public.document_pages t
          where t.document_id = p_document_id and t.index_generation_id is not null
            and t.index_generation_id <> all(v_keep)
            and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
          order by t.index_generation_id, t.id
          limit v_batch
        ), gone as (
          delete from public.document_pages t using victims v where t.id = v.id
          returning t.index_generation_id
        )
        select count(*)::integer, coalesce(array_agg(distinct gone.index_generation_id), '{}'::uuid[])
        into v_deleted, v_step_generations from gone;

      elsif v_step = 'document_chunks' then
        v_cited_chunks := array(
          select distinct r.chunk_id from (
            select pg_catalog.unnest(s.source_chunk_ids) as chunk_id
            from public.document_summaries s where s.document_id = p_document_id
            union all
            select pg_catalog.unnest(sec.chunk_ids)
            from public.document_sections sec where sec.document_id = p_document_id
            union all
            select pg_catalog.unnest(m.source_chunk_ids)
            from public.document_memory_cards m where m.document_id = p_document_id
          ) r
          where r.chunk_id is not null
        );
        with victims as (
          select t.id from public.document_chunks t
          where t.document_id = p_document_id and t.index_generation_id is not null
            and t.index_generation_id <> all(v_keep)
            and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
            and not exists (select 1 from public.document_table_facts f where f.source_chunk_id = t.id)
            and not exists (select 1 from public.document_embedding_fields e where e.source_chunk_id = t.id)
            and not exists (select 1 from public.document_index_units u where u.source_chunk_id = t.id)
            and t.id <> all(v_cited_chunks)
          order by t.index_generation_id, t.id
          limit v_batch
        ), gone as (
          delete from public.document_chunks t using victims v where t.id = v.id
          returning t.index_generation_id
        )
        select count(*)::integer, coalesce(array_agg(distinct gone.index_generation_id), '{}'::uuid[])
        into v_deleted, v_step_generations from gone;
      end if;

      v_budget := v_budget - v_deleted;
      v_step_total := v_step_total + v_deleted;
      v_generations := v_generations || v_step_generations;
      v_paths := v_paths || v_step_paths;
      exit when v_deleted < v_batch;
    end loop;
    v_counts := v_counts || jsonb_build_object(v_step, v_step_total);
  end loop;

  select coalesce(array_agg(p.path order by p.path), '{}'::text[])
  into v_stale_paths
  from (select distinct unnest(v_paths) as path) p
  where not exists (select 1 from public.document_images i where i.storage_path = p.path);

  if cardinality(v_stale_paths) > 0 then
    insert into public.storage_cleanup_jobs(
      owner_id, document_id, document_paths, image_bucket, image_paths, status, metadata
    ) values (
      v_owner, null, '{}'::text[], 'clinical-images', v_stale_paths, 'pending',
      jsonb_build_object(
        'operation', 'superseded_index_generation_prune',
        'source_document_id', p_document_id,
        'pruned_generation_ids', (select coalesce(jsonb_agg(distinct g), '[]'::jsonb) from unnest(v_generations) g)
      )
    )
    returning id into v_job;
  end if;

  return jsonb_build_object(
    'ok', true,
    'document_id', p_document_id,
    'kept_generation_ids', to_jsonb(v_keep),
    'pruned_generation_ids', (select coalesce(jsonb_agg(distinct g), '[]'::jsonb) from unnest(v_generations) g),
    'counts', v_counts,
    'rows_deleted', p_row_limit - v_budget,
    'row_limit', p_row_limit,
    'limit_reached', v_budget <= 0 or pg_catalog.clock_timestamp() > v_deadline,
    'storage_paths_queued', cardinality(v_stale_paths),
    'storage_cleanup_job_id', v_job
  );
end;
$$;

alter function public.prune_superseded_document_index_generations(uuid, uuid[], integer) owner to postgres;
revoke all on function public.prune_superseded_document_index_generations(uuid, uuid[], integer)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- PS-DB-07 (part 3): Make the post-commit/post-rollback prune trigger fail-safe
-- against query_canceled (statement_timeout) so slow prune IO cannot abort a
-- commit or rollback transaction. Follow-up: schedule async pruning off-trigger.
-- ---------------------------------------------------------------------------
create or replace function public.prune_superseded_index_generations_after_commit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.prune_superseded_document_index_generations(
      new.id, array[new.index_generation_id, old.index_generation_id], 2000);
  exception when query_canceled or others then
    -- Savepoint rollback preserves the outer commit or rollback transaction even if
    -- prune hits lock_timeout or statement_timeout under heavy DB IO.
    raise warning 'index_generation_prune_skipped document=% sqlstate=%', new.id, sqlstate;
  end;
  return null;
end;
$$;

alter function public.prune_superseded_index_generations_after_commit() owner to postgres;
revoke all on function public.prune_superseded_index_generations_after_commit()
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- PS-DB-07 (part 4): Harden rollback_document_index_generation:
--   - Allow E2E-01 legacy_unqualified page fallback ONLY when the target snapshot
--     explicitly attests page_storage_mode = 'legacy_unqualified' (never when
--     NULL/unattested or 'typed_exact', preventing Gen-1 chunks pairing with Gen-0 pages).
--   - Preserve target_not_committed vs target_snapshot_missing ordering for
--     uncommitted staged targets without pages or snapshots.
--   - Report accurate quality_restored boolean using FOUND instead of hardcoded true.
-- ---------------------------------------------------------------------------
create or replace function public.rollback_document_index_generation(
  p_document_id uuid,
  p_expected_generation uuid,
  p_target_generation uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_document public.documents%rowtype;
  v_snapshot public.document_index_generation_snapshots%rowtype;
  v_has_snapshot boolean := false;
  v_keys text[] := public.document_index_generation_metadata_keys();
  v_chunk_count integer;
  v_image_count integer;
  v_page_count integer;
  v_page_mode text := 'typed_exact';
  v_quality_restored boolean := false;
  v_summary_restored boolean := false;
  v_labels_restored boolean := false;
begin
  if p_document_id is null or p_expected_generation is null or p_target_generation is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;
  select * into v_document from public.documents where id = p_document_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'document_not_found');
  end if;
  if v_document.index_generation_id is distinct from p_expected_generation then
    return jsonb_build_object('ok', false, 'reason', 'pointer_moved',
      'current_generation', v_document.index_generation_id);
  end if;
  if p_target_generation = p_expected_generation then
    return jsonb_build_object('ok', false, 'reason', 'target_is_current');
  end if;
  if exists (select 1 from public.ingestion_jobs j
             where j.document_id = p_document_id and j.status in ('pending', 'processing'))
     or exists (select 1 from public.indexing_v3_agent_jobs a
                where a.document_id = p_document_id and a.status in ('pending', 'processing')) then
    return jsonb_build_object('ok', false, 'reason', 'ingestion_in_progress');
  end if;

  select * into v_snapshot from public.document_index_generation_snapshots
   where document_id = p_document_id and index_generation_id = p_target_generation;
  v_has_snapshot := found;

  select count(*) into v_page_count from public.document_pages
   where document_id = p_document_id and index_generation_id = p_target_generation;
  if v_page_count = 0
     and v_document.page_storage_mode = 'typed_exact'
     and v_has_snapshot
     and v_snapshot.page_storage_mode = 'legacy_unqualified' then
    -- E2E-01: permit unstamped legacy pages ONLY when the target snapshot explicitly attests
    -- the outgoing generation predated typed pages.
    select count(*) into v_page_count from public.document_pages
     where document_id = p_document_id and index_generation_id is null;
    if v_page_count > 0 then
      v_page_mode := 'legacy_unqualified';
    end if;
  end if;
  if v_page_count = 0 then
    return jsonb_build_object('ok', false, 'reason', 'target_not_committed');
  end if;
  select count(*) into v_chunk_count from public.document_chunks
   where document_id = p_document_id and index_generation_id = p_target_generation;
  if v_chunk_count = 0 then
    return jsonb_build_object('ok', false, 'reason', 'target_has_no_chunks');
  end if;
  if not v_has_snapshot or v_snapshot.metadata is null or v_snapshot.quality is null then
    return jsonb_build_object('ok', false, 'reason', 'target_snapshot_missing');
  end if;

  select count(*) into v_image_count from public.document_images
   where document_id = p_document_id and searchable
     and (index_generation_id = p_target_generation
          or (v_page_mode = 'legacy_unqualified' and index_generation_id is null));

  update public.document_index_quality q
     set quality_score = coalesce((v_snapshot.quality->>'quality_score')::real, q.quality_score),
         extraction_quality = coalesce(v_snapshot.quality->>'extraction_quality', q.extraction_quality),
         anchor_coverage = (v_snapshot.quality->>'anchor_coverage')::real,
         model_fallback_rate = (v_snapshot.quality->>'model_fallback_rate')::real,
         noisy_unit_rate = (v_snapshot.quality->>'noisy_unit_rate')::real,
         retrievable_visual_hit = (v_snapshot.quality->>'retrievable_visual_hit')::boolean,
         source_span_coverage = (v_snapshot.quality->>'source_span_coverage')::real,
         typed_unit_coverage = (v_snapshot.quality->>'typed_unit_coverage')::real,
         metrics = coalesce(v_snapshot.quality->'metrics', '{}'::jsonb),
         issues = coalesce(array(select pg_catalog.jsonb_array_elements_text(v_snapshot.quality->'issues')), '{}'),
         updated_at = pg_catalog.clock_timestamp()
   where q.document_id = p_document_id;
  v_quality_restored := found;

  perform pg_catalog.set_config('psychsift.page_commit_owner', p_document_id::text, true);
  update public.documents
     set metadata = (metadata - v_keys) || v_snapshot.metadata || jsonb_build_object(
           'index_generation_id', p_target_generation,
           'index_generation_rolled_back_from', p_expected_generation,
           'index_generation_rolled_back_at', pg_catalog.clock_timestamp()),
         page_storage_mode = v_page_mode,
         page_count = v_page_count,
         chunk_count = v_chunk_count,
         image_count = v_image_count,
         updated_at = pg_catalog.clock_timestamp()
   where id = p_document_id;
  perform pg_catalog.set_config('psychsift.page_commit_owner', '', true);

  if v_snapshot.summary is not null
     and coalesce(v_snapshot.summary->'metadata'->>'index_generation_id', p_target_generation::text)
         = p_target_generation::text then
    insert into public.document_summaries(document_id, owner_id, summary, clinical_specifics, source_chunk_ids,
      source_image_ids, model, metadata, generated_at, updated_at)
    values (p_document_id, v_document.owner_id, v_snapshot.summary->>'summary',
      coalesce(v_snapshot.summary->'clinical_specifics', '{}'::jsonb),
      coalesce(array(select pg_catalog.jsonb_array_elements_text(v_snapshot.summary->'source_chunk_ids'))::uuid[], '{}'),
      coalesce(array(select pg_catalog.jsonb_array_elements_text(v_snapshot.summary->'source_image_ids'))::uuid[], '{}'),
      v_snapshot.summary->>'model', coalesce(v_snapshot.summary->'metadata', '{}'::jsonb),
      coalesce((v_snapshot.summary->>'generated_at')::timestamptz, pg_catalog.clock_timestamp()),
      pg_catalog.clock_timestamp())
    on conflict (document_id) do update set summary = excluded.summary,
      clinical_specifics = excluded.clinical_specifics, source_chunk_ids = excluded.source_chunk_ids,
      source_image_ids = excluded.source_image_ids, model = excluded.model, metadata = excluded.metadata,
      generated_at = excluded.generated_at, updated_at = excluded.updated_at;
    v_summary_restored := true;
  end if;
  if v_snapshot.labels is not null then
    delete from public.document_labels where document_id = p_document_id and source = 'generated';
    insert into public.document_labels(document_id, owner_id, label, label_type, source, confidence, metadata)
    select p_document_id, v_document.owner_id, l->>'label', l->>'label_type', 'generated',
           coalesce((l->>'confidence')::real, 0.5), coalesce(l->'metadata', '{}'::jsonb)
      from pg_catalog.jsonb_array_elements(v_snapshot.labels) l
    on conflict (document_id, label_type, label, source) do nothing;
    v_labels_restored := true;
  end if;

  return jsonb_build_object(
    'ok', true,
    'document_id', p_document_id,
    'from_generation', p_expected_generation,
    'to_generation', p_target_generation,
    'chunk_count', v_chunk_count,
    'image_count', v_image_count,
    'page_count', v_page_count,
    'page_storage_mode', v_page_mode,
    'metadata_restored', true,
    'quality_restored', v_quality_restored,
    'summary_restored', v_summary_restored,
    'labels_restored', v_labels_restored
  );
end;
$$;

alter function public.rollback_document_index_generation(uuid, uuid, uuid) owner to postgres;
revoke all on function public.rollback_document_index_generation(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.rollback_document_index_generation(uuid, uuid, uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- PS-DB-04: Harden cleanup_abandoned_document_index_generations:
--   - Lock each document row FOR UPDATE before re-checking active jobs and deleting.
--   - Check BOTH ingestion_jobs and indexing_v3_agent_jobs plus uncommitted
--     ingestion_generation_evidence.candidates and rollback snapshots.
--   - Treat metadata->>'index_generation_id' as authoritative alongside typed column.
--   - Preserve cover_image_id, FK citations, and cross-generation array citations.
--   - Delete child artifacts BEFORE document_chunks and document_images.
--   - Return deleted_storage_paths / deleted_storage_paths_by_document verified
--     unreferenced across ALL document_images rows.
--   - Bound statement_timeout to 30s (was 180s) and pin search_path = ''.
-- ---------------------------------------------------------------------------
create or replace function public.cleanup_abandoned_document_index_generations(
  p_document_id uuid default null,
  p_limit integer default 100,
  p_dry_run boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 1000);
  v_dry_run boolean := coalesce(p_dry_run, true);
  v_doc record;
  v_keep uuid[];
  v_keep_text text[];
  v_cover text;
  v_cited_images uuid[];
  v_cited_chunks uuid[];
  v_processed_doc_ids uuid[] := '{}'::uuid[];
  v_doc_deleted_paths text[];
  v_all_deleted_paths text[] := '{}'::text[];
  v_unreferenced_paths text[] := '{}'::text[];
  v_paths_by_doc jsonb := '{}'::jsonb;
  v_doc_unreferenced_paths text[];
  v_doc_rows integer;
  v_n integer;
  chunk_count integer := 0;
  image_count integer := 0;
  table_fact_count integer := 0;
  embedding_field_count integer := 0;
  index_unit_count integer := 0;
  memory_card_count integer := 0;
  section_count integer := 0;
begin
  perform pg_catalog.set_config('statement_timeout', '30000', true);

  for v_doc in
    select d.id, d.index_generation_id, d.metadata->>'cover_image_id' as cover_image_id
    from public.documents d
    cross join lateral (
      select
        coalesce(array_agg(distinct k.generation_id), '{}'::uuid[]) as keep_uuids,
        coalesce(array_agg(distinct pg_catalog.lower(k.generation_id::text)), '{}'::text[]) as keep_texts
      from (
        select d.index_generation_id as generation_id
        union all
        select s.index_generation_id
        from public.document_index_generation_snapshots s
        where s.document_id = d.id
        union all
        select c.generation_id
        from ingestion_generation_evidence.candidates c
        where c.document_id = d.id
          and not exists (select 1 from public.ingestion_jobs j where j.id = c.job_id and j.status = 'completed')
      ) k
      where k.generation_id is not null
    ) protected
    where (p_document_id is null or d.id = p_document_id)
      and d.index_generation_id is not null
      and not exists (
        select 1 from public.ingestion_jobs j
        where j.document_id = d.id and j.status in ('pending', 'processing')
      )
      and not exists (
        select 1 from public.indexing_v3_agent_jobs a
        where a.document_id = d.id and a.status in ('pending', 'processing')
      )
      and (
        exists (
          select 1 from public.document_chunks c
          where c.document_id = d.id and c.index_generation_id is not null
            and c.index_generation_id <> all(protected.keep_uuids)
            and pg_catalog.lower(coalesce(c.metadata->>'index_generation_id', '')) <> all(protected.keep_texts)
        )
        or exists (
          select 1 from public.document_images a
          where a.document_id = d.id and a.index_generation_id is not null
            and a.index_generation_id <> all(protected.keep_uuids)
            and pg_catalog.lower(coalesce(a.metadata->>'index_generation_id', '')) <> all(protected.keep_texts)
        )
        or exists (
          select 1 from public.document_table_facts a
          where a.document_id = d.id and a.index_generation_id is not null
            and a.index_generation_id <> all(protected.keep_uuids)
            and pg_catalog.lower(coalesce(a.metadata->>'index_generation_id', '')) <> all(protected.keep_texts)
        )
        or exists (
          select 1 from public.document_embedding_fields a
          where a.document_id = d.id and a.index_generation_id is not null
            and a.index_generation_id <> all(protected.keep_uuids)
            and pg_catalog.lower(coalesce(a.metadata->>'index_generation_id', '')) <> all(protected.keep_texts)
        )
        or exists (
          select 1 from public.document_index_units a
          where a.document_id = d.id and a.index_generation_id is not null
            and a.index_generation_id <> all(protected.keep_uuids)
            and pg_catalog.lower(coalesce(a.metadata->>'index_generation_id', '')) <> all(protected.keep_texts)
        )
        or exists (
          select 1 from public.document_memory_cards a
          where a.document_id = d.id and a.index_generation_id is not null
            and a.index_generation_id <> all(protected.keep_uuids)
            and pg_catalog.lower(coalesce(a.metadata->>'index_generation_id', '')) <> all(protected.keep_texts)
        )
        or exists (
          select 1 from public.document_sections a
          where a.document_id = d.id and a.index_generation_id is not null
            and a.index_generation_id <> all(protected.keep_uuids)
            and pg_catalog.lower(coalesce(a.metadata->>'index_generation_id', '')) <> all(protected.keep_texts)
        )
      )
    order by d.id
  loop
    exit when coalesce(array_length(v_processed_doc_ids, 1), 0) >= v_limit;
    if not v_dry_run then
      perform 1 from public.documents d where d.id = v_doc.id for update;
      if not found then
        continue;
      end if;
      -- Re-check active jobs and live pointer under the parent row lock (closes TOCTOU).
      select d.index_generation_id, d.metadata->>'cover_image_id'
      into v_doc.index_generation_id, v_cover
      from public.documents d
      where d.id = v_doc.id;
      if v_doc.index_generation_id is null
         or exists (
           select 1 from public.ingestion_jobs j
           where j.document_id = v_doc.id and j.status in ('pending', 'processing')
         )
         or exists (
           select 1 from public.indexing_v3_agent_jobs a
           where a.document_id = v_doc.id and a.status in ('pending', 'processing')
         ) then
        continue;
      end if;
    else
      v_cover := v_doc.cover_image_id;
    end if;

    select coalesce(array_agg(distinct k.generation_id), '{}'::uuid[])
    into v_keep
    from (
      select v_doc.index_generation_id as generation_id
      union all
      select s.index_generation_id
      from public.document_index_generation_snapshots s
      where s.document_id = v_doc.id
      union all
      select g.generation_id
      from public.ingestion_jobs j
      cross join lateral (values (j.lease_expected_generation_id), (j.lease_write_generation_id)) g(generation_id)
      where j.document_id = v_doc.id and j.status in ('pending', 'processing')
      union all
      select g.generation_id
      from public.indexing_v3_agent_jobs a
      cross join lateral (values (a.lease_expected_generation_id), (a.lease_write_generation_id)) g(generation_id)
      where a.document_id = v_doc.id and a.status in ('pending', 'processing')
      union all
      select c.generation_id
      from ingestion_generation_evidence.candidates c
      where c.document_id = v_doc.id
        and not exists (select 1 from public.ingestion_jobs j where j.id = c.job_id and j.status = 'completed')
    ) k
    where k.generation_id is not null;

    if cardinality(v_keep) = 0 then
      continue;
    end if;
    v_keep_text := array(select pg_catalog.lower(g::text) from unnest(v_keep) g);

    v_cited_images := array(
      select distinct r.image_id from (
        select pg_catalog.unnest(c.image_ids) as image_id
        from public.document_chunks c where c.document_id = v_doc.id
        union all
        select pg_catalog.unnest(m.source_image_ids)
        from public.document_memory_cards m where m.document_id = v_doc.id
        union all
        select pg_catalog.unnest(s.source_image_ids)
        from public.document_summaries s where s.document_id = v_doc.id
      ) r
      where r.image_id is not null
    );
    v_cited_chunks := array(
      select distinct r.chunk_id from (
        select pg_catalog.unnest(s.source_chunk_ids) as chunk_id
        from public.document_summaries s where s.document_id = v_doc.id
        union all
        select pg_catalog.unnest(sec.chunk_ids)
        from public.document_sections sec where sec.document_id = v_doc.id
        union all
        select pg_catalog.unnest(m.source_chunk_ids)
        from public.document_memory_cards m where m.document_id = v_doc.id
      ) r
      where r.chunk_id is not null
    );

    v_doc_rows := 0;

    if v_dry_run then
      select count(*)::integer into v_n from public.document_embedding_fields t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text);
      embedding_field_count := embedding_field_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      select count(*)::integer into v_n from public.document_index_units t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text);
      index_unit_count := index_unit_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      select count(*)::integer into v_n from public.document_table_facts t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text);
      table_fact_count := table_fact_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      select count(*)::integer into v_n from public.document_memory_cards t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text);
      memory_card_count := memory_card_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      select count(*)::integer into v_n from public.document_sections t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
        and not exists (select 1 from public.document_memory_cards m where m.section_id = t.id);
      section_count := section_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      select count(*)::integer into v_n from public.document_chunks t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
        and t.id <> all(v_cited_chunks)
        and not exists (select 1 from public.document_table_facts f where f.source_chunk_id = t.id)
        and not exists (select 1 from public.document_embedding_fields e where e.source_chunk_id = t.id)
        and not exists (select 1 from public.document_index_units u where u.source_chunk_id = t.id);
      chunk_count := chunk_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      select count(*)::integer into v_n from public.document_images t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
        and t.id::text is distinct from v_cover
        and t.id <> all(v_cited_images)
        and not exists (select 1 from public.document_table_facts f where f.source_image_id = t.id)
        and not exists (select 1 from public.document_index_units u where u.source_image_id = t.id);
      image_count := image_count + v_n;
      v_doc_rows := v_doc_rows + v_n;
    else
      -- Children BEFORE chunks and images so FK cascades / set-nulls never hit kept rows.
      delete from public.document_embedding_fields t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text);
      get diagnostics v_n = row_count;
      embedding_field_count := embedding_field_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      delete from public.document_index_units t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text);
      get diagnostics v_n = row_count;
      index_unit_count := index_unit_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      delete from public.document_table_facts t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text);
      get diagnostics v_n = row_count;
      table_fact_count := table_fact_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      delete from public.document_memory_cards t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text);
      get diagnostics v_n = row_count;
      memory_card_count := memory_card_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      delete from public.document_sections t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
        and not exists (select 1 from public.document_memory_cards m where m.section_id = t.id);
      get diagnostics v_n = row_count;
      section_count := section_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      -- Recompute cited arrays after removing superseded memory cards/sections.
      v_cited_chunks := array(
        select distinct r.chunk_id from (
          select pg_catalog.unnest(s.source_chunk_ids) as chunk_id
          from public.document_summaries s where s.document_id = v_doc.id
          union all
          select pg_catalog.unnest(sec.chunk_ids)
          from public.document_sections sec where sec.document_id = v_doc.id
          union all
          select pg_catalog.unnest(m.source_chunk_ids)
          from public.document_memory_cards m where m.document_id = v_doc.id
        ) r
        where r.chunk_id is not null
      );

      delete from public.document_chunks t
      where t.document_id = v_doc.id and t.index_generation_id is not null
        and t.index_generation_id <> all(v_keep)
        and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
        and t.id <> all(v_cited_chunks)
        and not exists (select 1 from public.document_table_facts f where f.source_chunk_id = t.id)
        and not exists (select 1 from public.document_embedding_fields e where e.source_chunk_id = t.id)
        and not exists (select 1 from public.document_index_units u where u.source_chunk_id = t.id);
      get diagnostics v_n = row_count;
      chunk_count := chunk_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      v_cited_images := array(
        select distinct r.image_id from (
          select pg_catalog.unnest(c.image_ids) as image_id
          from public.document_chunks c where c.document_id = v_doc.id
          union all
          select pg_catalog.unnest(m.source_image_ids)
          from public.document_memory_cards m where m.document_id = v_doc.id
          union all
          select pg_catalog.unnest(s.source_image_ids)
          from public.document_summaries s where s.document_id = v_doc.id
        ) r
        where r.image_id is not null
      );

      with gone as (
        delete from public.document_images t
        where t.document_id = v_doc.id and t.index_generation_id is not null
          and t.index_generation_id <> all(v_keep)
          and pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)
          and t.id::text is distinct from v_cover
          and t.id <> all(v_cited_images)
          and not exists (select 1 from public.document_table_facts f where f.source_image_id = t.id)
          and not exists (select 1 from public.document_index_units u where u.source_image_id = t.id)
        returning t.storage_path
      )
      select
        count(*)::integer,
        coalesce(
          array_agg(distinct gone.storage_path)
            filter (where gone.storage_path is not null and pg_catalog.btrim(gone.storage_path) <> ''),
          '{}'::text[]
        )
      into v_n, v_doc_deleted_paths
      from gone;
      image_count := image_count + v_n;
      v_doc_rows := v_doc_rows + v_n;

      if cardinality(v_doc_deleted_paths) > 0 then
        v_all_deleted_paths := v_all_deleted_paths || v_doc_deleted_paths;
        select coalesce(array_agg(p.path order by p.path), '{}'::text[])
        into v_doc_unreferenced_paths
        from (select distinct unnest(v_doc_deleted_paths) as path) p
        where not exists (select 1 from public.document_images i where i.storage_path = p.path);
        if cardinality(v_doc_unreferenced_paths) > 0 then
          v_paths_by_doc := v_paths_by_doc || jsonb_build_object(v_doc.id::text, to_jsonb(v_doc_unreferenced_paths));
        end if;
      end if;
    end if;

    if v_doc_rows > 0 then
      v_processed_doc_ids := array_append(v_processed_doc_ids, v_doc.id);
    end if;
  end loop;

  if not v_dry_run and cardinality(v_all_deleted_paths) > 0 then
    select coalesce(array_agg(p.path order by p.path), '{}'::text[])
    into v_unreferenced_paths
    from (select distinct unnest(v_all_deleted_paths) as path) p
    where not exists (select 1 from public.document_images i where i.storage_path = p.path);
  end if;

  return jsonb_build_object(
    'ok', true,
    'dry_run', v_dry_run,
    'document_count', coalesce(array_length(v_processed_doc_ids, 1), 0),
    'document_ids', to_jsonb(v_processed_doc_ids),
    'counts', jsonb_build_object(
      'document_chunks', chunk_count,
      'document_images', image_count,
      'document_table_facts', table_fact_count,
      'document_embedding_fields', embedding_field_count,
      'document_index_units', index_unit_count,
      'document_memory_cards', memory_card_count,
      'document_sections', section_count
    ),
    'deleted_storage_paths', to_jsonb(v_unreferenced_paths),
    'deleted_storage_paths_by_document', v_paths_by_doc
  );
end;
$$;

alter function public.cleanup_abandoned_document_index_generations(uuid, integer, boolean) owner to postgres;
revoke all on function public.cleanup_abandoned_document_index_generations(uuid, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.cleanup_abandoned_document_index_generations(uuid, integer, boolean)
  to service_role;
