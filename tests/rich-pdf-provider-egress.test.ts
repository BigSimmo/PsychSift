import { describe, expect, it, vi } from "vitest";
import { bytesDigest } from "../src/lib/ingestion-generation-evidence";
import {
  evaluateDocumentIngressSafety,
  INTERNAL_BUILD_LEGAL_REVIEW_DEFERRAL,
  type ContentSha256,
  type ProviderEgressBinding,
} from "../src/lib/document-ingress-safety";
import { IngestionAttempt } from "../supabase/functions/_shared/ingestion-attempt";
import {
  RICH_ADMIN_UNSCANNED_POLICY,
  type RichAdminUnscannedEvidence,
} from "../supabase/functions/_shared/rich-admin-unscanned-exception";
import { createRichPdfInspectionLoader, type RichPdfInspectionCurrent } from "../worker/rich-pdf-provider-egress";
import { RICH_PDF_INSPECTION_VERSION } from "../worker/rich-pdf-inspection";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function fixture(family: "chunks" | "memory_cards" | "images" = "chunks", key = uuid(8)) {
  const bytes = Buffer.from("%PDF-1.7\nSynthetic source\n%%EOF"),
    hash = bytesDigest(bytes) as ContentSha256,
    text = "Synthetic source threshold < 3.5.";
  const binding: ProviderEgressBinding = {
    admissionEventId: uuid(1),
    documentId: uuid(2),
    generationId: uuid(3),
    jobId: uuid(4),
    leaseId: uuid(5),
    attemptId: `${uuid(4)}:1:${uuid(5)}`,
    contentSha256: hash,
    authorityDigest: hash,
  };
  const attempt = new IngestionAttempt({
    job_kind: "node",
    job_id: binding.jobId,
    document_id: binding.documentId,
    worker_id: "synthetic",
    lease_token: binding.leaseId,
    expected_generation_id: null,
    authority_digest: hash,
  });
  const features = { nativeText: true, rasterImages: 0, vectorDrawings: 0, nativeTables: 0 };
  const source: RichPdfInspectionCurrent = {
    binding,
    sourceBytes: bytes,
    sourceMetadata: { public_corpus: true },
    capturedImages: [],
    facts: {
      version: "administrator-reindex-authority-facts-v1",
      scope: "existing_shared_library_stewardship",
      documentId: binding.documentId,
      documentOwnerId: null,
      stewardId: uuid(6),
      jobId: binding.jobId,
      generationId: binding.generationId,
      authorityDigest: hash,
      sourceSha256: hash,
      sourceByteLength: bytes.length,
      mimeType: "application/pdf",
      fileNameSha256: hash,
      storagePathSha256: hash,
      admissionEventId: binding.admissionEventId,
      admissionDigest: hash,
      admissionPolicyVersion: "trusted-document-admission-v1",
      currentRightsEvidence: "unavailable",
      historicalUploadOrigin: "not_established",
      declaredAuthority: {
        version: 1,
        sourceRole: "service_policy",
        authorityBasis: "administrator_template",
        licencePolicy: "review_required",
        rightsEvidenceRef: "synthetic internal deferral",
        publisher: "WA Health",
        jurisdiction: "Australia/WA",
        publicationDate: null,
        effectiveDate: null,
        reviewDate: null,
        expiryDate: null,
        currentness: "unknown",
        supersedesDocumentId: null,
        purpose: "clinical_retrieval",
        supportedFeatures: ["text"],
        providerProcessing: "permitted",
      },
    },
    review: {
      version: RICH_PDF_INSPECTION_VERSION,
      binding,
      sourceSha256: hash,
      sourceByteLength: bytes.length,
      pageCount: 1,
      pageInventory: "complete",
      pages: [
        {
          pageNumber: 1,
          text,
          textSha256: bytesDigest(Buffer.from(text)),
          nativeTextSha256: hash,
          ocrUsed: false,
          sourceProvenanceSha256: hash,
          originalFeatures: features,
          imageOrdinals: [],
          tableOrdinals: [],
        },
      ],
      images: [],
      tables: [],
      sourceInventory: [
        { pageNumber: 1, nativeTextSha256: hash, ...features, rasterBboxes: [], vectorBboxes: [], tableBboxes: [] },
      ],
      featureCoverage: {
        nativeText: "complete",
        nativeTables: "not_present",
        raster: "not_present",
        ocr: "not_present",
        figures: "not_present",
      },
      activeContent: "absent",
      encryption: "not_encrypted",
      hiddenText: "consistent",
      inspectedAt: new Date(Date.now() - 1000).toISOString(),
      expiresAt: new Date(Date.now() + 60000).toISOString(),
      verificationScope: "structural_and_extracted_bytes_not_clinical_semantic_approval",
    },
    policyObservations: {
      policyVersion: "synthetic-current-policy-v1",
      rights: "review_deferred",
      indexLicence: "review_deferred",
      legalReviewDeferral: INTERNAL_BUILD_LEGAL_REVIEW_DEFERRAL,
      purposeClearance: "permitted",
    },
  };
  const evidence: RichAdminUnscannedEvidence = {
    version: RICH_ADMIN_UNSCANNED_POLICY,
    grant: {
      exceptionId: uuid(7),
      approvalReferenceSha256: hash,
      status: "active",
      issuedAt: new Date(Date.now() - 1000).toISOString(),
      expiresAt: new Date(Date.now() + 60000).toISOString(),
      allowedPurposes: ["embedding"],
    },
    provenance: {
      documentOwnerId: null,
      stewardId: uuid(6),
      administratorId: uuid(6),
      administratorActive: true,
      scope: "existing_shared_library_stewardship",
      existingSharedPublic: true,
      admissionDigest: hash,
      binding,
    },
  };
  const payload = JSON.stringify({ model: "text-embedding-3-small", dimensions: 1536, input: [text] });
  const request = {
    purpose: "embedding" as const,
    payload,
    payloadSha256: bytesDigest(Buffer.from(payload)) as ContentSha256,
  };
  const loadCurrent = vi.fn(async () => source),
    loadScannerConfiguration = vi.fn(async () => ({
      backend: "administrator_rich_unscanned_exception" as const,
      evidence,
    }));
  const loader = createRichPdfInspectionLoader({
    attempt,
    binding,
    nativePdfBatch: {
      planDigest: hash,
      inputs: [{ providerInputText: text, sourceUnitIds: [{ family, key }] }],
    },
    loadCurrent,
    loadScannerConfiguration,
  });
  return { source, evidence, binding, request, loader, loadCurrent, loadScannerConfiguration, attempt };
}
describe("rich source egress with accountable stewardship", () => {
  it("admits bound memory-card embeddings with the same source checks", async () => {
    const f = fixture("memory_cards");
    const result = await f.loader(f.request, f.binding);
    expect(evaluateDocumentIngressSafety(result.observations).verdict).toBe("pass");
    f.request.payload = f.request.payload.replace("Synthetic source", "Unbound narrative");
    f.request.payloadSha256 = bytesDigest(Buffer.from(f.request.payload)) as ContentSha256;
    await expect(f.loader(f.request, f.binding)).rejects.toThrow("embedding_source_plan");
  });
  it.each([
    ["images", uuid(8)],
    ["memory_cards", "invalid-key"],
  ] as const)("refuses unsupported embedding family or malformed source key (%s)", async (family, key) => {
    const f = fixture(family, key);
    await expect(f.loader(f.request, f.binding)).rejects.toThrow("embedding_source_plan");
    expect(f.loadScannerConfiguration).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    "scans summary source fields while excluding server anchor IDs (identifier=%s)",
    async (identifier) => {
      const f = fixture();
      f.evidence.grant.allowedPurposes = ["embedding", "summary"];
      const text = identifier ? "Contact synthetic@example.test" : f.source.review.pages[0].text;
      const payload = JSON.stringify({
        input: `chunk_id: 78000000-0000-4000-8000-000000000003\n${text}`,
        model: "synthetic",
      });
      const loader = createRichPdfInspectionLoader({
        attempt: f.attempt,
        binding: f.binding,
        loadCurrent: f.loadCurrent,
        loadScannerConfiguration: f.loadScannerConfiguration,
        expectedPayloadForPurpose: async () => ({ payload, identifierTexts: [text] }),
      });
      const request = {
        purpose: "summary" as const,
        payload,
        payloadSha256: bytesDigest(Buffer.from(payload)) as ContentSha256,
      };
      if (identifier) await expect(loader(request, f.binding)).rejects.toThrow("identifier_shape_detected");
      else expect(evaluateDocumentIngressSafety((await loader(request, f.binding)).observations).verdict).toBe("pass");
      await expect(
        loader(
          {
            ...request,
            payload: payload + " ",
            payloadSha256: bytesDigest(Buffer.from(payload + " ")) as ContentSha256,
          },
          f.binding,
        ),
      ).rejects.toThrow("purpose_source_body_unavailable");
    },
  );
  it("authorizes the exact embedding while retaining null document ownership", async () => {
    const f = fixture(),
      result = await f.loader(f.request, f.binding);
    expect(evaluateDocumentIngressSafety(result.sourceObservations).verdict).toBe("pass");
    expect(evaluateDocumentIngressSafety(result.observations).verdict).toBe("pass");
    expect(result.sourceObservations.processingScope).toBe("existing_shared_library_reindex");
    expect(f.evidence.provenance.documentOwnerId).toBeNull();
    expect(f.loadCurrent).toHaveBeenCalledTimes(2);
  });
  it("refuses a source that expired on today's Perth date, before 8 am", async () => {
    // 1 am on 23 December in Perth is still 22 December in UTC.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T17:00:00Z") });
    try {
      const f = fixture();
      f.source.facts.declaredAuthority.expiryDate = "2026-12-23";
      await expect(f.loader(f.request, f.binding)).rejects.toThrow("authority_not_current");
    } finally {
      vi.useRealTimers();
    }
  });
  it.each(["publicString", "ownerAlias", "expired", "wrongSteward", "changedSource", "embeddingInput"])(
    "refuses %s without a provider transport",
    async (kind) => {
      const f = fixture();
      if (kind === "publicString") f.source.sourceMetadata.public_corpus = "true";
      if (kind === "ownerAlias") f.evidence.provenance.documentOwnerId = uuid(6);
      if (kind === "expired") f.evidence.grant.expiresAt = new Date(Date.now() - 1).toISOString();
      if (kind === "wrongSteward") f.evidence.provenance.stewardId = uuid(99);
      if (kind === "changedSource") f.source.sourceBytes = Buffer.from("changed");
      if (kind === "embeddingInput") {
        const payload = JSON.stringify({ model: "text-embedding-3-small", dimensions: 1536, input: ["unbound"] });
        f.request = { ...f.request, payload, payloadSha256: bytesDigest(Buffer.from(payload)) as ContentSha256 };
      }
      await expect(f.loader(f.request, f.binding)).rejects.toThrow();
    },
  );
  it("does not accept serialized/forged receipts or an owner-private label on a shared receipt", async () => {
    const f = fixture(),
      result = await f.loader(f.request, f.binding);
    expect(
      evaluateDocumentIngressSafety({
        ...result.sourceObservations,
        scanner: { ...result.sourceObservations.scanner, exceptionReceipt: {} },
      }).verdict,
    ).toBe("quarantine");
    expect(
      evaluateDocumentIngressSafety({ ...result.sourceObservations, processingScope: "owner_internal_build" }).verdict,
    ).toBe("quarantine");
  });
  it("holds caption,summary and deep-memory until a trusted source-bound body is supplied", async () => {
    for (const purpose of ["caption", "summary", "deep_memory"] as const) {
      const f = fixture();
      await expect(f.loader({ ...f.request, purpose }, f.binding)).rejects.toThrow("purpose_source_body_unavailable");
      expect(f.loadScannerConfiguration).not.toHaveBeenCalled();
    }
  });
});
