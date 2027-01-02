import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { migrationVersion, stripSqlComments } from "../scripts/pr-policy.mjs";

const RETRIEVAL_MIGRATION = "supabase/migrations/20261227121500_rag_audit_retrieval_and_scope_fixes.sql";
const CACHE_MIGRATION = "supabase/migrations/20261227121600_rag_audit_cache_and_site_content_indexes.sql";
const REINDEX_MIGRATION = "supabase/migrations/20261227121700_rag_audit_reindex_cleanup_and_rollback_hardening.sql";
const ALL_MIGRATIONS = [RETRIEVAL_MIGRATION, CACHE_MIGRATION, REINDEX_MIGRATION] as const;

const retrievalSql = readFileSync(RETRIEVAL_MIGRATION, "utf8");
const cacheSql = readFileSync(CACHE_MIGRATION, "utf8");
const reindexSql = readFileSync(REINDEX_MIGRATION, "utf8");
const retrievalCode = stripSqlComments(retrievalSql);
const cacheCode = stripSqlComments(cacheSql);
const reindexCode = stripSqlComments(reindexSql);
const schemaSql = readFileSync("supabase/schema.sql", "utf8");

const cleanupScript = readFileSync("scripts/cleanup-abandoned-reindex-generations.ts", "utf8");
const imageScript = readFileSync("scripts/reindex-image-generation-metadata.ts", "utf8");
const agentSource = readFileSync("supabase/functions/indexing-v3-agent/index.ts", "utf8");

function functionBlock(code: string, signaturePrefix: string): string {
  const start = code.indexOf(signaturePrefix);
  expect(start, `expected ${signaturePrefix}`).toBeGreaterThanOrEqual(0);
  const nextCreate = code.indexOf("create or replace function ", start + signaturePrefix.length);
  return nextCreate === -1 ? code.slice(start) : code.slice(start, nextCreate);
}

describe("RAG audit DB migrations static safety & contract", () => {
  it("uses newest-dated 14-digit timestamps, transactional DDL, no CONCURRENTLY, and pins SECURITY DEFINER search_path", () => {
    for (const filePath of ALL_MIGRATIONS) {
      const version = migrationVersion(filePath);
      expect(version).toMatch(/^20261227\d{6}$/);
      expect(version! > "20261210000100").toBe(true);

      const raw = readFileSync(filePath, "utf8");
      const code = stripSqlComments(raw);
      expect(code).toContain("set local lock_timeout = '5s';");
      expect(code).toContain("set local statement_timeout = '30s';");
      expect(code).not.toMatch(/\bconcurrently\b/i);
      expect(code).not.toMatch(/^\s*(?:begin|commit)\s*;/im);
      expect(code).not.toMatch(/\bsupabase_admin\b/i);

      const defs = code.split(/create\s+(?:or\s+replace\s+)?function\s+/i).slice(1);
      for (const def of defs) {
        const header = def.slice(0, def.indexOf("as $"));
        if (/security\s+definer/i.test(header)) {
          expect(header).toMatch(/set\s+search_path\s*=\s*''/i);
        }
      }
    }
  });

  it("revokes PUBLIC/anon/authenticated and keeps internal functions ungranted to service_role", () => {
    expect(retrievalCode).toMatch(
      /revoke all on function public\.match_governed_candidate_chunks_v3\([^)]+\)\s*from public, anon, authenticated, service_role;/i,
    );
    expect(retrievalCode).not.toMatch(/grant execute on function public\.match_governed_candidate_chunks_v3/i);

    for (const fn of [
      "public.retrieval_owner_matches_v2",
      "public.match_document_embedding_fields_text",
      "public.match_document_chunks_text_scoped",
    ]) {
      expect(retrievalCode).toMatch(
        new RegExp(
          `revoke all on function ${fn.replace(".", "\\.")}\\([^)]+\\)\\s*from public, anon, authenticated;`,
          "i",
        ),
      );
      expect(retrievalCode).toMatch(
        new RegExp(`grant execute on function ${fn.replace(".", "\\.")}\\([^)]+\\)\\s*to service_role;`, "i"),
      );
    }

    expect(cacheCode).toMatch(
      /revoke all on function public\.sync_document_cache_metadata_digest\(\)\s*from public, anon, authenticated, service_role;/i,
    );
    expect(cacheCode).toMatch(
      /revoke all on function public\.rag_cache_scope_revision_v1\([^)]+\)\s*from public, anon, authenticated;/i,
    );
    expect(cacheCode).toMatch(
      /grant execute on function public\.rag_cache_scope_revision_v1\([^)]+\)\s*to service_role;/i,
    );

    for (const internalFn of [
      "public.capture_document_index_metadata_snapshot",
      "public.prune_superseded_document_index_generations",
      "public.prune_superseded_index_generations_after_commit",
    ]) {
      expect(reindexCode).toMatch(
        new RegExp(
          `revoke all on function ${internalFn.replace(".", "\\.")}\\([^)]*\\)\\s*from public, anon, authenticated, service_role;`,
          "i",
        ),
      );
      expect(reindexCode).not.toMatch(new RegExp(`grant execute on function ${internalFn.replace(".", "\\.")}`, "i"));
    }

    for (const svcFn of [
      "public.rollback_document_index_generation",
      "public.cleanup_abandoned_document_index_generations",
    ]) {
      expect(reindexCode).toMatch(
        new RegExp(
          `revoke all on function ${svcFn.replace(".", "\\.")}\\([^)]+\\)\\s*from public, anon, authenticated;`,
          "i",
        ),
      );
      expect(reindexCode).toMatch(
        new RegExp(`grant execute on function ${svcFn.replace(".", "\\.")}\\([^)]+\\)\\s*to service_role;`, "i"),
      );
    }
  });

  it("VER-PSR-02: retrieval_owner_matches_v2 requires include_public even for the public sentinel", () => {
    const fn = functionBlock(retrievalCode, "create or replace function public.retrieval_owner_matches_v2(");
    expect(fn).toContain("coalesce(include_public, false) and row_owner_id is null");
    expect(fn).not.toMatch(/00000000-0000-0000-0000-000000000000/);
  });

  it("PS-DB-05: match_document_embedding_fields_text enforces committed artifact generation and bounds match_count", () => {
    const fn = functionBlock(retrievalCode, "create or replace function public.match_document_embedding_fields_text(");
    expect(fn).toContain("public.is_committed_artifact_generation(f.metadata, d.metadata)");
    expect(fn).toContain("limit least(greatest(coalesce(match_count, 16), 1), 96)");
  });

  it("PS-DB-01 + VER-PSR-01 + PS-DB-09: match_governed_candidate_chunks_v3 stays HNSW/split-GIN friendly and filters hidden labels", () => {
    const scoped = functionBlock(retrievalCode, "create or replace function public.match_document_chunks_text_scoped(");
    expect(scoped).toContain("coalesce(l.metadata->>'review_status', 'new') <> 'hidden'");
    expect(scoped).toContain("coalesce(l.metadata->>'hidden', 'false') <> 'true'");
    expect(scoped).toContain("coalesce(l.metadata->>'label_review_status', 'new') <> 'hidden'");

    expect(retrievalCode).toContain("create index if not exists site_content_release_records_search_tsv_idx");
    expect(retrievalCode).toContain("using gin (");
    expect(retrievalCode).toContain("pg_catalog.to_tsvector(");
    expect(retrievalCode).toContain("'english'::regconfig");

    const v3 = functionBlock(retrievalCode, "create or replace function public.match_governed_candidate_chunks_v3(");
    expect(v3).toContain("set work_mem = '16MB'");
    expect(v3).toContain("doc_vector_ids as (");
    expect(v3).toContain("order by chunk.embedding OPERATOR(extensions.<=>) query_embedding asc");
    const chunkTextCte = v3.slice(v3.indexOf("doc_chunk_text_ids as ("), v3.indexOf("doc_title_text_ids as ("));
    const titleTextCte = v3.slice(v3.indexOf("doc_title_text_ids as ("), v3.indexOf("doc_candidate_ids as ("));
    expect(chunkTextCte).toContain("chunk.search_tsv @@ admitted.tsq");
    expect(chunkTextCte).not.toContain("document.title_search_tsv @@ admitted.tsq");
    expect(titleTextCte).toContain("document.title_search_tsv @@ admitted.tsq");
    expect(titleTextCte).not.toContain("chunk.search_tsv @@ admitted.tsq");
    expect(v3).toContain("site_vector_ids as (");
    expect(v3).toContain("site_text_ids as (");
    expect(v3).toContain("left join pending_site_logical_ids pending on pending.logical_id = record.logical_id");
    expect(v3).toContain("and pending.logical_id is null");
    expect(v3).toContain("coalesce(label.metadata->>'review_status', 'new') <> 'hidden'");
    expect(v3).toContain("coalesce(label.metadata->>'hidden', 'false') <> 'true'");
    expect(v3).toContain("coalesce(label.metadata->>'label_review_status', 'new') <> 'hidden'");

    const rankedIdx = v3.indexOf("ranked_ids as (");
    const hydratedIdx = v3.indexOf("hydrated as (");
    expect(rankedIdx).toBeGreaterThan(-1);
    expect(hydratedIdx).toBeGreaterThan(rankedIdx);
    const preLimitSection = v3.slice(0, hydratedIdx);
    expect(preLimitSection).not.toContain("from public.document_labels");
    expect(preLimitSection).not.toContain("from public.document_summaries");
    expect(preLimitSection).not.toContain("from public.document_images");
  });

  it("PS-DB-02: lowers work_mem from 128MB/64MB to 16MB across all 10 codified RPCs plus v3", () => {
    const workMemMatches = retrievalCode.match(/set\s+work_mem\s*=\s*'16MB'/gi) ?? [];
    expect(workMemMatches).toHaveLength(11);
    expect(retrievalCode).not.toMatch(/work_mem\s*=\s*'(?:64|128)MB'/i);
  });

  it("PS-DB-03: adds partial index covering all 4 live states on site_content_sync_events matching schema.sql columns", () => {
    expect(schemaSql).toContain("create table public.site_content_sync_events (");
    expect(schemaSql).toContain("event_sequence bigint generated always as identity primary key");
    expect(schemaSql).toContain("'ready'");
    expect(cacheCode).toContain("create index if not exists site_content_sync_events_live_state_idx");
    expect(cacheCode).toContain("on public.site_content_sync_events(state, event_sequence)");
    expect(cacheCode).toContain("where state in ('pending', 'retry_pending', 'processing', 'ready')");
  });

  it("PS-DB-08: caches metadata_digest to avoid detoasting documents.metadata and covers all 6 missing artifact tables", () => {
    expect(cacheCode).toContain("add column if not exists metadata_digest text");
    expect(cacheCode).toContain("coalesce(r.metadata_digest, pg_catalog.md5(d.metadata::text))");
    expect(cacheCode).toContain("'rag-cache-scope-v1:' || pg_catalog.md5(");
    for (const table of [
      "document_chunks",
      "document_summaries",
      "document_sections",
      "document_memory_cards",
      "document_index_units",
      "document_embedding_fields",
    ]) {
      expect(cacheCode).toContain(`after insert on public.${table}`);
      expect(cacheCode).toContain(`after update on public.${table}`);
      expect(cacheCode).toContain(`after delete on public.${table}`);
    }
  });

  it("PS-DB-04 & PS-DB-07: hardens cleanup, prune, trigger savepoint, and rollback guards", () => {
    const capture = functionBlock(
      reindexCode,
      "create or replace function public.capture_document_index_metadata_snapshot(",
    );
    expect(capture).toContain("page_storage_mode");
    expect(capture).toContain("old.page_storage_mode");

    const prune = functionBlock(
      reindexCode,
      "create or replace function public.prune_superseded_document_index_generations(",
    );
    expect(prune).toContain("from public.document_index_generation_snapshots s");

    const trigger = functionBlock(
      reindexCode,
      "create or replace function public.prune_superseded_index_generations_after_commit(",
    );
    expect(trigger).toContain("exception when query_canceled or others then");

    const rollback = functionBlock(
      reindexCode,
      "create or replace function public.rollback_document_index_generation(",
    );
    expect(rollback).toContain("v_snapshot.page_storage_mode = 'legacy_unqualified'");
    expect(rollback).toContain("v_quality_restored := found;");
    expect(rollback).toContain("'quality_restored', v_quality_restored");
    expect(rollback).not.toContain("'quality_restored', true");

    const cleanup = functionBlock(
      reindexCode,
      "create or replace function public.cleanup_abandoned_document_index_generations(",
    );
    expect(cleanup).toContain("for update");
    expect(cleanup).toContain("public.indexing_v3_agent_jobs");
    expect(cleanup).toContain("public.document_index_generation_snapshots");
    expect(cleanup).toContain("ingestion_generation_evidence.candidates");
    expect(cleanup).toContain("pg_catalog.lower(coalesce(t.metadata->>'index_generation_id', '')) <> all(v_keep_text)");
    expect(cleanup).toContain("t.id <> all(v_cited_chunks)");
    expect(cleanup).toContain("t.id <> all(v_cited_images)");
    expect(cleanup).toContain("t.id::text is distinct from v_cover");
    expect(cleanup).toContain("'deleted_storage_paths', to_jsonb(v_unreferenced_paths)");
    expect(cleanup).toContain("set_config('statement_timeout', '30000', true)");
    expect(cleanup).toContain("protected.keep_uuids");
    expect(cleanup).toContain("exit when coalesce(array_length(v_processed_doc_ids, 1), 0) >= v_limit;");
    expect(cleanup).toContain("if v_doc_rows > 0 then");
    const deleteFieldsIdx = cleanup.indexOf("delete from public.document_embedding_fields");
    const deleteChunksIdx = cleanup.indexOf("delete from public.document_chunks");
    const deleteImagesIdx = cleanup.indexOf("delete from public.document_images");
    expect(deleteFieldsIdx).toBeGreaterThan(-1);
    expect(deleteChunksIdx).toBeGreaterThan(deleteFieldsIdx);
    expect(deleteImagesIdx).toBeGreaterThan(deleteChunksIdx);
  });

  it("PS-DB-04 & PS-DB-06 scripts harden pagination, generation scoping, open-job checks, and optimistic locking", () => {
    expect(cleanupScript).toContain("index_generation_id,storage_path,metadata,created_at");
    expect(cleanupScript).toContain(".range(offset, offset + IMAGE_PAGE_SIZE - 1)");
    expect(cleanupScript).toContain("preserveNewestStagedGeneration: false");
    expect(cleanupScript).toContain("deleted_storage_paths");
    expect(cleanupScript).toContain("if (!hasAuthoritativeDeletedPaths)");
    expect(cleanupScript).toContain("jobDocumentId(row.metadata)");
    expect(cleanupScript).toContain("const docDeletedPaths = deletedByDoc");
    expect(cleanupScript).toContain("Object.hasOwn(deletedByDoc, staged.documentId)");
    expect(cleanupScript).toContain(": []");
    expect(cleanupScript).not.toContain("preserveNewestStagedGeneration: true");

    expect(imageScript).toContain("if (row.index_generation_id !== null) return false;");
    expect(imageScript).toContain('.is("index_generation_id", null)');
    expect(imageScript).toContain('"ingestion_jobs", "indexing_v3_agent_jobs"');
    expect(imageScript).toContain('.eq("document_id", patch.documentId)');
    expect(imageScript).toContain('.select("id")');
  });

  it("PS-DB-10: indexing-v3-agent preserves units/image_type, drops fake flowchart nodes and null-chunk embedding fields, and avoids hardcoded partial/0", () => {
    expect(agentSource).not.toContain("JSON.stringify(image.metadata");
    expect(agentSource).not.toMatch(/matchAll\(\/\\b\(if\|then\|else/);
    expect(agentSource).not.toContain("flowchartNodes.slice(1).map");
    expect(agentSource).toContain('if (!existingImageType || existingImageType === "unclear")');
    expect(agentSource).toContain("const fields: Array<Record<string, unknown>> = [];");
    expect(agentSource).not.toContain('extraction_quality: "partial",\n      issues:');
    expect(agentSource).not.toContain("model_fallback_rate: 0,");

    const regexMatch = agentSource.match(/const VISUAL_THRESHOLD_PATTERN =\s*\/(.+)\/gi;/);
    expect(regexMatch).not.toBeNull();
    const unitRegex = new RegExp(regexMatch![1], "gi");
    for (const sample of [
      "Clozapine 500 mcg daily",
      "Target 250 µg stat",
      "Neutrophils < 1.5 x10^9/L",
      "Infusion 5 mU/hr",
      "Lithium 0.8 mmol/L",
      "SpO2 < 92%",
    ]) {
      unitRegex.lastIndex = 0;
      expect(unitRegex.test(sample), `expected unit regex to match "${sample}"`).toBe(true);
    }
  });
});
