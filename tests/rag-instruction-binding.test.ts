import { describe, expect, it } from "vitest";
import { sourceDirectlySupportsAnswerText } from "@/lib/rag/rag-claim-support";
import type { SearchResult } from "@/lib/types";

const source = (content: string): SearchResult =>
  ({
    id: "s",
    document_id: "d",
    title: "Made-up guide",
    file_name: "guide.pdf",
    page_number: 1,
    chunk_index: 0,
    section_heading: null,
    content,
    image_ids: [],
    images: [],
    similarity: 0.9,
  }) as SearchResult;
const supported = (claim: string, content: string) => sourceDirectlySupportsAnswerText(claim, source(content));

const doctor = "Any side effect causing distress should be escalated to the treating doctor.";
const tremor = "Urgent review is needed for tremor, confusion or seizures.";

describe("an altered instruction is not supported", () => {
  it.each([
    // Someone else is told to act.
    ["Any side effect causing distress should be escalated to the nurse.", doctor],
    ["Any side effect causing distress should be escalated to the consultant.", doctor],
    ["Escalate any side effect causing distress to the pharmacist.", doctor],
    ["Escalate side effects causing distress to the treating doctor or nurse.", doctor],
    ["Escalate side effects causing distress to the family.", doctor],
    [
      "Refer the patient with abnormal results to the cardiologist.",
      "Refer the patient with abnormal results to the haematologist.",
    ],
    [
      "Notify the nurse of any abnormal blood results.",
      "Notify the consultant psychiatrist of any abnormal blood results.",
    ],
    [
      "The registrar should be notified of abnormal blood results.",
      "The duty consultant should be notified of abnormal blood results.",
    ],
    [
      "Escalate abnormal observations to the nurse.",
      "The nurse should escalate abnormal observations to the medical officer.",
    ],
    ["Discuss abnormal results with the pharmacist.", "Discuss abnormal results with the on-call registrar."],
    ["Contact the GP about abnormal results.", "Contact the haematologist about abnormal results."],
    // A condition is narrowed or replaced.
    ["Urgent review is needed only with seizures.", tremor],
    ["Urgent review is needed only for tremor, confusion or seizures.", tremor],
    ["Urgent review is needed for headache.", tremor],
    ["Urgent review is required if headache develops.", tremor],
    ["Seek immediate review for tremor or headache.", "Seek immediate review for tremor or confusion."],
    ["Escalation is required for sedation.", "Escalation is required for fever or sore throat."],
    ["Urgently review the patient with a rash.", "Urgently review the patient with a fever."],
    // The order is reversed.
    ["Take the blood sample after the morning dose.", "Take the blood sample before the morning dose."],
    ["Repeat observations before sedation.", "Repeat observations after sedation."],
  ])("refuses %j", (claim, content) => {
    expect(supported(claim, content)).toBe(false);
  });
});

describe("a faithful instruction stays supported", () => {
  it.each([
    [doctor, doctor],
    ["Escalate any side effect causing distress to the treating doctor.", doctor],
    ["Any side effect causing distress should be escalated to the medical officer.", doctor],
    [
      "Escalate abnormal observations to the medical officer.",
      "The nurse should escalate abnormal observations to the medical officer.",
    ],
    [
      "Nursing staff should escalate abnormal observations to the medical officer.",
      "The nurse should escalate abnormal observations to the medical officer.",
    ],
    [
      "Notify the consultant psychiatrist of abnormal blood results.",
      "The consultant psychiatrist must be notified of any abnormal blood results.",
    ],
    [
      "The consultant should be contacted about abnormal blood results.",
      "Contact the duty consultant about any abnormal blood results.",
    ],
    [
      "Escalate abnormal results to the doctor, and the nurse should document the plan.",
      "Escalate abnormal results to the treating doctor. The nurse should document the plan.",
    ],
    [
      "Discuss abnormal results with the haematologist or consultant.",
      "Abnormal results should be discussed with the consultant or haematologist.",
    ],
    ["Urgent review is needed for tremor or confusion.", tremor],
    ["Urgent review is needed if the patient has seizures.", tremor],
    ["Urgent review is required when tremor, confusion or seizures develop.", tremor],
    ["Use restraint only as a last resort.", "Restraint should be used only as a last resort."],
    ["Take the blood sample before the morning dose.", "Take the blood sample prior to the morning dose."],
    ["Repeat observations after sedation.", "Repeat observations after sedation and before transfer."],
  ])("keeps %j", (claim, content) => {
    expect(supported(claim, content)).toBe(true);
  });
});
