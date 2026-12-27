import type { SearchResult } from "@/lib/types";

export function retrievalDiagnostics(results: Pick<SearchResult, "id" | "hybrid_score" | "similarity">[]) {
  const scores = results.slice(0, 20).map((r) => r.hybrid_score ?? r.similarity ?? 0);
  const mean = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const ids = results
    .slice(0, 12)
    .map((r) => r.id)
    .filter((id) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id));
  return {
    mean_hybrid_score: Number.isFinite(mean) ? mean : null,
    selected_chunk_ids: ids,
    selected_count: ids.length,
  };
}
