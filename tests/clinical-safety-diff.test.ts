import { describe, expect, it } from "vitest";

import { renderClinicalSafetyDiff, summarizeClinicalSafetyDiff } from "../scripts/clinical-safety-diff.mjs";

describe("clinical safety diff summary", () => {
  it("reports all zeros cleanly when no clinical surfaces changed", () => {
    const lines = renderClinicalSafetyDiff(["README.md", "scripts/lib/daily-health-summary.mjs"]);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain("No direct medication, MHA, source-register, RAG, or migration files changed");
    expect(lines[1]).toBe("- Medications files: 0 | MHA files: 0");
  });

  it.each(["src/lib/ranking-config.ts", "src/lib/clinical-search.ts"])(
    "flags a protected retrieval surface outside the RAG directory: %s",
    (file) => {
      expect(summarizeClinicalSafetyDiff([file]).counts.rag).toBe(1);
      expect(renderClinicalSafetyDiff([file])[0]).toContain("Clinical sign-off review needed");
    },
  );

  it("highlights touched medication, MHA, source register, RAG, and migration surfaces in 5 lines", () => {
    const files = [
      "src/data/medications/clozapine.json",
      "src/data/mha-2014-sections.json",
      "src/data/source-change-events.json",
      "src/lib/rag/clinical-search.ts",
      "supabase/migrations/20261130000000_example.sql",
    ];
    const summary = summarizeClinicalSafetyDiff(files);
    expect(summary.counts).toEqual({
      medications: 1,
      mha: 1,
      sourceEvents: 1,
      rag: 1,
      migrations: 1,
    });
    const lines = renderClinicalSafetyDiff(files);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain("Clinical sign-off review needed");
    expect(lines[4]).toContain("DB schema migrations: 1 of 5 changed file(s)");
  });
});
