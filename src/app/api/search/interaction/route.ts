import { NextResponse } from "next/server";
import { z } from "zod";
import {
  allowRateLimitInMemoryFallbackOnUnavailable,
  consumeSubjectApiRateLimit,
  rateLimitJsonResponse,
} from "@/lib/api-rate-limit";
import { normalizedClinicalSearchTokens } from "@/lib/clinical-search";
import { crossModeDifferentialCatalog } from "@/lib/cross-mode-differentials";
import { isDemoMode } from "@/lib/env";
import { getFormRecord } from "@/lib/forms";
import { jsonError, PublicApiError } from "@/lib/http";
import { getMedicationRecord } from "@/lib/medication-snapshot";
import {
  hasTelemetryPatientDetail,
  hashQueryText,
  isSafeTelemetryLabel,
  normalizedQueryTextForStorage,
  queryDerivedTokensForStorage,
  queryPrivacyMetadata,
  queryTextForStorage,
  safeTelemetryText,
} from "@/lib/query-privacy";
import { getServiceRecord } from "@/lib/services";
import { createAdminClient } from "@/lib/supabase/admin";
import * as serverAuth from "@/lib/supabase/auth";
import { parseJsonBody } from "@/lib/validation/body";

export const runtime = "nodejs";

const crossModeSlugPattern = /^[a-z0-9][a-z0-9_-]{0,159}$/i;

const crossModeTargetSchema = z.object({
  mode: z.enum(["prescribing", "services", "forms", "differentials"]),
  slug: z.string().trim().min(1).max(160).regex(crossModeSlugPattern, "Invalid crossMode slug."),
  title: z.string().trim().max(240).optional(),
});

function resolveCanonicalCrossModeTarget(target: z.infer<typeof crossModeTargetSchema>): {
  slug: string;
  title: string;
} | null {
  const normalizedSlug = target.slug.toLowerCase();
  if (target.mode === "prescribing") {
    const med = getMedicationRecord(target.slug);
    return med ? { slug: med.slug, title: med.name } : null;
  }
  if (target.mode === "services") {
    const service = getServiceRecord(target.slug);
    return service ? { slug: service.slug, title: service.title } : null;
  }
  if (target.mode === "forms") {
    const form = getFormRecord(target.slug);
    return form ? { slug: form.slug, title: form.title } : null;
  }
  if (target.mode === "differentials") {
    const catalog = crossModeDifferentialCatalog();
    const diagnosis = catalog.diagnoses.find((entry) => entry.slug.toLowerCase() === normalizedSlug);
    if (diagnosis) return { slug: diagnosis.slug, title: diagnosis.title };
    const presentation = catalog.presentations.find((entry) => entry.id.toLowerCase() === normalizedSlug);
    if (presentation) return { slug: presentation.id, title: presentation.title };
  }
  return null;
}

const ragQueryClassSchema = z.enum([
  "document_lookup",
  "table_threshold",
  "medication_dose_risk",
  "comparison",
  "broad_summary",
  "unsupported_or_general",
]);

const documentStatusSchema = z.enum(["current", "review_due", "outdated", "unknown"]);

const interactionSchema = z
  .object({
    query: z.string().trim().min(1).max(2000),
    documentId: z.string().uuid().optional(),
    chunkId: z.string().uuid().optional(),
    fileName: z.string().trim().max(240).optional(),
    title: z.string().trim().max(240).optional(),
    queryClass: ragQueryClassSchema.optional(),
    crossMode: crossModeTargetSchema.optional(),
    citationTelemetry: z
      .object({
        provenance: z
          .enum([
            "model_selected",
            "section_selected",
            "exact_quote",
            "deterministic_support",
            "review_only",
            "retrieval_only",
          ])
          .optional(),
        source_strength: z.enum(["strong", "moderate", "limited"]).optional(),
        similarity: z.number().min(0).max(1).optional(),
        document_status: documentStatusSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .refine((body) => Boolean(body.documentId || body.crossMode), {
    message: "Either documentId or a crossMode target is required.",
  });

async function ownedDocumentSummary(args: {
  supabase: ReturnType<typeof createAdminClient>;
  ownerId: string;
  documentId: string;
}): Promise<{
  id: string;
  hasServerFileName: boolean;
  fileName: string | null;
  hasServerTitle: boolean;
  title: string | null;
} | null> {
  const { data, error } = await args.supabase
    .from("documents")
    .select("id,file_name,title")
    .eq("id", args.documentId)
    .eq("owner_id", args.ownerId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.id) return null;
  const row = data as Record<string, unknown>;
  const hasServerFileName = Object.prototype.hasOwnProperty.call(row, "file_name");
  const hasServerTitle = Object.prototype.hasOwnProperty.call(row, "title");
  return {
    id: String(row.id),
    hasServerFileName,
    fileName: typeof row.file_name === "string" ? row.file_name : null,
    hasServerTitle,
    title: typeof row.title === "string" ? row.title : null,
  };
}

async function ownedChunkExists(args: {
  supabase: ReturnType<typeof createAdminClient>;
  documentId: string;
  chunkId: string | undefined;
}) {
  if (!args.chunkId) return false;
  const { data, error } = await args.supabase
    .from("document_chunks")
    .select("id")
    .eq("id", args.chunkId)
    .eq("document_id", args.documentId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data?.id);
}

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request, interactionSchema, "Invalid interaction request.");
    if (isDemoMode()) {
      return NextResponse.json({ ok: true });
    }

    const supabase = createAdminClient();
    // Carry the authenticated owner through so the miss row is attributable and
    // owner-cleanable instead of being orphaned with owner_id: null (RET-H4).
    const user = await serverAuth.requireAuthenticatedUser(request, supabase);
    {
      const rateLimit = await consumeSubjectApiRateLimit({
        supabase,
        subject: { kind: "owner", ownerId: user.id },
        bucket: "search",
        allowInMemoryFallbackOnUnavailable: allowRateLimitInMemoryFallbackOnUnavailable(),
      });
      if (rateLimit.limited) {
        return rateLimitJsonResponse("Search interaction requests are rate limited. Try again shortly.", rateLimit);
      }
    }
    const queryHasPatientDetail = hasTelemetryPatientDetail(body.query);
    const redactedQuery = `redacted-query:${hashQueryText(body.query)}`;
    const storedQuery = queryHasPatientDetail ? redactedQuery : queryTextForStorage(body.query);
    const storedNormalizedQuery = queryHasPatientDetail ? redactedQuery : normalizedQueryTextForStorage(body.query);
    const storedAliases = queryHasPatientDetail
      ? []
      : queryDerivedTokensForStorage(normalizedClinicalSearchTokens(body.query).slice(0, 10), body.query);
    if (body.crossMode && !crossModeSlugPattern.test(body.crossMode.slug)) {
      throw new PublicApiError("Invalid crossMode target.", 400, { code: "invalid_cross_mode_target" });
    }

    // Cross-mode link clicks reference registry/medication slugs, not owned
    // documents; store the same privacy-hardened miss row with the target in
    // metadata so retrieval-quality reviews can see which modes get used.
    if (!body.documentId) {
      const target = body.crossMode!;
      const canonical = resolveCanonicalCrossModeTarget(target);
      const safeTargetSlug = canonical
        ? canonical.slug
        : isSafeTelemetryLabel(target.slug)
          ? target.slug
          : "[redacted-slug]";
      const safeTargetTitle = canonical
        ? !target.title || target.title.toLowerCase() === canonical.title.toLowerCase()
          ? canonical.title
          : isSafeTelemetryLabel(target.title)
            ? safeTelemetryText(target.title)
            : null
        : isSafeTelemetryLabel(target.title)
          ? safeTelemetryText(target.title)
          : null;
      const { error: insertError } = await supabase.from("rag_query_misses").insert({
        owner_id: user.id,
        query: storedQuery,
        normalized_query: storedNormalizedQuery,
        query_class: body.queryClass ?? null,
        clicked_document_id: null,
        clicked_chunk_id: null,
        top_files: [],
        top_chunk_ids: [],
        miss_reason: "clicked_result",
        candidate_aliases: storedAliases,
        candidate_labels: [
          {
            label: safeTargetTitle ?? safeTargetSlug,
            label_type: "cross_mode_target",
            document_id: null,
            confidence: 1,
          },
        ],
        metadata: {
          interaction: "cross_mode_link_open",
          cross_mode_target: target.mode,
          cross_mode_slug: safeTargetSlug,
          ...queryPrivacyMetadata(body.query, { patientDetailDetected: queryHasPatientDetail }),
        },
      });
      if (insertError) throw new Error(insertError.message);
      return NextResponse.json({ ok: true });
    }

    const ownedDocument = await ownedDocumentSummary({ supabase, ownerId: user.id, documentId: body.documentId });
    const hasOwnedChunk = ownedDocument
      ? await ownedChunkExists({ supabase, documentId: body.documentId, chunkId: body.chunkId })
      : false;
    const clickedDocumentId = ownedDocument ? body.documentId : null;
    const clickedChunkId = hasOwnedChunk ? body.chunkId! : null;
    const candidateFileName = ownedDocument
      ? ownedDocument.hasServerFileName
        ? (ownedDocument.fileName ?? undefined)
        : body.fileName
      : undefined;
    const candidateTitle = ownedDocument
      ? ownedDocument.hasServerTitle
        ? (ownedDocument.title ?? undefined)
        : body.title
      : undefined;
    const safeFileName =
      clickedDocumentId && isSafeTelemetryLabel(candidateFileName) ? safeTelemetryText(candidateFileName) : null;
    const safeTitle =
      clickedDocumentId && isSafeTelemetryLabel(candidateTitle) ? safeTelemetryText(candidateTitle) : null;

    const { error: insertError } = await supabase.from("rag_query_misses").insert({
      owner_id: user.id,
      query: storedQuery,
      normalized_query: storedNormalizedQuery,
      query_class: body.queryClass ?? null,
      clicked_document_id: clickedDocumentId,
      clicked_chunk_id: clickedChunkId,
      top_files: safeFileName ? [safeFileName] : [],
      top_chunk_ids: clickedChunkId ? [clickedChunkId] : [],
      miss_reason: "clicked_result",
      candidate_aliases: storedAliases,
      candidate_labels: safeTitle
        ? [
            {
              label: safeTitle,
              label_type: "document_type",
              document_id: clickedDocumentId,
              confidence: 0.6,
            },
          ]
        : [],
      metadata: {
        interaction: "source_open",
        ...queryPrivacyMetadata(body.query, { patientDetailDetected: queryHasPatientDetail }),
        ...(body.citationTelemetry && { citation_telemetry: body.citationTelemetry }),
      },
    });
    if (insertError) throw new Error(insertError.message);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof serverAuth.AuthenticationError) {
      return serverAuth.unauthorizedResponse(error);
    }
    return jsonError(error);
  }
}
