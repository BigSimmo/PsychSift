import { requireHealthProfessionalDeclaration, requireSignedInClinicalAccess } from "@/lib/clinical-access";
import { NextResponse } from "next/server";

import {
  allowRateLimitInMemoryFallbackOnUnavailable,
  consumeSubjectApiRateLimit,
  rateLimitJsonResponse,
} from "@/lib/api-rate-limit";
import { deriveGovernanceFromSnapshot, normalizeDifferentialSlug } from "@/lib/differential-records";
import type { DifferentialPresentationWorkflow, DifferentialRecord } from "@/lib/differential-snapshot";
import { loadDifferentialSnapshot } from "@/lib/differential-seed";
import {
  getDifferentialRecord,
  getPresentationWorkflow,
  presentationLookupSlugs,
  resolvePresentationSlug,
  scopeDifferentialRecord,
  scopePresentationWorkflow,
} from "@/lib/differentials";
import { isDemoMode, isLocalNoAuthMode } from "@/lib/env";
import { fixtureResponseHeaders } from "@/lib/fixture-response-cache";
import { jsonError, publicErrorResponse } from "@/lib/http";
import { publicCatalogueAccessContext } from "@/lib/public-api-access";
import {
  canonicalSiteContentGovernance,
  readCanonicalSiteContentRecords,
} from "@/lib/site-content/site-content-publication";
import { createAdminClient } from "@/lib/supabase/admin";
import { AuthenticationError, unauthorizedResponse } from "@/lib/supabase/auth";

export const runtime = "nodejs";

function differentialResponse(
  payload: Record<string, unknown>,
  init: { status?: number; request?: Request; fixture?: boolean } = {},
) {
  return NextResponse.json(payload, {
    status: init.status ?? 200,
    headers: fixtureResponseHeaders(init.request, init),
  });
}

function notFoundResponse(slug: string) {
  return publicErrorResponse(`No differential presentation found for "${slug}".`, 404, {
    code: "differential_presentation_not_found",
  });
}

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const normalizedSlug = normalizeDifferentialSlug(slug ?? "");
    if (!normalizedSlug || !/^[a-z0-9_-]+$/.test(normalizedSlug) || normalizedSlug.length > 120) {
      return notFoundResponse(normalizedSlug || "unknown");
    }

    if (isDemoMode() || isLocalNoAuthMode()) {
      const snapshot = loadDifferentialSnapshot();
      const workflow = getPresentationWorkflow(resolvePresentationSlug(normalizedSlug));
      if (!workflow) return notFoundResponse(normalizedSlug);
      const governance = deriveGovernanceFromSnapshot(snapshot);
      const candidates = workflow.candidates.flatMap((candidate) => {
        const record = getDifferentialRecord(candidate.slug);
        if (!record) return [];
        return [{ ...candidate, record }];
      });
      return differentialResponse(
        {
          workflow,
          candidates,
          governance: { sourceStatus: governance.source_status, validationStatus: governance.validation_status },
          demoMode: true,
        },
        { request, fixture: true },
      );
    }

    // Anonymous callers still resolve access + rate limit before we serve the seed detail:
    // publicCatalogueAccessContext skips the Supabase auth round-trip when there's no session cookie/bearer,
    // but every caller must pass the registry limiter (M4/C1 — no anonymous bypass).
    const supabase = createAdminClient();
    const access = await publicCatalogueAccessContext(request, supabase);
    // #3728: signed-in health professionals only from 1 Nov 2026 (the #3696 rule).
    requireSignedInClinicalAccess(access);

    const rateLimit = await consumeSubjectApiRateLimit({
      supabase,
      subject: access.rateLimitSubject,
      bucket: "registry",
      allowInMemoryFallbackOnUnavailable: allowRateLimitInMemoryFallbackOnUnavailable(),
    });
    if (rateLimit.limited) {
      return rateLimitJsonResponse("Differential requests are rate limited. Try again shortly.", rateLimit);
    }
    await requireHealthProfessionalDeclaration(access, supabase);

    const snapshot = loadDifferentialSnapshot();
    const seedGovernance = deriveGovernanceFromSnapshot(snapshot);
    const canonicalSlug = resolvePresentationSlug(normalizedSlug);
    const seedWorkflow = getPresentationWorkflow(canonicalSlug);
    const lookupSlugs = presentationLookupSlugs(normalizedSlug);
    const readPresentation = (lookupSlug: string) =>
      readCanonicalSiteContentRecords({
        supabase,
        kind: "presentation",
        slug: lookupSlug,
        seeds: seedWorkflow
          ? [
              {
                workflow: seedWorkflow,
                governance: {
                  sourceStatus: seedGovernance.source_status,
                  validationStatus: seedGovernance.validation_status,
                  lastReviewedAt: null,
                  reviewDueAt: null,
                },
              },
            ]
          : [],
        signal: request.signal,
        mapRecord: ({ canonicalRecord, finalRenderPayload }) => ({
          workflow: scopePresentationWorkflow(finalRenderPayload as unknown as DifferentialPresentationWorkflow),
          governance: canonicalSiteContentGovernance(canonicalRecord),
        }),
      });
    let presentation = await readPresentation(lookupSlugs[0]);
    for (const fallbackSlug of lookupSlugs.slice(1)) {
      if (presentation.records.length > 0) break;
      presentation = await readPresentation(fallbackSlug);
    }
    const payload = presentation.records[0];
    if (!payload) return notFoundResponse(normalizedSlug);
    const diagnosisPopulation = await readCanonicalSiteContentRecords({
      supabase,
      kind: "differential",
      slug: null,
      seeds: snapshot.diagnoses.map((record) => ({ record })),
      signal: request.signal,
      // A LIST read: the whole differential catalogue, filtered in memory to this workflow's
      // candidates. It is the same shared, public read the list route caches, and the cache's
      // single flight and deadline bound it; uncached, every presentation open paid a full
      // catalogue query with nothing to stop it. The per-slug presentation read above stays
      // uncached on purpose, so an operator publishing it sees the change at once.
      cache: true,
      mapRecord: ({ finalRenderPayload }) => ({
        record: scopeDifferentialRecord(finalRenderPayload as unknown as DifferentialRecord),
      }),
    });
    const diagnosisBySlug = new Map(diagnosisPopulation.records.map(({ record }) => [record.slug, record]));
    const { workflow } = payload;
    const candidates = workflow.candidates.flatMap((candidate) => {
      const record = diagnosisBySlug.get(candidate.slug);
      if (!record) return [];
      return [{ ...candidate, record }];
    });

    return differentialResponse(
      { workflow, candidates, governance: payload.governance, publicAccess: true },
      {
        request,
        fixture: presentation.source === "seed_uninitialized" && diagnosisPopulation.source === "seed_uninitialized",
      },
    );
  } catch (error) {
    // A cancelled request is not a fault: answer 499, exactly as the differentials list route does.
    if ((error instanceof DOMException && error.name === "AbortError") || request.signal?.aborted) {
      return new Response(null, { status: 499 });
    }
    if (error instanceof AuthenticationError) {
      return unauthorizedResponse();
    }
    return jsonError(error);
  }
}
