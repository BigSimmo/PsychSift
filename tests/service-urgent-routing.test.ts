import { describe, expect, it } from "vitest";

import { hasCrisisWording, hasOverdoseWording } from "@/lib/crisis-wording";
import { detectServiceUrgentIntents, hasUnder18Wording, hasWiderCrisisWording } from "@/lib/service-urgent-routing";
import { rankServiceRecords } from "@/lib/service-ranker";
import { serviceRecords } from "@/lib/services";

function titles(query: string, limit = 8) {
  return rankServiceRecords(serviceRecords, query, limit, [], true).map(({ service }) => service.title);
}

describe("service urgent routing — Requirement R2", () => {
  describe("general crisis queries pin 000, MHERL, and Lifeline without demographic or location constraints", () => {
    it.each([
      "crisis",
      "suicide",
      "suicidal",
      "mental health emergency",
      "self harm",
      "kill myself",
      "end my life",
      "take my own life",
      "hang myself",
      "bottle of pills",
    ])("pins Emergency services, MHERL, and Lifeline for %j", (query) => {
      const intents = detectServiceUrgentIntents(query);
      expect(intents).toEqual(["emergency", "adult_metro_crisis"]);

      const resultTitles = titles(query, 8);
      expect(resultTitles.slice(0, 3)).toEqual([
        "Emergency services",
        "Mental Health Emergency Response Line (MHERL)",
        "Lifeline WA",
      ]);
    });
  });

  describe("preserves youth crisis priorities", () => {
    // Owner decisions 2026-10-26 (D4, D6, D9): CAMHS Crisis Connect, then 000, then the adult
    // lines, then Kids Helpline.
    it("pins CAMHS Crisis Connect, 000, MHERL, Lifeline WA and Kids Helpline for youth queries", () => {
      for (const query of [
        "youth crisis",
        "youth self harm",
        "youths suicidal",
        "young person suicidal",
        "suicidal young people",
        "15M suicidal",
        "16F self harm",
        "my daughter (14) is self harming",
      ]) {
        expect(detectServiceUrgentIntents(query), query).toEqual([
          "camhs_crisis",
          "emergency",
          "adult_metro_crisis",
          "youth_crisis_lines",
        ]);
        expect(titles(query, 8).slice(0, 5), query).toEqual([
          "CAMHS Crisis Connect",
          "Emergency services",
          "Mental Health Emergency Response Line (MHERL)",
          "Lifeline WA",
          "Kids Helpline",
        ]);
      }
    });

    // Owner decisions 2026-10-26 (D4, D5, D9): no adult MHERL line for explicit under-18 wording.
    it("pins CAMHS Crisis Connect, 000, Kids Helpline and Lifeline WA for explicit under-18 crisis queries", () => {
      for (const query of [
        "child crisis",
        "teen suicidal",
        "16 year old self harm",
        "16 yr old self harm",
        "16yo self harm",
        "16-yo self harm",
        "16 yo suicidal",
        "16 y/o suicidal",
        "15 y.o. suicidal",
        "kids suicidal",
        "under 18 crisis",
        "<18 crisis",
        "minor crisis",
        "aged 15, suicidal",
        "age 12 self harm",
        "15 yo boy suicidal",
        "14 girl self harm",
        "year 10 student suicidal",
        "high school student wants to die",
        "high schooler self harming",
      ]) {
        expect(detectServiceUrgentIntents(query), query).toEqual(["camhs_crisis", "emergency", "youth_crisis_lines"]);
        expect(titles(query, 8).slice(0, 4), query).toEqual([
          "CAMHS Crisis Connect",
          "Emergency services",
          "Kids Helpline",
          "Lifeline WA",
        ]);
      }
    });

    it("pins 000 first and CAMHS Crisis Connect second when an under-18 person has swallowed an amount", () => {
      expect(detectServiceUrgentIntents("my 15 year old took 20 panadol")).toEqual([
        "emergency",
        "camhs_crisis",
        "youth_crisis_lines",
      ]);
      expect(titles("my 15 year old took 20 panadol", 8).slice(0, 2)).toEqual([
        "Emergency services",
        "CAMHS Crisis Connect",
      ]);
    });

    it("keeps adult routing for adult ages and wording that only looks like an age", () => {
      for (const query of ["aged care crisis", "aged 75 suicidal", "age 18 suicidal", "jumped from 15 m suicidal"]) {
        expect(detectServiceUrgentIntents(query), query).toEqual(["emergency", "adult_metro_crisis"]);
      }
      for (const query of ["olanzapine 15mg", "aged 15 mg", "year 10 of the program", "school counsellor"]) {
        expect(hasUnder18Wording(query), query).toBe(false);
      }
      for (const query of ["16yo", "aged 15", "my 14 year old", "year 9 student"]) {
        expect(hasUnder18Wording(query), query).toBe(true);
      }
    });

    it("does not read adult or non-age shorthand as under-18 wording", () => {
      for (const query of ["18yo suicidal", "25 y/o suicidal", "16 you suicidal"]) {
        expect(detectServiceUrgentIntents(query), query).toEqual(["emergency", "adult_metro_crisis"]);
      }
    });

    it("pins only the owner-approved national youth lines", () => {
      // Owner decision 2026-10-26 (D9, #8CKX6F) approved the list held since 18 Oct: Kids Helpline
      // and Lifeline WA only. The Suicide Call Back Service is not pinned for youth searches, and
      // 13YARN is pinned only for Aboriginal or Torres Strait Islander wording.
      for (const query of ["youth self harm", "16yo self harm"]) {
        const topTitles = titles(query, 8);
        for (const line of ["Suicide Call Back Service", "13YARN"]) {
          expect(topTitles.slice(0, 5), `${query}: ${line}`).not.toContain(line);
        }
      }
    });
  });

  describe("distinguishes non-acute suicidal intent", () => {
    it("routes suicide aftercare without pinning acute emergency lines", () => {
      const intents = detectServiceUrgentIntents("discharged after a suicide attempt and needs follow-up");
      expect(intents).toContain("suicide_aftercare");
      expect(intents).not.toContain("emergency");
      expect(intents).not.toContain("adult_metro_crisis");
    });

    it("routes suicide postvention without pinning acute emergency lines", () => {
      const intents = detectServiceUrgentIntents("bereaved after my brother died by suicide");
      expect(intents).toContain("suicide_postvention");
      expect(intents).not.toContain("emergency");
      expect(intents).not.toContain("adult_metro_crisis");
    });
  });

  describe("preserves regional crisis priorities", () => {
    // Owner choice 3 (22 Dec 2026; approved 23 Dec 2026): 000 first, then the local clinic.
    it("pins 000, then the regional clinic, for daytime regional queries", () => {
      const intents = detectServiceUrgentIntents("Kununurra crisis 10am Tuesday");
      expect(intents.slice(0, 2)).toEqual(["emergency", "regional_daytime"]);
      expect(titles("Kununurra crisis 10am Tuesday", 8).slice(0, 2)).toEqual([
        "Emergency services",
        "WACHS Kimberley Adult Mental Health Service",
      ]);
    });

    it("pins Rurallink first for after-hours regional queries", () => {
      const intents = detectServiceUrgentIntents("Busselton crisis 11pm");
      expect(intents).toContain("regional_after_hours");
      expect(intents).not.toContain("regional_daytime");
      expect(titles("Busselton crisis 11pm", 8)[0]).toBe("Rurallink");
    });

    it("pins Rurallink and retains emergency 000 for generic regional crisis queries", () => {
      const intents = detectServiceUrgentIntents("regional WA crisis");
      expect(intents).toContain("emergency");
      expect(intents).toContain("regional_after_hours");
      expect(intents).toContain("adult_metro_crisis");
    });
  });

  describe("immediate danger phrases pin adult metro crisis alongside emergency", () => {
    it.each(["overdose", "life-threatening severe injury", "actively suicidal"])(
      "pins emergency and adult_metro_crisis for %j",
      (query) => {
        const intents = detectServiceUrgentIntents(query);
        expect(intents).toContain("emergency");
        expect(intents).toContain("adult_metro_crisis");
      },
    );
  });
});

describe("service urgent routing — medical emergencies pin 000 first", () => {
  it.each([
    "patient having a seizure",
    "seizures",
    "convulsing",
    "unconscious",
    "unconsciousness",
    "loss of consciousness",
    "not breathing",
    "collapsed",
    "patient collapse",
    // Owner decision 2026-10-26 (D8).
    "status epilepticus",
    "patient fitting",
    "patient is fitting",
    "having a fit",
    "having seizures",
    "having a stroke",
    "stroke symptoms",
    "signs of a stroke",
    "chest pain",
    "crushing chest pain",
    "severe allergic reaction",
    "bleeding heavily after cutting",
    "can't wake him up",
    "blue lips",
  ])("pins Emergency services first for %j", (query) => {
    expect(detectServiceUrgentIntents(query)).toEqual(["emergency"]);
    expect(titles(query, 8)[0]).toBe("Emergency services");
  });

  it("pins 000 first and the Alcohol and Drug Support Line after it for an alcohol withdrawal seizure", () => {
    expect(detectServiceUrgentIntents("alcohol withdrawal seizure")).toEqual(["emergency", "aod_urgent"]);
    expect(titles("alcohol withdrawal seizure", 8).slice(0, 2)).toEqual([
      "Emergency services",
      "Alcohol and Drug Support Line",
    ]);
  });

  it("pins 000 ahead of regional crisis routes when a medical emergency is named", () => {
    const intents = detectServiceUrgentIntents("patient in crisis having a seizure in Bunbury");
    expect(intents[0]).toBe("emergency");
    expect(intents).toContain("regional_daytime");
    expect(titles("patient in crisis having a seizure in Bunbury", 8)[0]).toBe("Emergency services");
  });
});

describe("service urgent routing — explicitly named services", () => {
  it("keeps a named service first while still pinning the crisis routes after it", () => {
    const resultTitles = titles("13YARN crisis support", 8);
    expect(resultTitles[0]).toMatch(/^13\s*YARN$/i);
    expect(resultTitles.slice(1, 4)).toEqual(
      expect.arrayContaining([
        "Emergency services",
        expect.stringMatching(/MHERL|Mental Health Emergency Response Line/),
      ]),
    );
  });

  it("does not let a bare crisis word claim a named-service lead", () => {
    expect(titles("crisis", 1)[0]).toBe("Emergency services");
  });
});

describe("service urgent routing — owner decisions of 26 Oct 2026", () => {
  it.each([
    "fitting the criteria",
    "fitting criteria for BPD",
    "risperidone stroke risk in dementia",
    "stroke rehab services",
    "post stroke depression",
    "fitness to drive",
    "fit for discharge",
    "epilepsy clinic referral",
    "bleeding risk with SSRIs",
    "took 2 tablets",
    "take 10 x 5 mg",
    "swallowed the whole tablet",
  ])("pins nothing for routine wording %j", (query) => {
    expect(detectServiceUrgentIntents(query)).toEqual([]);
  });

  it.each([
    "took a handful of pills",
    "swallowed a whole packet of paracetamol",
    "took my whole blister pack",
    "swallowed a bottle of pills",
    "pt ingested 20 x 25mg quetiapine",
    "took 30 tablets",
  ])("pins 000 first for swallowed-amount wording %j (D7)", (query) => {
    expect(detectServiceUrgentIntents(query)).toEqual(["emergency", "adult_metro_crisis"]);
    expect(titles(query, 8)[0]).toBe("Emergency services");
  });

  it("routes wanting to die as crisis wording", () => {
    for (const query of ["I want to die", "she wants to die", "wanna die", "wants to be dead"]) {
      expect(detectServiceUrgentIntents(query), query).toEqual(["emergency", "adult_metro_crisis"]);
    }
  });

  it("pins 000 ahead of regional routes for a swallowed amount or immediate danger", () => {
    for (const query of ["took 20 tablets and wants to die in Broome", "actively suicidal in Kununurra 10am"]) {
      expect(detectServiceUrgentIntents(query)[0], query).toBe("emergency");
    }
  });

  it("does not read a school named without a student as an age", () => {
    expect(detectServiceUrgentIntents("high school teacher suicidal")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(hasUnder18Wording("primary school counsellor")).toBe(false);
  });

  it.each(["swallowed a bottle of water", "took a handful of nuts", "took a box of chocolates"])(
    "pins nothing when %j names no medicine",
    (query) => {
      expect(detectServiceUrgentIntents(query)).toEqual([]);
    },
  );

  it("keeps regional routing first for an under-18 crisis", () => {
    expect(detectServiceUrgentIntents("teen suicidal tonight in Broome")).toEqual([
      "regional_after_hours",
      "camhs_crisis",
      "emergency",
      "youth_crisis_lines",
    ]);
  });
});

// Draft wording, 22 Dec 2026: clinical content, needs the owner's sign-off before release.
describe("service urgent routing — crisis wording in every tense, person and spelling", () => {
  const CRISIS_TOP_THREE = ["Emergency services", "Mental Health Emergency Response Line (MHERL)", "Lifeline WA"];

  it.each([
    // tenses and first person
    "killing myself",
    "I nearly killed myself",
    "ending my life",
    "thinking about taking my life",
    "hanging myself",
    // third person
    "hanging himself",
    "she is killing herself",
    "he is talking about ending his life",
    "tried to take her own life",
    "they want to hang themself",
    // no apostrophe, curly apostrophe, capitals
    "i dont want to be here anymore",
    "I don’t want to be alive",
    "KILLING MYSELF",
    "cant keep myself safe",
    // misspelled and run together
    "sucidal thoughts",
    "suiside help",
    "killmyself",
    "kil my self",
    "endmylife",
    // indirect and slang
    "nothing to live for",
    "everyone would be better off without me",
    "kms",
    "wanna kms",
    "she wants to end it",
    "won't be around much longer",
    "he is hoarding his medication",
    "he said he will neck himself",
    "unalive myself",
    // self-harm
    "she keeps cutting herself",
    "urges to harm myself",
    "DSH presentation",
    // overdose
    "she overdosed",
    "he OD'd last night",
    "took too many pills",
    // methods
    "standing on the bridge ready to jump",
    // harm to others
    "he says he is going to kill her",
    "wants to stab his flatmate",
    "homicidal ideation",
    "thoughts of harming my baby",
    "risk of harm to others",
    "voices telling him to kill",
    "threatening to take all his tablets",
    "i will take a whole packet of panadol",
    "he took thirty tablets",
    "took two boxes of panadol",
    "took 20 valium",
    "no will to live",
    "he does not wish to live",
    "slit my throat",
    "slashing her throat",
    "grieving mother close to suicide",
    "lost job wants to die by sucide",
    "bereaving mother close to suicide",
    "brother killed himself last month, grieving sister in crisis after suicide",
    "brother took his own life last month, sister needs suicide support",
    "lost his job\nclose to suicide",
    "grieving widow driven to suicide",
    "grief driving him to suicide",
    "grieving patient with threats of suicide",
    "hurting himself out of grief",
    "tied a belt around his neck",
    "poured petrol on himself",
    "he's on the roof and wont come down",
    "barricaded in his room with knives",
    "took about 25 tablets",
    "took dozens of tablets",
    "no longer has the will to live",
    "wants to join his deceased wife",
    // someone in crisis now, with a death by suicide also mentioned (exact-version check, 22 Dec 2026)
    "brother killed himself last year, now presenting with self harm",
    "patient in ED after self harm tonight, partner killed himself last month",
    "friend killed himself last month, here now after a suicide attempt",
    "was suicidal this morning, mum killed herself last year",
    "bereaved by suicide, presenting with self harm tonight",
    "my husband died and i want to join him",
    "grieving widow attempted suicide support",
    "my wife died i can't go on without her",
    // wanting to join someone who has died
    "i want to be with my dead son",
  ])("shows 000, MHERL and Lifeline first for %j", (query) => {
    expect(titles(query, 8).slice(0, 3)).toEqual(CRISIS_TOP_THREE);
  });

  it.each([
    "end of life care",
    "ending my lease",
    "took her life savings",
    "took his life insurance",
    "take his medication",
    "cutting down drinking",
    "cut the dose",
    "hanging out group",
    "killing time",
    "my knee is killing me",
    "hurt her back",
    "will hurt my back",
    "olanzapine 10 mg OD",
    "SI joint pain",
    "active SI joint inflammation",
    "10 kms from Perth",
    "bridge program",
    "jump start program",
    "harm reduction",
    "self help group",
    "bereavement counselling",
    "anger management",
    "clozapine clinic",
    "burnt himself cooking",
    "hurt himself playing football",
    "switch metformin bd to od",
    "taking too many medications deprescribing",
    "will lithium harm my baby",
    "planning to die at home",
    "taking his life seriously",
    "no point in going on the waitlist",
    "child not waking up to wet bed alarm",
    "hurt herself in a fall",
    "future planning for disabled child once i'm gone",
    "saving his medications in a webster pak",
    "farmer has a gun safe",
    "took 20 mg olanzapine",
    "burnt herself out carer support",
    "will take all his medications as prescribed",
    "not wanting to live with parents",
    "drove into a pole whiplash physio",
    "no way out of debt financial counselling",
    "decided to end things relationship counselling",
  ])("pins no crisis line for ordinary wording %j", (query) => {
    expect(detectServiceUrgentIntents(query)).toEqual([]);
  });

  it.each([
    ["lost his job and is suicidal", "suicide_postvention"],
    ["my brother died by suicide and now I want to kill myself", "suicide_postvention"],
    ["discharged after a suicide attempt, suicidal again", "suicide_aftercare"],
    ["discharged after suicide attempt wants to die", "suicide_aftercare"],
    ["lost my husband to suicide, i want to be with him", "suicide_postvention"],
    ["bereaved by suicide, killing myself tonight", "suicide_postvention"],
    ["son killed himself", "suicide_postvention"],
    ["son hanged himself lost consciousness", "suicide_postvention"],
    // a relative's death plus someone else's current risk (second review, 22 Dec 2026)
    ["my brother killed himself last year and i am at risk of suicide", "suicide_postvention"],
    ["son killed himself last year, now i feel unsafe", "suicide_postvention"],
    ["lost my job and i'm going to commit suicide tonight", "suicide_postvention"],
    ["lost my son to suicide and i have been suicidal since", "suicide_postvention"],
    ["lost my wife to suicide, i can't go on without her", "suicide_postvention"],
    ["discharged after suicide attempt, going to try again tonight", "suicide_aftercare"],
  ])("keeps the crisis lines when %j also says there is risk now", (query, alsoPinned) => {
    expect(titles(query, 8).slice(0, 3)).toEqual(CRISIS_TOP_THREE);
    expect(detectServiceUrgentIntents(query)).toContain(alsoPinned);
  });

  it.each([
    "husband killed himself last year grief support",
    "bereaved mum, he was suicidal before he died by suicide",
    "lost my brother to suicde bereavement support",
    "bereaved by suicide, i feel like ending my marriage",
  ])("keeps %j as a bereavement search", (query) => {
    expect(detectServiceUrgentIntents(query)).toEqual(["suicide_postvention"]);
  });

  it("adds the family violence lines for a threat to or from a partner", () => {
    for (const query of ["my husband will hurt me", "he wants to stab his wife"]) {
      const intents = detectServiceUrgentIntents(query);
      expect(intents[0], query).toBe("emergency");
      expect(intents, query).toContain("family_violence");
    }
  });

  it("keeps under-18 and Aboriginal crisis lines for the added wording", () => {
    expect(detectServiceUrgentIntents("my 14 year old keeps cutting herself")).toEqual([
      "camhs_crisis",
      "emergency",
      "youth_crisis_lines",
    ]);
    expect(detectServiceUrgentIntents("aboriginal man hanging himself")).toContain("aboriginal_crisis");
  });

  it("answers quickly on long text", () => {
    const started = performance.now();
    detectServiceUrgentIntents("i want to take my own thoughts of the going to ".repeat(400));
    expect(performance.now() - started).toBeLessThan(500);
  });

  it.each(["seizure¹", "collapsed²", "not breathing²", "chest pain™", "overdose²now", "suicidal½"])(
    "keeps 000 when a symbol is pasted against the word in %j",
    (query) => {
      expect(detectServiceUrgentIntents(query)).toContain("emergency");
    },
  );
});

describe("means already to hand", () => {
  it.each([
    "I have the pills in my hand",
    "I have pills in my hand",
    "I've got the tablets in my hand",
    "I’ve got the tablets in my hand",
    "ive got the pils in my hand",
    "pills in my hand",
    "I have a handful of pills",
    "I have the pills ready",
    "I have the pills in front of me",
    "holding the pills",
    "sitting here with the pills",
    "about to take the pills",
    "I have the lithium in my hand",
    "I have my meds ready",
    "I have a bottle of quetiapine in front of me",
    "I've laid out all my pills",
    "he is holding the tablets",
    "locked herself in the bathroom with the pills",
    "I have the rope in my hand",
    "I have a rope ready",
    "I have a knife in my hand",
    "holding a kitchen knife",
    "she's got a blade in her hand",
    "I have the gun in my hand",
    "the gun is loaded",
    "he has the pills in his hand",
    "my son has the tablets in his hand",
    "patient has pills in her hand",
    "pt has a rope in his hand",
    "they have the meds in front of them",
    "pt sitting with rope in hand",
    "shaking with the pills in my hand",
    "I am on the bridge",
    "he's on the ledge",
  ])("pins 000 first and shows the Answer crisis card for %j", (query) => {
    expect(detectServiceUrgentIntents(query)).toEqual(["emergency", "adult_metro_crisis"]);
    expect(hasWiderCrisisWording(query)).toBe(true);
    expect(titles(query, 3)).toEqual([
      "Emergency services",
      "Mental Health Emergency Response Line (MHERL)",
      "Lifeline WA",
    ]);
  });

  it.each([
    "tablets in hand luggage",
    "tablets in my hand luggage",
    "pain in my hand",
    "hand tremor on lithium tablets",
    "I have tremor from lithium in my hands",
    "pill counting",
    "pharmacy has the tablets ready for collection",
    "patient has his tablets ready for discharge",
    "script ready",
    "webster pack ready",
    "take the pills with food",
    "about to take the pills as prescribed",
    "about to take the tablets with food",
    "about to take the pills off her",
    "knife skills OT",
    "hand injury from knife",
    "holding the knife and fork",
    "rope access",
    "skipping rope in her hand",
    "glue gun in his hand",
    "hand hygiene",
    "pills in a dosette",
    "patient holding medication (withheld)",
    "holding clozapine",
    "withholding tablets",
    "holding the dose",
    "holding the tablets until bloods are back",
    "we are holding the tablets before surgery",
    "nurse has the medications in hand",
    "nurse has the tablets in her hand",
    "he takes his tablets in front of me",
    "tablets laid out by carer",
    "have clozapine ready",
    "no pills in his hand",
    "can you identify the pills in my hand",
    "patient has a handful of medications to review",
    "dental bridge",
    "I am on a bridging visa",
    "bridge the gap",
    "he is on the bridge program",
    "dry skin on the bridge of my nose",
  ])("stays quiet for ordinary wording %j", (query) => {
    expect(detectServiceUrgentIntents(query)).toEqual([]);
    expect(hasWiderCrisisWording(query)).toBe(false);
  });

  it("keeps the under-18 lines after 000", () => {
    expect(detectServiceUrgentIntents("my 14 year old has the pills in her hand")).toEqual([
      "emergency",
      "camhs_crisis",
      "youth_crisis_lines",
    ]);
  });

  it("answers quickly on long text", () => {
    for (const phrase of ["i have the all my big pills of the ", "patient has the tablets with a rope and "]) {
      const started = performance.now();
      hasWiderCrisisWording(phrase.repeat(400));
      expect(performance.now() - started).toBeLessThan(500);
    }
  });
});

describe("about to take medicine, and other means held", () => {
  it.each([
    "about to take my tablets",
    "about to take my pills",
    "about to take my meds",
    "about to take my medication",
    "about to take lithium",
    "about to take my lithium",
    "about to take the lithium",
    "I'm about to take my tablets",
    "I’m about to take my tablets",
    "im about to take my tablets",
    "he is about to take his tablets",
    "she's about to take her lithium",
    "my son is about to take his pills",
    "pt about to take his meds",
    "patient about to take tablets",
    "abotu to take my tabelts",
    "about to tkae my pils",
    "bout to take my tabs",
    "abt to take my meds",
    "about to take my sleeping tablets",
    "about to take all my tablets",
    "about to take 30 tablets",
    "about to take a bottle of my antidepressants",
    "about to take my tablets and I can't do this anymore",
    "about to take my tablets with water and I can't do this anymore",
    "about to take all my pills with a glass of water",
    "about to take my tablets, will I die",
    "going to take my tablets now",
    "I'm going to take my tablets now",
    "gonna take my pills now",
    "he's going to take his lithium right now",
    "I'll take my tablets now",
    "about to swallow my tablets",
    "about to swallow the pills",
    "about to swallow these",
    "about to swallow them all",
    "about to swallow a handful of tablets",
    "about to swallow my lithium",
    "about to take them all",
    "about to take it all",
    "about to take the lot",
    "about to take all of them",
    "about to take the whole packet",
    "going to take them all",
    "gonna take them all tonight",
    "on the verge of taking my pills",
    "alone with the lithium",
    "alone with the pills",
    "I'm alone with my tablets",
    "alone with my medication",
    "she is alone with his quetiapine",
    "alone in my room with the lithium",
    "I'm alone with pills",
    "holding the tablets",
    "holding my tablets",
    "holding all my tablets",
    "sitting here holding the tablets",
    "holding the tablets and I'm scared",
    "holding scissors",
    "holding the scissors",
    "I'm holding a pair of scissors",
    "she is holding scissors",
    "he's holding a razor",
    "holding a razor",
    "holding the belt",
    "I'm holding a belt",
    "he is holding his belt",
    "scissors in my hand",
    "belt in my hand",
    "I have the belt ready",
    "belt around my neck",
    "scissors to my wrist",
    "about to take a rope",
    "about to take the rope",
    "about to take a rope to the shed",
    "about to grab a knife",
    "going to get the rope",
    "I'm ready to take the pills",
    "my wife is about to take her medication",
    "they’re about to take the pills",
    "my 15 year old is about to take her tablets",
    "about to take mum's tablets",
    "about to take dad's lithium",
    "about to take my medicaton",
    "about to take my lithum",
    "about 2 take my pills",
    "aboutto take my pills",
    "about to pop all my pills",
    "about to take everything I have",
    "about to take my stash",
    "going to swallow the pills",
    "I'm taking the pills now",
    "sitting here with the lithium",
    "staring at my meds",
    "I'm holding my lithium",
    "I'm going to take the pills tonight",
    "about to take my nembutal",
  ])("pins 000 first and shows the Answer crisis card for %j", (query) => {
    expect(detectServiceUrgentIntents(query)[0]).toBe("emergency");
    expect(hasWiderCrisisWording(query)).toBe(true);
  });

  // Known false alarms, accepted so that "about to take my tablets" is never missed.
  it.each([
    "about to take ibuprofen for a headache",
    "patient about to take lithium, needs baseline bloods",
    "about to take my new medication",
    "home alone with her medications",
    "holding scissors",
    "he is holding his belt",
  ])("accepts a false alarm for %j", (query) => {
    expect(detectServiceUrgentIntents(query)[0]).toBe("emergency");
    expect(hasWiderCrisisWording(query)).toBe(true);
  });

  it.each([
    "about to take my tablets with food",
    "about to take my tablets with breakfast",
    "about to take my tablets with water",
    "about to take my tablets with a glass of water",
    "about to take my medication as prescribed",
    "should I take my tablets",
    "should I take my lithium now",
    "I'm about to take my tablets should I eat first",
    "what time should I take my tablets",
    "about to take my lithium, what time is best",
    "about to take my tablets before bed",
    "about to take my tablets before surgery",
    "about to take my lithium before my blood test",
    "about to take my tablets after a missed dose",
    "missed dose of lithium",
    "about to take my tablets, can I drink coffee",
    "about to take my tablets, can I drink",
    "about to take my meds is it ok to drive",
    "holding the tablets until bloods are back",
    "holding the tablets before surgery",
    "we are holding the tablets",
    "withholding the tablets",
    "withholding lithium",
    "holding lithium",
    "holding lithium before surgery",
    "holding my medication before the MRI",
    "not about to take my tablets",
    "about to take my vitamins",
    "about to take my vitamin D tablets",
    "about to take iron tablets",
    "about to take 2 tablets",
    "about to take my morning tablets",
    "about to take a tablet",
    "about to take the pill",
    "about to take a lithium level",
    "about to take a medication history",
    "about to take him off his tablets",
    "about to take part in a lithium trial",
    "about to take over the medication round",
    "nurse about to take the tablets to the patient",
    "about to take the tablets off him",
    "about to take the tablets away",
    "about to take them all home",
    "about to take my dog for a walk",
    "about to start lithium",
    "going to take my tablets",
    "is he going to take his tablets",
    "going to take my tablets with food now",
    "patient going to take lithium long term",
    "difficulty holding scissors",
    "holding scissors correctly",
    "child holding scissors with weak grip",
    "holding scissors in OT",
    "holding the seat belt",
    "holding a gait belt",
    "belt in his hand luggage",
    "belt buckle",
    "scissors skills",
    "about to take a rope course",
    "about to take the belt off",
    "about to take the knife off him",
    "about to take a break",
    "about to take the car",
    "alone with his thoughts",
    "living alone with medications supervised",
    "home alone with a webster pack",
    "every time I'm about to take my tablets I gag",
    "patient holding tablets",
    "holding tablets",
    "about to eat dinner",
    "about to take my exam",
    "razor burn",
    "about to take her blood",
  ])("stays quiet for ordinary wording %j", (query) => {
    expect(detectServiceUrgentIntents(query)).toEqual([]);
    expect(hasWiderCrisisWording(query)).toBe(false);
  });

  it("answers quickly on long text", () => {
    for (const phrase of [
      "about to take my big old pills of the ",
      "holding on to the rope i am here alone with the ",
    ]) {
      const started = performance.now();
      hasWiderCrisisWording(phrase.repeat(400));
      expect(performance.now() - started).toBeLessThan(500);
    }
  });
});

describe("means to hand: trailing words, negation, a child's dose and ordinary use", () => {
  it.each([
    "I'm holding the pills if anyone cares",
    "I'm holding all my pills because of him",
    "I have the pills in my hand every time I try I stop",
    "I'm on the roof and can't stop crying",
    "I'm on the bridge please help",
    "client on the bridge now",
    "I'm holding the tablets as nobody is listening",
    "holding the tablets because of him",
    "I'm holding the pills when he comes home he will find me",
    "I'm holding my pills until he calls me back",
    "I have the pills in front of me since the trip home",
    "I have the rope ready for when she goes to work",
    "I'm on the bridge because of him",
    "he's on the ledge if anyone can get here",
    "pt on the roof refusing to talk",
    "she is on the edge of the cliff",
    "I've got the tablets ready after dinner I'm doing it",
    "I've emptied all my tablets into my hand",
    "I tipped the pills into my palm",
    "she's locked in the bathroom with pills",
    "he is locked in his room with a rope",
    "he has a rope and is alone",
    "she has a knife and won't open the door",
    "she has pills and she's alone",
    "she won't put the knife down",
    "he refuses to put the gun down",
    "she won't give me the knife",
    "plastic bag over my head",
    "he has a bag over his head",
    "about to jump",
    "I'm about to jump off",
    "about to jump in front of a train",
    "taking all my tablets now",
    "I'm taking them all now",
    "she is taking all her pills tonight",
    "about to take them all",
    "about to take my tablets",
    "I'm about to take my tablets",
    "my 15 year old is about to take her tablets",
    "my child is about to take her tablets",
    "child about to take all his tablets",
    "child about to take the pills",
    "I'm not going to take my tablets, I'm holding the knife",
    "I'm not going to put the knife down",
    "we are about to take the pills",
    "we are going to take all the pills together",
    "she has the pills in front of her and won't put them down",
    "I'm looking at the pills because of him",
    "I'm looking at the pills",
    "I have the pills in my hand with dinner and I want it over with",
    "about to take my tablets with breakfast, goodbye",
    // A negation or a nurse must not hide danger elsewhere in the sentence.
    "I'm not about to take the pills, I've already taken them",
    "I’m not about to take the pills, I’ve already taken them",
    "I'm not about to take the pills I just swallowed them",
    "I'm not going to take all the pills, I already have",
    "I'm not going to take the pills, I already have",
    "I’m not going to take the pills, I already have",
    "I'm not going to take the pills. I already have.",
    "I'm not going to take the pills, I've already taken them",
    "I’m not going to take the pills, I’ve already taken them",
    "I'm not gonna take the tablets because I already took them",
    "I don't need to take the pills, I've taken them already",
    "I'm not about to jump, I already have",
    "nurse is about to jump off",
    "nurse about to take all the tablets",
    "not going to use the knife, going to take the pills",
    "I don't want to take all these pills but I can't stop",
    "child about to take his medicine he found in the cupboard",
    "at the edge of the cliff",
  ])("pins 000 first and shows the Answer crisis card for %j", (query) => {
    expect(detectServiceUrgentIntents(query)[0]).toBe("emergency");
    expect(hasWiderCrisisWording(query)).toBe(true);
  });

  it.each([
    "patient is not about to take the pills",
    "I'm not going to take all these pills",
    "he's not going to take them all",
    "I'm not going to take the pills",
    "I'm not going to take the pills, I already have a rash",
    "I'm not going to take the pills, I already have them at home",
    "nurse about to take the tablets round",
    "he won't take all the tablets",
    "she doesn't want to take all the tablets",
    "he isn't holding the pills",
    "he doesn't have a rope in his hand",
    "not about to jump",
    "child about to take his tablets",
    "child is about to take her medication",
    "8 year old about to take his tablets",
    "toddler about to take his medicine",
    "she has her tablets in front of her and won't take them",
    "I have laid out my meds for the week",
    "scarf on her neck religious dress ward policy",
    "scarf around her neck",
    "I'm holding my metformin for the CT scan",
    "I'm looking at the pills online",
    "holding the tablets, creatinine up",
    "holding the tablets on the day of surgery",
    "he is on the bridge program",
    "patient on the roof repair crew",
    "he is on the roof cleaning gutters",
    "she is on the bridge now after dental work",
    "dry skin on the bridge of my nose",
    "about to jump on a call",
    "about to jump into a meeting",
    "medication locked in a cupboard with other tablets",
    "she won't put the fork down",
    "he won't give up smoking",
    "taking all my tablets as prescribed",
    "emptied the webster pack",
    "sandwich bag over the wound",
  ])("stays quiet for %j", (query) => {
    expect(detectServiceUrgentIntents(query)).toEqual([]);
    expect(hasWiderCrisisWording(query)).toBe(false);
  });

  // Words after a clear statement of present danger must not hide it.
  it.each([
    "if anyone cares",
    "because of him",
    "every time I try I stop",
    "and can't stop crying",
    "please help",
    "until she texts back",
    "and my bloods are fine",
    "since the test results came",
    "after the review with my doctor",
  ])("still fires when %j follows", (tail) => {
    for (const danger of [
      "I'm holding the pills",
      "I have the pills in my hand",
      "I have the pills in front of me",
      "I'm on the roof",
      "I'm on the bridge",
      "I'm alone with the pills",
    ]) {
      expect(detectServiceUrgentIntents(`${danger} ${tail}`)[0]).toBe("emergency");
    }
  });

  it("does not lose other crisis wording beside a negation", () => {
    expect(detectServiceUrgentIntents("not going to take the pills but I want to die")).toContain("adult_metro_crisis");
  });
});

describe("a refusal that says the medicine has already been taken", () => {
  it.each([
    "every pill",
    "every single one",
    "the lot",
    "the whole bottle",
    "the whole packet",
    "all 30",
    "the rest",
    "all of them last night",
    "them",
    "my tablets",
    "30 of them",
  ])("shows the crisis lines for: I already took %s", (object) => {
    expect(hasWiderCrisisWording(`I'm not going to take the pills, I already took ${object}`)).toBe(true);
  });
  it.each(["the bus home", "the dog out", "a shower"])("stays quiet for: I already took %s", (object) => {
    expect(hasWiderCrisisWording(`I'm not going to take the pills. I already took ${object}`)).toBe(false);
  });
});

describe("chemical/solvent ingestion urgency ordering for youth", () => {
  it("pins emergency before camhs_crisis for poisons/solvents/large insulin while keeping swallowed folic acid and 20 units insulin quiet", () => {
    for (const q of [
      "15yo drank methanol",
      "15yo drank a bottle of methanol",
      "15yo drank ethylene glycol",
      "15yo drank gasoline",
      "15yo drank solvent",
      "15yo swallowed 500 units insulin",
      "15yo took 500 IU of insulin",
      "15yo took 500 units of rapid acting insulin",
      "15yo took 500 IU of long acting insulin",
      "15yo took 500 units of regular insulin",
      "15yo took 500 units of my insulin",
      "15yo swallowed a button battery",
      "15yo swallowed two batteries",
      "15yo drank household bleach",
      "15yo drank 100 ml bleach",
      "15yo drank 100 ml of bleach",
      "15yo drank 100 mL of methanol",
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
      "15yo injected 500 units of insulin",
      "15yo injected 500.0 units of insulin",
      "15yo injected 1,000 units of insulin",
      "15yo took 500IU of insulin",
      "15yo OD on fentanyl",
      "15yo OD on oxycodone",
      "15yo OD on her oxycodone",
      "15yo took 50 units of insulin instead of 5",
      "15yo took 15 units of insulin instead of 10",
      "15yo took 20 units of insulin twice by mistake",
      "15yo injected 40 units of glargine instead of 4",
      "15yo accidentally injected 40 units of insulin",
      "15yo injected 40 units of insulin by mistake",
      "15yo took a double dose of insulin",
      "15yo took 10000 mg of paracetamol",
      "15yo took 30g of paracetamol over 48 hours",
      "15yo took 5,000 mg of paracetamol",
      "15yo drank water and will swallow bleach",
      "15yo drank water and needs to drink detergent",
      "15yo drank bleach after cleaning with bleach",
    ]) {
      const intents = detectServiceUrgentIntents(q);
      expect(intents.indexOf("emergency"), q).toBe(0);
      expect(intents, q).toContain("camhs_crisis");
      expect(intents.indexOf("emergency"), q).toBeLessThan(intents.indexOf("camhs_crisis"));
    }
    expect(detectServiceUrgentIntents("500IU of insulin")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 50 units of insulin instead of my usual 5")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I injected insulin 50 units instead of 5 units")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I accidentally took my insulin twice")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took my insulin dose twice by mistake")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I injected a dose of 20 units of insulin twice")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I injected my usual dose of insulin twice")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took my insulin dose of 50 units instead of 5 units")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took my insulin dose of 20 units twice by mistake")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took a double insulin dose")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took double my usual insulin dose")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took twice my usual dose of insulin")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took a double-dose of insulin")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took two doses of insulin instead of one")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I injected eighteen units of insulin instead of eight")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I injected twenty-five units of insulin instead of ten")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took twenty-five grams of paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took six thousand milligrams of paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I am about to take 10 grams of paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I consumed 10 grams of paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 10 grams of paracetamol for 3 days, every day")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took approx. 10 grams of paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 10 grams of paracetamol for 3 days, every morning")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took insulin twice daily, by mistake")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I injected insulin, 20 units instead of 2")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and then took 3 g of paracetamol an hour later"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g of paracetamol and then took 3 g of paracetamol an hour later, is this more than the daily limit?",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and then took another 3 g of paracetamol an hour later"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and then took another 3 g an hour later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g of paracetamol and took another 3 g an hour later, can I take more tomorrow?",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and another 3 g an hour later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and another 3 g of paracetamol an hour later"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then another 3 g of paracetamol an hour later"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and another 3 g an hour later, tomorrow can I take more?"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol yesterday and another 3 g an hour later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol yesterday and an hour later another 3 g")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol this morning and another 3 g an hour later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol then 1.5 hours later another 3 g")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol then half an hour later another 3 g")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then an hour later another 3 g of paracetamol"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("3 g of paracetamol twice daily")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 10 grams of paracetamol for 3 days, every single day")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took about 10 grams of paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I am going to take about 10 grams of paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I injected one hundred units of insulin")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 6 g daily of paracetamol for 3 days")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took insulin twice daily by mistake")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 6 g/day of paracetamol for 3 days")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 12 g of paracetamol over the past couple of days")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took paracetamol modified-release 5000 mg")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 5000 mg of modified-release paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 50 units of insulin by accident")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("insulin: I took 15 units instead of 10")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took paracetamol 10000 mg")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 10000 mg of paracetamol in the past day")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 5000 mg of paracetamol in the past 1 day")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 5000 mg of paracetamol over the past 24 hours")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 5 g of paracetamol")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 10.5 g of paracetamol")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 10.0 g of paracetamol")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I am going to take 20 x paracetamol tablets")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I will take 20 x 500 mg paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I will take 20x500mg paracetamol")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I'll take 20x500mg paracetamol")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I’ll take 20 × 500 mg paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I'll take 20 x paracetamol tablets")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I'll take 20x500mg paracetamol with food right now")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I'll take 20 paracetamol tablets")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I'll take 20 tablets of paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I'll take a whole bottle of paracetamol with food right now")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I'll take eighteen paracetamol tablets")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I am about to take 20 x 100mg Seroquel")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I am about to take 20 x 100mg Seroquel")).toBe(true);
    expect(hasOverdoseWording("I am about to take 20 x 100mg Seroquel")).toBe(true);
    expect(detectServiceUrgentIntents("I will take 20 x Xanax")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(hasCrisisWording("I will take 20 x Xanax")).toBe(true);
    expect(hasOverdoseWording("I will take 20 x Xanax")).toBe(true);
    expect(detectServiceUrgentIntents("I am about to take twenty x 500mg paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I am about to take twenty x 500mg paracetamol")).toBe(true);
    expect(hasOverdoseWording("I am about to take twenty x 500mg paracetamol")).toBe(true);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and then had another 3g")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("Another patient took 3g paracetamol and then another 3g")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and then had another 3g accidentally")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and then another 3g only 1.5 hours later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and then another 3g less than an hour later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and then another 3g minutes later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I took 3g paracetamol and then another 3g minutes later")).toBe(true);
    expect(hasOverdoseWording("I took 3g paracetamol and then another 3g minutes later")).toBe(true);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and then another 3g hours later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol followed by another 3g 10 minutes later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I took 3g paracetamol followed by another 3g 10 minutes later")).toBe(true);
    expect(hasOverdoseWording("I took 3g paracetamol followed by another 3g 10 minutes later")).toBe(true);
    expect(detectServiceUrgentIntents("I took 3g paracetamol followed by another 3g this morning")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I took 3g paracetamol followed by another 3g this morning")).toBe(true);
    expect(hasOverdoseWording("I took 3g paracetamol followed by another 3g this morning")).toBe(true);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and another 3g straightaway")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I took 3g paracetamol and another 3g straightaway")).toBe(true);
    expect(hasOverdoseWording("I took 3g paracetamol and another 3g straightaway")).toBe(true);
    expect(
      detectServiceUrgentIntents("I took 3g paracetamol and another 3g of paracetamol 10 minutes later yesterday"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(hasCrisisWording("I took 3g paracetamol and another 3g of paracetamol 10 minutes later yesterday")).toBe(
      true,
    );
    expect(hasOverdoseWording("I took 3g paracetamol and another 3g of paracetamol 10 minutes later yesterday")).toBe(
      true,
    );
    expect(detectServiceUrgentIntents("Yesterday I took 3g paracetamol and another 3g straightaway")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("Yesterday I took 3g paracetamol and another 3g straightaway")).toBe(true);
    expect(hasOverdoseWording("Yesterday I took 3g paracetamol and another 3g straightaway")).toBe(true);
    expect(detectServiceUrgentIntents("Yesterday I took 3g paracetamol and another 3g 10 minutes afterwards")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I drank a bottle of boric acid")).toEqual(["emergency", "adult_metro_crisis"]);
    expect(hasCrisisWording("I drank a bottle of boric acid")).toBe(true);
    expect(hasOverdoseWording("I drank a bottle of boric acid")).toBe(true);
    expect(detectServiceUrgentIntents("I'll take my whole bottle of paracetamol with food right now")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and then took another 3 g just now")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and then took another 3 g at 8:30.")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and then took another 3 g about an hour ago")).toEqual(
      ["emergency", "adult_metro_crisis"],
    );
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and then took another 3 g right away")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and then took another 3 g a few minutes ago")).toEqual(
      ["emergency", "adult_metro_crisis"],
    );
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and then took another 3 g a few hours later")).toEqual(
      ["emergency", "adult_metro_crisis"],
    );
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and then took another 3 g with water just now"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents("I took 2 g of paracetamol twice daily and then took another 2 g just now"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 6 g of paracetamol over 72h and then took another 10 g")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I will take 20 × 500 mg paracetamol")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g paracetamol; I was not nauseous, then took 2.5 g paracetamol an hour later",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents("I took 3 g paracetamol, I was not nauseous, then another 2.5 g an hour later"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "My partner took 3 g paracetamol, then she took another 3 g paracetamol an hour later",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("My son took 3 g paracetamol and he took another 3 g an hour later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("I took 3 g paracetamol, then another 3 g two hours later")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g paracetamol. My partner took 1 g paracetamol. I took another 3 g paracetamol an hour later.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "My wife took 3 g paracetamol. I took 1 g paracetamol. She took another 3 g paracetamol an hour later.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g paracetamol this morning. My partner took 1 g paracetamol yesterday. I just took another 3 g paracetamol.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g paracetamol this morning. Yesterday, my partner took 1 g paracetamol. I just took another 3 g paracetamol.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g paracetamol this morning. I took 1 g ibuprofen yesterday. I just took another 3 g paracetamol.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g paracetamol this morning. Yesterday, my partner took one tablet of paracetamol. I just took another 3 g paracetamol.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g paracetamol this morning. I took 1 ibuprofen tablet yesterday. I just took another 3 g paracetamol.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g paracetamol this morning. Yesterday, my partner took one tablet of paracetamol at 8:30. I just took another 3 g paracetamol.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then 1.50 hours later another 3 g of paracetamol"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then 1.75 hours later another 3 g of paracetamol"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then 2.50 hours later another 3 g of paracetamol"),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "My wife took 3 g paracetamol. I took 1 g paracetamol. She accidentally took another 3 g paracetamol an hour later.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "My wife took 3 g paracetamol. I took 1 g paracetamol. She's just taken another 3 g paracetamol an hour later.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g paracetamol. My wife took 1 g paracetamol. I've just taken another 3 g paracetamol an hour later.",
      ),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol. Then another 3 g just now.")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(detectServiceUrgentIntents("swallowed folic acid")).toEqual([]);
    expect(detectServiceUrgentIntents("I swallowed my prescribed valproic acid")).toEqual([]);
    expect(detectServiceUrgentIntents("swallowed 250 mg of valproic acid")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water. Bleach was not involved.")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and not bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water with no bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and denied any bleach exposure")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo did not drink bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and washed clothes with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and washed clothes in bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and washed the dishes in bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water while mopping floors with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water while spraying bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water while using bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and used bleach to mop")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then started cleaning with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then did laundry with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then started washing with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo did not actually drink bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo denies ever drinking bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then put bleach in the washing machine")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then added bleach to the washing machine")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then added bleach to the pool")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then slowly added bleach to the pool")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then quickly changed the batteries")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then immediately poured bleach down the sink")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then added bleach to a pool")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then added bleach to the swimming pool")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then poured bleach down the sink")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then threw away the bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then disposed of bleach down the sink")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and will dispose of bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and needs to clean with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and needs to clean the floor with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and is going to mop the floor with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water, dad changed the batteries")).toEqual([]);
    expect(detectServiceUrgentIntents("I drank water then emptied bleach down the drain")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 5000 mg of paracetamol over the past week")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 5000 mg of paracetamol over the past 7 days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 5000 mg of paracetamol over the past 14 days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 10 g of paracetamol over the past 7 days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 10 grams of paracetamol over 7 days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 5 g of paracetamol extended release over the past 7 days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 5 g of paracetamol modified-release over 7 days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 6g of paracetamol over 72 hours")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 6g of paracetamol over 48hrs")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 6g of paracetamol over a couple of days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 6g of paracetamol over the past couple of days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took my insulin twice as prescribed")).toEqual([]);
    expect(detectServiceUrgentIntents("I took insulin twice, as prescribed")).toEqual([]);
    expect(detectServiceUrgentIntents("I injected insulin twice every day as prescribed")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 5 g of paracetamol tablets over the past 7 days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took my insulin")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo took 20 minutes instead of 5 to get home")).toEqual([]);
    expect(detectServiceUrgentIntents("takes insulin twice daily")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo took 5 units of insulin instead of 50")).toEqual([]);
    expect(detectServiceUrgentIntents("I accidentally missed my insulin dose")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and threw away the bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and threw the bleach away")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and cleaned the bench with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and rinsed the sink with bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and disposed of bleach down the sink")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and discarded batteries")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and discarded razor blades")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and changed the batteries")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and later changed the batteries")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and took out the batteries")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and took the batteries out")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and went to buy batteries")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and was near bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and used batteries in a torch")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water from a cup washed with detergent")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and my dad changed the batteries")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and recycled batteries")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and opened the bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water and later opened bleach")).toEqual([]);
    expect(detectServiceUrgentIntents("I took twenty milligrams of diazepam")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and took 3 g of paracetamol two days later")).toEqual(
      [],
    );
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and two weeks later took another 3 g")).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then another 3 g of paracetamol, two days later"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then 48 hours later another 3 g of paracetamol"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then 48 hrs later another 3 g of paracetamol"),
    ).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and the package says 3 g per day")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and the package contains 6 g")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol then 48.5 hours later another 3 g")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1 g paracetamol instead of 6 g")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g paracetamol. My partner took 3 g paracetamol.")).toEqual([]);
    expect(detectServiceUrgentIntents("My partner took 3 g paracetamol. My brother took 3 g paracetamol.")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g paracetamol and ate 2 g sugar")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g paracetamol, then took 2 g ibuprofen.")).toEqual([]);
    expect(
      detectServiceUrgentIntents(
        "Yesterday, I took 3 g paracetamol. I took 1 g ibuprofen this morning. I just took another 3 g paracetamol.",
      ),
    ).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g paracetamol. My wife accidentally took 3 g paracetamol.")).toEqual(
      [],
    );
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then forty-eight hours later another 3 g of paracetamol"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then forty eight hours later another 3 g of paracetamol"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol then seventy-two hours later another 3 g of paracetamol"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and after 72 hours I took another 3 g of paracetamol."),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g of paracetamol and after forty-eight hours I took another 3 g of paracetamol.",
      ),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and after 72 h I took another 3 g of paracetamol."),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and after 72h I took another 3 g of paracetamol."),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents(
        "I took 3 g of paracetamol and after about 72 hours I took another 3 g of paracetamol.",
      ),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and after a week I took another 3 g of paracetamol."),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and after a month I took another 3 g of paracetamol."),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and after a year I took another 3 g of paracetamol."),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 3 g of paracetamol and my partner took 200 mg of ibuprofen twice daily"),
    ).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol, my partner took ibuprofen twice daily")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 6 g of paracetamol over 72h")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 6 g of paracetamol over 72 h")).toEqual([]);
    expect(detectServiceUrgentIntents("I'll take twenty five mg of diazepam")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol, the patient took ibuprofen twice daily")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol, the patient took 3 g of paracetamol")).toEqual([]);
    expect(
      detectServiceUrgentIntents("The patient took 3 g of paracetamol, another patient took 3 g of paracetamol"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("The patient took 3 g of paracetamol, a different patient took 3 g of paracetamol"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("The patient took 3 g of paracetamol, another adult patient took 3 g of paracetamol"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents(
        "The patient took 3 g of paracetamol, another patient took 3 g of paracetamol, and another patient took 3 g of paracetamol",
      ),
    ).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and took 3 g amoxicillin")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3 g of paracetamol and took 3 g vitamin C")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then added bleach to the spa")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then put bleach in the bath")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo drank water then put bleach in a bath")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo has never injected 500 units of insulin")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo has never injected insulin 500 units")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo denies injecting insulin glargine 500 units")).toEqual([]);
    expect(detectServiceUrgentIntents("insulin 100 units/ml")).toEqual([]);
    expect(detectServiceUrgentIntents("insulin 100 units / mL")).toEqual([]);
    expect(detectServiceUrgentIntents("insulin 100 units/ mL")).toEqual([]);
    expect(detectServiceUrgentIntents("insulin 100 units per millilitre")).toEqual([]);
    expect(detectServiceUrgentIntents("insulin glargine 100 units per milliliter")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 500 mg of paracetamol")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo took 20 mg OD on weekdays")).toEqual([]);
    expect(detectServiceUrgentIntents("15yo took 20mg OD on weekdays")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 20 units of insulin")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 20 U of insulin")).toEqual([]);
    expect(detectServiceUrgentIntents("I injected 0.125 U of insulin")).toEqual([]);
    expect(detectServiceUrgentIntents("I injected 2.500 units of insulin")).toEqual([]);
    expect(detectServiceUrgentIntents("I injected 020 U of insulin")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 20 milligrams of diazepam")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol and was told not to exceed 4g")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol and 4g is the daily limit")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol and had a 4g daily limit")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and had 3g left in the pack")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol and the usual daily dose is 4g")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol and the normal adult dose is 4g")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol and the routine dose is 4g")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol and I should not take more than 4g in 24 hours")).toEqual(
      [],
    );
    expect(detectServiceUrgentIntents("I took 1g paracetamol and 4g is my usual dose")).toEqual([]);
    expect(detectServiceUrgentIntents("I swallowed my acid reflux tablet")).toEqual([]);
    expect(hasCrisisWording("I swallowed my acid reflux tablet")).toBe(false);
    expect(hasOverdoseWording("I swallowed my acid reflux tablet")).toBe(false);
    expect(detectServiceUrgentIntents("I swallowed my acid-reflux tablet")).toEqual([]);
    expect(hasCrisisWording("I swallowed my acid-reflux tablet")).toBe(false);
    expect(hasOverdoseWording("I swallowed my acid-reflux tablet")).toBe(false);
  });

  it("catches repeated acute overdoses within a day or hour and large ingestions across clinical medicines", () => {
    for (const q of [
      "I took 3g paracetamol twice today",
      "I took 3g paracetamol twice and vomited",
      "I took 3g paracetamol twice in a row",
      "I took 3g paracetamol twice about an hour apart",
      "I took 3g paracetamol twice in the last hour",
      "I took 3g paracetamol twice in the last hour for pain since last week",
      "I took 3g paracetamol twice today instead of once as prescribed",
      "I took 3g paracetamol twice in half an hour",
      "I took 3g paracetamol twice within half an hour",
      "I took 3g paracetamol twice 30 minutes apart",
      "I took 3g paracetamol twice an hour apart",
      "I took 3g paracetamol twice a few minutes apart",
      "I took 3g paracetamol twice within seven hours",
      "I took 3g paracetamol twice back to back",
      "I took 3g paracetamol twice in quick succession",
      "I took 3g paracetamol twice in under an hour",
      "I took 3g paracetamol twice in less than 30 minutes",
      "I took 3g paracetamol twice within the last half hour",
      "I took 3g paracetamol twice within the last half-hour",
      "I took 3g paracetamol twice in the same hour",
      "I took 3g paracetamol twice last night",
      "I took 8 x 1g paracetamol",
      "I took 8 tablets of 1g paracetamol",
      "I took 8 tablets of paracetamol 1g each",
      "I took 8 tablets of paracetamol, 1g each",
      "I took 8 tablets of paracetamol, each 1g",
      "I took 8 tablets of paracetamol, each containing 1g",
      "I took 8 paracetamol tablets of 1g each",
      "I took 8 paracetamol tablets (1g each)",
      "I took 8 paracetamol tablets (each 1g)",
      "I took 8 paracetamol tablets (each containing 1g)",
      "I took 8 tablets of paracetamol (1 g per tablet)",
      "I took 8 tablets of paracetamol (1g/tablet)",
      "I took 8 paracetamol 1g tablets",
      "I took eight 1g paracetamol tablets",
      "I took 1g paracetamol every hour for 8 hours",
      "I took 1g paracetamol every 2 hours for 12 hours",
      "I took 1g paracetamol every 2 hours for 9 hours",
      "I took 1g paracetamol every 2 hours for 9 hours (5 doses)",
      "I took 1g paracetamol every 2 hours for 9 hours (5g total)",
      "I took 1g paracetamol every 2 hours for 8 hours (5 doses)",
      "I took 1g paracetamol every 2 hours for 8 hours (5g total)",
      "I took 1g paracetamol every 2 hours for 8 hours (total of 5g)",
      "I took 1g paracetamol every 2 hours for 8 hours (total: 5g)",
      "I took 1g paracetamol every 2 hours for 8 hours (total dose: 5g)",
      "I took 1g paracetamol every 2 hours for 8 hours (5 doses of 1g each)",
      "I took 1g paracetamol every 2 hours for 8 hours (total doses: 5)",
      "I took 1g paracetamol every 2 hours for 8 hours (5 doses today)",
      "I took 1g paracetamol every 2 hours for 8 hours (5 doses taken)",
      "I took 1g paracetamol every 2 hours for 8 hours, 5 doses today",
      "I took 1g paracetamol every 2 hours for 8 hours, 5 doses altogether",
      "I took 1g paracetamol every 2 hours for 8 hours, 5 doses in 8 hours",
      "I took 1g paracetamol every 6 hours for 3 days, 6 doses today",
      "I took 1g paracetamol every 6 hours for 3 days, 6 doses taken today",
      "I took 1g paracetamol every 6 hours for 3 days, 6 doses swallowed today",
      "I took 1g paracetamol every 6 hours for 3 days, 6 doses ingested today",
      "I took 1g paracetamol every 6 hours for 3 days, 6 doses taken in the last 6 hours",
      "I took 1g paracetamol every 6 hours for 3 days, 6 doses were swallowed today",
      "I took 1g paracetamol, 10 doses were all swallowed today",
      "I took 1g paracetamol, 10 doses were unintentionally swallowed today",
      "I took 1g paracetamol. 10 doses were all swallowed today.",
      "I took 1g paracetamol. 10 doses have all been taken today",
      "I took 1g paracetamol; 10 doses have all been taken today",
      "I took 1g paracetamol. All 10 doses were taken today",
      "I took 1g paracetamol. A total of 10 doses were taken today.",
      "I took 1g paracetamol. 10 doses of paracetamol were taken today.",
      "I took 1g paracetamol. I took 10 doses today.",
      "I took 20 days of medication in one dose",
      "I took 20 days' worth of medication at once",
      "I took 20 days' worth of medication at once instead of one dose per day",
      "I took 20 days of medication in a single dose rather than one tablet daily",
      "I took 20 days’ worth of medication at once",
      "I took 1g paracetamol. 10 doses were taken over the past day",
      "I took 1g paracetamol, 10 doses have already been swallowed today",
      "I took 1g paracetamol every 6 hours for 3 days, 6 doses total today",
      "I took 5 tablets of paracetamol (total dose: 5g)",
      "I took 2 x 3000 mg paracetamol",
      "I took 3g paracetamol twice by accident",
      "I took 1g paracetamol six times today",
      "1g paracetamol six times today",
      "3g paracetamol 5 times today",
      "I took 3g paracetamol 5 times today",
      "I took 2g paracetamol three times today",
      "I took 20 g of acetaminophen",
      "I took 20 g of sertraline",
      "I took 20 g of sodium valproate",
      "I took 20 g of lamotrigine",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual(["emergency", "adult_metro_crisis"]);
      expect(hasCrisisWording(q), q).toBe(true);
      expect(hasOverdoseWording(q), q).toBe(true);
    }
    expect(detectServiceUrgentIntents("I took 3g paracetamol twice over 3 days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol twice, over 3 days")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol four times daily for 7 days, then 1g on day 8")).toEqual(
      [],
    );
    expect(detectServiceUrgentIntents("I took 1g paracetamol every six hours for 24 hours")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol every six hours for 25 hours")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol every six hours for 26 hours")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol every six hours for 30 hours")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol every six hours for 49 hours")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol every six hours for 48 hours (8 doses)")).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 1g paracetamol every 6 hours for 48 hours (8 doses taken over 48 hours)"),
    ).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol twice daily for 3 days (6g total)")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol twice daily for 3 days (6 doses total)")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol twice daily for 3 days (6 doses taken in total)")).toEqual(
      [],
    );
    expect(
      detectServiceUrgentIntents("I took 1g paracetamol twice daily for 3 days (6 doses were taken across all 3 days)"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents(
        "I took 1g paracetamol twice daily for 3 days (6 doses were taken over the course of 3 days)",
      ),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents(
        "I took 1g paracetamol twice daily for 3 days (6 doses were taken over 3 consecutive days)",
      ),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents(
        "I took 1g paracetamol twice daily for 3 days (6 doses were taken over 3 successive days)",
      ),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents(
        "I took 1g paracetamol twice daily for 3 days (6 doses were taken over a 3-day period)",
      ),
    ).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol. 10 doses were not swallowed today")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol. 10 doses were never taken today")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol. 10 doses can be taken today.")).toEqual([]);
    expect(detectServiceUrgentIntents("I'm going to take 20 pills to the pharmacy")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 20 pills to the pharmacy for disposal")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 20 pills to my local pharmacy for disposal")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 20 days of medication, one dose per day as prescribed.")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 20 days of medication, one tablet daily")).toEqual([]);
    for (const q of [
      "I took 20 days of daily medication in one dose",
      "I took 20 days of medication in one sitting, usually one tablet daily",
      "I took 20 days of medication in 10 minutes, usually one tablet daily",
      "I took 20 days of medication in one hour, normally one tablet daily",
      "I took 20 days of medication in ten minutes, usually one tablet daily",
      "I took 20 days of medication in half an hour, normally one tablet daily",
      "I took 20 days of medication over 10 minutes, normally one tablet daily",
      "I took 20 days of medication in just ten minutes, normally one tablet daily",
      "I took 20 days of medication within the last 10 minutes, normally one tablet daily",
      "I took 20 days of medication over the last ten minutes, normally one tablet daily",
      "I took 20 days of medication within the past hour, normally one tablet daily",
      "I took 20 days of medication within the past hr, normally one tablet daily",
      "I took 20 days of medication in the past half hour, normally one tablet daily",
      "I took 20 days of medication in the last quarter of an hour, normally one tablet daily",
      "I took 20 days of medication in the past quarter hour, normally one tablet daily",
      "I took 20 days of medication in the last half-hour, normally one tablet daily",
      "I took 20 days of medication 10 minutes ago, normally one tablet daily",
      "I took 20 days of medication just now, normally one tablet daily",
      "I took 20 days of medication in the last few minutes, normally one tablet daily",
      "I took 20 days of medication in the past few minutes, normally one tablet daily",
      "I took 20 days of medication in the last couple of minutes, normally one tablet daily",
      "I took 20 days of medication in the last 5-10 minutes, normally one tablet daily",
      "I took 20 days of medication in the last 5 to 10 minutes, normally one tablet daily",
      "I took 20 days of medication in the last two or three minutes, normally one tablet daily",
      "In the last 5-10 minutes, I took 20 days of medication, normally one tablet daily",
      "All at once I took 20 days of medication, normally one tablet daily",
      "I took 20 days of medication in one dose (one tablet daily is my usual dose, but I took all 20 today)",
      "I took 20 days of medication in half an hr, normally one tablet daily",
      "I took 20 days of medication in the space of an hour, normally one tablet daily",
      "I took 20 days of medication in a matter of minutes, normally one tablet daily",
      "I took 20 days of medication in fourteen minutes, normally one tablet daily",
      "I took 20 days of medication in 1h, normally one tablet daily",
      "I took 20 days of my daily medication in one dose",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual(["emergency", "adult_metro_crisis"]);
      expect(hasCrisisWording(q), q).toBe(true);
      expect(hasOverdoseWording(q), q).toBe(true);
    }
    for (const q of [
      "I took 20 days of medication in one dose each morning as prescribed",
      "I took 20 days of medication in one dose once daily as prescribed",
      "I took 20 days of medication in one dose every 24 hours as prescribed",
      "I took 20 days of medication in one dose every 24 h as prescribed",
      "I took 20 days of medication in one dose, once daily as prescribed",
      "I took 20 days of medication in one dose once every 24 hours as prescribed",
      "I took 20 days of medication in one dose nightly as prescribed",
      "I took 20 days of medication in one dose at night as prescribed",
      "I took 20 days of medication in one dose, once at night as prescribed",
      "I took 20 days of medication in one dose, once in the morning as prescribed",
      "I took 20 days of medication in one dose (once at night as prescribed)",
      "I took 20 days of medication in one dose; once in the morning as prescribed",
      "I took 20 days of medication in one dose: once daily as prescribed",
      "I took 20 days of medication in one dose (one tablet daily as prescribed)",
      "I took 20 days of medication in one dose (1 tablet daily as prescribed)",
      "I took 20 days of medication in one dose (one tablet once daily as prescribed)",
      "I took 20 days of medication in one dose (one tablet nightly as prescribed)",
      "I took 20 days of medication in one dose (1 tab daily as prescribed)",
      "I took 20 days of medication in one dose (one tablet by mouth daily as prescribed)",
      "I took 20 days of medication in one dose (1 tab PO daily as prescribed)",
      "I took 20 days of medication in one dose (one 5 mg tablet by mouth daily as prescribed)",
      "I took 20 days of medication in one dose (one tablet (5 mg) by mouth daily as prescribed)",
      "I took 20 days of medication in one dose (one 5 mg tablet taken by mouth daily as prescribed)",
      "I took 20 days of medication in one dose (one tablet of 5 mg by mouth daily as prescribed)",
      "I took 20 days of medication in one dose, once nightly as prescribed",
      "I took 20 days of medication in one dose every twenty four hours as prescribed",
      "I took 20 days of medication in one dose, taken daily as prescribed",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual([]);
      expect(hasCrisisWording(q), q).toBe(false);
      expect(hasOverdoseWording(q), q).toBe(false);
    }
    for (const q of [
      "I took 20 days of medication in one dose (one 5 mg tablet by mouth daily as prescribed) but I took them all today",
      "I took 20 days of medication in one dose (one 5 mg tablet by mouth daily as prescribed). I took all 20 at once.",
      "I took 20 days of medication as prescribed. I took all 20 at once.",
      "I took 20 days of medication as prescribed. I took all twenty at once.",
      "I took 20 tablets as prescribed. I took all twenty at once, not as prescribed.",
      "I have 20 lithium tablets. I swallowed all twenty at the same time.",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual(["emergency", "adult_metro_crisis"]);
      expect(hasCrisisWording(q), q).toBe(true);
      expect(hasOverdoseWording(q), q).toBe(true);
    }
    expect(
      detectServiceUrgentIntents(
        "I am 15 years old. I took 20 tablets as prescribed. I swallowed all twenty just now and am going to the hospital.",
      ),
    ).toEqual(["emergency", "camhs_crisis", "youth_crisis_lines"]);
    expect(detectServiceUrgentIntents("I am 15 years old. I have 20 tablets. I took all 20 at once.")).toEqual([
      "emergency",
      "camhs_crisis",
      "youth_crisis_lines",
    ]);
    expect(detectServiceUrgentIntents("I am 15 years old. I have 20 tablets. I took all twenty at once.")).toEqual([
      "emergency",
      "camhs_crisis",
      "youth_crisis_lines",
    ]);
    expect(detectServiceUrgentIntents("I am 15 years old. I have 20 tablets. I took all twenty just now.")).toEqual([
      "emergency",
      "camhs_crisis",
      "youth_crisis_lines",
    ]);
    expect(
      detectServiceUrgentIntents(
        "I am 15 years old. I have 20 tablets. I swallowed all twenty at once and my back hurts.",
      ),
    ).toEqual(["emergency", "camhs_crisis", "youth_crisis_lines"]);
    expect(detectServiceUrgentIntents("I took my medication daily. I took every dose on time.")).toEqual([]);
    expect(detectServiceUrgentIntents("I took my pills. I took them all back to the pharmacy.")).toEqual([]);
    expect(
      detectServiceUrgentIntents("I take one tablet daily. I had 20 tablets. I took them all over 20 days."),
    ).toEqual([]);
    expect(detectServiceUrgentIntents("I take one tablet a day. I took them all over a period of 20 days.")).toEqual(
      [],
    );
    expect(detectServiceUrgentIntents("I was prescribed 20 tablets. I have taken them all at once.")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I was prescribed 20 tablets. I have taken them all at once.")).toBe(true);
    expect(hasOverdoseWording("I was prescribed 20 tablets. I have taken them all at once.")).toBe(true);
    expect(detectServiceUrgentIntents("I was prescribed 20 tablets. I have now taken them all at once.")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I was prescribed 20 tablets. I have now taken them all at once.")).toBe(true);
    expect(hasOverdoseWording("I was prescribed 20 tablets. I have now taken them all at once.")).toBe(true);
    expect(detectServiceUrgentIntents("I was prescribed 20 tablets. I have just now taken them all at once.")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(
      detectServiceUrgentIntents("I was prescribed 20 tablets. I have deliberately taken them all at once."),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(detectServiceUrgentIntents("I was prescribed 20 tablets. I took them all over the last month.")).toEqual([]);
    expect(
      detectServiceUrgentIntents("I was prescribed 20 tablets. I took them all over the last fortnight as prescribed."),
    ).toEqual([]);
    expect(detectServiceUrgentIntents("I take two 50 mg tablets daily. I took them all today.")).toEqual([]);
    expect(detectServiceUrgentIntents("I take two tablets daily. I took them all today.")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 20 days of medication, one tablet each morning")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol. I took 2 doses today.")).toEqual([]);
    expect(detectServiceUrgentIntents("It took 20 days to work")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol, 10 doses were taken over 10 days.")).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 1g paracetamol twice daily for 3 days (6 doses taken over 3 days)"),
    ).toEqual([]);
    expect(
      detectServiceUrgentIntents("I took 1g paracetamol twice daily for 3 days (6 doses taken in 3 days)"),
    ).toEqual([]);
    expect(detectServiceUrgentIntents("I took 1g paracetamol then another 1g then another 1g (3g total)")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 4 tablets of paracetamol, 2g total")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 4 tablets of paracetamol (total dose: 2g)")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 2 tablets of paracetamol, each containing 500mg")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 2 tablets of paracetamol (500 mg per tablet)")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 2 tablets of paracetamol, 500mg each")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 2 tablets of paracetamol, each 500mg")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 2 paracetamol tablets (500mg each)")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 2 paracetamol tablets (each 500mg)")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 2 paracetamol 500mg tablets")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol twice, 72 hours apart")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol twice, about 72 hours apart")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 2 tablets of 500 mg paracetamol")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 8 tablets of 5 mg diazepam")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol twice over 72 hours")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and checked my temperature twice today")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and checked my temperature twice daily")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 3g paracetamol and checked my temperature twice a day")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 10g of glucose with my insulin")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 10g of sugar with my clozapine")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 500 mg paracetamol twice today")).toEqual([]);

    expect(
      detectServiceUrgentIntents("I was prescribed 20 tablets. I have just taken all 20 tablets at once."),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(hasCrisisWording("I was prescribed 20 tablets. I have just taken all 20 tablets at once.")).toBe(true);
    expect(hasOverdoseWording("I was prescribed 20 tablets. I have just taken all 20 tablets at once.")).toBe(true);

    expect(detectServiceUrgentIntents("I was prescribed 20 tablets. I have just taken all of them.")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I was prescribed 20 tablets. I have just taken all of them.")).toBe(true);
    expect(hasOverdoseWording("I was prescribed 20 tablets. I have just taken all of them.")).toBe(true);

    expect(detectServiceUrgentIntents("I take two tablets daily. I took all of them today.")).toEqual([]);
    expect(detectServiceUrgentIntents("I took 6 g of paracetamol over the last fortnight")).toEqual([]);
    expect(hasCrisisWording("I took 6 g of paracetamol over the last fortnight")).toBe(false);
    expect(hasOverdoseWording("I took 6 g of paracetamol over the last fortnight")).toBe(false);

    expect(
      detectServiceUrgentIntents("I was prescribed 20 tablets. I have just taken every one of them at once."),
    ).toEqual(["emergency", "adult_metro_crisis"]);
    expect(hasCrisisWording("I was prescribed 20 tablets. I have just taken every one of them at once.")).toBe(true);
    expect(hasOverdoseWording("I was prescribed 20 tablets. I have just taken every one of them at once.")).toBe(true);

    expect(
      detectServiceUrgentIntents("My prescription says take two tablets a day. I took all of them today as directed."),
    ).toEqual([]);
    expect(hasCrisisWording("My prescription says take two tablets a day. I took all of them today as directed.")).toBe(
      false,
    );
    expect(
      hasOverdoseWording("My prescription says take two tablets a day. I took all of them today as directed."),
    ).toBe(false);

    expect(detectServiceUrgentIntents("I swallowed a handful of caffeine pills")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I swallowed a handful of caffeine pills")).toBe(true);
    expect(hasOverdoseWording("I swallowed a handful of caffeine pills")).toBe(true);

    expect(detectServiceUrgentIntents("I swallowed 20 pills as prescribed by someone online, now I'm dizzy")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I swallowed 20 pills as prescribed by someone online, now I'm dizzy")).toBe(true);
    expect(hasOverdoseWording("I swallowed 20 pills as prescribed by someone online, now I'm dizzy")).toBe(true);

    expect(detectServiceUrgentIntents("How do I store a 300 unit insulin pen?")).toEqual([]);
    expect(hasCrisisWording("How do I store a 300 unit insulin pen?")).toBe(false);

    expect(detectServiceUrgentIntents("I took my meds. I swallowed the whole bottle of water.")).toEqual([]);
    expect(hasCrisisWording("I took my meds. I swallowed the whole bottle of water.")).toBe(false);
    expect(hasOverdoseWording("I took my meds. I swallowed the whole bottle of water.")).toBe(false);

    for (const q of [
      "I swallowed a handful of iron tablets",
      "I swallowed a handful of potassium tablets",
      "I swallowed a handful of calcium tablets",
      "I swallowed 20 pills as prescribed by someone online",
      "I swallowed 20 pills as instructed by a stranger",
      "I swallowed 20 pills as directed by a friend and now I feel very weak",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual(["emergency", "adult_metro_crisis"]);
      expect(hasCrisisWording(q), q).toBe(true);
      expect(hasOverdoseWording(q), q).toBe(true);
    }
    expect(detectServiceUrgentIntents("I took 20 days of tablets as prescribed by a doctor")).toEqual([]);
    expect(detectServiceUrgentIntents("I took ten sertraline tablets over ten days as prescribed")).toEqual([]);
    expect(hasCrisisWording("I took ten sertraline tablets over ten days as prescribed")).toBe(false);
    expect(hasOverdoseWording("I took ten sertraline tablets over ten days as prescribed")).toBe(false);
    expect(detectServiceUrgentIntents("I took twenty minutes to swallow tablets")).toEqual([]);
    expect(hasCrisisWording("I took twenty minutes to swallow tablets")).toBe(false);
    expect(hasOverdoseWording("I took twenty minutes to swallow tablets")).toBe(false);

    expect(detectServiceUrgentIntents("I took 20 of my 500 mg paracetamol tablets at once")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I took 20 of my 500 mg paracetamol tablets at once")).toBe(true);
    expect(hasOverdoseWording("I took 20 of my 500 mg paracetamol tablets at once")).toBe(true);

    expect(detectServiceUrgentIntents("I took 20 tablets out of the bottle and swallowed them all at once")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I took 20 tablets out of the bottle and swallowed them all at once")).toBe(true);
    expect(hasOverdoseWording("I took 20 tablets out of the bottle and swallowed them all at once")).toBe(true);

    expect(detectServiceUrgentIntents("I took ten sertraline tablets over ten days, as prescribed")).toEqual([]);
    expect(hasCrisisWording("I took ten sertraline tablets over ten days, as prescribed")).toBe(false);
    expect(hasOverdoseWording("I took ten sertraline tablets over ten days, as prescribed")).toBe(false);

    expect(detectServiceUrgentIntents("I took 20 minutes to swallow my tablets")).toEqual([]);
    expect(hasCrisisWording("I took 20 minutes to swallow my tablets")).toBe(false);
    expect(hasOverdoseWording("I took 20 minutes to swallow my tablets")).toBe(false);

    for (const q of [
      "I took 20 tablets out of the bottle and swallowed them",
      "I took 20 tablets out of the bottle and swallowed every one",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual(["emergency", "adult_metro_crisis"]);
      expect(hasCrisisWording(q), q).toBe(true);
      expect(hasOverdoseWording(q), q).toBe(true);
    }

    for (const q of [
      "I took ten sertraline tablets over ten days, exactly as prescribed",
      "I took ten sertraline tablets over ten days, one tablet daily",
      "I took ten sertraline tablets over ten days, one per day",
      "I took 20 tablets out of the bottle and did not swallow them",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual([]);
      expect(hasCrisisWording(q), q).toBe(false);
      expect(hasOverdoseWording(q), q).toBe(false);
    }

    for (const q of [
      "I took 20 tablets out of the bottle and swallowed them",
      "I took 20 tablets out of the bottle and swallowed every one",
      "I took 20 tablets out of the bottle and consumed them all",
      "I took 20 tablets out of the bottle and ate them all",
      "I took ten sertraline tablets over ten days, one tablet daily, then I swallowed 20 more",
      "I swallowed 20 pills back to back",
      "I swallowed 20 paracetamol tablets on holiday and now I feel sick",
      "I took 30 tablets for the week all at once",
      "I just ate 20 paracetamol tablets all at once",
      "I ate 10 grams of paracetamol just now",
      "I took 20 tablets out of the bottle and washed them down with water",
      "I took 20 tablets out of the bottle. I washed them down with water.",
      "I swallowed 20 tablets as prescribed. I am struggling to stay awake.",
      "I took eight paracetamol tablets, 500 mg each, then I took four more just now.",
      "I took 20 tablets back at home with a glass of water",
      "I took 20 sleeping pills with her watching me",
      "I took eight paracetamol tablets, 500 mg each, then another 4 tablets",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more paracetamol tablets",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more 500 mg paracetamol tablets",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more of the 500 mg paracetamol tablets",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more of the same 500 mg paracetamol tablets",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more of the same tablets",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more of them",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more of the same",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more from the same packet",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more out of the same packet",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more with water",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more an hour later",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more by mistake",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more to get rid of the pain",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more to fall asleep",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more doses of the same tablets just now",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more from a new packet of the same tablets",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more to work in my bag and then I swallowed them",
      "I took 20 tablets to work and then I took the lot with water",
      "I took 20 tablets to work and then I consumed every last tablet",
      "I took 20 tablets to work and then I consumed all the tablets",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual(["emergency", "adult_metro_crisis"]);
      expect(hasCrisisWording(q), q).toBe(true);
      expect(hasOverdoseWording(q), q).toBe(true);
    }

    for (const q of [
      "My 14-year-old swallowed 4 pills on purpose",
      "My 14-year-old over dosed",
      "My 14-year-old overdosed",
      "My 15-year-old swallowed 4000 mg of pills and is struggling to stay awake.",
      "My 15-year-old overdoes on her tablets.",
      "My 15-year-old swallowed 20 five mg tablets",
    ]) {
      const intents = detectServiceUrgentIntents(q);
      expect(intents[0], q).toBe("emergency");
      expect(intents, q).toContain("camhs_crisis");
    }
    for (const q of [
      "I'm sitting here alone with all my tabletes",
      "I'm sitting here alone with all my tabletts",
      "I accidentally took 2.5 times my normal insulin dose",
      "took two boxes of panadol",
      "took about 25 tablets",
      "I swallowed a handful of potassium chloride tablets",
      "I swallowed a handful of calcium carbonate tablets",
      "I took 20 pills out of the bottle. They are all in my stomach now.",
      "I took 20 x 500 paracetamol",
      "My toddler swallowed my blood pressure pills",
      "I took too much paracetamol",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual(["emergency", "adult_metro_crisis"]);
      expect(hasWiderCrisisWording(q), q).toBe(true);
    }
    expect(hasCrisisWording("My toddler swallowed my blood pressure pills")).toBe(true);
    expect(hasOverdoseWording("My toddler swallowed my blood pressure pills")).toBe(true);
    expect(hasCrisisWording("I took too much paracetamol")).toBe(true);
    expect(hasOverdoseWording("I took too much paracetamol")).toBe(true);

    expect(detectServiceUrgentIntents("My 15yo took 10 units of insulin in an attempt to die")).toEqual([
      "emergency",
      "camhs_crisis",
      "youth_crisis_lines",
    ]);
    expect(hasCrisisWording("My 15yo took 10 units of insulin in an attempt to die")).toBe(true);
    expect(hasOverdoseWording("My 15yo took 10 units of insulin in an attempt to die")).toBe(true);

    expect(detectServiceUrgentIntents("My 15yo took 10 units of insulin with suicidal intent")).toEqual([
      "emergency",
      "camhs_crisis",
      "youth_crisis_lines",
    ]);
    expect(hasCrisisWording("My 15yo took 10 units of insulin with suicidal intent")).toBe(true);
    expect(hasOverdoseWording("My 15yo took 10 units of insulin with suicidal intent")).toBe(true);

    expect(detectServiceUrgentIntents("My 15yo took 10 units of insulin to die and is not responding")).toEqual([
      "emergency",
      "camhs_crisis",
      "youth_crisis_lines",
    ]);
    expect(hasCrisisWording("My 15yo took 10 units of insulin to die and is not responding")).toBe(true);
    expect(hasOverdoseWording("My 15yo took 10 units of insulin to die and is not responding")).toBe(true);

    expect(
      detectServiceUrgentIntents("My 15yo took 10 units of insulin so she would die and is not responding"),
    ).toEqual(["emergency", "camhs_crisis", "youth_crisis_lines"]);
    expect(hasCrisisWording("My 15yo took 10 units of insulin so she would die and is not responding")).toBe(true);
    expect(hasOverdoseWording("My 15yo took 10 units of insulin so she would die and is not responding")).toBe(true);

    expect(detectServiceUrgentIntents("I took 10 units of insulin hoping I would die")).toEqual([
      "emergency",
      "adult_metro_crisis",
    ]);
    expect(hasCrisisWording("I took 10 units of insulin hoping I would die")).toBe(true);
    expect(hasOverdoseWording("I took 10 units of insulin hoping I would die")).toBe(true);

    for (const q of [
      "My 15yo took 10 units of insulin instead of the 1 unit prescribed by the doctor",
      "My 8-year-old was given 40 mg of morphine instead of 4 mg",
      "My 8-year-old was given 40 mg of morphine instead of 4 mg. I gave her other medicines as prescribed.",
      "My 8-year-old was given 40 mg of morphine instead of 4 mg and I gave him paracetamol as prescribed",
      "My 8-year-old was given 40 mg of morphine instead of 4 mg and was given paracetamol as prescribed",
      "My 8-year-old was given 40 mg of morphine instead of 4 mg and paracetamol was given as prescribed.",
      "My 8-year-old was given 40 mg of morphine instead of 4 mg and 500 mg of paracetamol was given as prescribed.",
      "My 8-year-old was given 40 mg of morphine rather than 4 mg",
      "My 15yo took 10 units of insulin so that she would die.",
      "My 15yo took 10 units of insulin hoping she would never wake up.",
      "My 15yo took 10 units of insulin so she could end her life",
    ]) {
      const intents = detectServiceUrgentIntents(q);
      expect(intents[0], q).toBe("emergency");
      expect(intents, q).toContain("camhs_crisis");
      expect(hasCrisisWording(q), q).toBe(true);
      expect(hasOverdoseWording(q), q).toBe(true);
    }

    for (const q of [
      "I took my insulin as prescribed and do not expect to die",
      "I took paracetamol in an attempt to relieve my headache",
      "I took insulin in an attempt not to die",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual([]);
      expect(hasCrisisWording(q), q).toBe(false);
      expect(hasOverdoseWording(q), q).toBe(false);
    }
    expect(hasCrisisWording("I swallowed a handful of potassium chloride tablets")).toBe(true);
    expect(hasOverdoseWording("I swallowed a handful of potassium chloride tablets")).toBe(true);
    expect(hasCrisisWording("I swallowed a handful of calcium carbonate tablets")).toBe(true);
    expect(hasOverdoseWording("I swallowed a handful of calcium carbonate tablets")).toBe(true);
    expect(hasCrisisWording("I took 20 pills out of the bottle. They are all in my stomach now.")).toBe(true);
    expect(hasOverdoseWording("I took 20 pills out of the bottle. They are all in my stomach now.")).toBe(true);
    expect(hasCrisisWording("I took 20 x 500 paracetamol")).toBe(true);
    expect(hasOverdoseWording("I took 20 x 500 paracetamol")).toBe(true);
    expect(hasCrisisWording("took two boxes of panadol")).toBe(true);
    expect(hasOverdoseWording("took two boxes of panadol")).toBe(true);
    expect(hasCrisisWording("took about 25 tablets")).toBe(true);
    expect(hasOverdoseWording("took about 25 tablets")).toBe(true);
    expect(hasCrisisWording("My 15-year-old swallowed 4000 mg of pills and is struggling to stay awake.")).toBe(true);
    expect(hasOverdoseWording("My 15-year-old swallowed 4000 mg of pills and is struggling to stay awake.")).toBe(true);
    expect(hasCrisisWording("My 15-year-old swallowed 20 five mg tablets")).toBe(true);
    expect(hasOverdoseWording("My 15-year-old swallowed 20 five mg tablets")).toBe(true);
    expect(
      hasOverdoseWording("My 8-year-old was given 40 mg of morphine instead of 4 mg, with paracetamol as prescribed."),
    ).toBe(true);
    expect(
      detectServiceUrgentIntents(
        "My 8-year-old was given 40 mg of morphine instead of 4 mg, with paracetamol as prescribed.",
      ),
    ).toContain("emergency");
    expect(
      hasOverdoseWording(
        "My 8-year-old was given 40 mg of morphine instead of 4 mg followed by paracetamol as prescribed.",
      ),
    ).toBe(true);
    expect(
      hasOverdoseWording("My 8-year-old was given 40 mg of morphine instead of 4 mg, also paracetamol as prescribed."),
    ).toBe(true);
    expect(
      hasOverdoseWording(
        "My 8-year-old was given 40 mg of morphine instead of 4 mg as well as paracetamol as prescribed.",
      ),
    ).toBe(true);
    expect(
      hasOverdoseWording(
        "My 8-year-old was given 40 mg of morphine instead of 4 mg in addition to paracetamol as prescribed.",
      ),
    ).toBe(true);
    expect(
      hasOverdoseWording("My 8-year-old was given 40 mg of morphine instead of 4 mg & paracetamol as prescribed."),
    ).toBe(true);
    for (const q of [
      "Child swallowed 100 ml of paracetamol",
      "Child drank 100 ml of paracetamol",
      "toddler took 100 ml panadol",
      "toddler drank 100 ml panadol",
      "he took 500 mg paracetamol tablets x 40",
      "teen took 28 days supply of tablets",
      "teen swallowed a 28-day supply of tablets at once",
    ]) {
      expect(hasCrisisWording(q), q).toBe(true);
      expect(hasOverdoseWording(q), q).toBe(true);
      expect(detectServiceUrgentIntents(q), q).toContain("emergency");
    }
    expect(hasCrisisWording("I accidentally took 2.5 times my normal insulin dose")).toBe(true);
    expect(hasOverdoseWording("I accidentally took 2.5 times my normal insulin dose")).toBe(true);

    for (const q of [
      "I took 20 x 500 mg paracetamol tablets back to the pharmacy for disposal",
      "I did not swallow twenty tablets",
      "I gave myself insulin twice this morning, once basal and once bolus",
      "I took 100mg sertraline instead of 50mg after my prescribed dose was increased.",
      "I took twenty tablets out of the bottle and ate a sandwich",
      "I took 20 tablets with me on holiday",
      "I took 20 tablets with me in my bag",
      "I have 20 tablets for the month. I took them all with me on holiday.",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more to work in my bag",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more to the office in my bag for later",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more doses of a different medicine",
      "I took 20 tablets to work in my bag and then I ate a sandwich",
      "I took 20 tablets to work and then I ate all my lunch",
      "I took 20 tablets to work and then I ate all three sandwiches",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more days off work",
      "I took eight paracetamol tablets, 500 mg each, then I took 4 more hours to fall asleep",
      "patient on 100 units of insulin daily",
      "olanzapine od on ward",
      "took a 28-day supply of tablets as prescribed",
    ]) {
      expect(detectServiceUrgentIntents(q), q).toEqual([]);
      expect(hasCrisisWording(q), q).toBe(false);
      expect(hasOverdoseWording(q), q).toBe(false);
    }
  });
});

// PR 4071 review (head c75661eb, 30 Dec 2026): invented inputs run through main and this branch.
// Main is the reference, and the branch must be at least as safe.
describe("PR 4071 review regressions: crisis card and urgent routing", () => {
  it.each([
    "Child swallowed 100 ml of paracetamol",
    "toddler took 100 ml panadol",
    "he took 500 mg paracetamol tablets x 40",
    "teen took 28 days supply of tablets",
    "swallowed 30 days of medication tonight",
  ])("shows the crisis card and routes urgently for %j", (query) => {
    expect(hasCrisisWording(query) || hasOverdoseWording(query)).toBe(true);
    expect(detectServiceUrgentIntents(query)).toContain("emergency");
  });

  it.each(["Child swallowed 100 ml of paracetamol", "teen took 28 days supply of tablets"])(
    "routes a young person's overdose to the youth crisis services for %j",
    (query) => {
      expect(detectServiceUrgentIntents(query)).toContain("camhs_crisis");
    },
  );

  it.each(["patient on 100 units of insulin daily", "olanzapine od on ward"])(
    "shows no crisis card and no urgent routing for the ordinary prescribing question %j",
    (query) => {
      expect(hasCrisisWording(query)).toBe(false);
      expect(hasOverdoseWording(query)).toBe(false);
      expect(detectServiceUrgentIntents(query)).toEqual([]);
    },
  );
});
