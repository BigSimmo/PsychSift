import { NextResponse } from "next/server";
import { z, ZodError } from "zod";

import {
  allowRateLimitInMemoryFallbackOnUnavailable,
  consumeSubjectApiRateLimit,
  rateLimitJsonResponse,
} from "@/lib/api-rate-limit";
import { isDemoMode, isLocalNoAuthMode } from "@/lib/env";
import { fixtureResponseHeaders } from "@/lib/fixture-response-cache";
import { jsonError, PublicApiError } from "@/lib/http";
import { logger } from "@/lib/logger";
import { publicCatalogueAccessContext } from "@/lib/public-api-access";
import { rankFormRecords, formRecords } from "@/lib/forms";
import { deriveGovernanceColumns, type RegistryRecordKind } from "@/lib/registry-records";
import { projectServiceRecordForClient } from "@/lib/registry-client-contract";
import {
  catalogueListFallbackBudgetMs,
  catalogueListScope,
  readCatalogueWithSeedFallback,
} from "@/lib/site-content/catalogue-seed-fallback";
import {
  canonicalSiteContentGovernance,
  readCanonicalSiteContentRecords,
} from "@/lib/site-content/site-content-publication";
import { preferBundledFormRecord, siteContentSnapshotReleaseId } from "@/lib/site-content/prefer-bundled-form-record";
import {
  bundledServiceGovernance,
  bundledServicesMissingFrom,
  preferBundledServiceRecord,
} from "@/lib/site-content/bundled-service-catalogue";
import { rankServiceRecords, serviceRecords, type ServiceRecord } from "@/lib/services";
import { createAdminClient } from "@/lib/supabase/admin";
import { AuthenticationError, unauthorizedResponse } from "@/lib/supabase/auth";
import { parseRequestQuery, queryInteger } from "@/lib/validation/query";

export const runtime = "nodejs";

// Full/search views return the entire curated owner set so client-side result
// ranking cannot hide rows past an arbitrary cap. Summary views return counts
// only. This ceiling is a defensive bound above realistic registry sizes;
// `limit` only bounds ranked `matches` for an explicit `q` query.
//
// Large catalogue responses are compressed by Next's server-level `compress`
// layer (gzip for `next start`, the production server), which applies the same
// 1 KiB threshold as below. A route handler cannot encode its own body: since
// Next 16.5, `sendResponse` drops handler-set Content-Encoding and
// Content-Length, so a body gzipped here reached the browser undeclared and
// failed to parse as JSON. Those responses still vary by Accept-Encoding so a
// shared cache never serves one encoding to a client that asked for another.
const REGISTRY_COMPRESSION_THRESHOLD_BYTES = 1_024;

type RegistryListView = "full" | "search" | "summary";

const registryListQuerySchema = z.object({
  kind: z.enum(["service", "form"]),
  q: z
    .string()
    .trim()
    // Matches the Answer/Documents search bound (api/search), so a pasted vignette searches instead of failing.
    .max(2000)
    .optional()
    .transform((value) => (value ? value : undefined)),
  limit: queryInteger({ fallback: 100, min: 1, max: 200 }),
  view: z.enum(["full", "search", "summary"]).default("full"),
});

function rankRecords(kind: RegistryRecordKind, records: ServiceRecord[], query: string, limit: number) {
  return kind === "form"
    ? rankFormRecords(records, query, limit, [], true)
    : rankServiceRecords(records, query, limit, [], true);
}

function registryResponse(payload: Record<string, unknown>, options: { request?: Request; fixture?: boolean } = {}) {
  const jsonBytes = Buffer.byteLength(JSON.stringify(payload));
  const shouldVaryByEncoding = jsonBytes >= REGISTRY_COMPRESSION_THRESHOLD_BYTES;
  const headers = fixtureResponseHeaders(options.request, {
    ...options,
    headers: shouldVaryByEncoding ? { Vary: "Accept-Encoding" } : undefined,
  });
  return NextResponse.json(payload, { headers });
}

function compactRegistryRecord(record: ServiceRecord): ServiceRecord {
  return {
    slug: record.slug,
    title: record.title,
    subtitle: record.subtitle,
    route: record.route,
    statusChips: record.statusChips,
    primaryContact: record.primaryContact,
    tags: record.tags,
    catchments: record.catchments,
  };
}

function verifiedCount(governance: Record<string, { validationStatus: string }>) {
  return Object.values(governance).filter(
    (entry) => entry.validationStatus === "locally_reviewed" || entry.validationStatus === "approved",
  ).length;
}

function registryListPayload(
  kind: RegistryRecordKind,
  records: ServiceRecord[],
  governance: Record<string, { validationStatus: string }>,
  q: string | undefined,
  limit: number,
  view: RegistryListView,
) {
  const total = records.length;
  const reviewed = verifiedCount(governance);
  if (view === "summary") return { total, verifiedCount: reviewed };

  const responseRecords = view === "search" ? records.map(compactRegistryRecord) : records;
  const matches = q ? rankRecords(kind, records, q, limit) : undefined;
  return {
    records: responseRecords,
    matches: matches?.map((match) => ({
      record: view === "search" ? compactRegistryRecord(match.service) : match.service,
      score: match.score,
      reasons: match.reasons,
    })),
    total,
    verifiedCount: reviewed,
    governance: view === "full" ? governance : undefined,
  };
}

function publicRegistryPayload(kind: RegistryRecordKind, q: string | undefined, limit: number, view: RegistryListView) {
  const records = kind === "form" ? formRecords : serviceRecords;
  const governance = Object.fromEntries(
    records.map((record) => {
      const derived = deriveGovernanceColumns(record);
      return [record.slug, { sourceStatus: derived.source_status, validationStatus: derived.validation_status }];
    }),
  );
  return registryListPayload(kind, records, governance, q, limit, view);
}

export async function GET(request: Request) {
  let requestedKind: RegistryRecordKind | null = null;
  let requestedQ: string | undefined;
  let requestedLimit = 100;
  let requestedView: RegistryListView = "full";

  try {
    const { kind, q, limit, view } = parseRequestQuery(request, registryListQuerySchema, "Invalid registry query.");
    requestedKind = kind;
    requestedQ = q;
    requestedLimit = limit;
    requestedView = view;

    if (isDemoMode() || isLocalNoAuthMode()) {
      return registryResponse(
        {
          ...publicRegistryPayload(kind, q, limit, view),
          demoMode: true,
        },
        { request, fixture: true },
      );
    }

    // Anonymous callers still resolve access + rate limit: publicCatalogueAccessContext skips the
    // Supabase auth round-trip for requests with no session cookie/bearer, but every caller
    // (authenticated or not) must pass the registry limiter before we serve the full catalog.
    // Invalid/expired credentials fall back to anonymous so a stale PWA cookie cannot blank the
    // public Services/Forms corpus with "Could not load …".
    const supabase = createAdminClient();
    const access = await publicCatalogueAccessContext(request, supabase);

    const rateLimit = await consumeSubjectApiRateLimit({
      supabase,
      subject: access.rateLimitSubject,
      bucket: "registry",
      allowInMemoryFallbackOnUnavailable: allowRateLimitInMemoryFallbackOnUnavailable(),
    });
    if (rateLimit.limited) {
      return rateLimitJsonResponse("Registry requests are rate limited. Try again shortly.", rateLimit);
    }

    const seedRecords = kind === "form" ? formRecords : serviceRecords;
    const seeds = seedRecords.map((record) => {
      const derived = deriveGovernanceColumns(record);
      return {
        record,
        governance: { sourceStatus: derived.source_status, validationStatus: derived.validation_status },
      };
    });
    // Bounded, and degrades to the in-bundle catalogue rather than hanging. Before this the read
    // had no budget at all: during the 2026-09-09 outage this route simply waited for a canonical
    // read that was never going to finish in time, which is why Forms sat on "Searching…" instead
    // of showing anything. The response says `degraded` so the surface can tell the reader the
    // list may lag what was published.
    // A holder, not a `let`: the assignment happens inside the read callback, which control-flow
    // analysis cannot see, so a plain local would narrow to its initialiser and the comparison
    // below would be flagged as impossible.
    const observed: { source: "canonical_public" | "seed_uninitialized" } = { source: "canonical_public" };
    const canonical = await readCatalogueWithSeedFallback({
      kind,
      // Its own cooldown scope. Sharing one with search meant a search giving up at 1200 ms sent
      // this route straight to seeds for thirty seconds without ever trying the longer read it is
      // budgeted for.
      scope: catalogueListScope,
      seeds,
      budgetMs: catalogueListFallbackBudgetMs,
      read: async (signal) => {
        const result = await readCanonicalSiteContentRecords({
          supabase,
          kind,
          slug: null,
          seeds,
          signal,
          cache: true,
          mapRecord: ({ canonicalRecord, finalRenderPayload }) => ({
            record: finalRenderPayload as unknown as ServiceRecord,
            governance: canonicalSiteContentGovernance(canonicalRecord),
          }),
        });
        observed.source = result.source;
        const activeReleaseId = siteContentSnapshotReleaseId(result.snapshot);
        const refreshed = result.records.map((entry) =>
          kind === "form"
            ? preferBundledFormRecord(kind, entry, { activeReleaseId })
            : preferBundledServiceRecord(entry, { activeReleaseId }),
        );
        if (kind === "form") return refreshed;
        // Services only. The served release is still the 2026-08-24 freeze, which predates the 17
        // records added by #2814, so the list is topped up with them under their own conservative
        // governance -- never the release's sign-off. Empty once a real release is active.
        return [
          ...refreshed,
          ...bundledServicesMissingFrom(
            refreshed.map((entry) => entry.record),
            { activeReleaseId },
          ).map((record) => ({ record, governance: bundledServiceGovernance(record) })),
        ];
      },
    });
    const records = canonical.records.map((entry) => projectServiceRecordForClient(entry.record) as ServiceRecord);
    // List clients historically accepted only sourceStatus + validationStatus. Canonical
    // governance also carries lastReviewedAt/reviewDueAt (often null). Emit only the two
    // status fields so a stale installed PWA that still rejects the review-date keys can
    // parse a healthy live response; the newer client parser accepts both shapes.
    const governanceBySlug = Object.fromEntries(
      canonical.records.map((entry, index) => [
        records[index]?.slug ?? entry.record.slug,
        {
          sourceStatus: entry.governance.sourceStatus,
          validationStatus: entry.governance.validationStatus,
        },
      ]),
    );
    return registryResponse(
      {
        ...registryListPayload(kind, records, governanceBySlug, q, limit, view),
        publicAccess: true,
        // Say it out loud. The records below are real, but they came from the in-bundle
        // catalogue because the canonical read could not finish inside its budget, so the list
        // may not carry the most recent publication. Emitted only when true, so a healthy
        // response is byte-for-byte what it was. `/api/medications` and `/api/differentials`
        // already do this; this route computed the flag and threw it away, which left the
        // reader unable to tell a current list from a stale one.
        ...(canonical.degraded ? { degraded: true } : {}),
      },
      {
        request,
        // Deliberately NOT widened to cover `canonical.degraded`. `fixture` makes the response
        // publicly cacheable for longer, which is right for the uninitialised corpus and exactly
        // wrong for a degraded read: it would pin the stale seed list in front of a database that
        // may recover in thirty seconds.
        fixture: observed.source === "seed_uninitialized",
      },
    );
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return unauthorizedResponse();
    }
    if (error instanceof PublicApiError || error instanceof ZodError) {
      return jsonError(error);
    }
    if (requestedKind) {
      logger.error("Registry catalogue setup failed; serving bundled records", {
        catalogue_kind: requestedKind,
        failure: error instanceof Error ? error.name : typeof error,
      });
      const seedRecords = requestedKind === "form" ? formRecords : serviceRecords;
      const governance = Object.fromEntries(
        seedRecords.map((record) => {
          const derived = deriveGovernanceColumns(record);
          return [record.slug, { sourceStatus: derived.source_status, validationStatus: derived.validation_status }];
        }),
      );
      return registryResponse(
        {
          ...registryListPayload(requestedKind, seedRecords, governance, requestedQ, requestedLimit, requestedView),
          publicAccess: true,
          degraded: true,
        },
        {
          request,
          fixture: false,
        },
      );
    }
    return jsonError(error);
  }
}
