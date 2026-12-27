import type { ClinicalAskEvidence, ClinicalAskRequest, SourceReviewState } from "@/lib/clinical-ask/contracts";
import type { RetrievalAccessScope } from "@/lib/owner-scope";
import { searchChunksWithTelemetry } from "@/lib/rag/rag";
import { excludeSupersededEvidence } from "@/lib/rag/superseded-evidence";
import { registryCorpusDetailHref } from "@/lib/registry-corpus-links";
import {
  hasDangerSourceGovernanceWarning,
  sourceGovernanceWarnings,
} from "@/lib/source-governance";
import { isSupersededOrExpiredMetadata } from "@/lib/source-metadata";
import type { ClinicalSourceMetadata, SearchResult } from "@/lib/types";

const RESULT_LIMIT = 12;
const EXTRACT_LIMIT = 2_000;

export type ClinicalAskIndexedGovernance = {
  danger: boolean;
  notices: string[];
};

// Kept off ClinicalAskEvidence so `.strict()` wire validation in clinical-ask-stream-contract.ts
// remains unchanged while server-side governance sees full source status and extraction quality.
const indexedGovernanceByEvidence = new WeakMap<ClinicalAskEvidence, ClinicalAskIndexedGovernance>();

export function clinicalAskIndexedGovernance(
  evidence: readonly ClinicalAskEvidence[],
): { hasDanger: boolean; dangerNotices: string[]; notices: string[] } {
  let hasDanger = false;
  const dangerNotices = new Set<string>();
  const notices = new Set<string>();
  for (const item of evidence) {
    const governance = indexedGovernanceByEvidence.get(item);
    if (!governance) continue;
    if (governance.danger) {
      hasDanger = true;
      for (const notice of governance.notices) dangerNotices.add(notice);
    }
    for (const notice of governance.notices) notices.add(notice);
  }
  return {
    hasDanger,
    dangerNotices: [...dangerNotices],
    notices: [...notices],
  };
}

function reviewState(
  metadata: ClinicalSourceMetadata | null | undefined,
  indexingQuality?: SearchResult["indexing_quality"],
): SourceReviewState {
  if (!metadata) return "unknown";
  const extractionQuality =
    metadata.extraction_quality === "poor" || indexingQuality?.extraction_quality === "poor"
      ? "poor"
      : metadata.extraction_quality === "partial" || indexingQuality?.extraction_quality === "partial"
        ? "partial"
        : metadata.extraction_quality;
  if (isSupersededOrExpiredMetadata(metadata) || extractionQuality === "poor" || extractionQuality === "partial") {
    return "needs_review";
  }
  if (
    metadata.document_status === "current" &&
    (metadata.clinical_validation_status === "approved" || metadata.clinical_validation_status === "locally_reviewed")
  ) {
    return "reviewed";
  }
  if (
    metadata.document_status === "review_due" ||
    metadata.clinical_validation_status === "unverified"
  ) {
    return "needs_review";
  }
  return "unknown";
}

function resultHref(result: SearchResult) {
  const metadata = result.source_metadata;
  const registryHref = registryCorpusDetailHref({
    kind: metadata?.registry_record_kind ?? undefined,
    slug: metadata?.registry_record_slug ?? undefined,
    subkind: metadata?.registry_record_subkind ?? undefined,
    recordId: metadata?.registry_record_id ?? undefined,
  });
  if (registryHref) return registryHref;
  return `/documents/${encodeURIComponent(result.document_id)}?page=${result.page_number ?? 1}&chunk=${encodeURIComponent(result.id)}`;
}

export function indexedResultToClinicalAskEvidence(result: SearchResult): ClinicalAskEvidence | null {
  const extract = result.content.trim().slice(0, EXTRACT_LIMIT);
  if (!extract) return null;
  const metadata = result.source_metadata;
  const item: ClinicalAskEvidence = {
    id: `indexed:${result.id}`,
    tier: "indexed",
    title: metadata?.source_title?.trim() || result.title.trim() || result.file_name,
    publisher: metadata?.publisher?.trim() || "Indexed organisational document",
    jurisdiction: metadata?.jurisdiction ?? null,
    href: resultHref(result),
    extract,
    reviewState: reviewState(metadata, result.indexing_quality),
    publishedAt: metadata?.publication_date ?? null,
    updatedAt: metadata?.review_date ?? metadata?.indexed_at ?? null,
    retrievedAt: null,
  };
  const warnings = sourceGovernanceWarnings({ results: [result] });
  const danger = hasDangerSourceGovernanceWarning(warnings);
  if (warnings.length > 0) {
    indexedGovernanceByEvidence.set(item, {
      danger,
      notices: warnings.map((warning) => warning.message).filter(Boolean),
    });
  }
  return item;
}

export async function retrieveIndexedEvidence(
  request: ClinicalAskRequest,
  accessScope: RetrievalAccessScope,
  signal: AbortSignal,
): Promise<ClinicalAskEvidence[]> {
  // Indexed documents do not carry a reliable mode/domain field: only
  // registry-backed records have registry_record_kind, while guidelines and
  // other organisational documents intentionally do not. Keep this tier
  // owner-scoped and query-relevant, and do not imply that catalogue domain
  // labels constrain the protected hybrid retrieval ordering.
  const { results } = await searchChunksWithTelemetry({
    query: request.question,
    topK: RESULT_LIMIT,
    accessScope,
    allowGlobalSearch: !accessScope.ownerId,
    signal,
  });
  // Owner rule #BFCTST + PS-UI-01: superseded/withdrawn/expired and poor-extraction indexed
  // sources are excluded before Clinical Ask synthesis.
  return excludeSupersededEvidence(results)
    .filter((result) => {
      const warnings = sourceGovernanceWarnings({ results: [result] });
      return !hasDangerSourceGovernanceWarning(warnings);
    })
    .slice(0, RESULT_LIMIT)
    .map(indexedResultToClinicalAskEvidence)
    .filter((item): item is ClinicalAskEvidence => item !== null);
}
