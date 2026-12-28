import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  abandonedReindexGenerationTotal,
  assertDocumentGenerationPromotionIdentity,
  committedIndexGeneration,
  hasAbandonedReindexGenerations,
  imageRowNeedsGenerationRestamp,
  isAbandonedStagedGeneration,
  hasIncompleteDocumentsWithoutOpenJobs,
  isAtomicReindexCandidate,
  isCommittedGenerationMetadata,
  isReindexQueueClear,
} from "../src/lib/reindex-pipeline";

describe("reindex pipeline queue state", () => {
  it("stops with retry instructions when an active worker holds the queue", () => {
    const source = readFileSync(new URL("../scripts/reindex.ts", import.meta.url), "utf8");
    const guard = source.match(/if \(hasActiveProcessingJobs\) \{([^}]+)\}/)?.[1];
    expect(guard).toContain("retry when the active worker finishes");
    expect(guard).toMatch(/process.exitCode = 1;\s+return;/);
  });

  it("does not declare the queue clear while documents are still processing", () => {
    expect(
      isReindexQueueClear({
        openJobs: 0,
        queuedDocuments: 0,
        processingDocuments: 1,
        failedDocuments: 0,
      }),
    ).toBe(false);
  });

  it("flags orphaned incomplete documents when no jobs remain", () => {
    expect(
      hasIncompleteDocumentsWithoutOpenJobs({
        openJobs: 0,
        queuedDocuments: 0,
        processingDocuments: 1,
        failedDocuments: 0,
      }),
    ).toBe(true);
    expect(
      hasIncompleteDocumentsWithoutOpenJobs({
        openJobs: 0,
        queuedDocuments: 1,
        processingDocuments: 0,
        failedDocuments: 1,
      }),
    ).toBe(false);
  });

  it("declares the queue clear only when no open jobs or incomplete documents remain", () => {
    expect(
      isReindexQueueClear({
        openJobs: 0,
        queuedDocuments: 0,
        processingDocuments: 0,
        failedDocuments: 0,
      }),
    ).toBe(true);
  });

  it("treats indexed documents as atomic reindex candidates", () => {
    expect(isAtomicReindexCandidate({ status: "indexed", metadata: { index_generation_id: "old-generation" } })).toBe(
      true,
    );
    expect(isAtomicReindexCandidate({ status: "queued", metadata: { index_generation_id: "old-generation" } })).toBe(
      false,
    );
  });

  it("compares generated artifacts against the committed document generation", () => {
    expect(committedIndexGeneration({ index_generation_id: "generation-a" })).toBe("generation-a");
    expect(isCommittedGenerationMetadata({ rowMetadata: {}, committedGeneration: "generation-a" })).toBe(true);
    expect(
      isCommittedGenerationMetadata({
        rowMetadata: { index_generation_id: "generation-b" },
        committedGeneration: "generation-a",
      }),
    ).toBe(false);
    expect(
      isCommittedGenerationMetadata({
        rowMetadata: { index_generation_id: "generation-a" },
        committedGeneration: "generation-a",
      }),
    ).toBe(true);
    // Audit L11: fail CLOSED when the document carries no committed generation,
    // exactly like the SQL predicate. `is_committed_document_generation` compares
    // `row_generation = document_generation`; with a NULL document generation that
    // yields NULL, so search_document_chunks excludes the row. The TS predicate
    // used to return true here, which let the document viewer interleave staged,
    // uncommitted rows with the live ones during the first atomic reindex of a
    // legacy (never-stamped) document — duplicate evidence on screen that search
    // would never return.
    expect(
      isCommittedGenerationMetadata({
        rowMetadata: { index_generation_id: "legacy-generation" },
        committedGeneration: null,
      }),
    ).toBe(false);
    expect(
      isCommittedGenerationMetadata({
        rowMetadata: { index_generation_id: "legacy-generation" },
        committedGeneration: undefined,
      }),
    ).toBe(false);
    // A row with no generation of its own stays visible either way: the SQL's
    // `row_generation is null` arm is unconditional.
    expect(isCommittedGenerationMetadata({ rowMetadata: {}, committedGeneration: null })).toBe(true);
    expect(isCommittedGenerationMetadata({ rowMetadata: undefined, committedGeneration: null })).toBe(true);
  });

  it("identifies image rows that still need typed generation columns populated", () => {
    expect(
      imageRowNeedsGenerationRestamp({
        indexGenerationId: null,
        metadata: { index_generation_id: "generation-a" },
        committedGeneration: "generation-a",
      }),
    ).toBe(true);
    expect(
      imageRowNeedsGenerationRestamp({
        indexGenerationId: "generation-a",
        metadata: { index_generation_id: "generation-a" },
        committedGeneration: "generation-a",
      }),
    ).toBe(false);
    expect(
      imageRowNeedsGenerationRestamp({
        indexGenerationId: "generation-b",
        metadata: { index_generation_id: "generation-b" },
        committedGeneration: "generation-a",
      }),
    ).toBe(true);
  });

  it("identifies abandoned staged generation rows without flagging legacy generationless rows", () => {
    expect(
      isAbandonedStagedGeneration({
        rowGenerationId: "generation-b",
        committedGeneration: "generation-a",
      }),
    ).toBe(true);
    expect(
      isAbandonedStagedGeneration({
        rowMetadata: { index_generation_id: "generation-a" },
        committedGeneration: "generation-a",
      }),
    ).toBe(false);
    expect(
      isAbandonedStagedGeneration({
        rowMetadata: {},
        committedGeneration: "generation-a",
      }),
    ).toBe(false);
  });

  it("summarizes abandoned staged generation cleanup counts", () => {
    expect(
      abandonedReindexGenerationTotal({
        document_chunks: 2,
        document_images: 1,
        document_table_facts: 0,
      }),
    ).toBe(3);
    expect(hasAbandonedReindexGenerations({ document_chunks: 0, document_images: 0 })).toBe(false);
    expect(hasAbandonedReindexGenerations({ document_chunks: 0, document_images: 1 })).toBe(true);
  });

  it("requires an immutable previous-generation pointer for document promotion receipts", () => {
    const identity = {
      kind: "document_generation" as const,
      documentId: "document-42",
      generationId: "generation-current",
      generationDigest: "a".repeat(64),
      previousGenerationId: "generation-previous",
      previousGenerationDigest: "b".repeat(64),
    };

    expect(assertDocumentGenerationPromotionIdentity(identity)).toBe(identity);
    expect(() => assertDocumentGenerationPromotionIdentity({ ...identity, previousGenerationId: undefined })).toThrow(
      /previousGenerationId/,
    );
    expect(() =>
      assertDocumentGenerationPromotionIdentity({ ...identity, generationId: "generation-previous" }),
    ).toThrow(/distinct/i);
    expect(() => assertDocumentGenerationPromotionIdentity({ ...identity, siteReleaseId: "wrong-domain" })).toThrow(
      /unsupported fields/i,
    );
  });
});
