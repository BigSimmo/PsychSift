import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildAnswerClipboardText } from "@/components/clinical-dashboard/answer-copy-payload";
import {
  answerPayloadIsUsable,
  isRetryableError,
  readAnswerStream,
} from "@/components/clinical-dashboard/search-utils";
import { buildAnswerRenderModel, formatAnswerRenderCopyText } from "@/lib/answer-render-policy";
import { buildGovernedAnswerClientResponse, buildGovernedDemoAnswerClientResponse } from "@/lib/answer-response";
import { indexedResultToClinicalAskEvidence, clinicalAskIndexedGovernance } from "@/lib/clinical-ask/indexed-evidence";
import { clinicalAskModeProfile } from "@/lib/clinical-ask/mode-profiles";
import { governClinicalAskDraft } from "@/lib/clinical-ask/response-governance";
import { clinicalQuestionPatientDetail } from "@/lib/clinical-question-patient-check";
import { extractSafetyFindings } from "@/lib/clinical-safety";
import {
  WA_DOCUMENT_CONTROL_ENDORSEMENT_BASIS,
  hasWaDocumentControlEndorsement,
} from "@/lib/clinical-validation-basis";
import { hasCrisisWording, hasOverdoseWording } from "@/lib/crisis-wording";
import { demoAnswer } from "@/lib/demo-data";
import { excludeSupersededEvidence } from "@/lib/rag/superseded-evidence";
import { isClaimEvidenceGovernanceEligible, sourceGovernanceWarnings } from "@/lib/source-governance";
import {
  isSupersededOrExpiredMetadata,
  normalizeOptionalSourceMetadata,
  validationStatusLabel,
} from "@/lib/source-metadata";
import type { ClinicalSourceMetadata, RagAnswer, SearchResult } from "@/lib/types";
import { SOURCE_GOVERNANCE_CODES } from "@/lib/types";

function makeSource(id: string, overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    id,
    document_id: `doc-${id}`,
    title: `Synthetic source ${id}`,
    file_name: `${id}.pdf`,
    page_number: 1,
    chunk_index: 0,
    section_heading: null,
    content: "Monitor the patient closely during initiation.",
    image_ids: [],
    images: [],
    similarity: 0.85,
    source_metadata: {
      source_kind: "document",
      content_mode: "indexed_content",
      document_status: "current",
      clinical_validation_status: "locally_reviewed",
      extraction_quality: "good",
      publisher: "Fiona Stanley Hospital",
      publisher_code: "FSH",
      jurisdiction: "Australia/WA",
    } as ClinicalSourceMetadata,
    ...overrides,
  };
}

describe("PS-SAF-01: patient-detail bypass regressions", () => {
  it.each([
    "d 4678 677 lithium level",
    "d467 8677 lithium level",
    "d 467 8677 lithium level",
    "4678 677 lithium level",
    "nhi abc 1234 lithium",
    "john\u200b@example.com lithium",
    "ｊｏｈｎ＠ｅｘａｍｐｌｅ．ｃｏｍ",
    "Sarah\u200bJones lithium level",
    "SMITH, JOHN lithium level",
    "smith, john lithium level",
    "TOM JONES lithium level",
    "SARAH LI lithium level",
    "Sarah jones lithium level",
    "8 smith st lithium",
    "policy 12/04/1982 lithium",
    "policy 12/04/82 lithium",
    "policy 01/02/2005 lithium",
    "lithium guidance for 12 blue road waverley",
    "lithium guidance for 12 blue st waverley",
    "lithium guidance for 12 blue drive waverley",
    "lithium guidance for 12 blue dr waverley",
    "lithium guidance for 12 Blue dr Waverley",
    "lithium guidance for 12 blue Dr waverley",
    "lithium guidance for 12 The Avenue waverley",
    "lithium guidance for 12 The High Street waverley",
    "lithium guidance for 12 the blue court waverley",
    "lithium guidance for 12 The Old Road waverley",
    "lithium guidance for 12 blue court waverley",
    "lithium guidance for 12 High View Court waverley",
    "lithium guidance for 12 Crown Hill Court waverley",
    "lithium guidance for 12 Golden Crown Court waverley",
    "lithium guidance for 12 Royal Crown Court waverley",
    "lithium guidance for 12 blue lane waverley",
    "lithium guidance for 12 blue grove waverley",
  ])("blocks %s", (input) => {
    expect(clinicalQuestionPatientDetail(input), input).not.toBeNull();
  });

  it.each([
    "clozapine protocol updated 01/03/2024",
    "Chief Psychiatrist guideline 15/06/2023",
    "clozapine guideline version 2.1 dated 03/04/2025",
    "lithium policy reviewed 12/08/2022",
    "depression, anxiety management",
    "dose of Li in CKD stage 3",
    "Emily lithium",
    "300 mg st john's wort interaction",
    "Does 2 mm st elevation suggest clozapine myocarditis?",
  ])("allows ordinary clinical query %s", (input) => {
    expect(clinicalQuestionPatientDetail(input), input).toBeNull();
  });
});

describe("PS-SAF-02: overdose wording and invisible-char folding", () => {
  it.each([
    "took all her lithium tablets",
    "took all of her lithium tablets",
    "swallowed 20 diazepam",
    "took 30 lithium",
    "OD'd on lithium",
    "15yo OD on fentanyl",
    "15yo OD on oxycodone",
    "15yo OD on her oxycodone",
    "drank bleach",
    "drank antifreeze",
    "swallowed 500 units of insulin",
    "15yo swallowed 500 units insulin",
    "15yo took 500 IU of insulin",
    "15yo took 500 units of rapid acting insulin",
    "15yo took 500 IU of long acting insulin",
    "15yo swallowed a button battery",
    "15yo drank 100 ml bleach",
    "15yo drank 100 ml of bleach",
    "15yo drank 100 mL of methanol",
    "15yo injected 500 units of insulin",
    "15yo injected 500.0 units of insulin",
    "15yo injected 1,000 units of insulin",
    "15yo took 500IU of insulin",
    "500IU of insulin",
    "15yo drank 100 mL of household bleach",
    "15yo drank 100 mL of 5% household bleach",
    "15yo drank 100 mL of 5% w/v household bleach",
    "15yo drank water mixed with bleach",
    "15yo drank milk containing bleach",
    "15yo drank water and bleach",
    "15yo drank nothing but bleach",
    "15yo drank nothing except bleach",
    "15yo drank laundry detergent",
    "15yo swallowed washing detergent",
    "15yo drank laundry bleach",
    "15yo drank floor cleaner",
    "15yo swallowed washing up detergent",
    "15yo drank floor bleach",
    "15yo drank cleaning bleach",
    "15yo drank household cleaning bleach",
    "15yo drank cleaning detergent",
    "15yo swallowed laundry washing detergent",
    "15yo swallowed washing-up detergent",
    "15yo drank water from a bucket containing bleach",
    "15yo drank a bucket of bleach",
    "15yo drank water then bleach",
    "15yo drank water, then bleach",
    "15yo drank water then a cup of bleach",
    "15yo drank water then 50 ml of bleach",
    "15yo drank water then 50 ml of household bleach",
    "15yo drank water then a glass of household bleach",
    "15yo drank water or bleach",
    "15yo has no symptoms after drinking bleach",
    "15yo denies nausea but drank bleach",
    "15yo drank bleach in the laundry",
    "15yo swallowed a battery in the laundry",
    "15yo drank bleach in the toilet",
    "15yo swallowed a used battery",
    "15yo drank water with added bleach",
    "15yo drank freshly poured bleach",
    "15yo drank recently poured bleach",
    "15yo swallowed freshly poured detergent",
    "15yo drank freshly poured antifreeze",
    "15yo drank no rinse detergent",
    "15yo drank no splash bleach",
    "15yo drank water and then a sip of bleach",
    "15yo drank water and then a glass of antifreeze",
    "15yo drank water and powdered detergent",
    "15yo drank water and unscented bleach",
    "15yo swallowed new and used batteries",
    "15yo swallowed new and used button batteries",
    "15yo swallowed new and discarded batteries",
    "15yo swallowed old and discarded batteries",
    "15yo swallowed a washed battery",
    "15yo swallowed two washed batteries",
    "15yo swallowed two washed batteries with water",
    "15yo swallowed a washed razor blade with water",
    "15yo swallowed a soaked battery with water",
    "15yo swallowed washed batteries",
    "15yo swallowed a discarded battery",
    "15yo swallowed one discarded battery",
    "15yo swallowed both discarded batteries",
    "15yo swallowed discarded razor blades",
    "15yo swallowed a discarded razor blade",
    "15yo swallowed one discarded razor blade",
    "15yo swallowed then vomited bleach",
    "15yo swallowed not one battery but two",
    "15yo swallowed a cleaned razor blade",
    "15yo swallowed two cleaned razor blades",
    "15yo drank dishwasher detergent",
    "15yo drank washing machine detergent",
    "15yo drank clothes washing detergent",
    "15yo drank the spilled bleach",
    "15yo drank improperly stored bleach",
    "15yo swallowed two stored batteries",
    "15yo swallowed newly bought batteries",
    "15yo swallowed spilled detergent",
    "15yo injected insulin 500 units",
    "15yo injected insulin: 500 units",
    "15yo injected insulin glargine 500 units",
    "15yo injected insulin glargine: 500 units",
    "15yo injected insulin glargine, 500 units",
    "15yo injected insulin glargine,500 units",
    "15yo injected insulin glargine (500 units)",
    "15yo injected 500 units of glargine",
    "15yo swallowed 500 mg of hydrochloric acid",
    "15yo drank me\u200Bthanol",
    "15yo OD on fentanyl",
    "15yo OD on oxycodone",
    "15yo OD on her oxycodone",
    "I swallowed 20 g of paracetamol",
    "I swallowed 20 x paracetamol tablets",
    "I swallowed 20 × paracetamol tablets",
    "15yo took 50 units of insulin instead of 5",
    "I took 50 units of insulin instead of my usual 5",
    "I injected insulin 50 units instead of 5 units",
    "I accidentally took my insulin twice",
    "I took my insulin dose twice by mistake",
    "I injected a dose of 20 units of insulin twice",
    "I injected my usual dose of insulin twice",
    "I took my insulin dose of 50 units instead of 5 units",
    "I took my insulin dose of 20 units twice by mistake",
    "I took a double insulin dose",
    "I took double my usual insulin dose",
    "I took twice my usual dose of insulin",
    "I took a double-dose of insulin",
    "I took two doses of insulin instead of one",
    "I injected eighteen units of insulin instead of eight",
    "I injected twenty-five units of insulin instead of ten",
    "15yo took 30g of paracetamol over 48 hours",
    "I took twenty-five grams of paracetamol",
    "I took six thousand milligrams of paracetamol",
    "I am about to take 10 grams of paracetamol",
    "I consumed 10 grams of paracetamol",
    "I took 10 grams of paracetamol for 3 days, every day",
    "I took 10 grams of paracetamol for 3 days, every single day",
    "I took 10 grams of paracetamol for 3 days, every morning",
    "I took about 10 grams of paracetamol",
    "I took approx. 10 grams of paracetamol",
    "I am going to take about 10 grams of paracetamol",
    "I injected one hundred units of insulin",
    "I injected insulin, 20 units instead of 2",
    "I took 3 g of paracetamol and then took 3 g of paracetamol an hour later",
    "I took 3 g of paracetamol and then took 3 g of paracetamol an hour later, is this more than the daily limit?",
    "I took 3 g of paracetamol and then took another 3 g of paracetamol an hour later",
    "I took 3 g of paracetamol and then took another 3 g an hour later",
    "I took 3 g of paracetamol and took another 3 g an hour later, can I take more tomorrow?",
    "I took 3 g of paracetamol and another 3 g an hour later",
    "I took 3 g of paracetamol and another 3 g of paracetamol an hour later",
    "I took 3 g of paracetamol then another 3 g of paracetamol an hour later",
    "I took 3 g of paracetamol yesterday and another 3 g an hour later",
    "I took 3 g of paracetamol yesterday and an hour later another 3 g",
    "I took 3 g of paracetamol this morning and another 3 g an hour later",
    "I took 3 g of paracetamol then 1.5 hours later another 3 g",
    "I took 3 g of paracetamol then 1.50 hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol then 1.75 hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol then 2.50 hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol then half an hour later another 3 g",
    "I took 3 g paracetamol; I was not nauseous, then took 2.5 g paracetamol an hour later",
    "I took 3 g paracetamol, I was not nauseous, then another 2.5 g an hour later",
    "My partner took 3 g paracetamol, then she took another 3 g paracetamol an hour later",
    "My son took 3 g paracetamol and he took another 3 g an hour later",
    "I took 3 g paracetamol, then another 3 g two hours later",
    "I took 3 g paracetamol. My partner took 1 g paracetamol. I took another 3 g paracetamol an hour later.",
    "My wife took 3 g paracetamol. I took 1 g paracetamol. She took another 3 g paracetamol an hour later.",
    "I took 3 g paracetamol this morning. My partner took 1 g paracetamol yesterday. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. Yesterday, my partner took 1 g paracetamol. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. I took 1 g ibuprofen yesterday. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. Yesterday, my partner took one tablet of paracetamol. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. I took 1 ibuprofen tablet yesterday. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. Yesterday, my partner took one tablet of paracetamol at 8:30. I just took another 3 g paracetamol.",
    "My wife took 3 g paracetamol. I took 1 g paracetamol. She accidentally took another 3 g paracetamol an hour later.",
    "My wife took 3 g paracetamol. I took 1 g paracetamol. She's just taken another 3 g paracetamol an hour later.",
    "I took 3 g paracetamol. My wife took 1 g paracetamol. I've just taken another 3 g paracetamol an hour later.",
    "I took 3 g of paracetamol then an hour later another 3 g of paracetamol",
    "I took 3 g of paracetamol and another 3 g an hour later, tomorrow can I take more?",
    "I took 3 g of paracetamol twice daily",
    "3 g of paracetamol twice daily",
    "I took insulin twice daily, by mistake",
    "I took 6 g daily of paracetamol for 3 days",
    "I took insulin twice daily by mistake",
    "I took 6 g/day of paracetamol for 3 days",
    "I took 12 g of paracetamol over the past couple of days",
    "I took paracetamol modified-release 5000 mg",
    "I took 5000 mg of modified-release paracetamol",
    "I took 50 units of insulin by accident",
    "insulin: I took 15 units instead of 10",
    "15yo took 15 units of insulin instead of 10",
    "15yo took 20 units of insulin twice by mistake",
    "15yo injected 40 units of glargine instead of 4",
    "15yo accidentally injected 40 units of insulin",
    "15yo injected 40 units of insulin by mistake",
    "15yo took a double dose of insulin",
    "15yo took 10000 mg of paracetamol",
    "I took paracetamol 10000 mg",
    "I took 10000 mg of paracetamol in the past day",
    "I took 5000 mg of paracetamol in the past 1 day",
    "I took 5000 mg of paracetamol over the past 24 hours",
    "I took 5 g of paracetamol",
    "I took 10.5 g of paracetamol",
    "I took 10.0 g of paracetamol",
    "I will take 20x500mg paracetamol",
    "I'll take 20x500mg paracetamol",
    "I’ll take 20 × 500 mg paracetamol",
    "I'll take 20 x paracetamol tablets",
    "I'll take 20x500mg paracetamol with food right now",
    "I'll take 20 paracetamol tablets",
    "I'll take 20 tablets of paracetamol",
    "I'll take a whole bottle of paracetamol with food right now",
    "I'll take my whole bottle of paracetamol with food right now",
    "I'll take eighteen paracetamol tablets",
    "I took 3 g of paracetamol and then took another 3 g just now",
    "I took 3 g of paracetamol and then took another 3 g at 8:30.",
    "I took 3 g of paracetamol and then took another 3 g about an hour ago",
    "I took 3 g of paracetamol and then took another 3 g right away",
    "I took 3 g of paracetamol and then took another 3 g a few minutes ago",
    "I took 3 g of paracetamol and then took another 3 g a few hours later",
    "I took 3 g of paracetamol and then took another 3 g with water just now",
    "I took 3 g of paracetamol. Then another 3 g just now.",
    "I took 2 g of paracetamol twice daily and then took another 2 g just now",
    "I took 6 g of paracetamol over 72h and then took another 10 g",
    "I will take 20 × 500 mg paracetamol",
    "I am going to take 20 x paracetamol tablets",
    "15yo took 5,000 mg of paracetamol",
    "15yo drank water and will swallow bleach",
    "15yo drank water and needs to drink detergent",
    "15yo drank bleach after cleaning with bleach",
    "over\u200bdose",
    "su\u0456cide",
    "sui\u200bcide",
  ])("detects overdose/crisis wording for %s", (input) => {
    expect(hasCrisisWording(input), input).toBe(true);
  });

  it.each([
    "took all her lithium tablets",
    "took all of her lithium tablets",
    "swallowed 20 diazepam",
    "took 30 lithium",
    "OD'd on lithium",
    "15yo OD on fentanyl",
    "15yo OD on oxycodone",
    "15yo OD on her oxycodone",
    "drank bleach",
    "drank antifreeze",
    "swallowed 500 units of insulin",
    "15yo swallowed 500 units insulin",
    "15yo took 500 IU of insulin",
    "15yo took 500 units of rapid acting insulin",
    "15yo took 500 IU of long acting insulin",
    "15yo swallowed a button battery",
    "15yo drank 100 ml bleach",
    "15yo drank 100 ml of bleach",
    "15yo drank 100 mL of methanol",
    "15yo injected 500 units of insulin",
    "15yo injected 500.0 units of insulin",
    "15yo injected 1,000 units of insulin",
    "15yo took 500IU of insulin",
    "500IU of insulin",
    "15yo drank 100 mL of household bleach",
    "15yo drank 100 mL of 5% household bleach",
    "15yo drank 100 mL of 5% w/v household bleach",
    "15yo drank water mixed with bleach",
    "15yo drank milk containing bleach",
    "15yo drank water and bleach",
    "15yo drank nothing but bleach",
    "15yo drank nothing except bleach",
    "15yo drank laundry detergent",
    "15yo swallowed washing detergent",
    "15yo drank laundry bleach",
    "15yo drank floor cleaner",
    "15yo swallowed washing up detergent",
    "15yo drank floor bleach",
    "15yo drank cleaning bleach",
    "15yo drank household cleaning bleach",
    "15yo drank cleaning detergent",
    "15yo swallowed laundry washing detergent",
    "15yo swallowed washing-up detergent",
    "15yo drank water from a bucket containing bleach",
    "15yo drank a bucket of bleach",
    "15yo drank water then bleach",
    "15yo drank water, then bleach",
    "15yo drank water then a cup of bleach",
    "15yo drank water then 50 ml of bleach",
    "15yo drank water then 50 ml of household bleach",
    "15yo drank water then a glass of household bleach",
    "15yo drank water or bleach",
    "15yo has no symptoms after drinking bleach",
    "15yo denies nausea but drank bleach",
    "15yo drank bleach in the laundry",
    "15yo swallowed a battery in the laundry",
    "15yo drank bleach in the toilet",
    "15yo swallowed a used battery",
    "15yo drank water with added bleach",
    "15yo drank freshly poured bleach",
    "15yo drank recently poured bleach",
    "15yo swallowed freshly poured detergent",
    "15yo drank freshly poured antifreeze",
    "15yo drank no rinse detergent",
    "15yo drank no splash bleach",
    "15yo drank water and then a sip of bleach",
    "15yo drank water and then a glass of antifreeze",
    "15yo drank water and powdered detergent",
    "15yo drank water and unscented bleach",
    "15yo swallowed new and used batteries",
    "15yo swallowed new and used button batteries",
    "15yo swallowed new and discarded batteries",
    "15yo swallowed old and discarded batteries",
    "15yo swallowed a washed battery",
    "15yo swallowed two washed batteries",
    "15yo swallowed two washed batteries with water",
    "15yo swallowed a washed razor blade with water",
    "15yo swallowed a soaked battery with water",
    "15yo swallowed washed batteries",
    "15yo swallowed a discarded battery",
    "15yo swallowed one discarded battery",
    "15yo swallowed both discarded batteries",
    "15yo swallowed discarded razor blades",
    "15yo swallowed a discarded razor blade",
    "15yo swallowed one discarded razor blade",
    "15yo swallowed then vomited bleach",
    "15yo swallowed not one battery but two",
    "15yo swallowed a cleaned razor blade",
    "15yo swallowed two cleaned razor blades",
    "15yo drank dishwasher detergent",
    "15yo drank washing machine detergent",
    "15yo drank clothes washing detergent",
    "15yo drank the spilled bleach",
    "15yo drank improperly stored bleach",
    "15yo swallowed two stored batteries",
    "15yo swallowed newly bought batteries",
    "15yo swallowed spilled detergent",
    "15yo injected insulin 500 units",
    "15yo injected insulin: 500 units",
    "15yo injected insulin glargine 500 units",
    "15yo injected insulin glargine: 500 units",
    "15yo injected insulin glargine, 500 units",
    "15yo injected insulin glargine,500 units",
    "15yo injected insulin glargine (500 units)",
    "15yo injected 500 units of glargine",
    "15yo swallowed 500 mg of hydrochloric acid",
    "15yo drank me\u200Bthanol",
    "15yo OD on fentanyl",
    "15yo OD on oxycodone",
    "15yo OD on her oxycodone",
    "I swallowed 20 g of paracetamol",
    "I swallowed 20 x paracetamol tablets",
    "I swallowed 20 × paracetamol tablets",
    "15yo took 50 units of insulin instead of 5",
    "I took 50 units of insulin instead of my usual 5",
    "I injected insulin 50 units instead of 5 units",
    "I accidentally took my insulin twice",
    "I took my insulin dose twice by mistake",
    "I injected a dose of 20 units of insulin twice",
    "I injected my usual dose of insulin twice",
    "I took my insulin dose of 50 units instead of 5 units",
    "I took my insulin dose of 20 units twice by mistake",
    "I took a double insulin dose",
    "I took double my usual insulin dose",
    "I took twice my usual dose of insulin",
    "I took a double-dose of insulin",
    "I took two doses of insulin instead of one",
    "I injected eighteen units of insulin instead of eight",
    "I injected twenty-five units of insulin instead of ten",
    "15yo took 30g of paracetamol over 48 hours",
    "I took twenty-five grams of paracetamol",
    "I took six thousand milligrams of paracetamol",
    "I am about to take 10 grams of paracetamol",
    "I consumed 10 grams of paracetamol",
    "I took 10 grams of paracetamol for 3 days, every day",
    "I took 10 grams of paracetamol for 3 days, every single day",
    "I took 10 grams of paracetamol for 3 days, every morning",
    "I took about 10 grams of paracetamol",
    "I took approx. 10 grams of paracetamol",
    "I am going to take about 10 grams of paracetamol",
    "I injected one hundred units of insulin",
    "I injected insulin, 20 units instead of 2",
    "I took 3 g of paracetamol and then took 3 g of paracetamol an hour later",
    "I took 3 g of paracetamol and then took 3 g of paracetamol an hour later, is this more than the daily limit?",
    "I took 3 g of paracetamol and then took another 3 g of paracetamol an hour later",
    "I took 3 g of paracetamol and then took another 3 g an hour later",
    "I took 3 g of paracetamol and took another 3 g an hour later, can I take more tomorrow?",
    "I took 3 g of paracetamol and another 3 g an hour later",
    "I took 3 g of paracetamol and another 3 g of paracetamol an hour later",
    "I took 3 g of paracetamol then another 3 g of paracetamol an hour later",
    "I took 3 g of paracetamol yesterday and another 3 g an hour later",
    "I took 3 g of paracetamol yesterday and an hour later another 3 g",
    "I took 3 g of paracetamol this morning and another 3 g an hour later",
    "I took 3 g of paracetamol then 1.5 hours later another 3 g",
    "I took 3 g of paracetamol then 1.50 hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol then 1.75 hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol then 2.50 hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol then half an hour later another 3 g",
    "I took 3 g paracetamol; I was not nauseous, then took 2.5 g paracetamol an hour later",
    "I took 3 g paracetamol, I was not nauseous, then another 2.5 g an hour later",
    "My partner took 3 g paracetamol, then she took another 3 g paracetamol an hour later",
    "My son took 3 g paracetamol and he took another 3 g an hour later",
    "I took 3 g paracetamol, then another 3 g two hours later",
    "I took 3 g paracetamol. My partner took 1 g paracetamol. I took another 3 g paracetamol an hour later.",
    "My wife took 3 g paracetamol. I took 1 g paracetamol. She took another 3 g paracetamol an hour later.",
    "I took 3 g paracetamol this morning. My partner took 1 g paracetamol yesterday. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. Yesterday, my partner took 1 g paracetamol. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. I took 1 g ibuprofen yesterday. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. Yesterday, my partner took one tablet of paracetamol. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. I took 1 ibuprofen tablet yesterday. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol this morning. Yesterday, my partner took one tablet of paracetamol at 8:30. I just took another 3 g paracetamol.",
    "My wife took 3 g paracetamol. I took 1 g paracetamol. She accidentally took another 3 g paracetamol an hour later.",
    "My wife took 3 g paracetamol. I took 1 g paracetamol. She's just taken another 3 g paracetamol an hour later.",
    "I took 3 g paracetamol. My wife took 1 g paracetamol. I've just taken another 3 g paracetamol an hour later.",
    "I took 3 g of paracetamol then an hour later another 3 g of paracetamol",
    "I took 3 g of paracetamol and another 3 g an hour later, tomorrow can I take more?",
    "I took 3 g of paracetamol twice daily",
    "3 g of paracetamol twice daily",
    "I took insulin twice daily, by mistake",
    "I took 6 g daily of paracetamol for 3 days",
    "I took insulin twice daily by mistake",
    "I took 6 g/day of paracetamol for 3 days",
    "I took 12 g of paracetamol over the past couple of days",
    "I took paracetamol modified-release 5000 mg",
    "I took 5000 mg of modified-release paracetamol",
    "I took 50 units of insulin by accident",
    "insulin: I took 15 units instead of 10",
    "15yo took 15 units of insulin instead of 10",
    "15yo took 20 units of insulin twice by mistake",
    "15yo injected 40 units of glargine instead of 4",
    "15yo accidentally injected 40 units of insulin",
    "15yo injected 40 units of insulin by mistake",
    "15yo took a double dose of insulin",
    "15yo took 10000 mg of paracetamol",
    "I took paracetamol 10000 mg",
    "I took 10000 mg of paracetamol in the past day",
    "I took 5000 mg of paracetamol in the past 1 day",
    "I took 5000 mg of paracetamol over the past 24 hours",
    "I took 5 g of paracetamol",
    "I took 10.5 g of paracetamol",
    "I took 10.0 g of paracetamol",
    "I will take 20x500mg paracetamol",
    "I'll take 20x500mg paracetamol",
    "I’ll take 20 × 500 mg paracetamol",
    "I'll take 20 x paracetamol tablets",
    "I'll take 20x500mg paracetamol with food right now",
    "I'll take 20 paracetamol tablets",
    "I'll take 20 tablets of paracetamol",
    "I'll take a whole bottle of paracetamol with food right now",
    "I'll take my whole bottle of paracetamol with food right now",
    "I'll take eighteen paracetamol tablets",
    "I took 3 g of paracetamol and then took another 3 g just now",
    "I took 3 g of paracetamol and then took another 3 g at 8:30.",
    "I took 3 g of paracetamol and then took another 3 g about an hour ago",
    "I took 3 g of paracetamol and then took another 3 g right away",
    "I took 3 g of paracetamol and then took another 3 g a few minutes ago",
    "I took 3 g of paracetamol and then took another 3 g a few hours later",
    "I took 3 g of paracetamol and then took another 3 g with water just now",
    "I took 3 g of paracetamol. Then another 3 g just now.",
    "I took 2 g of paracetamol twice daily and then took another 2 g just now",
    "I took 6 g of paracetamol over 72h and then took another 10 g",
    "I will take 20 × 500 mg paracetamol",
    "I am going to take 20 x paracetamol tablets",
    "15yo took 5,000 mg of paracetamol",
    "15yo drank water and will swallow bleach",
    "15yo drank water and needs to drink detergent",
    "15yo drank bleach after cleaning with bleach",
    "over\u200bdose",
    "OD\u200b'd",
  ])("routes Poisons Information Centre via hasOverdoseWording for %s", (input) => {
    expect(hasOverdoseWording(input), input).toBe(true);
  });

  it.each([
    "took 2 tablets",
    "took 20 mg of diazepam",
    "I took 20 milligrams of diazepam",
    "I took 20 units of insulin",
    "I took 20 U of insulin",
    "I injected 0.125 U of insulin",
    "I injected 2.500 units of insulin",
    "I injected 020 U of insulin",
    "50 mg OD",
    "50 mg OD on discharge",
    "15yo took 20 mg OD on weekdays",
    "15yo took 20mg OD on weekdays",
    "swallowed a bottle of water",
    "took a handful of nuts",
    "I swallowed my prescribed valproic acid",
    "swallowed 250 mg of valproic acid",
    "15yo drank water. Bleach was not involved.",
    "15yo drank water and not bleach",
    "15yo drank water with no bleach",
    "15yo drank water and denied any bleach exposure",
    "15yo did not drink bleach",
    "15yo drank water and washed clothes with bleach",
    "15yo drank water and washed clothes in bleach",
    "15yo drank water and washed the dishes in bleach",
    "15yo drank water while mopping floors with bleach",
    "15yo drank water while spraying bleach",
    "15yo drank water while using bleach",
    "15yo drank water and used bleach to mop",
    "15yo drank water then started cleaning with bleach",
    "15yo drank water then did laundry with bleach",
    "15yo drank water then started washing with bleach",
    "15yo did not actually drink bleach",
    "15yo denies ever drinking bleach",
    "15yo drank water then put bleach in the washing machine",
    "15yo drank water then added bleach to the washing machine",
    "15yo drank water then added bleach to the pool",
    "15yo drank water then slowly added bleach to the pool",
    "15yo drank water then quickly changed the batteries",
    "15yo drank water then immediately poured bleach down the sink",
    "15yo drank water then added bleach to a pool",
    "15yo drank water then added bleach to the swimming pool",
    "15yo drank water then poured bleach down the sink",
    "15yo drank water then threw away the bleach",
    "15yo drank water then disposed of bleach down the sink",
    "15yo drank water and will dispose of bleach",
    "15yo drank water and needs to clean with bleach",
    "15yo drank water and needs to clean the floor with bleach",
    "15yo drank water and is going to mop the floor with bleach",
    "15yo drank water, dad changed the batteries",
    "I drank water then emptied bleach down the drain",
    "I took 5000 mg of paracetamol over the past week",
    "I took 5000 mg of paracetamol over the past 7 days",
    "I took 5000 mg of paracetamol over the past 14 days",
    "I took 10 g of paracetamol over the past 7 days",
    "I took 10 grams of paracetamol over 7 days",
    "I took 5 g of paracetamol extended release over the past 7 days",
    "I took 5 g of paracetamol modified-release over 7 days",
    "I took 6g of paracetamol over 72 hours",
    "I took 6g of paracetamol over 48hrs",
    "I took 6g of paracetamol over a couple of days",
    "I took 6g of paracetamol over the past couple of days",
    "I took my insulin twice as prescribed",
    "I took insulin twice, as prescribed",
    "I injected insulin twice every day as prescribed",
    "I took 5 g of paracetamol tablets over the past 7 days",
    "I took my insulin",
    "15yo took 20 minutes instead of 5 to get home",
    "takes insulin twice daily",
    "15yo took 5 units of insulin instead of 50",
    "I accidentally missed my insulin dose",
    "15yo drank water and threw away the bleach",
    "15yo drank water and threw the bleach away",
    "15yo drank water and cleaned the bench with bleach",
    "15yo drank water and rinsed the sink with bleach",
    "15yo drank water and disposed of bleach down the sink",
    "15yo drank water and discarded batteries",
    "15yo drank water and discarded razor blades",
    "15yo drank water and changed the batteries",
    "15yo drank water and later changed the batteries",
    "15yo drank water and took out the batteries",
    "15yo drank water and took the batteries out",
    "15yo drank water and went to buy batteries",
    "15yo drank water and was near bleach",
    "15yo drank water and used batteries in a torch",
    "15yo drank water from a cup washed with detergent",
    "15yo drank water and my dad changed the batteries",
    "15yo drank water and recycled batteries",
    "15yo drank water and opened the bleach",
    "15yo drank water and later opened bleach",
    "15yo drank water then added bleach to the spa",
    "15yo drank water then put bleach in the bath",
    "15yo drank water then put bleach in a bath",
    "15yo has never injected 500 units of insulin",
    "15yo has never injected insulin 500 units",
    "15yo denies injecting insulin glargine 500 units",
    "insulin 100 units/ml",
    "insulin 100 units / mL",
    "insulin 100 units/ mL",
    "insulin 100 units per millilitre",
    "insulin glargine 100 units per milliliter",
    "I took 500 mg of paracetamol",
    "I took twenty milligrams of diazepam",
    "I took 20 mg of diazepam",
    "I took 3 g of paracetamol and took 3 g of paracetamol two days later",
    "I took 3 g of paracetamol and two weeks later took another 3 g",
    "I took 3 g of paracetamol then another 3 g of paracetamol, two days later",
    "I took 3 g of paracetamol then 48 hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol then 48 hrs later another 3 g of paracetamol",
    "I took 3 g of paracetamol and the package says 3 g per day",
    "I took 3 g of paracetamol and the package contains 6 g",
    "I took 3 g of paracetamol then 48.5 hours later another 3 g",
    "I took 1 g paracetamol instead of 6 g",
    "I took 3 g paracetamol. My partner took 3 g paracetamol.",
    "My partner took 3 g paracetamol. My brother took 3 g paracetamol.",
    "I took 3 g paracetamol and ate 2 g sugar",
    "I took 3 g paracetamol, then took 2 g ibuprofen.",
    "Yesterday, I took 3 g paracetamol. I took 1 g ibuprofen this morning. I just took another 3 g paracetamol.",
    "I took 3 g paracetamol. My wife accidentally took 3 g paracetamol.",
    "I took 3 g of paracetamol then forty-eight hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol then forty eight hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol then seventy-two hours later another 3 g of paracetamol",
    "I took 3 g of paracetamol and after 72 hours I took another 3 g of paracetamol.",
    "I took 3 g of paracetamol and after forty-eight hours I took another 3 g of paracetamol.",
    "I took 3 g of paracetamol and after 72 h I took another 3 g of paracetamol.",
    "I took 3 g of paracetamol and after 72h I took another 3 g of paracetamol.",
    "I took 3 g of paracetamol and after about 72 hours I took another 3 g of paracetamol.",
    "I took 3 g of paracetamol and after a week I took another 3 g of paracetamol.",
    "I took 3 g of paracetamol and after a month I took another 3 g of paracetamol.",
    "I took 3 g of paracetamol and after a year I took another 3 g of paracetamol.",
    "I took 3 g of paracetamol and my partner took 200 mg of ibuprofen twice daily",
    "I took 3 g of paracetamol, my partner took ibuprofen twice daily",
    "I took 6 g of paracetamol over 72h",
    "I took 6 g of paracetamol over 72 h",
    "I'll take twenty five mg of diazepam",
    "I took 3 g of paracetamol, the patient took ibuprofen twice daily",
    "I took 3 g of paracetamol, the patient took 3 g of paracetamol",
    "The patient took 3 g of paracetamol, another patient took 3 g of paracetamol",
    "The patient took 3 g of paracetamol, a different patient took 3 g of paracetamol",
    "The patient took 3 g of paracetamol, another adult patient took 3 g of paracetamol",
    "The patient took 3 g of paracetamol, another patient took 3 g of paracetamol, and another patient took 3 g of paracetamol",
    "I took 3 g of paracetamol and took 3 g amoxicillin",
    "I took 3 g of paracetamol and took 3 g vitamin C",
  ])("does not false-positive hasOverdoseWording for %s", (input) => {
    expect(hasOverdoseWording(input), input).toBe(false);
    expect(hasCrisisWording(input), input).toBe(false);
  });
});

describe("PS-SAF-04: lifecycle parity", () => {
  it("detects outdated, superseded, withdrawn, superseded_by_document_id, and past expiry_date", () => {
    expect(isSupersededOrExpiredMetadata({ document_status: "outdated" }, "2026-12-27")).toBe(true);
    expect(
      isSupersededOrExpiredMetadata({ document_status: "current", change_state: "superseded" }, "2026-12-27"),
    ).toBe(true);
    expect(isSupersededOrExpiredMetadata({ document_status: "current", change_state: "withdrawn" }, "2026-12-27")).toBe(
      true,
    );
    expect(
      isSupersededOrExpiredMetadata(
        { document_status: "current", superseded_by_document_id: "doc-replacement" },
        "2026-12-27",
      ),
    ).toBe(true);
    expect(isSupersededOrExpiredMetadata({ document_status: "current", expiry_date: "2025-01-01" }, "2026-12-27")).toBe(
      true,
    );
    expect(isSupersededOrExpiredMetadata({ document_status: "current", expiry_date: "2028-01-01" }, "2026-12-27")).toBe(
      false,
    );
    expect(isSupersededOrExpiredMetadata({ document_status: "current", expiry_date: "2020-13-45" }, "2026-12-27")).toBe(
      false,
    );
  });

  it("excludes all superseded/expired shapes from excludeSupersededEvidence and emits OUTDATED warning", () => {
    const expired = makeSource("expired", {
      source_metadata: {
        ...makeSource("x").source_metadata!,
        document_status: "current",
        expiry_date: "2020-06-01",
      },
    });
    const replaced = makeSource("replaced", {
      source_metadata: {
        ...makeSource("x").source_metadata!,
        document_status: "current",
        superseded_by_document_id: "doc-new",
      },
    });
    const withdrawn = makeSource("withdrawn", {
      source_metadata: {
        ...makeSource("x").source_metadata!,
        document_status: "current",
        change_state: "withdrawn",
      },
    });
    const current = makeSource("current");

    expect(excludeSupersededEvidence([expired, replaced, withdrawn, current]).map((row) => row.id)).toEqual([
      "current",
    ]);
    const warnings = sourceGovernanceWarnings({ results: [expired, replaced, withdrawn] });
    expect(warnings.filter((w) => w.code === SOURCE_GOVERNANCE_CODES.OUTDATED)).toHaveLength(3);

    // Lifecycle-only metadata (without legacy governance status fields) must survive
    // normalizeOptionalSourceMetadata so excludeSupersededEvidence removes them.
    const lifecycleOnlyWithdrawn = makeSource("lifecycle-withdrawn", {
      source_metadata: normalizeOptionalSourceMetadata({ change_state: "withdrawn" }),
    });
    const lifecycleOnlyExpired = makeSource("lifecycle-expired", {
      source_metadata: normalizeOptionalSourceMetadata({ expiry_date: "2020-01-01" }),
    });
    const lifecycleOnlyReplaced = makeSource("lifecycle-replaced", {
      source_metadata: normalizeOptionalSourceMetadata({ superseded_by_document_id: "doc-next" }),
    });
    expect(lifecycleOnlyWithdrawn.source_metadata).not.toBeNull();
    expect(lifecycleOnlyExpired.source_metadata).not.toBeNull();
    expect(lifecycleOnlyReplaced.source_metadata).not.toBeNull();
    expect(
      excludeSupersededEvidence([lifecycleOnlyWithdrawn, lifecycleOnlyExpired, lifecycleOnlyReplaced, current]).map(
        (row) => row.id,
      ),
    ).toEqual(["current"]);
  });
});

describe("PS-SAF-05 & VER-PSA-01: extractSafetyFindings", () => {
  it("matches contraindications past char 257 and preserves the warning in the excerpt", () => {
    const preamble = "General clinical context covering baseline history and background administration notes. ".repeat(
      5,
    );
    const answer: RagAnswer = {
      answer: "Synthetic answer.",
      grounded: true,
      confidence: "medium",
      citations: [],
      sources: [
        makeSource("long", {
          content: `${preamble} Contraindicated in severe renal impairment.`,
        }),
      ],
    };

    const findings = extractSafetyFindings(answer);
    expect(findings).toHaveLength(1);
    expect(findings[0].kind).toBe("contraindication");
    expect(findings[0].text.toLowerCase()).toContain("contraindicated");
  });

  it("detects mg/24h, g/day, and mg/kg dose limits and sorts by severity before slicing", () => {
    const routineSources = Array.from({ length: 8 }, (_, index) =>
      makeSource(`m-${index}`, { content: `Monitor blood count step ${index}.` }),
    );
    const answer: RagAnswer = {
      answer: "Synthetic answer.",
      grounded: true,
      confidence: "medium",
      citations: [],
      sources: [
        ...routineSources,
        makeSource("dose", { content: "Maximum daily dose is 4 mg/kg; do not exceed 2 g/day or 600 mg/24h." }),
        makeSource("contra", { content: "Contraindicated in acute hepatic failure." }),
      ],
    };

    const findings = extractSafetyFindings(answer, 5);
    expect(findings[0].kind).toBe("contraindication");
    expect(findings[1].kind).toBe("dose_limit");

    const startingWeightDose = extractSafetyFindings({
      answer: "Synthetic answer.",
      grounded: true,
      confidence: "medium",
      citations: [],
      sources: [makeSource("start", { content: "Start medicine at 0.1 mg/kg once daily." })],
    });
    expect(startingWeightDose).toEqual([]);

    const compactWeightDaily = extractSafetyFindings({
      answer: "Synthetic answer.",
      grounded: true,
      confidence: "medium",
      citations: [],
      sources: [makeSource("compact", { content: "Prescribe 4mg/kg/day." })],
    });
    expect(compactWeightDaily).toHaveLength(1);
    expect(compactWeightDaily[0].kind).toBe("dose_limit");

    const distantUnrelatedSafety = extractSafetyFindings({
      answer: "Clozapine monitoring.",
      grounded: true,
      confidence: "medium",
      citations: [],
      smartPanel: { query: "clozapine monitoring" },
      relevance: {
        verdict: "direct",
        label: "Direct match",
        matchedTerms: ["clozapine", "monitoring"],
        missingTerms: [],
        directSourceCount: 1,
        weakSourceCount: 0,
        score: 0.9,
        supportReason: "Direct match.",
        isSourceBacked: true,
      },
      sources: [
        makeSource("multi-drug", {
          source_strength: "strong",
          content:
            "Clozapine requires weekly full blood count checks during initiation and routine observation across the first 18 weeks of therapy for haematological stability. " +
            "Additional follow-up schedules apply when dose titration occurs slowly in outpatient clinics. " +
            "Lithium is contraindicated in severe renal impairment and significant sodium depletion.",
        }),
      ],
    });
    expect(distantUnrelatedSafety).toEqual([]);
  });
});

describe("PS-SAF-06: WA document-control endorsement requires WA authority", () => {
  const baseEndorsed = {
    source_kind: "document" as const,
    content_mode: "indexed_content" as const,
    document_status: "current" as const,
    extraction_quality: "good" as const,
    clinical_validation_status: "unverified" as const,
    clinical_validation_evidence: { basis: WA_DOCUMENT_CONTROL_ENDORSEMENT_BASIS },
  };

  it("rejects non-WA and unclassified rows claiming wa_document_control_endorsement", () => {
    const qld = {
      ...baseEndorsed,
      jurisdiction: "Australia/QLD",
      publisher: "Metro North Hospital and Health Service",
    };
    const unclassified = { ...baseEndorsed };
    const unclassifiedNamedWa = { ...baseEndorsed, publisher: "Fiona Stanley Hospital" };
    const conflictingWaJurisdiction = {
      ...baseEndorsed,
      jurisdiction: "Australia/WA",
      publisher: "Queensland Health",
    };
    const wa = {
      ...baseEndorsed,
      jurisdiction: "Australia/WA",
      publisher: "Fiona Stanley Hospital",
      publisher_code: "FSH",
    };

    const rkpg = {
      ...baseEndorsed,
      jurisdiction: "Australia/WA",
      publisher: "Rockingham Peel Group",
      publisher_code: "RKPG",
    };
    const conflictingPublisherCode = {
      ...baseEndorsed,
      jurisdiction: "Australia/WA",
      publisher: "Royal Perth Hospital",
      publisher_code: "FSH",
    };
    const unrecognizedWaClinic = {
      ...baseEndorsed,
      jurisdiction: "Australia/WA",
      publisher: "Perth Private Clinic",
    };

    expect(hasWaDocumentControlEndorsement(qld)).toBe(false);
    expect(hasWaDocumentControlEndorsement(unclassified)).toBe(false);
    expect(hasWaDocumentControlEndorsement(conflictingWaJurisdiction)).toBe(false);
    expect(hasWaDocumentControlEndorsement(conflictingPublisherCode)).toBe(false);
    expect(hasWaDocumentControlEndorsement(unrecognizedWaClinic)).toBe(false);
    expect(hasWaDocumentControlEndorsement(wa)).toBe(true);
    expect(hasWaDocumentControlEndorsement(rkpg)).toBe(true);
    expect(isClaimEvidenceGovernanceEligible(qld)).toBe(false);
    expect(isClaimEvidenceGovernanceEligible(unclassified)).toBe(false);
    expect(isClaimEvidenceGovernanceEligible(unclassifiedNamedWa)).toBe(false);
    expect(isClaimEvidenceGovernanceEligible(conflictingWaJurisdiction)).toBe(false);
    expect(isClaimEvidenceGovernanceEligible(conflictingPublisherCode)).toBe(false);
    expect(isClaimEvidenceGovernanceEligible(unrecognizedWaClinic)).toBe(false);
    expect(isClaimEvidenceGovernanceEligible(wa)).toBe(true);
    expect(isClaimEvidenceGovernanceEligible(rkpg)).toBe(true);
    expect(validationStatusLabel(qld)).toBe("Not locally validated");
    expect(validationStatusLabel(conflictingWaJurisdiction)).toBe("Not locally validated");
    expect(validationStatusLabel(conflictingPublisherCode)).toBe("Not locally validated");
    expect(validationStatusLabel(unrecognizedWaClinic)).toBe("Not locally validated");
    expect(validationStatusLabel(rkpg)).toBe("Endorsed by issuing WA service, not reviewed here");
  });
});

describe("VER-PSA-03, VER-PSA-04, VER-PSA-06: governance warnings & refusal", () => {
  it("never lets routine warnings or OCR_TEXT evict DOCUMENT_CAUTION", () => {
    const unverifiedDocs = Array.from({ length: 9 }, (_, index) =>
      makeSource(`u-${index}`, {
        indexing_quality:
          index === 0
            ? {
                document_id: `doc-u-${index}`,
                quality_score: 0.9,
                extraction_quality: "good",
                metrics: { ocr_page_count: 1 },
                issues: [],
              }
            : undefined,
        source_metadata: {
          ...makeSource("x").source_metadata!,
          clinical_validation_status: "unverified",
        },
      }),
    );
    const cautionedDoc = makeSource("caution", {
      title: "Clozapine therapy protocol RKPG",
      content: "Check WBC and ANC weekly.",
    });

    const warnings = sourceGovernanceWarnings({ results: [...unverifiedDocs, cautionedDoc], limit: 8 });
    expect(warnings.some((w) => w.code === SOURCE_GOVERNANCE_CODES.DOCUMENT_CAUTION)).toBe(true);
    expect(warnings.some((w) => w.code === SOURCE_GOVERNANCE_CODES.OCR_TEXT)).toBe(true);
  });

  it("bounds warning titles to 1000 chars and omits blank document_id", () => {
    const warnings = sourceGovernanceWarnings({
      results: [
        makeSource("long-title", {
          document_id: "",
          title: "A".repeat(1500),
          source_metadata: { ...makeSource("x").source_metadata!, clinical_validation_status: "unverified" },
        }),
      ],
    });
    expect(warnings[0]?.title?.length).toBe(1000);
    expect(warnings[0]).not.toHaveProperty("document_id");
  });

  it("refuses danger-flagged evidence_gap answers when confidence is not unsupported or grounded is true", () => {
    const outdated = makeSource("out", {
      source_metadata: { ...makeSource("x").source_metadata!, document_status: "outdated" },
    });
    expect(
      buildGovernedAnswerClientResponse({
        answer: "Synthetic answer.",
        grounded: false,
        confidence: "medium",
        responseMode: "evidence_gap",
        citations: [],
        sources: [outdated],
      } satisfies RagAnswer).refused,
    ).toBe(true);
    expect(
      buildGovernedAnswerClientResponse({
        answer: "Synthetic answer.",
        grounded: true,
        confidence: "unsupported",
        responseMode: "evidence_gap",
        citations: [],
        sources: [outdated],
      } satisfies RagAnswer).refused,
    ).toBe(true);
    expect(
      buildGovernedAnswerClientResponse({
        answer: "No current source found.",
        grounded: false,
        confidence: "unsupported",
        responseMode: "evidence_gap",
        citations: [],
        sources: [outdated],
      } satisfies RagAnswer).refused,
    ).toBe(false);
    const demoGap = buildGovernedDemoAnswerClientResponse(demoAnswer("acamprosate"));
    expect(demoGap).toMatchObject({
      confidence: "unsupported",
      grounded: false,
      quoteCards: [],
    });
    expect(answerPayloadIsUsable(demoGap)).toBe(true);
  });
});

describe("PS-UI-01: Clinical Ask extraction quality and danger refusal", () => {
  it("classifies poor-extraction approved sources as needs_review and refuses them in governClinicalAskDraft", () => {
    const poor = makeSource("poor-1", {
      content: "Evidence suggests monitoring is needed.",
      source_metadata: {
        ...makeSource("x").source_metadata!,
        document_status: "current",
        clinical_validation_status: "approved",
        extraction_quality: "poor",
      },
    });
    const evidence = indexedResultToClinicalAskEvidence(poor)!;
    expect(evidence.reviewState).toBe("needs_review");
    expect(clinicalAskIndexedGovernance([evidence]).hasDanger).toBe(true);

    const profile = clinicalAskModeProfile("forms");
    const response = governClinicalAskDraft(
      profile,
      {
        mode: "forms",
        lead: { id: "lead", text: "Evidence suggests review.", evidenceIds: [evidence.id] },
        sections: profile.sectionOrder.map((id) => ({
          id,
          title: id,
          claims: [{ id: `c-${id}`, text: "Evidence suggests review.", evidenceIds: [evidence.id] }],
        })),
        conflicts: [],
        missingInformation: [],
        followUps: [],
        handoffs: [],
      },
      [evidence],
    );
    expect(response.state).toBe("evidence_gap");
  });
});

describe("PS-UI-04, VER-PSA-05, VER-PSA-07: clipboard parity", () => {
  it("includes safetyWarnings and truncation notice in render copy text and clipboard payload", () => {
    const source = makeSource("s1");
    const model = buildAnswerRenderModel({
      answer: "Synthetic answer text.",
      grounded: true,
      confidence: "high",
      citations: [],
      sources: [source],
      truncated: true,
      truncationReason: "token_limit",
      safetyWarnings: [
        {
          id: "contraindication:s1",
          kind: "contraindication",
          label: "Contraindication",
          text: "Do not use in severe renal failure.",
          citation: {
            chunk_id: "s1",
            document_id: source.document_id,
            title: source.title,
            file_name: source.file_name,
            page_number: 1,
            chunk_index: 0,
          },
          href: "/documents/doc-s1?page=1&chunk=s1",
        },
      ],
    });
    expect(model.copyText).toContain("Safety findings");
    expect(model.copyText).toContain("Do not use in severe renal failure.");
    expect(model.copyText).toContain("truncated (token_limit)");

    const customCopied = buildAnswerClipboardText({
      answer: {
        answer: "Lead text.",
        grounded: true,
        confidence: "high",
        citations: [],
        sources: [source],
        guidanceDifference: {
          differenceId: "synth-diff-1",
          title: "Synthetic National Guideline",
          year: 2025,
          page: 12,
          documentId: "doc-nat-1",
          chunkId: "chunk-nat-1",
        },
        safetyWarnings: [
          {
            id: "red_flag:s1",
            kind: "red_flag",
            label: "Red flag",
            text: "Urgent escalation required.",
            citation: {
              chunk_id: "s1",
              document_id: source.document_id,
              title: source.title,
              file_name: source.file_name,
              page_number: 1,
              chunk_index: 0,
            },
            href: "/documents/doc-s1?page=1&chunk=s1",
          },
        ],
      },
      sources: [source],
      renderCopyText: formatAnswerRenderCopyText({
        answerText: "Diverged rendered text",
        trust: "high",
        primarySources: model.primarySources,
        warnings: [],
      }),
    });
    expect(customCopied).toContain("Safety findings");
    expect(customCopied).toContain("Urgent escalation required.");
    expect(customCopied.indexOf("Synthetic National Guideline")).toBeGreaterThan(customCopied.indexOf("Answer\n"));
    expect(customCopied.indexOf("Synthetic National Guideline")).toBeLessThan(
      customCopied.indexOf("Sources for review"),
    );
  });
});

describe("PS-UI-11: SSE retry guard", () => {
  it("does not retry 4xx errors mentioning retry or 503 answer_pilot_budget_denied", async () => {
    const encoder = new TextEncoder();
    const makeStream = (payload: object) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify(payload)}\n\n`));
            controller.close();
          },
        }),
      );

    await expect(
      readAnswerStream(makeStream({ status: 400, error: "Invalid request; retry later." }), () => undefined),
    ).rejects.toMatchObject({ status: 400, retryable: false });

    await expect(
      readAnswerStream(
        makeStream({ status: 503, code: "answer_pilot_budget_denied", error: "Service unavailable" }),
        () => undefined,
      ),
    ).rejects.toMatchObject({ status: 503, code: "answer_pilot_budget_denied", retryable: false });

    const budgetErr = Object.assign(new Error("unavailable"), {
      status: 503,
      code: "answer_pilot_budget_denied",
      retryable: true,
    });
    expect(isRetryableError(budgetErr)).toBe(false);
  });
});

describe("PS-SAF-03, PS-UI-06, PS-UI-12 static API route guards", () => {
  const declarationRoutes = [
    "src/app/api/search/route.ts",
    "src/app/api/search/universal/route.ts",
    "src/app/api/documents/[id]/search/route.ts",
    "src/app/api/documents/[id]/table-facts/route.ts",
    "src/app/api/images/[id]/signed-url/route.ts",
    "src/app/api/images/[id]/content/route.ts",
    "src/app/api/images/signed-urls/route.ts",
    "src/app/api/medications/route.ts",
    "src/app/api/medications/[slug]/route.ts",
    "src/app/api/differentials/route.ts",
    "src/app/api/differentials/[slug]/route.ts",
    "src/app/api/differentials/presentations/[slug]/route.ts",
    "src/app/api/speech/transcribe/route.ts",
  ];

  it.each(declarationRoutes)("%s enforces requireHealthProfessionalDeclaration", (route) => {
    const content = readFileSync(route, "utf8");
    expect(content).toContain("await requireHealthProfessionalDeclaration(access,");
  });

  it("documents/[id]/signed-url enforces requireOriginalDocumentAccess (owner exemption + shared declaration)", () => {
    const content = readFileSync("src/app/api/documents/[id]/signed-url/route.ts", "utf8");
    expect(content).toContain("await requireOriginalDocumentAccess(access, document, supabase);");
    expect(content).not.toContain("await requireHealthProfessionalDeclaration(access, supabase);");
  });

  const noStoreRoutes = [
    "src/app/api/documents/[id]/signed-url/route.ts",
    "src/app/api/images/[id]/signed-url/route.ts",
    "src/app/api/images/signed-urls/route.ts",
    "src/app/api/documents/[id]/route.ts",
    "src/app/api/documents/[id]/summarize/route.ts",
    "src/app/api/answer/route.ts",
  ];

  it.each(noStoreRoutes)("%s sets Cache-Control: private, no-store", (route) => {
    const content = readFileSync(route, "utf8");
    expect(content).toContain('"Cache-Control": "private, no-store"');
  });

  it("redacts error.name in outer catch blocks of answer and answer/stream", () => {
    for (const route of ["src/app/api/answer/route.ts", "src/app/api/answer/stream/route.ts"]) {
      const content = readFileSync(route, "utf8");
      expect(content).not.toContain("code: error.name");
      expect(content).toContain('code: "internal_error"');
    }
  });
});
