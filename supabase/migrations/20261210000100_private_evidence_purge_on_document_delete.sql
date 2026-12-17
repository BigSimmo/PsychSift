-- Salvaged from #3902 (deletion half of its 20261107000100 draft). The drift-inventory and
-- snapshot changes from that draft are intentionally NOT included.
-- Permanent document removal also removes reconstructable ingestion evidence.
-- Active/rollback evidence remains immutable while its parent document exists.
-- full_pdf_stages is not listed below: its FK to public.documents cascades and its own guard
-- already admits that cascade once the parent row is gone.
-- This adds no age-based retention, legal hold, historical orphan sweep or backup purge.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function ingestion_generation_evidence.immutable() returns trigger
language plpgsql set search_path='' as $$ declare worker text; attempt jsonb; begin
  -- A real parent deletion is the only lifecycle exception. No caller-controlled bypass.
  if tg_op='DELETE' then
    if tg_table_schema='ingestion_generation_evidence' and tg_level='ROW'
      and pg_catalog.pg_trigger_depth() > 1 and current_user='postgres'
      and not exists (select 1 from public.documents d where d.id=old.document_id) then
      return old;
    end if;
  end if;
  if tg_table_name='candidates' and tg_op='UPDATE' then
    if old.expected_inventory_digest is null
      and new.expected_inventory_digest ~ '^sha256:[0-9a-f]{64}$'
      and to_jsonb(old)-'expected_inventory_digest'=to_jsonb(new)-'expected_inventory_digest'
      and current_user='postgres' then return new; end if;
    if current_user='postgres' and old.source_section_layout is null and old.source_section_layout_bytes is null
      and old.source_section_layout_digest is null and new.source_section_layout is not null
      and new.source_section_layout_bytes is not null and new.source_section_layout_digest is not null
      and to_jsonb(old)-array['source_section_layout','source_section_layout_bytes','source_section_layout_digest']
        =to_jsonb(new)-array['source_section_layout','source_section_layout_bytes','source_section_layout_digest'] then
      select locked_by into worker from public.ingestion_jobs where id=old.job_id and document_id=old.document_id;
      attempt:=public.assert_current_ingestion_attempt(jsonb_build_object('job_kind','node','job_id',old.job_id,
        'document_id',old.document_id,'worker_id',worker,'lease_token',old.first_lease_token,
        'expected_generation_id',old.predecessor_generation_id,'authority_digest',old.authority_digest),old.generation_id);
      if attempt is not null then
        perform ingestion_generation_evidence.assert_admin_text_source_section_layout(new::ingestion_generation_evidence.candidates);
        return new;
      end if;
    end if;
  end if;
  raise exception 'immutable_ingestion_generation_evidence' using errcode='23514';
end $$;

alter function ingestion_generation_evidence.immutable() owner to postgres;
revoke all on function ingestion_generation_evidence.immutable() from public, anon, authenticated, service_role;

create or replace function ingestion_generation_evidence.purge_deleted_document()
returns trigger
language plpgsql security definer
set search_path = ''
as $purge$
begin
  if tg_table_schema <> 'public' or tg_table_name <> 'documents' or tg_op <> 'DELETE'
    or tg_when <> 'AFTER' or tg_level <> 'ROW'
    or exists (select 1 from public.documents d where d.id = old.id) then
    raise exception 'permanent_document_delete_required' using errcode = '23514';
  end if;
  -- Child-first order preserves all existing FK and immutability constraints.
  delete from ingestion_generation_evidence.managed_vector_final_receipts where document_id = old.id;
  delete from ingestion_generation_evidence.managed_vector_chunk_rows where document_id = old.id;
  delete from ingestion_generation_evidence.managed_vector_field_rows where document_id = old.id;
  delete from ingestion_generation_evidence.managed_vector_index_rows where document_id = old.id;
  delete from ingestion_generation_evidence.scoped_projection_artifacts where document_id = old.id;
  delete from ingestion_generation_evidence.visual_unit_rows where document_id = old.id;
  delete from ingestion_generation_evidence.visual_unit_expectations where document_id = old.id;
  delete from ingestion_generation_evidence.scoped_projection_rows where document_id = old.id;
  delete from ingestion_generation_evidence.scoped_projection_expectations where document_id = old.id;
  delete from ingestion_generation_evidence.retained_artifacts where document_id = old.id;
  delete from ingestion_generation_evidence.outcomes where document_id = old.id;
  delete from ingestion_generation_evidence.unit_declarations where document_id = old.id;
  delete from ingestion_generation_evidence.producer_declarations where document_id = old.id;
  delete from ingestion_generation_evidence.prerequisite_accounting where document_id = old.id;
  delete from ingestion_generation_evidence.candidate_chunk_rows where document_id = old.id;
  delete from ingestion_generation_evidence.managed_vector_packets where document_id = old.id;
  delete from ingestion_generation_evidence.candidates where document_id = old.id;
  return old;
end;
$purge$;
alter function ingestion_generation_evidence.purge_deleted_document() owner to postgres;
revoke all on function ingestion_generation_evidence.purge_deleted_document() from public, anon, authenticated, service_role;
drop trigger if exists purge_private_ingestion_evidence_after_document_delete on public.documents;
create trigger purge_private_ingestion_evidence_after_document_delete
  after delete on public.documents for each row
  execute function ingestion_generation_evidence.purge_deleted_document();

-- Serialize permanent document deletion with ingestion job creation. The
-- parent row lock conflicts with the FK key-share lock taken by a concurrent
-- ingestion_jobs insert: either the job commits first and deletion returns an
-- active_job outcome, or deletion commits first and the insert receives 23503.
create or replace function public.delete_document_if_idle(
  p_document_id uuid,
  p_owner_id uuid,
  p_document_bucket text,
  p_image_bucket text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_document public.documents%rowtype;
  v_active_job public.ingestion_jobs%rowtype;
  v_active_agent_job public.indexing_v3_agent_jobs%rowtype;
  v_cleanup_job_id uuid;
  v_image_paths text[] := '{}'::text[];
  v_chunk_ids uuid[] := '{}'::uuid[];
begin
  if p_document_id is null or p_owner_id is null then
    raise exception 'Document and owner identifiers are required.' using errcode = '22023';
  end if;
  if nullif(btrim(p_document_bucket), '') is null or nullif(btrim(p_image_bucket), '') is null then
    raise exception 'Storage bucket names are required.' using errcode = '22023';
  end if;

  select d.*
    into v_document
    from public.documents d
   where d.id = p_document_id
     and d.owner_id = p_owner_id
   for update;

  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  select j.*
    into v_active_job
    from public.ingestion_jobs j
   where j.document_id = p_document_id
     and j.status in ('pending', 'processing')
   order by j.created_at asc, j.id asc
   limit 1;

  if found then
    return jsonb_build_object(
      'outcome', 'active_job',
      'job_id', v_active_job.id,
      'job_status', v_active_job.status
    );
  end if;

  -- Agent-only work also owns the document. Its FK insert takes the same parent
  -- key-share lock, so this check is serialized with admission just like node work.
  select j.* into v_active_agent_job
    from public.indexing_v3_agent_jobs j
   where j.document_id = p_document_id and j.status in ('pending', 'processing')
   order by j.created_at asc, j.id asc limit 1;
  if found then
    return jsonb_build_object('outcome', 'active_job', 'job_id', v_active_agent_job.id,
      'job_status', v_active_agent_job.status);
  end if;

  select coalesce(array_agg(distinct i.storage_path order by i.storage_path)
                          filter (where i.storage_path is not null and btrim(i.storage_path) <> ''), '{}'::text[])
    into v_image_paths
    from public.document_images i
   where i.document_id = p_document_id;

  select coalesce(array_agg(c.id order by c.id), '{}'::uuid[])
    into v_chunk_ids
    from public.document_chunks c
   where c.document_id = p_document_id;

  insert into public.storage_cleanup_jobs (
    owner_id,
    document_id,
    document_title,
    document_bucket,
    document_paths,
    image_bucket,
    image_paths,
    status,
    metadata
  ) values (
    p_owner_id,
    p_document_id,
    v_document.title,
    p_document_bucket,
    case
      when v_document.storage_path is null or btrim(v_document.storage_path) = '' then '{}'::text[]
      else array[v_document.storage_path]
    end,
    p_image_bucket,
    v_image_paths,
    'pending',
    jsonb_build_object(
      'operation', 'permanent_document_delete',
      'created_by', 'delete_document_if_idle'
    )
  )
  returning id into v_cleanup_job_id;

  if cardinality(v_chunk_ids) > 0 then
    delete from public.rag_queries
     where source_chunk_ids && v_chunk_ids;
    delete from public.rag_query_misses
     where top_chunk_ids && v_chunk_ids
        or cited_chunk_ids && v_chunk_ids;
  end if;

  delete from public.rag_query_misses
   where clicked_document_id = p_document_id
      or expected_document_id = p_document_id;

  delete from public.rag_response_cache
   where owner_id = p_owner_id
     and cache_kind in ('search', 'answer');

  delete from public.documents where id = p_document_id;

  return jsonb_build_object(
    'outcome', 'deleted',
    'cleanup_job_id', v_cleanup_job_id,
    'document_title', v_document.title,
    'source_path', v_document.storage_path,
    'image_paths', to_jsonb(v_image_paths)
  );
end;
$$;

revoke all on function public.delete_document_if_idle(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.delete_document_if_idle(uuid, uuid, text, text)
  to service_role;
commit;
