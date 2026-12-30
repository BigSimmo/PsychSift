import { describe, expect, it } from "vitest";
import { isClinicalImageEvidence } from "../src/lib/image-filtering";
import { attachPageVisualEvidence } from "../src/lib/rag/rag-hydration";
import { searchTextChunkCandidates } from "../src/lib/rag/rag-candidate-sources";
import { packAdjacentSourceContext } from "../src/lib/rag/rag-context-pack";
import { buildSelectedEvidenceArtifacts } from "../src/lib/retrieval-selection";
import type { SearchResult } from "../src/lib/types";

function makeSearchResult(overrides: Partial<SearchResult> & { id: string; document_id: string }): SearchResult {
  const { id, document_id, ...rest } = overrides;
  return {
    id,
    document_id,
    title: rest.title ?? "Clinical Guideline",
    file_name: rest.file_name ?? "clinical-guideline.pdf",
    page_number: rest.page_number ?? 1,
    chunk_index: rest.chunk_index ?? 0,
    section_heading: rest.section_heading ?? "Overview",
    content: rest.content ?? "Clinical guidance text.",
    similarity: rest.similarity ?? 0.85,
    hybrid_score: rest.hybrid_score ?? 0.85,
    image_ids: rest.image_ids ?? [],
    images: rest.images ?? [],
    ...rest,
  };
}

describe("RAG cancellation propagation, visual evidence hydration, and comparison coverage (R04, R07)", () => {
  it("R04: searchTextChunkCandidates propagates AbortSignal to correct_clinical_query_terms RPC", async () => {
    const controller = new AbortController();
    let correctionAborted = false;

    const supabase = {
      rpc(name: string) {
        if (name === "match_document_chunks_text_v2" || name === "match_document_chunks_text") {
          return {
            abortSignal() {
              return Promise.resolve({ data: [], error: null });
            },
          };
        }
        if (name === "correct_clinical_query_terms") {
          return {
            abortSignal(signal: AbortSignal) {
              return new Promise<{ data: string | null; error: null }>((_, reject) => {
                if (signal.aborted) {
                  correctionAborted = true;
                  reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
                  return;
                }
                signal.addEventListener(
                  "abort",
                  () => {
                    correctionAborted = true;
                    reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
                  },
                  { once: true },
                );
                controller.abort(new DOMException("Timed out", "AbortError"));
              });
            },
          };
        }
        throw new Error(`Unexpected RPC ${name}`);
      },
    };

    await expect(
      searchTextChunkCandidates({
        supabase: supabase as never,
        queryVariants: ["clozapin missed dose"],
        ownerId: "00000000-0000-0000-0000-000000000001",
        matchCount: 8,
        signal: controller.signal,
      }),
    ).rejects.toThrow(/Timed out|Aborted/);
    expect(correctionAborted).toBe(true);
  });

  it("R04: packAdjacentSourceContext propagates AbortSignal to document_chunks query and rethrows on abort", async () => {
    const controller = new AbortController();
    let abortSignalAttached = false;

    const supabase = {
      from(table: string) {
        expect(table).toBe("document_chunks");
        const builder = {
          select() {
            return builder;
          },
          in() {
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return builder;
          },
          abortSignal(signal: AbortSignal) {
            abortSignalAttached = true;
            controller.abort(new DOMException("Route deadline exceeded", "AbortError"));
            return Promise.reject(signal.reason);
          },
        };
        return builder;
      },
    };

    const results = [makeSearchResult({ id: "chunk-1", document_id: "doc-1", chunk_index: 2 })];
    await expect(
      packAdjacentSourceContext(supabase as never, results, "broad_summary", {
        signal: controller.signal,
      }),
    ).rejects.toThrow(/Route deadline exceeded|Aborted/);
    expect(abortSignalAttached).toBe(true);
  });

  it("R07: attachPageVisualEvidence hydrates direct chunk image_ids and ambiguous clinical tables survive filtering", async () => {
    const chunk = makeSearchResult({
      id: "clozapine-chunk-1",
      document_id: "doc-clozapine",
      title: "Clozapine Prescribing Administration Monitoring",
      page_number: 3,
      image_ids: ["img-clozapine-missed-dose"],
      source_metadata: { index_generation_id: "gen-1" } as never,
    });

    const supabase = {
      from(table: string) {
        expect(table).toBe("document_images");
        let isDirectIdQuery = false;
        const builder = {
          select() {
            return builder;
          },
          in(column: string) {
            if (column === "id") isDirectIdQuery = true;
            return builder;
          },
          eq() {
            return builder;
          },
          neq() {
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return builder;
          },
          abortSignal() {
            return builder;
          },
          // biome-ignore lint/suspicious/noThenProperty: Supabase PostgREST builder mock
          then(resolve: (value: unknown) => void) {
            if (isDirectIdQuery) {
              resolve({
                data: [
                  {
                    id: "img-clozapine-missed-dose",
                    document_id: "doc-clozapine",
                    page_number: 4,
                    storage_path: "docs/doc-clozapine/page-4-table.png",
                    caption: "Clozapine missed dose > 48 hours re-titration table",
                    bbox: { x: 0, y: 0, width: 100, height: 100 },
                    image_type: "clinical_table",
                    searchable: true,
                    clinical_relevance_score: 0.72,
                    source_kind: "embedded",
                    width: 800,
                    height: 600,
                    labels: ["clozapine"],
                    metadata: {
                      index_generation_id: "gen-1",
                      clinical_use_class: "ambiguous",
                      table_title: "Missed dose management",
                      table_text_snippet: "If clozapine missed > 48 hours, re-titrate from 12.5 mg.",
                    },
                  },
                ],
                error: null,
              });
            } else {
              resolve({ data: [], error: null });
            }
          },
        };
        return builder;
      },
    };

    const hydrated = await attachPageVisualEvidence(supabase as never, [chunk]);
    expect(hydrated[0]?.images?.length).toBe(1);
    expect(hydrated[0]?.images?.[0]?.id).toBe("img-clozapine-missed-dose");
    expect(isClinicalImageEvidence(hydrated[0]!.images![0]!)).toBe(true);

    // A chunk with no picture of its own does not borrow one from another page of the document.
    const proseOnlyChunk = makeSearchResult({
      id: "clozapine-chunk-2",
      document_id: "doc-clozapine",
      title: "Clozapine Prescribing Administration Monitoring",
      page_number: 2,
      images: [],
    });
    const artifacts = buildSelectedEvidenceArtifacts("Clozapine missed dose > 48 hours management", [proseOnlyChunk]);
    expect(artifacts.visualEvidence).toEqual([]);
  });

  it("R07: a direct image_id that points at another document is not attached to the chunk", async () => {
    const chunk = makeSearchResult({
      id: "lithium-chunk-1",
      document_id: "doc-lithium",
      title: "Lithium Monitoring",
      page_number: 1,
      image_ids: ["img-from-other-doc"],
    });
    const otherDocumentImage = {
      id: "img-from-other-doc",
      document_id: "doc-other",
      page_number: 1,
      storage_path: "docs/doc-other/page-1.png",
      caption: "Another document's table",
      bbox: null,
      image_type: "clinical_table",
      searchable: true,
      clinical_relevance_score: 0.9,
      source_kind: "embedded",
      width: 800,
      height: 600,
      labels: [],
      metadata: { clinical_use_class: "clinical_evidence" },
    };
    const supabase = {
      from() {
        let isDirectIdQuery = false;
        const builder = {
          select: () => builder,
          in(column: string) {
            if (column === "id") isDirectIdQuery = true;
            return builder;
          },
          eq: () => builder,
          neq: () => builder,
          order: () => builder,
          limit: () => builder,
          abortSignal: () => builder,
          // biome-ignore lint/suspicious/noThenProperty: Supabase PostgREST builder mock
          then(resolve: (value: unknown) => void) {
            resolve({ data: isDirectIdQuery ? [otherDocumentImage] : [], error: null });
          },
        };
        return builder;
      },
    };

    const hydrated = await attachPageVisualEvidence(supabase as never, [chunk]);
    expect(hydrated[0]?.images ?? []).toEqual([]);
  });

  it("R07: attachPageVisualEvidence hydrates secondary source_image_ids cited on index_unit.metadata", async () => {
    const chunk = makeSearchResult({
      id: "clozapine-unit-images",
      document_id: "doc-clozapine",
      title: "Clozapine Monitoring",
      page_number: 1,
      image_ids: [],
      index_unit: {
        id: "unit-sec-1",
        unit_type: "section_summary",
        title: "Monitoring",
        content: "Monitoring summary.",
        source_chunk_id: "clozapine-unit-images",
        source_image_id: null,
        page_start: 1,
        page_end: 1,
        heading_path: [],
        normalized_terms: [],
        quality_score: 0.9,
        extraction_mode: "deterministic",
        metadata: { source_image_ids: ["img-unit-1", "img-unit-2"] },
      },
    });
    const unitImages = [
      {
        id: "img-unit-1",
        document_id: "doc-clozapine",
        page_number: 1,
        storage_path: "docs/doc-clozapine/unit-1.png",
        caption: "Monitoring table 1",
        bbox: null,
        image_type: "clinical_table",
        searchable: true,
        clinical_relevance_score: 0.9,
        source_kind: "table_crop",
        width: 800,
        height: 600,
        labels: [],
        metadata: { clinical_use_class: "clinical_evidence" },
      },
      {
        id: "img-unit-2",
        document_id: "doc-clozapine",
        page_number: 1,
        storage_path: "docs/doc-clozapine/unit-2.png",
        caption: "Monitoring table 2",
        bbox: null,
        image_type: "clinical_table",
        searchable: true,
        clinical_relevance_score: 0.85,
        source_kind: "table_crop",
        width: 800,
        height: 600,
        labels: [],
        metadata: { clinical_use_class: "clinical_evidence" },
      },
    ];
    const supabase = {
      from() {
        let isDirectIdQuery = false;
        const builder = {
          select: () => builder,
          in(column: string) {
            if (column === "id") isDirectIdQuery = true;
            return builder;
          },
          eq: () => builder,
          neq: () => builder,
          order: () => builder,
          limit: () => builder,
          abortSignal: () => builder,
          // biome-ignore lint/suspicious/noThenProperty: Supabase PostgREST builder mock
          then(resolve: (value: unknown) => void) {
            resolve({ data: isDirectIdQuery ? unitImages : [], error: null });
          },
        };
        return builder;
      },
    };

    const hydrated = await attachPageVisualEvidence(supabase as never, [chunk]);
    expect(hydrated[0]?.images?.map((img) => img.id)).toEqual(["img-unit-1", "img-unit-2"]);

    const preHydratedChunk = makeSearchResult({
      id: "clozapine-prehydrated-images",
      document_id: "doc-clozapine",
      title: "Clozapine Monitoring",
      page_number: 1,
      image_ids: ["img-unit-1"],
      images: [
        {
          ...unitImages[0]!,
          clinicalRelevanceScore: 0.9,
          clinicalUseClass: "clinical_evidence",
          sourceKind: "table_crop",
          imageType: "clinical_table",
          caption: "A",
          bbox: null,
          storagePath: "docs/doc-clozapine/a.png",
          pageNumber: 1,
          searchable: true,
          labels: [],
          metadata: {},
        },
        {
          ...unitImages[0]!,
          id: "img-b",
          clinicalRelevanceScore: 0.8,
          clinicalUseClass: "clinical_evidence",
          sourceKind: "figure",
          imageType: "diagram",
          caption: "B",
          bbox: null,
          storagePath: "docs/doc-clozapine/b.png",
          pageNumber: 1,
          searchable: true,
          labels: [],
          metadata: {},
        },
        {
          ...unitImages[0]!,
          id: "img-c",
          clinicalRelevanceScore: 0.8,
          clinicalUseClass: "clinical_evidence",
          sourceKind: "figure",
          imageType: "diagram",
          caption: "C",
          bbox: null,
          storagePath: "docs/doc-clozapine/c.png",
          pageNumber: 1,
          searchable: true,
          labels: [],
          metadata: {},
        },
        {
          ...unitImages[0]!,
          id: "img-d",
          clinicalRelevanceScore: 0.8,
          clinicalUseClass: "clinical_evidence",
          sourceKind: "figure",
          imageType: "diagram",
          caption: "D",
          bbox: null,
          storagePath: "docs/doc-clozapine/d.png",
          pageNumber: 1,
          searchable: true,
          labels: [],
          metadata: {},
        },
      ],
      index_unit: {
        id: "unit-sec-prehydrated",
        unit_type: "section_summary",
        title: "Monitoring",
        content: "Monitoring summary.",
        source_chunk_id: "clozapine-prehydrated-images",
        source_image_id: "img-unit-1",
        page_start: 1,
        page_end: 1,
        heading_path: [],
        normalized_terms: [],
        quality_score: 0.9,
        extraction_mode: "deterministic",
        metadata: { source_image_ids: ["img-unit-1", "img-unit-2"] },
      },
    });
    const hydratedWithExisting = await attachPageVisualEvidence(supabase as never, [preHydratedChunk]);
    expect(hydratedWithExisting[0]?.images?.map((img) => img.id)).toEqual([
      "img-unit-1",
      "img-b",
      "img-c",
      "img-d",
      "img-unit-2",
    ]);

    const elevenResults = Array.from({ length: 11 }, (_, idx) => {
      const primaryId = `img-p-${idx}`;
      const secondaryIds = Array.from({ length: 7 }, (__, sIdx) => `img-s-${idx}-${sIdx}`);
      return makeSearchResult({
        id: `chunk-prio-${idx}`,
        document_id: "doc-clozapine",
        title: "Clozapine Monitoring",
        page_number: idx + 1,
        image_ids: [],
        index_unit: {
          id: `unit-prio-${idx}`,
          unit_type: "section_summary",
          title: `Monitoring ${idx}`,
          content: "Monitoring summary.",
          source_chunk_id: `chunk-prio-${idx}`,
          source_image_id: primaryId,
          page_start: idx + 1,
          page_end: idx + 1,
          heading_path: [],
          normalized_terms: [],
          quality_score: 0.9,
          extraction_mode: "deterministic",
          metadata: { source_image_ids: [primaryId, ...secondaryIds] },
        },
      });
    });
    const prioSupabase = {
      from() {
        let fetchedIds: string[] = [];
        const builder = {
          select: () => builder,
          in(_column: string, values: string[]) {
            fetchedIds = values;
            return builder;
          },
          eq: () => builder,
          neq: () => builder,
          order: () => builder,
          limit: () => builder,
          abortSignal: () => builder,
          // biome-ignore lint/suspicious/noThenProperty: Supabase PostgREST builder mock
          then(resolve: (value: unknown) => void) {
            resolve({
              data: fetchedIds.map((id) => ({
                id,
                document_id: "doc-clozapine",
                page_number: 1,
                storage_path: `docs/doc-clozapine/${id}.png`,
                caption: id,
                bbox: null,
                image_type: "clinical_table",
                searchable: true,
                clinical_relevance_score: 0.9,
                source_kind: "table_crop",
                width: 800,
                height: 600,
                labels: [],
                metadata: { clinical_use_class: "clinical_evidence" },
              })),
              error: null,
            });
          },
        };
        return builder;
      },
    };
    const hydratedEleven = await attachPageVisualEvidence(prioSupabase as never, elevenResults);
    expect(hydratedEleven[10]?.images?.[0]?.id).toBe("img-p-10");
  });
});
