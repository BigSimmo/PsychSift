import { expect, it } from "vitest";
import { retrievalDiagnostics } from "../src/app/api/search/retrieval-diagnostics";

it("preserves zero scores and counts only selected chunk UUIDs", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  expect(
    retrievalDiagnostics([
      { id, similarity: 0.9, hybrid_score: 0 },
      { id: "synthetic", similarity: 0, hybrid_score: 0 },
    ]),
  ).toEqual({ mean_hybrid_score: 0, selected_chunk_ids: [id], selected_count: 1 });
  expect(retrievalDiagnostics([])).toEqual({ mean_hybrid_score: null, selected_chunk_ids: [], selected_count: 0 });
  expect(retrievalDiagnostics([{ id, similarity: 0, hybrid_score: NaN }]).mean_hybrid_score).toBeNull();
});
