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
    ["Notify the nurse of any fall.", "The doctor should be notified by the nurse of any fall."],
    ["Any fall should be escalated to the nurse.", "Any fall should be escalated to the doctor by the nurse."],
    ["Ensure the nurse is notified of a red blood result.", "Ensure the consultant is notified of a red blood result."],
    [
      "The duty nurse has to be contacted about a red blood result.",
      "The duty doctor has to be contacted about a red blood result.",
    ],
    ["Tell the nurse about any muscle stiffness.", "Tell the doctor about any muscle stiffness."],
    ["Let the nurse know about any muscle stiffness.", "Let the doctor know about any muscle stiffness."],
    [
      "Seek urgent advice from the nurse about persistent tachycardia.",
      "Seek urgent advice from the consultant psychiatrist about persistent tachycardia.",
    ],
    ["Send abnormal blood results to the pharmacist.", "Send abnormal blood results to the treating psychiatrist."],
    ["Seclusion must be authorised by the nurse.", "Seclusion must be authorised by the consultant psychiatrist."],
    ["Refer patients with prolonged QTc to neurology.", "Refer patients with prolonged QTc to cardiology."],
    ["Call the doctor if headache develops.", "Call the doctor if stiffness develops."],
    ["Urgent review is needed just for seizures.", tremor],
    ["Obtain consent after ECT.", "Obtain consent before ECT."],
    ["Take the lithium level 12 hours before the dose.", "Take the lithium level 12 hours after the last dose."],
    ["Escalate abnormal results to the consultant.", "Escalate abnormal results to the consultant pharmacist."],
    ["Contact the doctor if the patient is hypertensive.", "Contact the doctor if hypotension occurs."],
    ["Contact the doctor if mania develops.", "Contact the doctor if many doses are missed."],
    ["Record blood pressure before and after each dose.", "Record blood pressure before each dose."],
    ["Check blood pressure after doses.", "Check blood pressure before each dose."],
    [
      "Take the lithium level before the evening dose.",
      "Take the lithium level 12 hours after the evening dose and before the morning dose.",
    ],
    [
      "Give the medicine after the blood test.",
      "Give the medicine after the blood pressure check and before the blood test.",
    ],
    [
      "Take the lithium level after the morning dose.",
      "Take the lithium level 12 hours after the dose and before the morning dose.",
    ],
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
    ["Any fall should be escalated to the doctor by the nurse.", "The nurse should escalate any fall to the doctor."],
    [
      "The doctor must be informed by nursing staff of any missed dose.",
      "Nursing staff must inform the doctor of any missed dose.",
    ],
    ["Record blood pressure before each dose.", "Record blood pressure before and after each dose."],
    ["Refer patients with prolonged QTc to a cardiologist.", "Refer patients with prolonged QTc to cardiology."],
    ["Refer the patient to social work.", "Refer the patient to the social worker."],
    [
      "Escalate abnormal ECG results to the consultant psychiatrist.",
      "Abnormal ECG results should be escalated to the treating consultant.",
    ],
    [
      "Monitoring is required for two hours following the injection.",
      "Monitoring is required for two hours after the injection.",
    ],
    ["Urgent review is needed when tremor, confusion or seizures are seen.", tremor],
    [
      "The nurse must ensure the doctor is notified of any fall.",
      "The nurse must ensure the doctor is notified of any fall.",
    ],
    ["Notify the doctor of any fall.", "The nurse must ensure the doctor is notified of any fall."],
    ["Notify the doctor if the patient is drowsy.", "Notify the doctor if drowsiness occurs."],
    ["Urgent review is needed for dizziness.", "Urgent review is needed if the patient is dizzy or faint."],
    ["Contact the doctor if the patient is hypotensive.", "Contact the doctor if hypotension occurs."],
    ["Notify the doctor if the patient is breathless.", "Notify the doctor of any breathlessness."],
    ["Contact the doctor if muscles are rigid.", "Contact the doctor if muscle rigidity occurs."],
    ["Contact the doctor if the patient is suicidal.", "Contact the doctor if suicidality is present."],
    ["Contact the doctor if results are abnormal.", "Contact the doctor if blood results show abnormalities."],
    ["Contact the doctor if the patient is unsteady.", "Contact the doctor if unsteadiness occurs."],
    [
      "Take the lithium level 12 hours after the last dose.",
      "Take the lithium level 12 hours after the last dose and before the morning dose.",
    ],
    [
      "Check blood pressure after the first dose.",
      "Check blood pressure before the first dose and after the first dose.",
    ],
    ["Repeat observations after restraint ends.", "Repeat observations before restraint and after restraint ends."],
    [
      "Check lipids three months after starting treatment.",
      "Check lipids before treatment and three months after starting.",
    ],
    [
      "Check bloods four weeks after starting clozapine.",
      "Check bloods before clozapine and four weeks after starting.",
    ],
    ["Contact the doctor if the patient is manic.", "Contact the doctor if mania develops."],
    ["Contact the doctor if doses are missed.", "Contact the doctor if a dose is missed."],
    ["Contact the doctor if the temperature rises.", "Contact the doctor if there is a rise in temperature."],
    [
      "Take the lithium level before the morning dose.",
      "Take the lithium level 12 hours after the evening dose and before the morning dose.",
    ],
    ["Contact the doctor if creatinine is rising.", "Contact the doctor if creatinine rises."],
    [
      "Check blood pressure before and after the first dose.",
      "Check blood pressure before the first dose and one hour after the dose.",
    ],
  ])("keeps %j", (claim, content) => {
    expect(supported(claim, content)).toBe(true);
  });
});
