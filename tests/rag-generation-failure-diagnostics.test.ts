import { describe, expect, it } from "vitest";

import {
  generationFailureDetailToken,
  summarizeGenerationFailureReason,
} from "@/lib/rag/rag-generation-failure-diagnostics";

describe("generationFailureDetailToken", () => {
  it("returns only the stable gate or incomplete-generation token", () => {
    expect(generationFailureDetailToken(new Error("OpenAI generation quality gate failed: provider_source_gap"))).toBe(
      "provider_source_gap",
    );
    expect(generationFailureDetailToken(new Error("OpenAI generation incomplete: max_output_tokens"))).toBe(
      "max_output_tokens",
    );
    expect(generationFailureDetailToken(new Error("network unavailable"))).toBeNull();
  });
});

describe("summarizeGenerationFailureReason", () => {
  it("maps provider errors to stable routing categories without raw text", () => {
    expect(summarizeGenerationFailureReason(new Error("Request timed out while generating the answer"))).toBe(
      "provider_timeout",
    );
    expect(summarizeGenerationFailureReason(new Error("OpenAI generation quality gate failed: x"))).toBe(
      "generation_quality_failed",
    );
    expect(summarizeGenerationFailureReason(new Error("OpenAI generation incomplete: max_output_tokens"))).toBe(
      "provider_incomplete_max_output_tokens",
    );
    expect(summarizeGenerationFailureReason(new Error("source_backed_extractive_recovery:thin_answer"))).toBe(
      "source_backed_extractive_recovery_thin_answer",
    );
    expect(summarizeGenerationFailureReason("429 rate limit")).toBe("provider_rate_limited");
    expect(summarizeGenerationFailureReason(new Error("401 unauthorized"))).toBe("provider_auth_failed");
    expect(summarizeGenerationFailureReason(new Error("provider exploded"))).toBe("provider_generation_failed");
    expect(summarizeGenerationFailureReason(undefined)).toBe("generation_failed");
    expect(summarizeGenerationFailureReason(new Error("something else"))).toBe("generation_failed");
  });
});
