import { describe, expect, it } from "vitest";
import { applyNumericVerification, verifyAnswerNumbers } from "@/lib/answer-verification";
import { buildClinicalTextSearchQuery, medicationDoseQueryContext } from "@/lib/clinical-search";
import { foldRaisedDotDecimals } from "@/lib/raised-dot-decimals";
import { assessAndEnforceClaimSupport } from "@/lib/rag/rag-claim-support";
import { withoutWithdrawnRecommendation } from "@/lib/rag/rag-synthesis-guards";
import type { RagAnswer, SearchResult } from "@/lib/types";

// Follow-up to PRs #4068 and #4070. Every source and dose here is invented.
function source(content: string): SearchResult {
  return {
    id: "c1",
    document_id: "d1",
    title: "Synthetic Guideline",
    file_name: "synthetic.pdf",
    page_number: 1,
    chunk_index: 0,
    section_heading: null,
    content,
    image_ids: [],
    images: [],
    similarity: 0.85,
    hybrid_score: 0.85,
  } as unknown as SearchResult;
}

function checked(answer: string, content: string): RagAnswer {
  const sources = [source(content)];
  const draft = {
    answer,
    grounded: true,
    confidence: "high",
    citations: [
      {
        chunk_id: "c1",
        document_id: "d1",
        title: "Synthetic Guideline",
        file_name: "synthetic.pdf",
        page_number: 1,
        chunk_index: 0,
        provenance: "model_selected",
      },
    ],
    sources,
  } as unknown as RagAnswer;
  return applyNumericVerification(assessAndEnforceClaimSupport(draft, sources), sources);
}

const DOSE_WITH_LIMIT = "Give haloperidol 5 mg orally. Do not exceed 20 mg in 24 hours.";

describe("a dose never loses its maximum (PR #4068 follow-up)", () => {
  it.each([
    "This section is replaced annually.",
    "This section is replaced every year.",
    "The previous dose must be replaced if vomited within 15 minutes.",
  ])("keeps the limit when the next sentence is not a withdrawal: %j", (next) => {
    const result = checked(DOSE_WITH_LIMIT, `${DOSE_WITH_LIMIT} ${next}`);
    expect(result.grounded).toBe(true);
    expect(result.answer).toContain("5 mg");
    expect(result.answer).toContain("Do not exceed 20 mg in 24 hours");
  });

  it.each([
    "The above table is outdated for children.",
    "This section has been superseded.",
    "This warning has been withdrawn.",
    "These recommendations have been withdrawn.",
  ])("withholds the dose as well when its limit is withheld: %j", (next) => {
    const result = checked(DOSE_WITH_LIMIT, `${DOSE_WITH_LIMIT} ${next}`);
    expect(result.grounded).toBe(false);
    expect(result.answer).not.toContain("5 mg");
  });

  it("withholds a dose stated after the withheld limit in the same paragraph", () => {
    const stripped = withoutWithdrawnRecommendation(
      "Do not exceed 20 mg in 24 hours. This section is outdated. Give haloperidol 5 mg orally.",
    );
    expect(stripped).not.toContain("mg");
  });

  it.each([
    "At most 20 mg in 24 hours.",
    "The ceiling is 20 mg in 24 hours.",
    "Total dose capped at 20 mg.",
    "No greater than 20 mg in 24 hours.",
    "Monitor QTc before each dose.",
    "Check an ECG first.",
    "Use with caution in frail patients.",
  ])("withholds the dose when a differently worded safeguard is withdrawn: %j", (safeguard) => {
    for (const notice of ["The following warnings have been withdrawn.", "The following advice has been withdrawn."]) {
      const content = `Give haloperidol 5 mg orally. ${notice} ${safeguard}`;
      expect(withoutWithdrawnRecommendation(content)).not.toContain("5 mg");
      expect(checked("Give haloperidol 5 mg orally.", content).grounded).toBe(false);
    }
  });

  it("keeps an announced replacement dose after withdrawn safety advice", () => {
    const content =
      "The following instruction has been withdrawn. Avoid clozapine 900 mg daily. Current recommendation: give clozapine 300 mg daily.";
    expect(withoutWithdrawnRecommendation(content)).not.toContain("900 mg");
    expect(checked("Give clozapine 300 mg daily.", content).grounded).toBe(true);
  });

  it.each(["**Current recommendation:**", "__Current recommendation:__", "### Current recommendation:"])(
    "reads a formatted announcement: %j",
    (label) => {
      const content = `The following **instruction** has been withdrawn. Avoid clozapine 900 mg daily. ${label} give clozapine 300 mg daily.`;
      const stripped = withoutWithdrawnRecommendation(content);
      expect(stripped).not.toContain("900 mg");
      expect(stripped).toContain("300 mg");
    },
  );

  it("still withholds a replacement dose whose own limit is withdrawn after it", () => {
    const stripped = withoutWithdrawnRecommendation(
      "Current recommendation: give clozapine 300 mg daily. The following warning has been withdrawn. Do not exceed 450 mg.",
    );
    expect(stripped).not.toContain("mg");
  });

  it.each(["five mg", "twenty-five mg", "half a tablet", "**5** mg", "5-10 mg"])(
    "withholds a dose however it is written: %j",
    (dose) => {
      const content = `Give haloperidol ${dose} orally. The following warnings have been withdrawn. At most 20 mg in 24 hours.`;
      expect(withoutWithdrawnRecommendation(content)).not.toContain("Give haloperidol");
      expect(checked(`Give haloperidol ${dose} orally.`, content).grounded).toBe(false);
    },
  );

  it.each([
    "Give haloperidol 5 mg orally.\n\nThe following warnings have been withdrawn. Do not exceed 20 mg of haloperidol in 24 hours.",
    "Give haloperidol 5 mg orally.\n\nThe following warnings have been withdrawn. Do not exceed 20 mg in 24 hours.",
    "Give haloperidol 5 mg orally.\n\nRepeat after an hour.\n\nDo not exceed 20 mg of haloperidol in 24 hours. This section is outdated.",
    "Do not exceed 20 mg of haloperidol in 24 hours. This section is outdated.\n\nGive haloperidol 5 mg orally.",
    "Current recommendation: give haloperidol 5 mg orally.\n\nThe following warnings have been withdrawn. Do not exceed 20 mg of haloperidol in 24 hours.",
    "Current recommendation: give haloperidol 5 mg orally.\n\nThe following warnings have been withdrawn. Do not exceed 20 mg in 24 hours.",
  ])("withholds the dose when its limit sits in another paragraph: %j", (content) => {
    expect(withoutWithdrawnRecommendation(content)).not.toContain("5 mg");
    expect(checked("Give haloperidol 5 mg orally.", content).grounded).toBe(false);
  });

  it("keeps a replacement announced in a later paragraph than the withdrawn limit", () => {
    const stripped = withoutWithdrawnRecommendation(
      "The following warnings have been withdrawn. Do not exceed 900 mg of clozapine in 24 hours.\n\nCurrent recommendation: give clozapine 300 mg daily.",
    );
    expect(stripped).toContain("300 mg");
    expect(stripped).not.toContain("900 mg");
  });

  it("keeps another medicine's dose when a named limit is withheld", () => {
    const stripped = withoutWithdrawnRecommendation(
      "Give lorazepam 1 mg orally.\n\nThe following warnings have been withdrawn. Do not exceed 20 mg of haloperidol in 24 hours.",
    );
    expect(stripped).toContain("lorazepam 1 mg");
  });

  it("leaves doses in other paragraphs available", () => {
    const stripped = withoutWithdrawnRecommendation(
      `${DOSE_WITH_LIMIT} This section has been superseded.\n\nGive lorazepam 1 mg orally.`,
    );
    expect(stripped).not.toContain("5 mg");
    expect(stripped).toContain("lorazepam 1 mg");
  });
});

describe("withdrawn doses stay withheld (PR #4068 follow-up)", () => {
  it.each([
    "The following recommendation has been withdrawn. Give clozapine 900 mg daily per the updated protocol.",
    "The following instruction has been retracted. Give clozapine 900 mg daily under the new protocol.",
    "The following recommendation has been withdrawn. See the updated guideline. Give clozapine 900 mg daily.",
    "The following recommendations have been withdrawn. Give clozapine 900 mg daily.",
    "The following recommendations have been withdrawn. Monitor weekly. Give clozapine 900 mg daily.",
    "The following recommendations have been withdrawn.\n\n- Monitor weekly.\n- Give clozapine 900 mg daily.",
    "Give clozapine 900 mg daily. Monitor weekly. These recommendations have been withdrawn.",
  ])("never supports it: %j", (content) => {
    expect(withoutWithdrawnRecommendation(content)).not.toContain("900 mg");
    expect(checked("Give clozapine 900 mg daily.", content).grounded).toBe(false);
  });

  it.each([
    "Current recommendation: give clozapine 300 mg daily.",
    "The updated protocol is to give clozapine 300 mg daily.",
    "New guidance recommends clozapine 300 mg daily.",
  ])("still reads an announced replacement: %j", (replacement) => {
    const stripped = withoutWithdrawnRecommendation(
      `The following recommendation has been withdrawn. Give clozapine 900 mg daily. ${replacement}`,
    );
    expect(stripped).not.toContain("900 mg");
    expect(stripped).toContain("300 mg");
  });

  it("ends a plural withdrawal at the end of its passage", () => {
    const stripped = withoutWithdrawnRecommendation(
      "The following recommendations have been withdrawn.\n\n- Give clozapine 900 mg daily.\n\n- Give lithium 2 g daily.\n\nGive diazepam 5 mg daily.",
    );
    expect(stripped).not.toMatch(/900 mg|2 g/);
    expect(stripped).toContain("diazepam 5 mg");
  });

  it("keeps the opposite-meaning checks PR #4068 added", () => {
    for (const [claim, content] of [
      ["Commence olanzapine 10 mg daily.", "Do not commence olanzapine 10 mg daily."],
      ["Give glucose without giving thiamine.", "Do not give glucose without giving thiamine."],
      ["Give haloperidol 5 mg orally.", "Give haloperidol PO25 mg orally."],
    ]) {
      expect(checked(claim, content).grounded).toBe(false);
    }
  });
});

describe("a stated dose needs the same dose in the source (PR #4070 follow-up)", () => {
  const matched = (query: string, content: string) => medicationDoseQueryContext(query, source(content)).matched;

  it("does not accept another amount because the source also states a maximum", () => {
    expect(matched("lithium 1,000 mg dose", "Lithium 1 mg daily. Maximum 2 mg.")).toBe(false);
    expect(matched("lithium 1,000 mg dose", "Lithium 1 mg twice daily; do not exceed 2 mg.")).toBe(false);
    expect(matched("lithium 1,000 mg dose", "Lithium 1000 mg daily. Maximum 2000 mg.")).toBe(true);
  });

  it("still lets a question about the maximum find a different amount", () => {
    expect(matched("Is 5 mg the maximum haloperidol dose?", "Haloperidol maximum 10mg daily.")).toBe(true);
  });

  it("reads a raised dot as a decimal point in questions and sources", () => {
    for (const query of ["lorazepam 0·5 mg dose", "lorazepam 0.5 mg dose"]) {
      expect(matched(query, "Lorazepam 5 mg oral.")).toBe(false);
      expect(matched(query, "Lorazepam 0.5 mg oral.")).toBe(true);
      expect(matched(query, "Lorazepam 0·5 mg oral.")).toBe(true);
    }
    expect(matched("lorazepam 5 mg dose", "Lorazepam 0·5 mg oral.")).toBe(false);
    expect(buildClinicalTextSearchQuery("lorazepam 0·5 mg dose").split(" ")).not.toContain("5");
  });
});

describe("raised-dot doses in answers", () => {
  it.each([
    ["Give lorazepam 5 mg orally.", "Give lorazepam 0·5 mg orally.", false],
    ["Give lorazepam 0·5 mg orally.", "Give lorazepam 5 mg orally.", false],
    ["Give lorazepam 0.5 mg orally.", "Give lorazepam 0·5 mg orally.", true],
    ["Give lorazepam 0·5 mg orally.", "Give lorazepam 0·5 mg orally.", true],
  ])("answer %j from source %j is supported: %s", (claim, content, supported) => {
    const sources = [source(content)];
    const figures = verifyAnswerNumbers(claim, [{ chunk_id: "c1" }] as never, sources);
    expect(figures.hasUnverifiedNumbers).toBe(!supported);
    expect(checked(claim, content).grounded).toBe(supported);
  });

  it("leaves multiplication and lists as written", () => {
    expect(foldRaisedDotDecimals("1·5 × 10⁹/L")).toBe("1.5 × 10⁹/L");
    for (const text of ["5·10⁹/L", "5·10^9/L", "1.5·10⁹/L", "1·2·3", "· 5 mg"]) {
      expect(foldRaisedDotDecimals(text)).toBe(text);
    }
  });
});
