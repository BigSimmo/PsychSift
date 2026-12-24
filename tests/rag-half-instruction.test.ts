import { describe, expect, it } from "vitest";
import { finalizeRagAnswerQuality } from "@/lib/rag/rag-answer-quality-gate";
import { answerLacksAskedTopics, assessAndEnforceClaimSupport, askedTopicsCovered } from "@/lib/rag/rag-claim-support";
import { captureWithheldClaims } from "@/lib/rag/rag-withheld-claims";
import { buildRagDiagnosticDumpRecord } from "../scripts/eval-answer-quality";
import type { RagAnswer, SearchResult } from "@/lib/types";

// Invented text in the shape of the answer that lost its escalation instruction on 24 Dec 2026.
const plan =
  "The treating doctor should document the management plan in the health record, including the findings and agreed actions.";
const passage = `Any side effect which is causing distress irrespective of score should be escalated to the treating doctor and reviewed. ${plan} Monitor the patient for side effects every 3 months. The clinic opens on Tuesdays.`;
const question = "When should neuroleptic side effects be escalated?";
const reworded = "Escalate any neuroleptic side effect causing distress to the consultant within 1 hour.";
const supported =
  "Any side effect which is causing distress irrespective of score should be escalated to the treating doctor and reviewed.";

function source(content = passage): SearchResult {
  return {
    id: "s1",
    document_id: "d1",
    title: "Side effect guide",
    file_name: "side-effect-guide.pdf",
    page_number: 1,
    chunk_index: 0,
    section_heading: null,
    content,
    image_ids: [],
    similarity: 0.9,
    hybrid_score: 0.9,
    images: [],
  } as unknown as SearchResult;
}

function answer(text: string, sections: string[] = [], cited = source()): RagAnswer {
  return {
    answer: text,
    grounded: true,
    confidence: "medium",
    citations: [
      {
        chunk_id: cited.id,
        document_id: cited.document_id,
        title: cited.title,
        file_name: cited.file_name,
        page_number: 1,
        chunk_index: 0,
      },
    ],
    sources: [cited],
    answerSections: sections.map((body) => ({ heading: "Detail", body, citation_chunk_ids: [cited.id] })),
    queryClass: "medication_dose_risk",
    routingReason: "test",
  } as unknown as RagAnswer;
}

const enforce = (input: RagAnswer, query?: string) => assessAndEnforceClaimSupport(input, input.sources, { query });

describe("an answer that lost what a high-risk question asked for", () => {
  it("is not shown as its harmless remainder", () => {
    const result = enforce(answer(`${reworded} ${plan}`), question);
    expect(result).toMatchObject({ responseMode: "evidence_gap", grounded: false, citations: [] });
    expect(result.answer).not.toContain("management plan");
    // This reason is what sends the question on to the direct source-quote answer.
    expect(result.routingReason).toContain("claim_support_high_risk_gap");
  });

  it("is refused through the full answer check too", () => {
    const input = answer(`${reworded} ${plan}`);
    const result = finalizeRagAnswerQuality(input, question, "medication_dose_risk", input.sources);
    expect(result.grounded).toBe(false);
    expect(result.routingReason).toContain("claim_support_high_risk_gap");
  });

  it("is refused when only a different high-risk instruction survives", () => {
    const result = enforce(answer(`${reworded} Monitor the patient for side effects every 3 months.`), question);
    expect(result.responseMode).toBe("evidence_gap");
  });

  it("is refused when the remainder sits in a section", () => {
    expect(enforce(answer(reworded, [plan]), question).responseMode).toBe("evidence_gap");
  });

  it("is refused when a dose question keeps no figure", () => {
    const guide = source("Give Drug A orally. Stop Drug A if a rash develops.");
    const input = answer("Give Drug A 300 mg daily. Stop Drug A if a rash develops.", [], guide);
    expect(enforce(input, "What is the dose of Drug A?").responseMode).toBe("evidence_gap");
  });
});

const documentPlan = "Document the plan in the health record.";

describe("asked-for instructions in ordinary wording", () => {
  it.each([
    ["When should clozapine be withheld?", "Withhold clozapine if the ANC is below 1.5.", documentPlan],
    ["When should lithium be stopped?", "Stop lithium if the level is above 1.2 mmol/L.", documentPlan],
    ["When should lithium be ceased?", "Cease lithium if the level is above 1.2 mmol/L.", documentPlan],
    ["How should lithium be monitored?", "Monitor lithium levels every week.", documentPlan],
    ["What doses of Drug A are used?", "Give Drug A 300 mg daily.", documentPlan],
    ["What is the dose of Drug A?", "Give Drug A 300 mg daily.", "Monitor the patient every 3 months."],
    ["olanzapine dosing in older adults", "Give olanzapine 2.5 mg daily.", documentPlan],
    ["When should clozapine be held?", "Withhold clozapine if the ANC is below 1.5.", documentPlan],
    ["clozapine hold criteria", "Hold clozapine if the ANC is below 1.5.", documentPlan],
    ["What should I do when stopping lithium?", "Stop lithium slowly over 4 weeks.", documentPlan],
    [
      "What is the guidance on withholding lithium?",
      "Withhold lithium if the level is above 1.2 mmol/L.",
      documentPlan,
    ],
    ["What is the advice on escalation?", reworded, documentPlan],
    ["What is the advice on monitoring lithium?", "Monitor lithium levels every week.", documentPlan],
    ["When should lithium be stopped?", "Stop lithium for toxicity.", "A family meeting should be held within 7 days."],
    ["When should lithium be withheld?", "Withhold lithium for toxicity.", "The review meeting is held weekly."],
    ["When should lithium be stopped?", "Stop lithium for toxicity.", "Hold a meeting about treatment every week."],
    ["When should lithium be started?", "Start lithium after baseline tests.", "Avoid driving for the first week."],
    ["When can lorazepam be repeated?", "Repeat lorazepam 1 mg after 2 hours.", documentPlan],
    ["What is the maximum dose of olanzapine?", "The maximum is 30 mg daily.", "Start olanzapine at 5 mg daily."],
    ["When is urgent review needed?", "Arrange urgent review for seizures.", "Monitor lithium levels every 3 months."],
    ["What are the contraindications to Drug A?", "Avoid Drug A in heart block.", "Monitor weight every 3 months."],
    [
      "When should I stop lithium?",
      "Stop lithium if the level is above 1.2 mmol/L.",
      "Stop clozapine if a rash develops.",
    ],
    [question, reworded, "Document every escalation in the health record."],
  ])("refuses the leftover: %s", (query, removed, left) => {
    const input = answer(`${removed} ${left}`, [], source(left));
    expect(enforce(input).answer).toBe(left);
    expect(enforce(input, query).responseMode).toBe("evidence_gap");
  });

  it.each([
    ["What are common side effects of high dose quetiapine?", "Common side effects are dizziness and dry mouth."],
    ["Can the dose of quetiapine be taken with food?", "Quetiapine can be taken with or without food."],
    [
      "What dose of lorazepam should be given for acute agitation?",
      "The usual dose of lorazepam for acute agitation is 1 mg orally, up to 4 mg in 24 hours.",
    ],
    ["How much haloperidol can be given?", "The haloperidol dose is 5 mg orally."],
    ["What dose of olanzapine should I start?", "The initial olanzapine dose is 5 mg daily."],
    ["When should clozapine be stopped?", "Hold clozapine if myocarditis is suspected."],
    ["When should lithium be stopped?", "The next dose should be held if the patient is vomiting."],
    ["When should lithium be withheld?", "Hold further doses if the patient is vomiting."],
    ["When should lithium be withheld?", "Hold the morning dose if the patient is vomiting."],
    ["What monitoring is needed when starting clozapine?", "Monitor the full blood count weekly for 18 weeks."],
    ["What are the side effects when starting sertraline?", "Nausea and headache are common early on."],
    ["What symptoms occur after stopping venlafaxine?", "Dizziness and vivid dreams are common."],
    ["Can lithium be continued in pregnancy?", "It should be avoided in the first trimester."],
    ["What tests are needed before starting clozapine?", "Baseline tests are a full blood count, troponin and ECG."],
    ["Can lithium be continued in pregnancy?", "Lithium should be avoided in the first trimester."],
    ["When can lorazepam be repeated?", "A further 1 mg of lorazepam may follow after 2 hours."],
    ["When should Clozaril be withheld?", "Withhold clozapine if the ANC is below 1.5."],
    ["How should clozapine be monitored?", "Blood counts are taken weekly for 18 weeks."],
    ["When should antipsychotics be stopped?", "Stop clozapine if myocarditis is suspected."],
  ])("keeps a remainder that still answers: %s", (query, left) => {
    const removed =
      "Give, start, continue, repeat, withhold, stop or monitor it at 900 mg after review by the ward consultant.";
    const input = answer(`${left} ${removed}`, [], source(left));
    expect(enforce(input, query)).toMatchObject({ grounded: true, answer: left });
  });
});

describe("the source-quote answer that replaces a refused one", () => {
  const refused = `${reworded} ${plan}`;
  const topics = askedTopicsCovered(question, refused);

  it("is known to need the instruction that was lost", () => {
    expect(topics).toEqual(["escalate"]);
    expect(askedTopicsCovered("When does the clinic open?", refused)).toEqual([]);
  });

  it("is judged by whether it gives that instruction", () => {
    expect(answerLacksAskedTopics(question, topics, answer(plan))).toBe(true);
    expect(answerLacksAskedTopics(question, topics, answer(supported))).toBe(false);
    expect(answerLacksAskedTopics(question, topics, answer(plan, [supported]))).toBe(false);
  });
});

describe("an answer that still gives what was asked for", () => {
  it("is unchanged when nothing was removed", () => {
    const text = `${supported} ${plan}`;
    expect(enforce(answer(text), question).answer).toBe(text);
  });

  it("keeps a supported instruction for the same action, in the lead or a section", () => {
    const lead = enforce(answer(`${supported} ${reworded}`), question);
    expect(lead).toMatchObject({ grounded: true, answer: supported });
    const section = enforce(answer(`${reworded} ${plan}`, [supported]), question);
    expect(section.grounded).toBe(true);
    expect(section.answerSections?.[0]?.body).toBe(supported);
  });

  it("keeps a supported answer to a routine question when an unasked-for instruction is removed", () => {
    const result = enforce(answer(`The clinic opens on Tuesdays. ${reworded}`), "When does the clinic open?");
    expect(result).toMatchObject({ grounded: true, answer: "The clinic opens on Tuesdays." });
  });

  it("is unchanged where the question isn't known", () => {
    expect(enforce(answer(`${reworded} ${plan}`)).answer).toBe(plan);
  });
});

describe("saving what was removed, for the answer test only", () => {
  it("records each removed sentence once and puts it in the answer-test file", async () => {
    const input = answer(`${reworded} ${plan}`);
    const { result, withheldClaims } = await captureWithheldClaims(async () => {
      enforce(input, question);
      return enforce(input, question);
    });
    expect(withheldClaims).toEqual([{ text: reworded, riskClass: "high_risk", supportStatus: "partial" }]);
    expect(JSON.stringify(result.answer)).not.toContain("consultant");
    expect(buildRagDiagnosticDumpRecord("case", question, result, 0, withheldClaims).withheld_claims).toEqual([
      { text: reworded, risk_class: "high_risk", support_status: "partial" },
    ]);
    expect(buildRagDiagnosticDumpRecord("case", question, result).withheld_claims).toEqual([]);
  });

  it("closes after a failure, refuses to overlap, and records nothing while closed", async () => {
    await expect(captureWithheldClaims(() => Promise.reject(new Error("stopped")))).rejects.toThrow("stopped");
    enforce(answer(`${reworded} ${plan}`), question);
    const { withheldClaims } = await captureWithheldClaims(async () => {
      await expect(captureWithheldClaims(async () => undefined)).rejects.toThrow("already open");
    });
    expect(withheldClaims).toEqual([]);
  });
});
