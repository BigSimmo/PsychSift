import { loadEnvConfig } from "@next/env";
import {
  abandonedReindexGenerationAlertExitCode,
  abandonedReindexGenerationTotal,
  buildAbandonedGenerationStorageCleanupJobs,
  clampAbandonedCleanupLimit,
  hasAbandonedReindexGenerations,
  type AbandonedReindexGenerationCounts,
} from "@/lib/reindex-pipeline";
import { safeErrorLogDetails } from "@/lib/privacy";
import { assertSupabaseHealthy, probeSupabaseHealth } from "@/lib/supabase/health";
import { confirm } from "./cli-utils";

loadEnvConfig(process.cwd());

type CleanupResult = {
  ok?: boolean;
  dry_run?: boolean;
  document_count?: number;
  document_ids?: string[];
  counts?: AbandonedReindexGenerationCounts;
  deleted_storage_paths?: string[];
  deleted_storage_paths_by_document?: Record<string, string[]>;
};

const DOC_BATCH_SIZE = 100;
const IMAGE_PAGE_SIZE = 1000;

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function parseArgs(argv: string[]) {
  const valueFor = (name: string) => {
    const inline = argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];
    if (inline) return inline;
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  return {
    apply: argv.includes("--apply"),
    // Read-only detection flag: makes a dry run that FINDS abandoned rows exit
    // non-zero so a scheduled probe can alert. Never widens what gets deleted.
    alertOnAbandoned: argv.includes("--alert-on-abandoned"),
    yes: argv.includes("--yes"),
    documentId: valueFor("document-id") ?? null,
    limit: Number.parseInt(valueFor("limit") ?? "", 10),
  };
}

function formatCounts(counts: AbandonedReindexGenerationCounts) {
  const entries = Object.entries(counts).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return "  none";
  return entries.map(([table, count]) => `  ${table.padEnd(26)}: ${count}`).join("\n");
}

function jobDocumentId(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const docId = (metadata as Record<string, unknown>).document_id;
  return typeof docId === "string" && docId.trim() ? docId.trim() : null;
}

async function main() {
  const [{ env, requireServerEnv }, { createAdminClient }] = await Promise.all([
    import("@/lib/env"),
    import("@/lib/supabase/admin"),
  ]);
  requireServerEnv();

  const args = parseArgs(process.argv.slice(2));
  const limit = clampAbandonedCleanupLimit(args.limit);
  const supabase = createAdminClient();

  console.log("=== Abandoned Reindex Generation Cleanup ===");
  console.log(`Supabase project: ${env.SUPABASE_PROJECT_NAME ?? "unknown"} (${env.SUPABASE_PROJECT_REF ?? "unknown"})`);
  console.log(`Mode            : ${args.apply ? "apply" : "dry-run"}`);
  console.log(`Document filter : ${args.documentId ?? "all eligible documents"}`);
  console.log(`Document limit  : ${limit}`);
  console.log("");

  assertSupabaseHealthy(await probeSupabaseHealth(supabase), "Abandoned reindex generation cleanup");

  const { data, error } = await supabase.rpc("cleanup_abandoned_document_index_generations", {
    p_document_id: args.documentId ?? undefined,
    p_limit: limit,
    p_dry_run: true,
  });
  if (error) throw new Error(error.message);

  const result = (data ?? {}) as CleanupResult;
  const counts = result.counts ?? {};
  const total = abandonedReindexGenerationTotal(counts);
  console.log(`Eligible documents: ${result.document_count ?? 0}`);
  console.log(`Artifact rows      : ${total}`);
  console.log("Rows by table:");
  console.log(formatCounts(counts));

  // Determine orphaned storage objects from candidate documents using paginated fetches
  // so PostgREST's default 1,000-row cap can never hide a live committed image sharing a path.
  const targetDocIds = (result.document_ids ?? []).filter((id): id is string => typeof id === "string" && Boolean(id));
  let cleanupJobs: ReturnType<typeof buildAbandonedGenerationStorageCleanupJobs> = [];
  let totalOrphanedPaths = 0;

  if (targetDocIds.length > 0) {
    type CandidateDoc = { id: string; owner_id: string | null; metadata: unknown };
    type CandidateImage = {
      id: string;
      document_id: string;
      index_generation_id: string | null;
      storage_path: string;
      metadata: unknown;
      created_at: string | null;
    };

    const candidateDocs: CandidateDoc[] = [];
    const candidateImages: CandidateImage[] = [];

    for (const docBatch of chunkArray(targetDocIds, DOC_BATCH_SIZE)) {
      const { data: docsPage, error: docsError } = await supabase
        .from("documents")
        .select("id,owner_id,metadata")
        .in("id", docBatch)
        .order("id", { ascending: true });
      if (docsError) throw new Error(`Failed to load candidate documents: ${docsError.message}`);
      candidateDocs.push(...((docsPage ?? []) as CandidateDoc[]));

      for (let offset = 0; ; offset += IMAGE_PAGE_SIZE) {
        const { data: imagesPage, error: imagesError } = await supabase
          .from("document_images")
          .select("id,document_id,index_generation_id,storage_path,metadata,created_at")
          .in("document_id", docBatch)
          .order("id", { ascending: true })
          .range(offset, offset + IMAGE_PAGE_SIZE - 1);
        if (imagesError) throw new Error(`Failed to load candidate images: ${imagesError.message}`);
        // `database.types.ts` predates the `document_images.index_generation_id` column present in Postgres.
        const page = (imagesPage ?? []) as unknown as CandidateImage[];
        candidateImages.push(...page);
        if (page.length < IMAGE_PAGE_SIZE) break;
      }
    }

    const imageRowsByDoc = new Map<string, CandidateImage[]>();
    for (const img of candidateImages) {
      const list = imageRowsByDoc.get(img.document_id);
      if (list) list.push(img);
      else imageRowsByDoc.set(img.document_id, [img]);
    }

    cleanupJobs = candidateDocs.flatMap((doc) =>
      buildAbandonedGenerationStorageCleanupJobs({
        documentId: doc.id,
        documentMetadata: doc.metadata,
        ownerId: doc.owner_id,
        imageRows: imageRowsByDoc.get(doc.id) ?? [],
        // Plan across all non-committed staged generations so single-generation abandoned
        // deletions are never orphaned; activation below stays fail-closed and enqueues ONLY
        // paths confirmed deleted and unreferenced by the locked RPC's deleted_storage_paths.
        preserveNewestStagedGeneration: false,
      }),
    );
    totalOrphanedPaths = cleanupJobs.reduce((sum, job) => sum + job.image_paths.length, 0);
  }

  console.log(`Orphaned storage objects: ${totalOrphanedPaths}`);

  if (!hasAbandonedReindexGenerations(counts) && totalOrphanedPaths === 0) {
    console.log("\nNo abandoned staged generation rows or orphaned storage objects found.");
    return;
  }

  if (!args.apply) {
    console.log("\nDry run only. Re-run with --apply to enqueue storage cleanup and delete abandoned staged rows.");
    if (totalOrphanedPaths > 0) {
      console.log(`  Storage cleanup jobs that would be enqueued on apply: ${cleanupJobs.length}`);
    }
    const alertExitCode = abandonedReindexGenerationAlertExitCode({
      counts,
      alertOnAbandoned: args.alertOnAbandoned,
      apply: args.apply,
    });
    if (alertExitCode !== 0) {
      console.error(
        "\nAbandoned staged generation rows detected on a read-only probe — alerting. " +
          "Triage with `npm run reindex:cleanup-staged` before considering any apply run.",
      );
      process.exitCode = alertExitCode;
    }
    return;
  }

  if (!args.yes) {
    const shouldApply = await confirm(
      `Delete abandoned staged generation rows and enqueue storage cleanup for up to ${totalOrphanedPaths} orphaned object(s)?`,
    );
    if (!shouldApply) {
      console.log("\nNo changes applied.");
      return;
    }
  }

  // Stage jobs with empty image_paths so the storage janitor has zero objects to delete
  // before the database rows are removed. Match staged rows by metadata.document_id rather
  // than implicit insert return order, and activate ONLY paths confirmed deleted and
  // unreferenced by the locked RPC transaction.
  const plannedPathsByDoc = new Map<string, string[]>();
  for (const job of cleanupJobs) {
    const docId = jobDocumentId(job.metadata);
    if (docId) plannedPathsByDoc.set(docId, job.image_paths);
  }

  let stagedJobsWithPaths: Array<{ id: string; documentId: string | null; imagePaths: string[] }> = [];
  if (cleanupJobs.length > 0) {
    const stagedJobs = cleanupJobs.map((job) => ({ ...job, image_paths: [], status: "failed" as const }));
    const { data: insertedJobs, error: insertError } = await supabase
      .from("storage_cleanup_jobs")
      .insert(stagedJobs)
      .select("id,metadata");
    if (insertError) throw new Error(`Failed to stage storage cleanup jobs: ${insertError.message}`);
    stagedJobsWithPaths = (insertedJobs ?? []).map((row) => {
      const docId = jobDocumentId(row.metadata);
      return {
        id: row.id,
        documentId: docId,
        imagePaths: docId ? (plannedPathsByDoc.get(docId) ?? []) : [],
      };
    });
  }

  const applied = await supabase.rpc("cleanup_abandoned_document_index_generations", {
    p_document_id: args.documentId ?? undefined,
    p_limit: limit,
    p_dry_run: false,
  });
  if (applied.error) {
    if (stagedJobsWithPaths.length > 0) {
      await supabase
        .from("storage_cleanup_jobs")
        .delete()
        .in(
          "id",
          stagedJobsWithPaths.map((job) => job.id),
        );
    }
    throw new Error(applied.error.message);
  }

  const appliedResult = (applied.data ?? {}) as CleanupResult;
  const hasAuthoritativeDeletedPaths = Array.isArray(appliedResult.deleted_storage_paths);
  const deletedPathSet = new Set(
    hasAuthoritativeDeletedPaths
      ? appliedResult.deleted_storage_paths!.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
      : [],
  );
  const deletedByDoc =
    appliedResult.deleted_storage_paths_by_document &&
    typeof appliedResult.deleted_storage_paths_by_document === "object" &&
    !Array.isArray(appliedResult.deleted_storage_paths_by_document)
      ? appliedResult.deleted_storage_paths_by_document
      : null;

  if (stagedJobsWithPaths.length > 0) {
    if (!hasAuthoritativeDeletedPaths) {
      console.warn(
        "WARNING: cleanup_abandoned_document_index_generations did not return deleted_storage_paths; " +
          "removing staged storage cleanup jobs without deleting storage objects (fail-closed).",
      );
      await supabase
        .from("storage_cleanup_jobs")
        .delete()
        .in(
          "id",
          stagedJobsWithPaths.map((job) => job.id),
        );
    } else {
      let activatedCount = 0;
      let activatedPaths = 0;
      const unusedJobIds: string[] = [];
      for (const staged of stagedJobsWithPaths) {
        const docDeletedPaths = deletedByDoc
          ? new Set(
              staged.documentId &&
                Object.hasOwn(deletedByDoc, staged.documentId) &&
                Array.isArray(deletedByDoc[staged.documentId])
                ? deletedByDoc[staged.documentId]
                : [],
            )
          : deletedPathSet;
        const confirmedPaths = staged.imagePaths.filter((p) => deletedPathSet.has(p) && docDeletedPaths.has(p));
        if (confirmedPaths.length === 0) {
          unusedJobIds.push(staged.id);
          continue;
        }
        const { error: activateError } = await supabase
          .from("storage_cleanup_jobs")
          .update({ image_paths: confirmedPaths, status: "pending" })
          .eq("id", staged.id);
        if (activateError)
          throw new Error(`Failed to activate storage cleanup job ${staged.id}: ${activateError.message}`);
        activatedCount += 1;
        activatedPaths += confirmedPaths.length;
      }
      if (unusedJobIds.length > 0) {
        await supabase.from("storage_cleanup_jobs").delete().in("id", unusedJobIds);
      }
      console.log(
        `Enqueued ${activatedCount} storage cleanup job(s) for ${activatedPaths} confirmed-deleted orphaned object(s)` +
          (unusedJobIds.length > 0 ? ` (removed ${unusedJobIds.length} skipped/empty staged job(s))` : "") +
          ".",
      );
    }
  }

  console.log("\nAbandoned staged generation cleanup applied.");
}

main().catch((error) => {
  console.error("Abandoned reindex generation cleanup failed", safeErrorLogDetails(error));
  process.exitCode = 1;
});
