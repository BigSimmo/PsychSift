-- Draft migration: PsychSift RAG audit site_content_sync_events index and cache revision hardening.
-- Covers: PS-DB-03 (partial index covering 'ready'), PS-DB-08 (avoid full-corpus documents.metadata
-- detoast on cache reads and track in-place edits on all retrieval artifact tables).
--
-- Merging to main deploys directly to live PsychSift Production; keep as a draft PR until the
-- owner explicitly approves and merges by hand. No existing migration is modified.
-- All statements run inside a single transaction (no CREATE INDEX CONCURRENTLY); target role is
-- postgres. All SECURITY DEFINER functions pin search_path = ''.

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ---------------------------------------------------------------------------
-- PS-DB-03: Partial index covering all four live states queried by
-- site_content_health_operational_base() ('pending','retry_pending','processing','ready').
-- Existing claim/reclaim partial indexes omit 'ready', forcing sequential scans.
-- Note: splitting recursive release digests out of the request-path health probe
-- is tracked separately and intentionally unchanged here.
-- ---------------------------------------------------------------------------
create index if not exists site_content_sync_events_live_state_idx
  on public.site_content_sync_events(state, event_sequence)
  where state in ('pending', 'retry_pending', 'processing', 'ready');

-- ---------------------------------------------------------------------------
-- PS-DB-08: Store md5(documents.metadata::text) on document_evidence_revisions
-- at write time so rag_cache_scope_revision_v1 avoids detoasting full-corpus
-- TOASTed metadata JSONB on every cache check while keeping the exact 51-char
-- 'rag-cache-scope-v1:<32 hex>' return contract and fail-closed fallback.
-- Also extend evidence-revision triggers to the remaining 6 artifact tables.
-- ---------------------------------------------------------------------------
alter table public.document_evidence_revisions
  add column if not exists metadata_digest text;

insert into public.document_evidence_revisions (document_id, revision, metadata_digest)
select d.id, 0, pg_catalog.md5(d.metadata::text)
from public.documents d
on conflict (document_id) do update
  set metadata_digest = excluded.metadata_digest;

create or replace function public.sync_document_cache_metadata_digest()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.document_evidence_revisions (document_id, revision, metadata_digest)
  values (new.id, 0, pg_catalog.md5(new.metadata::text))
  on conflict (document_id) do update
    set metadata_digest = excluded.metadata_digest;
  return null;
end;
$$;

alter function public.sync_document_cache_metadata_digest() owner to postgres;
revoke all on function public.sync_document_cache_metadata_digest()
  from public, anon, authenticated, service_role;

drop trigger if exists documents_cache_metadata_digest_insert on public.documents;
create trigger documents_cache_metadata_digest_insert
  after insert on public.documents
  for each row
  execute function public.sync_document_cache_metadata_digest();

drop trigger if exists documents_cache_metadata_digest_update on public.documents;
create trigger documents_cache_metadata_digest_update
  after update of metadata on public.documents
  for each row
  when (new.metadata is distinct from old.metadata)
  execute function public.sync_document_cache_metadata_digest();

-- Track in-place inserts/updates/deletes across all remaining retrieval artifact tables.
drop trigger if exists document_chunks_evidence_insert on public.document_chunks;
create trigger document_chunks_evidence_insert after insert on public.document_chunks
  referencing new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_chunks_evidence_update on public.document_chunks;
create trigger document_chunks_evidence_update after update on public.document_chunks
  referencing old table as old_rows new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_chunks_evidence_delete on public.document_chunks;
create trigger document_chunks_evidence_delete after delete on public.document_chunks
  referencing old table as old_rows for each statement execute function public.document_evidence_rows_changed();

drop trigger if exists document_summaries_evidence_insert on public.document_summaries;
create trigger document_summaries_evidence_insert after insert on public.document_summaries
  referencing new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_summaries_evidence_update on public.document_summaries;
create trigger document_summaries_evidence_update after update on public.document_summaries
  referencing old table as old_rows new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_summaries_evidence_delete on public.document_summaries;
create trigger document_summaries_evidence_delete after delete on public.document_summaries
  referencing old table as old_rows for each statement execute function public.document_evidence_rows_changed();

drop trigger if exists document_sections_evidence_insert on public.document_sections;
create trigger document_sections_evidence_insert after insert on public.document_sections
  referencing new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_sections_evidence_update on public.document_sections;
create trigger document_sections_evidence_update after update on public.document_sections
  referencing old table as old_rows new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_sections_evidence_delete on public.document_sections;
create trigger document_sections_evidence_delete after delete on public.document_sections
  referencing old table as old_rows for each statement execute function public.document_evidence_rows_changed();

drop trigger if exists document_memory_cards_evidence_insert on public.document_memory_cards;
create trigger document_memory_cards_evidence_insert after insert on public.document_memory_cards
  referencing new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_memory_cards_evidence_update on public.document_memory_cards;
create trigger document_memory_cards_evidence_update after update on public.document_memory_cards
  referencing old table as old_rows new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_memory_cards_evidence_delete on public.document_memory_cards;
create trigger document_memory_cards_evidence_delete after delete on public.document_memory_cards
  referencing old table as old_rows for each statement execute function public.document_evidence_rows_changed();

drop trigger if exists document_index_units_evidence_insert on public.document_index_units;
create trigger document_index_units_evidence_insert after insert on public.document_index_units
  referencing new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_index_units_evidence_update on public.document_index_units;
create trigger document_index_units_evidence_update after update on public.document_index_units
  referencing old table as old_rows new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_index_units_evidence_delete on public.document_index_units;
create trigger document_index_units_evidence_delete after delete on public.document_index_units
  referencing old table as old_rows for each statement execute function public.document_evidence_rows_changed();

drop trigger if exists document_embedding_fields_evidence_insert on public.document_embedding_fields;
create trigger document_embedding_fields_evidence_insert after insert on public.document_embedding_fields
  referencing new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_embedding_fields_evidence_update on public.document_embedding_fields;
create trigger document_embedding_fields_evidence_update after update on public.document_embedding_fields
  referencing old table as old_rows new table as new_rows for each statement execute function public.document_evidence_rows_changed();
drop trigger if exists document_embedding_fields_evidence_delete on public.document_embedding_fields;
create trigger document_embedding_fields_evidence_delete after delete on public.document_embedding_fields
  referencing old table as old_rows for each statement execute function public.document_evidence_rows_changed();

-- Avoid detoasting d.metadata on normal reads: coalesce short-circuits when metadata_digest is set.
create or replace function public.rag_cache_scope_revision_v1(
  p_owner_id uuid,
  p_include_public boolean,
  p_document_ids uuid[] default null
)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select 'rag-cache-scope-v1:' || pg_catalog.md5(coalesce(pg_catalog.string_agg(row_hash, '' order by id), ''))
  from (
    select
      d.id,
      pg_catalog.md5(
        pg_catalog.jsonb_build_array(
          d.id,
          d.owner_id,
          d.status,
          d.updated_at,
          coalesce(r.metadata_digest, pg_catalog.md5(d.metadata::text)),
          d.index_generation_id,
          coalesce(r.revision, 0)
        )::text
      ) as row_hash
    from public.documents d
    left join public.document_evidence_revisions r on r.document_id = d.id
    where (d.owner_id = p_owner_id or (coalesce(p_include_public, false) and d.owner_id is null))
      and (coalesce(cardinality(p_document_ids), 0) = 0 or d.id = any(p_document_ids))
  ) revision;
$$;

alter function public.rag_cache_scope_revision_v1(uuid, boolean, uuid[]) owner to postgres;
revoke all on function public.rag_cache_scope_revision_v1(uuid, boolean, uuid[])
  from public, anon, authenticated;
grant execute on function public.rag_cache_scope_revision_v1(uuid, boolean, uuid[])
  to service_role;
