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
    ];
    const started = performance.now();
    for (const text of hostile) labelFor(text);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});
