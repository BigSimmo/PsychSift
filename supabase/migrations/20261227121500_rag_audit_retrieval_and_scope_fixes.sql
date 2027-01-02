-- Draft migration: PsychSift RAG audit retrieval performance, hidden-label, scope & work_mem fixes.
-- Covers: PS-DB-01, PS-DB-02, PS-DB-05, PS-DB-09, VER-PSR-01, VER-PSR-02.
--
-- Merging to main deploys directly to live PsychSift Production; keep as a draft PR until the
-- owner explicitly approves and merges by hand. No existing migration is modified.
-- All statements run inside a single transaction (no CREATE INDEX CONCURRENTLY); target role is
-- postgres. All SECURITY DEFINER functions pin search_path = ''.

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ---------------------------------------------------------------------------
-- VER-PSR-02: retrieval_owner_matches_v2 must require include_public = true
-- even when owner_filter is the PUBLIC_OWNER_FILTER_SENTINEL UUID.
-- ---------------------------------------------------------------------------
create or replace function public.retrieval_owner_matches_v2(
  owner_filter uuid,
  row_owner_id uuid,
  include_public boolean default true
)
returns boolean
language sql
immutable
set search_path = public, extensions, pg_temp
as $$
  select owner_filter is not null and (
    row_owner_id = owner_filter
    or (coalesce(include_public, false) and row_owner_id is null)
  );
$$;

alter function public.retrieval_owner_matches_v2(uuid, uuid, boolean) owner to postgres;
revoke all on function public.retrieval_owner_matches_v2(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.retrieval_owner_matches_v2(uuid, uuid, boolean)
  to service_role;

-- ---------------------------------------------------------------------------
-- PS-DB-05: match_document_embedding_fields_text must filter to committed
-- artifact generations and bound match_count (1..96).
-- ---------------------------------------------------------------------------
create or replace function public.match_document_embedding_fields_text(
  query_text text,
  match_count integer default 16,
  min_text_rank double precision default 0.0,
  document_filters uuid[] default null::uuid[],
  owner_filter uuid default null::uuid
)
returns table(
  id uuid,
  document_id uuid,
  source_chunk_id uuid,
  field_type text,
  content text,
  text_rank double precision
)
language sql
stable
set search_path = public, extensions, pg_temp
as $function$
  with q as (
    select pg_catalog.websearch_to_tsquery('english'::regconfig, coalesce(query_text, '')) as tsq
  ),
  ranked as (
    select
      f.id,
      f.document_id,
      f.source_chunk_id,
      f.field_type,
      f.content,
      pg_catalog.ts_rank_cd(f.search_tsv, q.tsq)::double precision as text_rank
    from public.document_embedding_fields f
    join public.documents d on d.id = f.document_id
    cross join q
    where f.source_chunk_id is not null
      and (document_filters is null or f.document_id = any(document_filters))
      and public.retrieval_owner_matches(owner_filter, d.owner_id)
      and d.status = 'indexed'
      and public.is_committed_artifact_generation(f.metadata, d.metadata)
      and f.search_tsv @@ q.tsq
  )
  select *
  from ranked
  where text_rank >= min_text_rank
  order by text_rank desc, id
  limit least(greatest(coalesce(match_count, 16), 1), 96);
$function$;

alter function public.match_document_embedding_fields_text(text, integer, double precision, uuid[], uuid)
  owner to postgres;
revoke all on function public.match_document_embedding_fields_text(text, integer, double precision, uuid[], uuid)
  from public, anon, authenticated;
grant execute on function public.match_document_embedding_fields_text(text, integer, double precision, uuid[], uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- VER-PSR-01 (scoped text RPC): add missing label_review_status hidden check
-- alongside existing review_status and hidden checks. Preserves split-GIN probes.
-- ---------------------------------------------------------------------------
create or replace function public.match_document_chunks_text_scoped(
  query_text text,
  match_count integer,
  document_filters uuid[],
  owner_filter uuid,
  include_public boolean
)
returns table (
  id uuid,
  document_id uuid,
  title text,
  file_name text,
  page_number integer,
  chunk_index integer,
  section_heading text,
  content text,
  retrieval_synopsis text,
  image_ids uuid[],
  source_metadata jsonb,
  document_labels jsonb,
  document_summary text,
  similarity double precision,
  text_rank double precision,
  hybrid_score double precision,
  lexical_score double precision,
  images jsonb
)
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  with query as (
    select websearch_to_tsquery('english', coalesce(query_text, '')) as tsq
  ),
  -- Keep the chunk/title probes separate so each GIN index remains usable.
  -- Apply access and committed-generation gates before candidate union/ranking.
  chunk_hits as (
    select c.id
    from public.document_chunks c
    join public.documents d on d.id = c.document_id
    cross join query
    where c.search_tsv @@ query.tsq
      and (document_filters is null or c.document_id = any(document_filters))
      and public.retrieval_owner_matches_v2(owner_filter, d.owner_id, include_public)
      and d.status = 'indexed'
      and public.is_committed_document_generation(c.index_generation_id, d.index_generation_id)
  ),
  title_chunk_hits as (
    select c.id
    from public.documents d
    cross join query
    join public.document_chunks c on c.document_id = d.id
    where d.title_search_tsv @@ query.tsq
      and (document_filters is null or c.document_id = any(document_filters))
      and public.retrieval_owner_matches_v2(owner_filter, d.owner_id, include_public)
      and d.status = 'indexed'
      and public.is_committed_document_generation(c.index_generation_id, d.index_generation_id)
  ),
  lexical_candidates as (
    select chunk_hits.id from chunk_hits
    union
    select title_chunk_hits.id from title_chunk_hits
  ),
  ranked as (
    select
      c.id,
      c.document_id,
      d.title,
      d.file_name,
      c.page_number,
      c.chunk_index,
      c.section_heading,
      c.content,
      c.retrieval_synopsis,
      c.image_ids,
      d.metadata as source_metadata,
      (
        ts_rank_cd(c.search_tsv, query.tsq) +
        (ts_rank_cd(d.title_search_tsv, query.tsq) * 3.0)
      )::double precision as text_rank
    from lexical_candidates cand
    join public.document_chunks c on c.id = cand.id
    join public.documents d on d.id = c.document_id
    cross join query
    order by (
      ts_rank_cd(c.search_tsv, query.tsq) +
      (ts_rank_cd(d.title_search_tsv, query.tsq) * 3.0)
    ) desc
    limit least(greatest(coalesce(match_count, 12) * 2, 24), 96)
  ),
  doc_labels as (
    select
      l.document_id,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', l.id,
            'document_id', l.document_id,
            'owner_id', l.owner_id,
            'label', l.label,
            'label_type', l.label_type,
            'source', l.source,
            'confidence', l.confidence,
            'metadata', l.metadata,
            'created_at', l.created_at,
            'updated_at', l.updated_at
          )
          order by l.confidence desc, l.label
        ),
        '[]'::jsonb
      ) as labels
    from public.document_labels l
    where l.document_id in (select distinct ranked.document_id from ranked)
      and coalesce(l.metadata->>'review_status', 'new') <> 'hidden'
      and coalesce(l.metadata->>'hidden', 'false') <> 'true'
      and coalesce(l.metadata->>'label_review_status', 'new') <> 'hidden'
    group by l.document_id
  ),
  doc_summaries as (
    select distinct on (s.document_id)
      s.document_id,
      s.summary
    from public.document_summaries s
    where s.document_id in (select distinct ranked.document_id from ranked)
    order by s.document_id
  )
  select
    ranked.id,
    ranked.document_id,
    ranked.title,
    ranked.file_name,
    ranked.page_number,
    ranked.chunk_index,
    ranked.section_heading,
    ranked.content,
    ranked.retrieval_synopsis,
    ranked.image_ids,
    ranked.source_metadata,
    coalesce(doc_labels.labels, '[]'::jsonb) as document_labels,
    doc_summaries.summary as document_summary,
    0::double precision as similarity,
    ranked.text_rank,
    least(0.5, 0.18 + (least(ranked.text_rank, 1) * 0.3))::double precision as hybrid_score,
    least(0.99, 0.4 + (least(ranked.text_rank, 1) * 0.59))::double precision as lexical_score,
    public.chunk_image_metadata(ranked.image_ids) as images
  from ranked
  left join doc_labels on doc_labels.document_id = ranked.document_id
  left join doc_summaries on doc_summaries.document_id = ranked.document_id
  order by hybrid_score desc, text_rank desc, ranked.id
  limit least(greatest(coalesce(match_count, 12), 1), 96);
$$;

alter function public.match_document_chunks_text_scoped(text, integer, uuid[], uuid, boolean)
  owner to postgres;
revoke all on function public.match_document_chunks_text_scoped(text, integer, uuid[], uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.match_document_chunks_text_scoped(text, integer, uuid[], uuid, boolean)
  to service_role;

-- ---------------------------------------------------------------------------
-- PS-DB-09: Partial expression GIN FTS index on site_content_release_records.
-- Uses an expression index rather than adding a generated column so table shape,
-- immutability triggers, and positional inserts remain untouched (~843 rows).
-- ---------------------------------------------------------------------------
create index if not exists site_content_release_records_search_tsv_idx
  on public.site_content_release_records
  using gin (
    pg_catalog.to_tsvector(
      'english'::regconfig,
      coalesce(record->>'title', '') || ' ' || normalized_text
    )
  )
  where public_visible and not tombstone;

-- ---------------------------------------------------------------------------
-- PS-DB-01 + PS-DB-02 + PS-DB-09 + VER-PSR-01:
-- Rewrite match_governed_candidate_chunks_v3 so that:
--   1. Vector top-K orders strictly by `chunk.embedding <=> query_embedding ASC`
--      with LIMIT inside an isolated CTE (HNSW-friendly, no `1 - dist DESC`
--      over UNION ALL).
--   2. Text-only and hybrid lexical probes split `chunk.search_tsv @@ tsq` and
--      `document.title_search_tsv @@ tsq` into separate GIN-indexable CTEs.
--   3. `site_candidates` pushes the text-only predicate into a GIN-indexed CTE
--      using the exact `site_content_release_records_search_tsv_idx` expression
--      and computes `to_tsvector`/`ts_rank_cd` once per matched row via an
--      anti-join on `pending_site_logical_ids`.
--   4. Correlated `document_labels`, `document_summaries`, `document_images`,
--      and `source_metadata` JSONB hydration run ONLY on the final
--      <= bounded_count rows after ranking.
--   5. All 3 hidden-label predicates (`hidden`, `review_status`,
--      `label_review_status`) are enforced on hydrated `document_labels`.
--   6. `work_mem` is lowered from '64MB' to '16MB' for 1 GB Micro RAM safety.
-- ---------------------------------------------------------------------------
create or replace function public.match_governed_candidate_chunks_v3(
  query_embedding extensions.vector(1536),
  query_text text,
  match_count integer,
  min_similarity double precision,
  document_filters uuid[],
  owner_filter uuid,
  include_public boolean,
  corpus_scopes text[],
  expected_site_release_id uuid,
  expected_site_release_digest text,
  expected_site_change_epoch bigint,
  site_content_domains text[]
)
returns table (
  id uuid,
  document_id uuid,
  title text,
  file_name text,
  page_number integer,
  chunk_index integer,
  section_heading text,
  content text,
  retrieval_synopsis text,
  image_ids uuid[],
  source_metadata jsonb,
  document_labels jsonb,
  document_summary text,
  similarity double precision,
  text_rank double precision,
  hybrid_score double precision,
  rrf_score double precision,
  lexical_score double precision,
  images jsonb,
  corpus_scope text,
  site_content_domain text,
  site_release_id uuid,
  site_change_epoch bigint,
  pending_exclusion_exact boolean
)
language sql
stable
security definer
set search_path = ''
set work_mem = '16MB'
as $$
  with
  admitted as (
    select
      least(greatest(coalesce(match_count, 12), 1), 96) as bounded_count,
      greatest(least(greatest(coalesce(match_count, 12), 1), 96) * 6, 48) as candidate_limit,
      greatest(coalesce(min_similarity, 0.12), 0)::double precision as min_sim,
      case
        when query_text is null or pg_catalog.btrim(query_text) = '' then null
        else pg_catalog.websearch_to_tsquery('english'::regconfig, query_text)
      end as tsq
    where include_public is true
      and owner_filter = '00000000-0000-0000-0000-000000000000'::uuid
      and corpus_scopes is not null
      and pg_catalog.cardinality(corpus_scopes) between 1 and 4
      and corpus_scopes <@ array[
        'uploaded_local',
        'clinical_kb_site',
        'australian_public',
        'international_supplementary'
      ]::text[]
  ),
  site_authority as (
    select
      state.active_release_id as release_id,
      state.change_epoch,
      state.served_change_epoch,
      release.release_digest
    from public.site_content_sync_state state
    join public.site_content_releases release
      on release.id = state.active_release_id
     and release.state = 'active'
     and release.target_change_epoch = state.served_change_epoch
     and release.release_digest = state.active_release_digest
    cross join admitted
    where expected_site_release_id is not null
      and expected_site_release_digest ~ '^[0-9a-f]{64}$'
      and expected_site_change_epoch is not null
      and state.initialized
      and state.active_release_id = expected_site_release_id
      and state.active_release_digest = expected_site_release_digest
      and state.change_epoch = expected_site_change_epoch
      and state.served_change_epoch <= state.change_epoch
  ),
  pending_site_set as (
    select not exists (
      select 1
      from public.site_content_public_records record
      left join public.site_content_sync_events event
        on event.event_sequence = record.pending_event_sequence
      where record.pending_event_sequence is not null
        and (
          event.event_sequence is null
          or event.logical_id is distinct from record.logical_id
          or event.target_publication_id is distinct from record.current_publication_id
          or event.target_change_epoch is distinct from record.head_change_epoch
          or event.target_change_epoch > site_authority.change_epoch
        )
    ) and not exists (
      select 1
      from public.site_content_public_records record
      where record.head_change_epoch > site_authority.served_change_epoch
        and (
          record.pending_event_sequence is null
          or record.head_change_epoch > site_authority.change_epoch
        )
    ) as exact
    from site_authority
  ),
  pending_site_logical_ids as (
    select record.logical_id
    from public.site_content_public_records record
    cross join site_authority
    where record.pending_event_sequence is not null
  ),
  -- HNSW-friendly vector top-K probe for governed australian_public chunks.
  doc_vector_ids as (
    select chunk.id
    from public.document_chunks chunk
    join public.documents document on document.id = chunk.document_id
    cross join admitted
    where query_embedding is not null
      and 'australian_public' = any(corpus_scopes)
      and document.owner_id is null
      and document.status = 'indexed'
      and public.is_committed_document_generation(chunk.index_generation_id, document.index_generation_id)
      and (document_filters is null or document.id = any(document_filters))
      and document.metadata->>'corpus_scope' = 'australian_public'
      and document.metadata->>'source_kind' = 'document'
      and document.metadata->'public_corpus' = 'true'::jsonb
      and document.metadata->>'content_mode' = 'indexed_content'
      and document.metadata->>'document_status' = 'current'
      and coalesce(document.metadata->>'change_state', '') in ('changed', 'unchanged')
      and document.metadata->>'licence_policy' = 'public_index_permitted'
      and nullif(document.metadata->>'source_catalogue_key', '') is not null
      and nullif(document.metadata->>'source_policy_version', '') is not null
      and nullif(document.metadata->>'publication_approval_id', '') is not null
      and nullif(document.metadata->>'publication_manifest_digest', '') is not null
    order by chunk.embedding OPERATOR(extensions.<=>) query_embedding asc
    limit (select candidate_limit from admitted)
  ),
  -- Split GIN probes so both chunk.search_tsv and document.title_search_tsv remain indexable.
  doc_chunk_text_ids as (
    select chunk.id
    from public.document_chunks chunk
    join public.documents document on document.id = chunk.document_id
    cross join admitted
    where admitted.tsq is not null
      and 'australian_public' = any(corpus_scopes)
      and chunk.search_tsv @@ admitted.tsq
      and document.owner_id is null
      and document.status = 'indexed'
      and public.is_committed_document_generation(chunk.index_generation_id, document.index_generation_id)
      and (document_filters is null or document.id = any(document_filters))
      and document.metadata->>'corpus_scope' = 'australian_public'
      and document.metadata->>'source_kind' = 'document'
      and document.metadata->'public_corpus' = 'true'::jsonb
      and document.metadata->>'content_mode' = 'indexed_content'
      and document.metadata->>'document_status' = 'current'
      and coalesce(document.metadata->>'change_state', '') in ('changed', 'unchanged')
      and document.metadata->>'licence_policy' = 'public_index_permitted'
      and nullif(document.metadata->>'source_catalogue_key', '') is not null
      and nullif(document.metadata->>'source_policy_version', '') is not null
      and nullif(document.metadata->>'publication_approval_id', '') is not null
      and nullif(document.metadata->>'publication_manifest_digest', '') is not null
    order by pg_catalog.ts_rank_cd(chunk.search_tsv, admitted.tsq) desc, chunk.id
    limit (select candidate_limit from admitted)
  ),
  doc_title_text_ids as (
    select chunk.id
    from public.documents document
    cross join admitted
    join public.document_chunks chunk on chunk.document_id = document.id
    where admitted.tsq is not null
      and 'australian_public' = any(corpus_scopes)
      and document.title_search_tsv @@ admitted.tsq
      and document.owner_id is null
      and document.status = 'indexed'
      and public.is_committed_document_generation(chunk.index_generation_id, document.index_generation_id)
      and (document_filters is null or document.id = any(document_filters))
      and document.metadata->>'corpus_scope' = 'australian_public'
      and document.metadata->>'source_kind' = 'document'
      and document.metadata->'public_corpus' = 'true'::jsonb
      and document.metadata->>'content_mode' = 'indexed_content'
      and document.metadata->>'document_status' = 'current'
      and coalesce(document.metadata->>'change_state', '') in ('changed', 'unchanged')
      and document.metadata->>'licence_policy' = 'public_index_permitted'
      and nullif(document.metadata->>'source_catalogue_key', '') is not null
      and nullif(document.metadata->>'source_policy_version', '') is not null
      and nullif(document.metadata->>'publication_approval_id', '') is not null
      and nullif(document.metadata->>'publication_manifest_digest', '') is not null
    order by pg_catalog.ts_rank_cd(chunk.search_tsv, admitted.tsq) desc, chunk.id
    limit (select candidate_limit from admitted)
  ),
  doc_candidate_ids as (
    select id from doc_vector_ids
    union
    select id from doc_chunk_text_ids
    union
    select id from doc_title_text_ids
  ),
  doc_candidate_scores as (
    select
      chunk.id,
      'australian_public'::text as corpus_scope,
      case
        when query_embedding is null then 0::double precision
        else (1 - (chunk.embedding OPERATOR(extensions.<=>) query_embedding))::double precision
      end as similarity,
      case
        when admitted.tsq is null then 0::double precision
        else pg_catalog.ts_rank_cd(chunk.search_tsv, admitted.tsq)::double precision
      end as text_rank,
      (
        admitted.tsq is not null
        and (chunk.search_tsv @@ admitted.tsq or document.title_search_tsv @@ admitted.tsq)
      ) as text_matched
    from doc_candidate_ids cand
    join public.document_chunks chunk on chunk.id = cand.id
    join public.documents document on document.id = chunk.document_id
    cross join admitted
  ),
  site_vector_ids as (
    select record.logical_chunk_id as id
    from public.site_content_release_records record
    cross join admitted
    cross join site_authority
    cross join pending_site_set
    left join pending_site_logical_ids pending on pending.logical_id = record.logical_id
    where query_embedding is not null
      and record.embedding is not null
      and 'clinical_kb_site' = any(corpus_scopes)
      and record.release_id = site_authority.release_id
      and pending_site_set.exact
      and pending.logical_id is null
      and (document_filters is null or record.logical_document_id = any(document_filters))
      and record.public_visible
      and not record.tombstone
      and pg_catalog.jsonb_typeof(record.record) = 'object'
      and record.record->>'version' = 'site-content-record-v1'
      and record.record->>'access' = 'public'
      and record.record->>'logicalId' = record.logical_id
      and record.record->>'validationStatus' in ('locally_reviewed', 'approved')
      and record.record->>'sourceStatus' in ('current', 'review_due')
      and record.record->>'domain' in (
        'services', 'forms', 'medications', 'differentials', 'specifiers', 'dsm',
        'formulation', 'therapies', 'dictionary', 'factsheets', 'calculators', 'tools'
      )
      and (
        site_content_domains is null
        or (
          pg_catalog.cardinality(site_content_domains) between 1 and 12
          and site_content_domains <@ array[
            'services', 'forms', 'medications', 'differentials', 'specifiers', 'dsm',
            'formulation', 'therapies', 'dictionary', 'factsheets', 'calculators', 'tools'
          ]::text[]
          and record.record->>'domain' = any(site_content_domains)
        )
      )
    order by record.embedding OPERATOR(extensions.<=>) query_embedding asc
    limit (select candidate_limit from admitted)
  ),
  site_text_ids as (
    select record.logical_chunk_id as id
    from public.site_content_release_records record
    cross join admitted
    cross join site_authority
    cross join pending_site_set
    left join pending_site_logical_ids pending on pending.logical_id = record.logical_id
    where admitted.tsq is not null
      and 'clinical_kb_site' = any(corpus_scopes)
      and record.release_id = site_authority.release_id
      and pending_site_set.exact
      and pending.logical_id is null
      and (document_filters is null or record.logical_document_id = any(document_filters))
      and record.public_visible
      and not record.tombstone
      and pg_catalog.to_tsvector(
        'english'::regconfig,
        coalesce(record.record->>'title', '') || ' ' || record.normalized_text
      ) @@ admitted.tsq
      and pg_catalog.jsonb_typeof(record.record) = 'object'
      and record.record->>'version' = 'site-content-record-v1'
      and record.record->>'access' = 'public'
      and record.record->>'logicalId' = record.logical_id
      and record.record->>'validationStatus' in ('locally_reviewed', 'approved')
      and record.record->>'sourceStatus' in ('current', 'review_due')
      and record.record->>'domain' in (
        'services', 'forms', 'medications', 'differentials', 'specifiers', 'dsm',
        'formulation', 'therapies', 'dictionary', 'factsheets', 'calculators', 'tools'
      )
      and (
        site_content_domains is null
        or (
          pg_catalog.cardinality(site_content_domains) between 1 and 12
          and site_content_domains <@ array[
            'services', 'forms', 'medications', 'differentials', 'specifiers', 'dsm',
            'formulation', 'therapies', 'dictionary', 'factsheets', 'calculators', 'tools'
          ]::text[]
          and record.record->>'domain' = any(site_content_domains)
        )
      )
    order by
      pg_catalog.ts_rank_cd(
        pg_catalog.to_tsvector(
          'english'::regconfig,
          coalesce(record.record->>'title', '') || ' ' || record.normalized_text
        ),
        admitted.tsq
      ) desc,
      record.logical_chunk_id
    limit (select candidate_limit from admitted)
  ),
  site_candidate_ids as (
    select id from site_vector_ids
    union
    select id from site_text_ids
  ),
  site_candidate_scores as (
    select
      record.logical_chunk_id as id,
      'clinical_kb_site'::text as corpus_scope,
      case
        when query_embedding is null or record.embedding is null then 0::double precision
        else (1 - (record.embedding OPERATOR(extensions.<=>) query_embedding))::double precision
      end as similarity,
      case
        when admitted.tsq is null then 0::double precision
        else pg_catalog.ts_rank_cd(tsv.doc_tsv, admitted.tsq)::double precision
      end as text_rank,
      (admitted.tsq is not null and tsv.doc_tsv @@ admitted.tsq) as text_matched
    from site_candidate_ids cand
    cross join site_authority
    join public.site_content_release_records record
      on record.release_id = site_authority.release_id
     and record.logical_chunk_id = cand.id
    cross join admitted
    cross join lateral (
      select case
        when admitted.tsq is null then null::tsvector
        else pg_catalog.to_tsvector(
          'english'::regconfig,
          coalesce(record.record->>'title', '') || ' ' || record.normalized_text
        )
      end as doc_tsv
    ) tsv
  ),
  candidate_scores as (
    select * from doc_candidate_scores
    union all
    select * from site_candidate_scores
  ),
  vector_ranked as (
    select
      cs.id,
      cs.corpus_scope,
      row_number() over (order by cs.similarity desc, cs.id) as vector_rank,
      null::bigint as text_match_rank
    from candidate_scores cs
    cross join admitted
    where query_embedding is not null
      and cs.similarity >= admitted.min_sim
    order by cs.similarity desc, cs.id
    limit (select candidate_limit from admitted)
  ),
  text_ranked as (
    select
      cs.id,
      cs.corpus_scope,
      null::bigint as vector_rank,
      row_number() over (order by cs.text_rank desc, cs.id) as text_match_rank
    from candidate_scores cs
    where cs.text_matched
    order by cs.text_rank desc, cs.id
    limit (select candidate_limit from admitted)
  ),
  rank_positions as (
    select
      positions.id,
      positions.corpus_scope,
      min(positions.vector_rank) as vector_rank,
      min(positions.text_match_rank) as text_match_rank
    from (
      select * from vector_ranked
      union all
      select * from text_ranked
    ) positions
    group by positions.id, positions.corpus_scope
  ),
  ranked_ids as (
    select
      cs.id,
      cs.corpus_scope,
      cs.similarity,
      cs.text_rank,
      ((cs.similarity * 0.65) + (least(cs.text_rank, 1) * 0.35))::double precision as hybrid_score,
      (
        coalesce(1.0 / (60 + rp.vector_rank), 0)
        + coalesce(1.0 / (60 + rp.text_match_rank), 0)
      )::double precision as rrf_score
    from candidate_scores cs
    join rank_positions rp using (id, corpus_scope)
    order by hybrid_score desc, rrf_score desc, cs.id
    limit (select bounded_count from admitted)
  ),
  -- Hydrate metadata, labels (with all 3 hidden-label predicates), summaries, and images
  -- ONLY for the final <= bounded_count rows.
  hydrated as (
    select
      r.id,
      document.id as document_id,
      document.title,
      document.file_name,
      chunk.page_number,
      chunk.chunk_index,
      chunk.section_heading,
      chunk.content,
      chunk.retrieval_synopsis,
      chunk.image_ids,
      pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'source_kind', 'document',
        'source_title', document.metadata->>'source_title',
        'publisher', document.metadata->>'publisher',
        'publisher_code', document.metadata->>'publisher_code',
        'jurisdiction', document.metadata->>'jurisdiction',
        'version', document.metadata->>'version',
        'publication_date', document.metadata->>'publication_date',
        'review_date', document.metadata->>'review_date',
        'uploaded_at', document.metadata->>'uploaded_at',
        'indexed_at', document.metadata->>'indexed_at',
        'corpus_scope', document.metadata->>'corpus_scope',
        'source_role', document.metadata->>'source_role',
        'content_mode', document.metadata->>'content_mode',
        'source_catalogue_key', document.metadata->>'source_catalogue_key',
        'source_policy_version', document.metadata->>'source_policy_version',
        'canonical_url', document.metadata->>'canonical_url',
        'effective_date', document.metadata->>'effective_date',
        'expiry_date', document.metadata->>'expiry_date',
        'supersedes_document_id', document.metadata->>'supersedes_document_id',
        'superseded_by_document_id', document.metadata->>'superseded_by_document_id',
        'retrieved_at', document.metadata->>'retrieved_at',
        'content_hash', document.metadata->>'content_hash',
        'change_state', document.metadata->>'change_state',
        'licence_policy', document.metadata->>'licence_policy',
        'document_status', document.metadata->>'document_status',
        'clinical_validation_status', document.metadata->>'clinical_validation_status',
        'extraction_quality', document.metadata->>'extraction_quality'
      )) as source_metadata,
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object('id', label.id, 'label', label.label, 'label_type', label.label_type)
            order by label.label_type, label.label, label.id
          )
          from public.document_labels label
          where label.document_id = document.id
            and coalesce(label.metadata->>'review_status', 'new') <> 'hidden'
            and coalesce(label.metadata->>'hidden', 'false') <> 'true'
            and coalesce(label.metadata->>'label_review_status', 'new') <> 'hidden'
        ),
        '[]'::jsonb
      ) as document_labels,
      (
        select summary.summary
        from public.document_summaries summary
        where summary.document_id = document.id
        order by summary.created_at desc, summary.id
        limit 1
      ) as document_summary,
      r.similarity,
      r.text_rank,
      r.hybrid_score,
      r.rrf_score,
      least(r.text_rank, 1)::double precision as lexical_score,
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id', image.id,
              'page_number', image.page_number,
              'storage_path', image.storage_path,
              'caption', image.caption
            )
            order by image.id
          )
          from public.document_images image
          where image.id = any(chunk.image_ids)
        ),
        '[]'::jsonb
      ) as images,
      r.corpus_scope,
      null::text as site_content_domain,
      null::uuid as site_release_id,
      null::bigint as site_change_epoch,
      true as pending_exclusion_exact
    from ranked_ids r
    join public.document_chunks chunk on chunk.id = r.id
    join public.documents document on document.id = chunk.document_id
    where r.corpus_scope = 'australian_public'
    union all
    select
      r.id,
      record.logical_document_id as document_id,
      record.record->>'title' as title,
      record.record->>'route' as file_name,
      null::integer as page_number,
      0::integer as chunk_index,
      record.record->>'domain' as section_heading,
      record.normalized_text as content,
      null::text as retrieval_synopsis,
      '{}'::uuid[] as image_ids,
      pg_catalog.jsonb_build_object(
        'corpus_scope', 'clinical_kb_site',
        'source_kind', 'registry_record',
        'source_role', record.record->>'sourceRole',
        'content_mode', 'indexed_content',
        'source_title', record.record->>'title',
        'version', record.record->>'publicationVersion',
        'document_status', record.record->>'sourceStatus',
        'clinical_validation_status', record.record->>'validationStatus',
        'extraction_quality', 'good',
        'content_hash', record.record->>'contentHash',
        'site_content_lineage', record.record->'sourceLineage'
      ) as source_metadata,
      '[]'::jsonb as document_labels,
      null::text as document_summary,
      r.similarity,
      r.text_rank,
      r.hybrid_score,
      r.rrf_score,
      least(r.text_rank, 1)::double precision as lexical_score,
      '[]'::jsonb as images,
      r.corpus_scope,
      record.record->>'domain' as site_content_domain,
      site_authority.release_id as site_release_id,
      site_authority.change_epoch as site_change_epoch,
      true as pending_exclusion_exact
    from ranked_ids r
    cross join site_authority
    join public.site_content_release_records record
      on record.release_id = site_authority.release_id
     and record.logical_chunk_id = r.id
    where r.corpus_scope = 'clinical_kb_site'
  )
  select
    hydrated.id,
    hydrated.document_id,
    hydrated.title,
    hydrated.file_name,
    hydrated.page_number,
    hydrated.chunk_index,
    hydrated.section_heading,
    hydrated.content,
    hydrated.retrieval_synopsis,
    hydrated.image_ids,
    hydrated.source_metadata,
    hydrated.document_labels,
    hydrated.document_summary,
    hydrated.similarity,
    hydrated.text_rank,
    hydrated.hybrid_score,
    hydrated.rrf_score,
    hydrated.lexical_score,
    hydrated.images,
    hydrated.corpus_scope,
    hydrated.site_content_domain,
    hydrated.site_release_id,
    hydrated.site_change_epoch,
    hydrated.pending_exclusion_exact
  from hydrated
  order by hydrated.hybrid_score desc, hydrated.rrf_score desc, hydrated.id;
$$;

revoke all on function public.match_governed_candidate_chunks_v3(
  extensions.vector, text, integer, double precision, uuid[], uuid, boolean, text[], uuid, text, bigint, text[]
) from public, anon, authenticated, service_role;

alter function public.match_governed_candidate_chunks_v3(
  extensions.vector, text, integer, double precision, uuid[], uuid, boolean, text[], uuid, text, bigint, text[]
) owner to postgres;

-- ---------------------------------------------------------------------------
-- PS-DB-02: Lower per-RPC work_mem from 128MB/64MB to 16MB on the remaining
-- ten retrieval RPCs codified in 20260818110000_codify_live_rpc_work_mem.sql
-- (match_governed_candidate_chunks_v3 is already set to 16MB above).
-- ---------------------------------------------------------------------------
alter function public.match_document_chunks_hybrid(extensions.vector, text, integer, double precision, uuid[], uuid)
  set work_mem = '16MB';
alter function public.match_document_embedding_fields_hybrid(extensions.vector, text, integer, double precision, uuid[], uuid)
  set work_mem = '16MB';
alter function public.match_document_index_units_hybrid(extensions.vector, text, integer, double precision, uuid[], uuid)
  set work_mem = '16MB';
alter function public.match_document_index_units_hybrid_v2(extensions.vector, text, integer, double precision, uuid[], uuid, boolean)
  set work_mem = '16MB';
alter function public.match_document_chunks_text(text, integer, uuid[], uuid)
  set work_mem = '16MB';
alter function public.match_document_chunks_text_v2(text, integer, uuid[], uuid, boolean)
  set work_mem = '16MB';
alter function public.match_document_lookup_chunks_text(text, uuid[], integer, uuid)
  set work_mem = '16MB';
alter function public.match_document_memory_cards_hybrid(extensions.vector, text, integer, double precision, uuid[], uuid)
  set work_mem = '16MB';
alter function public.match_document_memory_cards_hybrid_v2(extensions.vector, text, integer, double precision, uuid[], uuid)
  set work_mem = '16MB';
alter function public.match_document_table_facts_text(text, integer, uuid[], uuid)
  set work_mem = '16MB';
