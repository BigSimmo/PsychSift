/**
 * Honest evidence bases for a document's clinical validation.
 *
 * `clinical_validation_status` answers one question: did someone review this document here?
 * The 2026-06-30 source-metadata backfill answered a different one — "does the document's own
 * document-control text show that the issuing WA health service endorsed or approved it?" — and
 * stored the answer as `locally_reviewed` (#JYH1FH). That fact is real, and the WA-first
 * authority tier was built on it, but it is not a review done here.
 *
 * `wa_document_control_endorsement` records that fact without claiming a review. It follows
 * the BMJ attestation precedent in `source-review.ts`: the status stays `unverified` and
 * `clinical_validation_evidence.basis` names the non-review fact.
 *
 * What the basis does, and does not, unlock:
 * - Authority tier and claim-evidence eligibility: kept, exactly as for `locally_reviewed`
 *   (`source-authority-registry.ts` `isLocallyValidated`, `source-governance.ts`
 *   `isClaimEvidenceGovernanceEligible`). This keeps retrieval ordering unchanged when
 *   documents move from the old stamp to this shape.
 * - Reviewed authority for the answer trust cap and the "Strong support" wording: NOT unlocked
 *   (`answer-client-payload.ts`, `WA_ENDORSEMENT_COUNTS_AS_REVIEWED_AUTHORITY`).
 * - Labels say "endorsed by the issuing WA service, not reviewed here", never "reviewed".
 *
 * This module has no imports so the browser-rendered `source-metadata.ts` and the server-only
 * authority registry can both depend on it without a cycle.
 */
export const WA_DOCUMENT_CONTROL_ENDORSEMENT_BASIS = "wa_document_control_endorsement" as const;

export const WA_DOCUMENT_CONTROL_ENDORSEMENT_LABEL = "Endorsed by issuing WA service, not reviewed here";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function normalizeWaAuthorityText(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const WA_JURISDICTIONS: ReadonlySet<string> = new Set([
  "australia/wa",
  "australia/western australia",
  "western australia",
  "wa",
]);

type WaAuthorityEntry = {
  codes: readonly string[];
  aliases: ReadonlySet<string>;
};

const WA_ENDORSEMENT_AUTHORITIES: readonly WaAuthorityEntry[] = [
  {
    codes: ["WAHEALTH", "DOHWA"],
    aliases: new Set([
      "wa health",
      "wa department of health",
      "western australian department of health",
      "department of health western australia",
      "government of western australia department of health",
    ]),
  },
  {
    codes: ["AKG"],
    aliases: new Set(["armadale kalamunda group"]),
  },
  {
    codes: ["CAHS"],
    aliases: new Set([
      "child and adolescent health service",
      "perth children s hospital",
      "princess margaret hospital",
    ]),
  },
  {
    codes: ["CAMHS"],
    aliases: new Set(["child and adolescent mental health service", "child and adolescent mental health services"]),
  },
  {
    codes: ["EMHS"],
    aliases: new Set(["east metropolitan health service"]),
  },
  {
    codes: ["FSH", "FSFH", "FSFHG"],
    aliases: new Set([
      "fiona stanley fremantle hospitals group",
      "fiona stanley hospital",
      "fiona stanley fremantle hospitals",
    ]),
  },
  {
    codes: ["HEALTHYWA"],
    aliases: new Set(["healthywa", "healthy wa", "healthywa western australian government health information"]),
  },
  {
    codes: ["KEMH", "KEMHS"],
    aliases: new Set(["king edward memorial hospital"]),
  },
  {
    codes: ["MHCWA", "MHC WA"],
    aliases: new Set([
      "mental health commission wa",
      "mental health commission western australia",
      "western australian mental health commission",
      "government of western australia mental health commission",
    ]),
  },
  {
    codes: ["NMHS"],
    aliases: new Set(["north metropolitan health service"]),
  },
  {
    codes: ["PHC"],
    aliases: new Set(["peel health campus"]),
  },
  {
    codes: ["RKPG"],
    aliases: new Set(["rockingham peel group"]),
  },
  {
    codes: ["RPBG"],
    aliases: new Set(["royal perth bentley group"]),
  },
  {
    codes: ["SMHS"],
    aliases: new Set(["south metropolitan health service"]),
  },
  {
    codes: ["WACHS"],
    aliases: new Set(["wa country health service", "western australia country health service"]),
  },
];

const GENERIC_WA_PUBLISHERS = WA_ENDORSEMENT_AUTHORITIES[0]!.aliases;
const WA_AUTHORITY_BY_CODE = new Map<string, WaAuthorityEntry>(
  WA_ENDORSEMENT_AUTHORITIES.flatMap((entry) => entry.codes.map((code) => [code, entry] as const)),
);
const WA_AUTHORITY_BY_PUBLISHER = new Map<string, WaAuthorityEntry>(
  WA_ENDORSEMENT_AUTHORITIES.flatMap((entry) => [...entry.aliases].map((alias) => [alias, entry] as const)),
);

function hasWaJurisdictionOrAuthority(value: Record<string, unknown>): boolean {
  const jurisdictionRaw = typeof value.jurisdiction === "string" ? value.jurisdiction.trim() : "";
  const publisherRaw = typeof value.publisher === "string" ? value.publisher.trim() : "";
  const publisherCode = typeof value.publisher_code === "string" ? value.publisher_code.trim().toUpperCase() : "";

  const normalizedJurisdiction = normalizeWaAuthorityText(jurisdictionRaw);
  const normalizedPublisher = normalizeWaAuthorityText(publisherRaw);

  if (normalizedJurisdiction && !WA_JURISDICTIONS.has(normalizedJurisdiction)) return false;

  if (publisherCode) {
    const codeAuthority = WA_AUTHORITY_BY_CODE.get(publisherCode);
    if (!codeAuthority) return false;
    if (
      normalizedPublisher &&
      !codeAuthority.aliases.has(normalizedPublisher) &&
      !GENERIC_WA_PUBLISHERS.has(normalizedPublisher)
    ) {
      return false;
    }
    return true;
  }

  if (!normalizedPublisher || !normalizedJurisdiction) return false;
  return WA_AUTHORITY_BY_PUBLISHER.has(normalizedPublisher);
}

/**
 * True only for an explicitly `unverified` WA document whose validation evidence names the WA
 * document-control endorsement basis. Accepts raw `documents.metadata` or normalized source
 * metadata (normalization keeps this basis, see `normalizeClinicalSourceMetadata`). Any other
 * status — including a missing one — or any non-WA/unclassified metadata returns false, so a
 * genuine review or approval is never relabelled and a non-WA row never gains the WA tier.
 */
export function hasWaDocumentControlEndorsement(metadata: unknown): boolean {
  const value = record(metadata);
  if (value.clinical_validation_status !== "unverified") return false;
  if (record(value.clinical_validation_evidence).basis !== WA_DOCUMENT_CONTROL_ENDORSEMENT_BASIS) return false;
  return hasWaJurisdictionOrAuthority(value);
}

/**
 * True when metadata carries a marker that the auditable review RPCs (`record_source_review`,
 * `record_source_review_v2`) write alongside a genuine review or approval: a reviewer-verified
 * provenance basis, a reviewed/approved governance disposition, or the reviewer's id in
 * `governance_updated_by`. The immutable `source_review_events` row is the authoritative record;
 * this is its metadata echo, readable offline.
 */
export function hasRecordedReviewerMarker(metadata: unknown): boolean {
  const value = record(metadata);
  const updatedBy = value.governance_updated_by;
  return (
    value.provenance_basis === "reviewer_verified" ||
    value.governance_disposition === "locally_reviewed" ||
    value.governance_disposition === "approved" ||
    (typeof updatedBy === "string" && updatedBy.trim().length > 0)
  );
}
