// Draft instruction words for the Contraindication and Red flag tiers. The second list matters as
// much as the first: these sentences use the same words and must not take the new labels.

import { describe, expect, it } from "vitest";

import { __safetyPatternLabelForTests as labelFor } from "@/lib/clinical-safety";

describe("instruction words", () => {
  it.each([
    "Sodium valproate should not be used in pregnancy.",
    "It shouldn't be used with alcohol.",
    "This combination should never be used.",
    "Should not routinely be used in children.",
    "Antidepressants should not be used alone in bipolar disorder.",
    "Should not be given with an MAOI.",
    "Must never be given intravenously.",
    "Tramadol should not be prescribed with linezolid.",
    "The injection should not be administered by the intravenous route.",
    "Should not be taken with grapefruit juice.",
    "Moclobemide should not be combined with sertraline.",
    "Patients should not take this medicine if pregnant.",
    "Should not be started in pregnancy.",
    "Do not give in pregnancy.",
    "Do not give during pregnancy.",
    "Do not give with an MAOI.",
    "Do not take with alcohol.",
    "Never combine with an MAOI.",
    "Not to be used in pregnancy.",
    "Unsafe with alcohol.",
    "Unsafe for children.",
    "Unsafe in pregnancy.",
    "It is unsafe to combine these medicines.",
    "Not considered safe during breastfeeding.",
    "Not safe to give in severe hepatic impairment.",
  ])("labels %o Contraindication", (text) => {
    expect(labelFor(text)).toBe("Contraindication");
  });

  it.each([
    "Discontinue the drug if rash develops.",
    "Advise the patient to discontinue the tablets.",
    "Lamotrigine should be discontinued at the first sign of rash.",
    "The infusion must be promptly discontinued.",
    "Immediately stop lithium.",
    "Promptly discontinue the medicine.",
    "Stop lithium and check levels.",
    "If a rash develops, stop the medicine.",
    "Stop taking all antidepressants.",
    "Clozapine must be stopped if the count falls.",
    "Treatment should be immediately stopped.",
  ])("labels %o Red flag", (text) => {
    expect(labelFor(text)).toBe("Red flag");
  });

  it.each([
    "Do not give in to pressure.",
    "Do not prematurely discontinue the medicine.",
    "Do not prematurely stop lithium.",
    "Can be used in pregnancy.",
    "Do not stop lithium without advice.",
    "Don't stop lithium suddenly.",
    "Patients shouldn’t stop lithium suddenly.",
    "Don't discontinue the tablets abruptly.",
    "Do not suddenly stop clozapine.",
    "Never stop the tablets without advice.",
    "Lithium should not be stopped suddenly.",
    "Do not discontinue abruptly.",
    "Do not stop or discontinue treatment without advice.",
    "Should not be discontinued suddenly.",
    "Some patients stop lithium because of tremor.",
    "Patients who discontinue often relapse.",
    "Discontinuation symptoms can include dizziness.",
    "Ten participants discontinued the study.",
    "Advise the patient to stop smoking.",
    "Stop the interview if the patient is distressed.",
    "The assessment should be stopped if needed.",
    "The score should not be used alone to diagnose depression.",
    "The tool should not be used as a substitute for clinical judgement.",
    "It should not be used to dismiss real medical symptoms.",
    "This is a hard-to-stop antidepressant.",
    "You can stop the medicine without tapering.",
    "The patient should not be given leave today.",
    "A normal result should not be taken as reassurance.",
    "Ask about patients who do not take their medication.",
    "If they do not take the tablets, ask why.",
    "Do not give false reassurance.",
    "Do not give unescorted leave.",
    "Do not take silence as agreement.",
    "This was not to be taken lightly.",
    "Treatment should not be delayed.",
    "The patient feels unsafe at home.",
    "Unsafe discharge was reported.",
    "Unsafe in the community without support.",
    "It is safe in pregnancy.",
    "It is not unsafe in pregnancy.",
    "It is not safe to assume adherence.",
  ])("gives %o no label", (text) => {
    expect(labelFor(text)).toBeUndefined();
  });

  // Found in review: each of these was given a label that says the opposite of the sentence, or a
  // medicine label for something that is not a medicine.
  it.each([
    "You do not need to stop lithium.",
    "There is no need to stop lithium.",
    "Do not start or stop medicines without advice.",
    "Do not reduce, stop or restart lithium without advice.",
    "He was advised not to stop the medicine.",
    "There is no evidence that antidepressants should be stopped.",
    "It is a myth that lithium should be stopped.",
    "She asked to stop the tablets.",
    "Discuss whether to stop lithium.",
    "It is not clear that lithium must be stopped.",
    "Sertraline is not considered unsafe in pregnancy.",
    "It isn't unsafe in pregnancy.",
    "Sertraline isn’t unsafe with alcohol.",
    "There is no reason why lithium should not be used in pregnancy.",
    "Restraint should not be used.",
    "Restraint should not be used in children.",
    "The ward garden is unsafe for children.",
    "Force should never be used.",
    "It is rarely necessary to stop clozapine.",
    "Few patients need to stop lithium.",
    "Rather than stop lithium, lower the dose.",
    "You should be able to stop lithium safely.",
    "Some believe that antidepressants should be discontinued early.",
    "Previously it was thought that lithium should be stopped.",
    "Lithium is less unsafe in pregnancy than valproate.",
  ])("does not turn %o into a warning", (text) => {
    expect(labelFor(text)).toBeUndefined();
  });

  // Found by Codex: words in the condition or the reason hid a real instruction.
  it.each([
    "If lithium is not tolerated, stop lithium.",
    "Lithium may cause vomiting, so stop lithium if this occurs.",
    "If the patient refuses blood tests, stop clozapine.",
    "When the count is less than the limit, then discontinue the medicine.",
    "If vomiting, diarrhoea or tremor does not settle, stop lithium.",
    "Stop lithium if the level is not in range.",
    "Stop lithium when it is no longer tolerated.",
    "If lithium is not tolerated, stop lithium or reduce the dose.",
    "Stop lithium in anyone who is not eating or drinking.",
    "Stop lithium in patients whose renal function is not stable.",
    "Stop lithium in anyone with a level that is not in range.",
    "Lithium should be stopped in a patient whose intake is not adequate.",
    "Advise the patient to stop lithium in any illness that is not mild.",
    "If sodium is low, or the patient is not drinking, stop lithium.",
    "If vomiting persists, patients are not drinking, or intake is inadequate, stop lithium.",
    "If they are unwell, you are not sure of the level, or the patient is not eating, stop lithium.",
  ])("still labels %o Red flag", (text) => {
    expect(labelFor(text)).toBe("Red flag");
  });

  it.each([
    "If pregnancy may be possible, valproate should not be used.",
    "If the patient does not respond, do not give lithium in pregnancy.",
  ])("still labels %o Contraindication", (text) => {
    expect(labelFor(text)).toBe("Contraindication");
  });

  it.each([
    "The advice to stop lithium is incorrect.",
    "The instruction to stop lithium was withdrawn.",
    'The instruction "stop lithium" is incorrect.',
    "The instruction “stop lithium” is no longer current.",
    "If the patient is well, they should not reduce, stop lithium or restart it alone.",
    "Advice to stop all antidepressants is no longer current.",
    "The claim that lithium should be stopped is a common myth.",
    "The statement that valproate should not be used in pregnancy is false.",
    "The old rule to stop clozapine does not apply.",
    "The view that lithium is unsafe in pregnancy isn’t supported.",
    "If he is well, you do not need to stop lithium.",
    "If the patient is well, do not reduce the dose, stop lithium or restart it without advice.",
    "If the patient is well, never reduce, stop lithium or restart it without advice.",
    "If the patient is well, you should never reduce the dose, stop lithium or restart it without advice.",
    "If well, patients are advised not to reduce the dose, stop lithium or restart it alone.",
    "If well, nobody may change the dose, stop lithium or restart it without advice.",
    "If he is well, there is no need to reduce, stop lithium or start again.",
    "If tremor is mild, lithium need not be reduced, so do not stop lithium.",
    "If asked, say there is no need to stop lithium.",
    "Do not reduce, stop lithium or restart it without advice.",
  ])("does not read %o as the instruction it rejects", (text) => {
    expect(labelFor(text)).toBeUndefined();
  });

  it("reads each sentence of a passage on its own", () => {
    expect(labelFor("There is no need to fast. Stop lithium if vomiting starts.")).toBe("Red flag");
    expect(labelFor("No dose change is needed; valproate should not be used in pregnancy.")).toBe("Contraindication");
  });

  it("keeps an existing higher label when both kinds of word appear", () => {
    expect(labelFor("Contraindicated in pregnancy; stop lithium.")).toBe("Contraindication");
  });

  it("stays fast on long repetitive text", () => {
    const hostile = [
      "should not be ".repeat(3000),
      "stop the this all any ".repeat(2000),
      "should be urgently ".repeat(2000).replaceAll("urgently", "a".repeat(60) + "ly"),
      "lithium should ".repeat(3000),
      " ".repeat(40000),
      "stop the tablets and ".repeat(10000),
      "no need to stop lithium ".repeat(10000),
    ];
    const started = performance.now();
    for (const text of hostile) labelFor(text);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});
