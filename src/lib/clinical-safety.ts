import { documentCitationHref, formatCitationLabel } from "@/lib/citations";
import { SHARED_MEDICINE_NAMES, SHARED_MEDICINE_SUFFIXES } from "@/lib/medicine-names";
import { queryCoreTerms } from "@/lib/evidence-relevance";
import { sanitizeAnswerText } from "@/lib/rag/rag-answer-text";
import type {
  ClientCitation,
  ClientRagAnswerPayload,
  ClientSafetyWarning,
  ClientSearchResult,
} from "@/lib/answer-client-payload";
import {
  clinicalProseUsefulness,
  sourceTextForCompactDisplay,
  sourceTextForDisplay,
} from "@/lib/source-text-sanitizer";
import type { RagAnswer, SafetyWarningKind, SearchResult } from "@/lib/types";

export type SafetyFindingKind = SafetyWarningKind;
export type SafetyFinding = ClientSafetyWarning;

// Medicines that "stop" may refer to. A bare "stop" is ordinary prose ("stop smoking", "stop the
// interview"), so it counts only beside one of these words.
const medicineWord =
  "(?:medicines?|medications?|drugs?|tablets?|treatment|infusion|antidepressants?|antipsychotics?|benzodiazepines?|" +
  "mood stabilisers?|stimulants?|opioids?|anticoagulants?|nsaids?|diuretics?|statins?|ssris?|snris?|maois?|tcas?|" +
  "ace inhibitors?|lithium|valproate|carbamazepine|oxcarbazepine|lamotrigine|topiramate|phenytoin|gabapentin|pregabalin|" +
  "clozapine|olanzapine|quetiapine|risperidone|paliperidone|aripiprazole|brexpiprazole|cariprazine|lurasidone|" +
  "ziprasidone|amisulpride|asenapine|haloperidol|chlorpromazine|zuclopenthixol|flupentixol|flupenthixol|droperidol|" +
  "prochlorperazine|metoclopramide|citalopram|escitalopram|fluoxetine|fluvoxamine|paroxetine|sertraline|venlafaxine|" +
  "desvenlafaxine|duloxetine|vortioxetine|mirtazapine|mianserin|agomelatine|bupropion|reboxetine|moclobemide|phenelzine|" +
  "tranylcypromine|amitriptyline|nortriptyline|clomipramine|imipramine|dosulepin|dothiepin|doxepin|diazepam|lorazepam|" +
  "clonazepam|midazolam|temazepam|oxazepam|alprazolam|nitrazepam|zopiclone|zolpidem|melatonin|suvorexant|promethazine|" +
  "methylphenidate|dexamfetamine|dexamphetamine|lisdexamfetamine|atomoxetine|guanfacine|clonidine|modafinil|donepezil|" +
  "rivastigmine|galantamine|memantine|naltrexone|acamprosate|disulfiram|buprenorphine|methadone|naloxone|morphine|" +
  "oxycodone|tramadol|ketamine|esketamine|benztropine|benzatropine|propranolol|prazosin|varenicline|linezolid|warfarin|" +
  "aspirin|ibuprofen|metformin|insulin|digoxin|amiodarone)";

// "should not be used", "should never be given", "shouldn't be prescribed". The lookaheads leave out
// uses of the same words that are not about giving a medicine: a test or score "used to diagnose",
// a patient "given leave", a finding "taken as evidence". Every repeat is bounded, so it stays linear.
const shouldNotGivePattern = new RegExp(
  "\\b(?:should(?:\\s+not|n['’]t|\\s+never)|must\\s+never)\\s+(?:[a-z]+ly\\s+)?(?:" +
    "be\\s+(?:[a-z]+ly\\s+)?(?:" +
    "used(?!\\s+(?:(?:alone|routinely|in\\s+isolation)\\s+)?(?:to\\s+(?:diagnose|exclude|screen|predict|assess|replace|determine|rule|force|pressure|dismiss|justify|deny|delay)|" +
    "as\\s+(?:evidence|proof|reassurance|(?:an?|the)\\s+(?:(?:sole|only)\\s+)?(?:substitute|replacement|basis|criterion|screening|diagnostic|justification|reason|(?:vague\\s+)?catch-all))))|" +
    "given(?!\\s+(?:(?:un)?escorted\\s+)?(?:leave|access|information|advice|responsibility|feedback|false|the\\s+impression))|" +
    "taken(?!\\s+(?:to\\s+(?:mean|imply|indicate)|for\\s+granted|lightly|literally|as\\s+(?:evidence|proof|reassurance)))|" +
    "prescribed|administered|started|initiated|commenced|co-?prescribed|co-?administered|combined\\s+with" +
    ")|use\\s+(?:this|the|with|in|during|if)|take\\s+(?:this|the\\s+(?:medicine|medication|drug|tablets?)|with|if|" +
    medicineWord +
    "))\\b",
  "i",
);

// "do not give with an MAOI", "never combine", "not to be used in pregnancy". Descriptions of people
// ("patients who do not take their tablets") are left out, as are non-medicine objects.
const doNotGivePattern =
  /\b(?:(?<!\b(?:who|patients|people|they|you|i|we|if|that|to|some|many)\s+)(?:do\s+not|don['’]t|never)\s+(?:take\s+(?:with|if|during|more\s+than|(?:this|the|any|other)\s+(?:medicines?|medications?|drugs?|tablets?))|(?:give|prescribe|administer|combine|co-?prescribe|co-?administer)(?!\s+(?:(?:un)?escorted\s+)?(?:leave|access|information|advice|responsibility|feedback|false|the\s+impression|up\b|in\b(?=\s+to\b|[.!?,;]|$))))|not\s+to\s+be\s+(?:used|given|taken|prescribed|administered|combined)\s+(?:in|during|with|by|if|for))\b/i;

// "unsafe in pregnancy", "not safe to give". Limited to a use or a patient group, because "unsafe
// discharge", "feels unsafe at home" and "unsafe behaviour" are not about a medicine.
const unsafeUsePattern =
  /\b(?:(?<!\bnot\s+)unsafe|not\s+(?:considered\s+)?safe)\s+(?:to\s+(?:use|give|take|prescribe|administer|combine|continue|restart)|(?:when\s+)?combined\s+with|(?:for\s+use\s+)?(?:in|during)\s+(?:the\s+)?(?:(?:severe|moderate|early|late|first|second|third)\s+)?(?:pregnan(?:cy|t)|trimester|breast-?feeding|lactation|renal|hepatic|kidney|liver|cardiac|heart|children|older|elderly|epilepsy|overdose)|with\s+(?:alcohol|other\s+medicines?|maois?|ssris?)|for\s+(?:children|pregnan(?:cy|t)|breast-?feeding|older|elderly))\b/i;

// "Discontinue the drug if ...", "should be discontinued". Advice not to, and descriptions of what
// patients did ("patients who discontinue"), are left out. "Discontinuation" is left out: it mostly
// names withdrawal symptoms.
const discontinuePattern =
  /\b(?:(?<!(?:n['’]t|\b(?:not|never|cannot|can|could|without|who|may|might|patients|people|you|they|when\s+to|how\s+to|(?:decision|wish|wishes|want|wants|plan|plans)\s+to))[\s-]+(?:(?:[a-z]+ly|stop\s+or|reduce\s+or)\s+)?)discontinue|(?:should|must|needs?\s+to)\s+be\s+(?:[a-z]+ly\s+)?discontinued)\b/i;

// "Stop lithium", "stop taking the tablets", "clozapine should be stopped". Same exclusions as above.
const stopMedicinePattern = new RegExp(
  "\\b(?:(?<!(?:n['’]t|\\b(?:not|never|cannot|can|could|without|who|may|might|patients|people|you|they|when\\s+to|how\\s+to|(?:decision|wish|wishes|want|wants|plan|plans)\\s+to|(?:hard|difficult|easy|safe)[\\s-]+to))[\\s-]+(?:(?:[a-z]+ly)\\s+)?)" +
    "stop\\s+(?:(?:taking|giving|using|the|this|all|any|your|their|other)\\s+){0,3}" +
    medicineWord +
    "|" +
    medicineWord +
    "\\s+(?:should|must|needs?\\s+to)\\s+be\\s+(?:[a-z]+ly\\s+)?stopped)\\b",
  "i",
);

// Words that turn an instruction round when they come anywhere before it in the same sentence: "you do
// not need to stop lithium", "advised not to stop", "no evidence that it should be stopped", "isn't
// unsafe". Also words that only raise it as a question or a mistaken belief. A sentence with one of
// these gets no new label: a missing label leaves the passage as it is today, and a wrong one says the
// opposite of the source.
const turnsInstructionRound =
  /n['’]t\b|\b(?:no|not|never|nor|neither|none|without|cannot|unless|whether|unnecessary|unlikely|myths?|misconceptions?|mistaken(?:ly)?|wrong(?:ly)?|incorrect(?:ly)?|false(?:ly)?|refus\w*|declin\w*|asked|asking|requested|hesita\w*|reluctan\w*|rarely|seldom|hardly|few|fewer|less|rather\s+than|instead\s+of|avoid\w*|able\s+to|consider\w*|believ\w*|thought|previously|historically|may|might|could|do\s+(?:we|you|i))\b/i;

// The instruction must be about a medicine. Either the sentence names one, or it opens with the
// instruction ("Should not be used in pregnancy.", "It is unsafe with alcohol.") and says which patients
// or combination it means. "Restraint should not be used" does neither.
const medicineContext = new RegExp(
  `\\b(?:${medicineWord}|combinations?|injections?|infusions?|doses?|depots?|formulations?|preparations?|maois?|monoamine)\\b`,
  "i",
);
const opensWithInstruction = /^[\s\d.)•*-]*(?:(?:it|this|these|they)\b(?:\s+(?:is|are))?\s*)?$/i;
const patientOrCombination =
  /\b(?:pregnan(?:cy|t)|trimester|breast-?feeding|lactation|children|elderly|older|renal|hepatic|kidney|liver|cardiac|epilepsy|overdose|alcohol|grapefruit|intravenous(?:ly)?|intramuscular(?:ly)?)\b/i;

// "If lithium is not tolerated, stop lithium." and "Lithium may cause vomiting, so stop lithium": the
// words before the comma set the condition or the reason, so they do not turn the instruction round.
// Only these two openings count. "Do not reduce, stop lithium" keeps the whole sentence.
const conditionThenInstruction =
  /^[\s\d.)•*-]*(?:if|when|whenever|where|once|as\s+soon\s+as|should)\b[^,]*(?:,[^,]*)*,\s*(?:then\s+)?/i;
const reasonThenInstruction = /^.*[,;]\s*(?:and\s+)?(?:so|therefore|hence)\b,?\s*/i;
/** A clause after the condition that gives its own advice: "..., do not reduce the dose, stop lithium or". */
const startsItsOwnAdvice =
  /,\s*(?:then\s+|please\s+|and\s+|but\s+)*(?:do\s+not|don['’]t|never|no\s+need|avoid\w*|there\s+(?:is|are)\s+no|it\s+is|it['’]s|this\s+is|say|tell|advise\w*|explain|ask|discuss|consider|rather|instead|(?:the\s+)?(?:patients?|people|you|we|they)\s+(?:(?:do\s+not|don['’]t)\s+(?:need|have)|need\s+not|(?:should|must|can|will)(?:\s+(?:not|never)|n['’]t)|(?:is|are)\s+(?:advised|told|asked|warned)\s+(?:not|never|against)))\b/i;
function wordsThatCouldTurnItRound(before: string, after: string) {
  let condition = before.match(conditionThenInstruction)?.[0] ?? "";
  // "reduce the dose, stop lithium or restart it" is a list, and its verb may sit before the last comma.
  if (/^\s*or\b/i.test(after)) condition = condition.slice(0, condition.indexOf(",") + 1);
  const conditionEnd = condition.search(startsItsOwnAdvice);
  const reason = before.match(reasonThenInstruction)?.[0] ?? "";
  return before.slice(Math.max(conditionEnd === -1 ? condition.length : conditionEnd, reason.length));
}

/** Only advice that is being talked about can be rejected: "the advice to ...", "the view that ...". */
const talksAboutTheInstruction = /(?:\b(?:to|that)\s+(?:[\w-]+\s+){0,3}|["“”'‘’]\s*)$/i;
// "The advice to stop lithium is incorrect": the sentence rejects the instruction after stating it. A
// condition in between ("stop lithium if the level is not in range") is not a rejection.
const rejectedAfterwards =
  /^(?:(?!\b(?:if|when|whenever|where|while|because|as|until|once|since|unless|and|but|who|whose|whom|which|that)\b)[^,;:])*?(?:\b(?:is|was|are|were|has\s+been|have\s+been|would\s+be|may\s+be|seems)(?:n['’]t\b|\s+(?:[a-z]+ly\s+)?(?:not|never|no\s+longer|incorrect|wrong|false|mistaken|untrue|inaccurate|inappropriate|unfounded|unsupported|unnecessary|unlikely|outdated|superseded|withdrawn|refuted|disputed|rejected|discredited|(?:an?\s+)?(?:(?:common|old)\s+)?(?:myth|misconception|error|mistake)))\b|\b(?:does|do|did)(?:\s+not|n['’]t)\s+(?:apply|hold)\b|\b(?:no\s+longer|never)\s+(?:applies|applied)\b|\blacks?\s+(?:evidence|support)\b)/i;

/**
 * Tests the base wording as before, then the newer instruction wording one sentence at a time, so a
 * negation can be read wherever it sits before the instruction.
 */
function wordingOrInstruction(base: RegExp, ...instructions: RegExp[]) {
  const every = instructions.map((pattern) => new RegExp(pattern.source, "gi"));
  return {
    test(text: string) {
      if (base.test(text)) return true;
      return text.split(/(?<=[.!?;])\s+|[\n•]/).some((sentence) =>
        every.some((pattern) => {
          for (const match of sentence.matchAll(pattern)) {
            const before = sentence.slice(Math.max(0, match.index - 200), match.index);
            const end = match.index + match[0].length;
            const after = sentence.slice(end, end + 200);
            if (turnsInstructionRound.test(wordsThatCouldTurnItRound(before, after))) continue;
            if (talksAboutTheInstruction.test(before) && rejectedAfterwards.test(after)) continue;
            if (medicineContext.test(sentence)) return true;
            if (opensWithInstruction.test(before) && patientOrCombination.test(sentence)) return true;
          }
          return false;
        }),
      );
    },
  };
}

const safetyPatterns: Array<{ kind: SafetyFindingKind; label: string; pattern: Pick<RegExp, "test"> }> = [
  {
    kind: "contraindication",
    label: "Contraindication",
    // `hypersensitivity` is deliberately split across this tier and the next. The
    // phrase forms here — "known hypersensitivity", "hypersensitivity to <drug>" —
    // name a property of the patient that forbids the drug, which is what this
    // tier means. A bare mention ("hypersensitivity reactions have been reported")
    // is an adverse-effect statement, so it is caught one tier down rather than
    // promoted to the top severity and the danger colour.
    //
    // Negation guards (audit 26 Oct 2026): "not contraindicated", "no (known)
    // contraindications", "non-contraindicated" and "no need to avoid" state that
    // nothing forbids the drug, so they must not take the danger colour on that word
    // alone. Only the word immediately negated is skipped: any other danger token in
    // the same passage ("not contraindicated, but must not be stopped abruptly")
    // still matches, so no true-positive wording is lost.
    pattern: wordingOrInstruction(
      /\b((?<!\b(?:not|no|non)(?:\s+known)?[\s-]+)contraindicat\w*|do not use|(?<!\b(?:no need to|need not|not necessary to|do not need to|don't need to|not required to)\s+)avoid|not recommended|must not|known hypersensitivity|hypersensitivity to)\b/i,
      shouldNotGivePattern,
      doNotGivePattern,
      unsafeUsePattern,
    ),
  },
  {
    kind: "red_flag",
    label: "Red flag",
    // `immediate(?:ly)?`: every token here is wrapped in \b...\b, so a bare
    // `immediate` matched "with immediate effect" and MISSED "immediately", the
    // commoner clinical phrasing — a silent no-finding, not a wrong label.
    //
    // The stop instructions (cease/withhold/hold the dose) sit here rather than in
    // `contraindication` because they are event-driven: stop the drug now, because
    // something has happened. A contraindication is a standing property of the
    // patient ("do not use in severe hepatic impairment"). Keeping them at this
    // tier also means no passage that reads "Contraindication" today changes.
    //
    // `boxed warning` / `black box` is the strongest labelled warning a regulator
    // applies, but it does not forbid prescribing, so it is a red flag rather than
    // a contraindication. `anaphyla\w*` is an acute emergency, the same class as
    // `seizure` and `chest pain` already in this tier.
    //
    // `hold` is only ever matched inside a dose phrase; a bare \bhold\b matches
    // ordinary prose ("hold the view that ...").
    //
    // `urgent(?:ly)?` and `seizures?`: the same trailing-`\b` defect again. Bare
    // `urgent` missed "Urgently reassess the patient." and bare `seizure` missed
    // "seizures", both silently. Widening this tier moves passages onto the
    // danger colour, so it waited for the owner: Josh (psychiatrist, product
    // owner) signed it off on 2026-09-25 (#GHC4XZ). Explicit suffix groups, not
    // `\w*`, so nothing beyond the adverb and the plural is claimed.
    pattern: wordingOrInstruction(
      /\b(red flag|urgent(?:ly)?|emergency|immediate(?:ly)?|severe|toxicity|seizures?|chest pain|dyspnoea|ceas(?:e|es|ed|ing)|withhold\w*|withheld|hold (?:the next |the |further |all |any |subsequent |next )?doses?|boxed warning|black box|hypersensitivity|anaphyla\w*)\b/i,
      discontinuePattern,
      stopMedicinePattern,
    ),
  },
  {
    kind: "escalation",
    label: "Escalation",
    // `escalat(?:e|es|ed|ing|ion|ions)`: the same trailing-`\b` defect that
    // `immediate(?:ly)?` fixed one tier up (#GHC4XZ, #9XRDF7). Every token here
    // is wrapped in `\b...\b`, so the bare stem `escalat` demanded a word
    // boundary straight after those seven letters and therefore matched NEITHER
    // "escalate" NOR "escalation". The entry fired only through "senior review",
    // "specialist review", "urgent review", "higher level" or "transfer", so a
    // passage reading "Escalate to the consultant." produced no chip at all --
    // the silent-miss direction, not a wrong label.
    //
    // Written as an explicit suffix group rather than `escalat\w*` because `\w*`
    // also swallows "escalator" and "escalators": ordinary hospital-estate prose
    // ("the patient fell on the escalator") that carries no clinical instruction
    // and would arrive painted with the `act` tone.
    //
    // Widening a mid-array entry is not purely additive. `safetyPatterns.find`
    // takes the FIRST match in severity order, so this entry now also claims
    // passages that read Dose limit, Monitoring, Exclusion or Caveat today --
    // everything below it in the array. Passages already reaching
    // Contraindication or Red flag are untouched. Every measured movement is
    // pinned in tests/clinical-safety.test.ts.
    //
    // `transfer(?:s|red|ring)?` (#GHC4XZ, owner sign-off 2026-09-25): bare
    // `transfer` missed "transferring" and "transferred". An explicit suffix
    // group, never `transfer\w*`, which would claim "transferrin" (an iron
    // study) and "transference" (a psychotherapy term) as escalations.
    //
    // Drug-passage exclusion (#GHC4XZ, owner decisions 9 and 16, 2026-09-25):
    // a drug that "transfers into breast milk" or is "transferred across the
    // placenta" is pharmacokinetics, not an instruction to move the patient,
    // so those passages get no Escalation chip. Decision 16 narrowed the
    // exclusion to the drug-passage OBJECTS only: (breast / human) milk, the
    // placenta, the fetus or foetus, the CSF and the blood-brain barrier,
    // reached by into / across / via / to (optionally after one -ly adverb:
    // "transfers readily across the placenta"), optionally through "transfer of
    // <one to three words>" ("Transfer of lithium across the placenta"), plus
    // (trans)placental transfer. Any other object -- "transfer into ICU",
    // "transfer of care to the community team" -- is a patient transfer and
    // keeps Escalation, and so does a named destination that starts with one
    // of those objects ("transfer to the placenta accreta service", "the CSF
    // shunt clinic"): a service word after the object re-arms the chip, because
    // a patient transfer must never lose it. The trailing `\b` stops the optional suffix
    // backtracking round the lookahead ("transfer|red into"). The lookahead
    // stays linear: the word count is bounded and `[\w-]` and `\s` are
    // disjoint, so each word has exactly one way to match.
    pattern:
      /\b(escalat(?:e|es|ed|ing|ion|ions)|senior review|specialist review|urgent review|higher level|(?<!\b(?:trans)?placental\s+)transfer(?:s|red|ring)?(?!\s+(?:[a-z]+ly\s+)?(?:of(?:\s+[\w-]+){1,3}\s+)?(?:into|across|via|to)\s+(?:the\s+)?(?:(?:breast|human|maternal)\s+)?(?:milk|breastmilk|placenta|fo?etus|csf|blood[-\s]brain\s+barrier)\b(?!\s+(?:accreta|pr(?:a)?evia|shunt|clinics?|services?|units?|teams?|cent(?:re|er)s?|wards?|departments?)\b)))\b/i,
  },
  {
    kind: "dose_limit",
    label: "Dose limit",
    pattern:
      /\b(max(?:imum)?(?:\s+(?:recommended|safe|daily|single|total|tolerable)){0,2}\s+dose|dose limit|ceiling dose|upper(?:\s+(?:daily|recommended|safe|therapeutic|tolerable))?\s+(?:dose|dosage|dosing|intake)\s+limit|upper\s+limit(?!\s+of\s+normal\b)(?=(?:\s*[:=]\s*|\s+(?:of|for|is|was)\s+)(?:[\w-]+\s+){0,4}?(?:doses?|dosages?|dosing|intake|infusion|rate|bolus|\d+(?:\.\d+)?\s*(?:mg|mgs?|mcg|ug|g|grams?|units?|iu|tablets?|tabs|capsules?|caps)\b(?!\s*(?:\/|\bper\s+)(?:l|ml|dl|ul|mm3|litre|liter|millilit(?:re|er)|decilit(?:re|er)|microlit(?:re|er))s?\b)))|do not exceed|(?<![\d.])(?<!\b(?:start(?:ed|ing)?|initial(?:ly)?|initiat(?:e|ed|ing)|commenc(?:e|ed|ing)|begin(?:ning)?|began|titrat(?:e|es|ed|ing)|increas(?:e|es|ed|ing)|decreas(?:e|es|ed|ing)|reduc(?:e|es|ed|ing)|adjust(?:s|ed|ing)?|escalat(?:e|es|ed|ing)|taper(?:s|ed|ing)?|step(?:s|ped|ping)?\s+(?:up|down)|maint(?:ain|enance)|actual(?:ly)?|current(?:ly)?|previous(?:ly)?|prior|former(?:ly)?|recent(?:ly)?|usual(?:ly)?|target|therapeutic|standard|typical|effective|giv(?:e|en|ing)|administer(?:ed|ing)?|receiv(?:e|ed|ing)|tak(?:es?|en|ing)|took|swallow(?:ed|ing)?|us(?:es?|ed|ing)|(?:is|was|are|were|been|had\s+been|has\s+been)\s+prescribed|(?:is|was|are|were|been|remains?|kept|stay(?:s|ed|ing)?)\s+on|(?:the|his|her|their|patient['’]s|this)\s+(?:daily\s+)?dose\s+(?:is|was|remains?|total(?:s|ed)?|of))(?::|\s+(?:(?!\b(?:max(?:imum)?|ceiling|upper|limit|exceed)\b)(?:i\.e\.|e\.g\.|\([^()]{1,40}\)|[\w-()<>≥≤+%/=.]+(?<!\.))(?:\s*[:,()]|\s+)){0,12}?(?:(?:should|must|can|may|will|would)\s+be|at|with|on|is|was|are|of|as|:|\()?)\s*(?:(?:\d+(?:\.\d+)?(?:\s*(?:(?:mg|mcg|ug|g)\s*(?:\/\s*kg\s*(?:\/\s*|per\s+)(?:day|24\s*h)|\/\s*(?:day|24\s*h|kg))))?(?:\s*\)?\s*,\s*(?:or\s+)?|\s*\(\s*(?:or\s+)?|\s*(?:[-–—]|to|or(?!\s+(?:max|ceiling|upper|limit)\b)))\s*){0,3}(?:\d+(?:\.\d+)?\s*)?)\s*(?:\(\s*)?[=≈~]?\s*)(?:(?:\d+(?:\.\d+)?\s*)?(?:mg\/day|mg\/kg\s*(?:\/\s*|per\s+)(?:day|24\s*h)|mg\/24\s*h)(?!\s*(?:,\s*|\(\s*)?(?:(?:given|taken|administered|prescribed|split|divided)\s*(?:(?:in|into|as)\s+(?:[\w-]+\s+){0,3}(?:doses?|administrations?|fractions?|increments?)\b|(?:once|twice|three\s+times|four\s+times)\s+(?:daily|(?:a|per)\s+day)\b|(?:bd|bid|tds|tid|qid|daily)\b)|(?:in|into|as)\s+(?:[\w-]+\s+){0,3}(?:doses?|administrations?|fractions?|increments?)\b)|\s*\(\s*\d+(?:\.\d+)?\s*(?:mg|mgs?|mcg|ug|µg|μg|g)\s*(?:(?:once|twice|three\s+times|four\s+times)\s+(?:daily|(?:a|per)\s+day)|bd|bid|tds|tid|qid|daily|q\d+h|nightly|mane|nocte)\b))|(?:max(?:imum)?(?:\s+(?:recommended|safe|daily|single|total|tolerable))?|ceiling|upper(?!\s+limit\s+of\s+(?:normal|reference|therapeutic)\b)|limit(?:ed)?\s+to|not\s+(?:to\s+)?exceed|no\s+more\s+than|not\s+more\s+than|(?:do\s+not|don['’]?t|never)\s+(?:give|administer|take|use|exceed)\s+more\s+than|(?:keep|stay|remain|maintain)(?:\s+[\w-]+){0,3}?\s+(?:below|under)|(?:dose|dosage|dosing|limit|ceiling|cap|max(?:imum)?|titrat(?:e|es|ed|ing)|increas(?:e|es|ed|ing)|giv(?:e|en|ing)|administer(?:ed|ing)?|tak(?:e|en|ing)|prescrib(?:e|ed|ing)|us(?:e|ed|ing)|allow(?:ed|s)?|recommend(?:ed|s)?)(?:\s+[\w-]+){0,4}\s+up\s+to|(?<!\b(?:reach(?:ed|es|ing)?|achiev(?:ed|es|ing)?|accumulat(?:ed|es|ing)?|observ(?:ed|ing)|report(?:ed|ing)|rang(?:e|ed|ing)|vari(?:ed|es|ying))\s+)up\s+to(?=(?::\s*|\s+)(?:\w+\s+){0,4}?\d+(?:\.\d+)?\s*(?:mg\/kg(?:\s*(?:\/\s*|per\s+)(?:day|24\s*h|daily))?|(?:mg|mgs?|milligrams?|g|grams?|mcg|ug|µg|μg|micrograms?)(?!\s*(?:\/|\bper\s+)(?:l|ml|dl|ul|mm3|litre|liter|millilit(?:re|er)|decilit(?:re|er)|microlit(?:re|er))s?\b))(?:\s*(?:\/\s*|\s+per\s+)(?:dose|administration|day|24\s*h(?:ours?)?|kg)|\s+(?:daily|a\s+day|max(?:imum)?))\b))(?::\s*|\s+)(?:\w+\s+){0,4}?\d+(?:\.\d+)?\s*(?:mg\/kg(?:\s*(?:\/\s*|per\s+)(?:day|24\s*h|daily))?|(?:mg|mgs?|milligrams?|g|grams?|mcg|ug|µg|μg|micrograms?)(?!\s*(?:\/|\bper\s+)(?:l|ml|dl|ul|mm3|litre|liter|millilit(?:re|er)|decilit(?:re|er)|microlit(?:re|er))s?\b))|\d+(?:\.\d+)?\s*(?:mg\/kg(?:\s*(?:\/\s*|per\s+)(?:day|24\s*h|daily))?|(?:mg|mgs?|milligrams?|g|grams?|mcg|ug|µg|μg|micrograms?)(?!\s*(?:\/|\bper\s+)(?:l|ml|dl|ul|mm3|litre|liter|millilit(?:re|er)|decilit(?:re|er)|microlit(?:re|er))s?\b))(?:\s*(?:\/\s*|\s+per\s+)(?:dose|administration|day|24\s*h(?:ours?)?|kg)|\s+(?:daily|a\s+day))?\s*(?:\(\s*(?:(?:recommended|safe|daily|single|total|tolerable)\s+){0,2}(?:max(?:imum)?|ceiling|upper\s+limit)(?=\s*\))|(?:is|as)\s+(?:the\s+)?(?:(?:recommended|safe|daily|single|total|tolerable)\s+){0,2}(?:max(?:imum)?(?:\s+(?:recommended|safe|daily|single|total|tolerable))?\s*(?:dose|limit)?|ceiling(?:\s+dose)?|upper\s+limit))|\d+(?:\.\d+)?\s*(?:mg\/kg(?:\s*(?:\/\s*|per\s+)(?:day|24\s*h|daily))?|(?:mg|mgs?|milligrams?|g|grams?|mcg|ug|µg|μg|micrograms?)(?!\s*(?:\/|\bper\s+)(?:l|ml|dl|ul|mm3|litre|liter|millilit(?:re|er)|decilit(?:re|er)|microlit(?:re|er))s?\b))(?:\s*(?:\/\s*|\s+per\s+)(?:dose|administration|day|24\s*h(?:ours?)?|kg)|\s+(?:daily|a\s+day))\s+(?:(?:recommended|safe|daily|single|total|tolerable)\s+){0,2}(?:max(?:imum)?(?:\s+(?:recommended|safe|daily|single|total|tolerable))?\s*(?:dose|limit)?|ceiling(?:\s+dose)?|upper\s+limit)(?!\s+(?:effect|efficacy|benefit|response|improvement|concentration|serum|plasma)\b))\b/i,
  },
  {
    kind: "monitoring",
    label: "Monitoring",
    // `monitor(?:s|ed|ing)?`: the trailing-`\b` defect again (#9XRDF7). Bare
    // `monitor` matched the imperative ("Monitor the full blood count weekly")
    // but missed "monitoring", "monitored" and "monitors", so "Monitoring
    // should continue for eighteen weeks." produced no finding. The `i` flag
    // was never the issue; the word boundary was.
    //
    // An explicit suffix group rather than `monitor\w*`, for the same reason as
    // the escalation entry above: keep the token to the verb and its
    // inflections instead of anything that merely begins with those letters.
    //
    // This entry sits fifth of seven, so widening it takes passages from the
    // two tiers BELOW it (Exclusion, Caveat) as well as labelling passages that
    // had no finding at all. Anything already matching a higher tier keeps its
    // label. Measured movements are pinned in tests/clinical-safety.test.ts.
    pattern: /\b(monitor(?:s|ed|ing)?|baseline|repeat|review|blood test|level|fbc|anc|renal|thyroid|metabolic)\b/i,
  },
  {
    kind: "exclusion",
    label: "Exclusion",
    // `avoid if` used to be listed here, but it could never fire: `avoid` in the
    // Contraindication tier above always matches first. It is not moved up the
    // array, because that would demote "Avoid if eGFR < 30" from the danger colour
    // to Exclusion, which weakens a true-positive instruction. Dropped as dead.
    pattern: /\b(exclusion|exclude|not applicable|unless|except)\b/i,
  },
  {
    kind: "caveat",
    label: "Caveat",
    pattern: /\b(caution|consider|if symptoms|seek advice|consult|limited evidence)\b/i,
  },
];

/**
 * How much of a passage two findings must share before containment is treated as
 * "the same passage". Below this, a short fragment is a substring of too much.
 */
const minPassageOverlap = 40;

function normalizeText(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

const conciseTextLimit = 260;
const conciseTextCut = 257;

// Audit L111: the chip text was cut at a fixed character offset with no word or
// number boundary, so a dose or count straddling the cut rendered as a partial
// number — "ANC 1500" became "ANC 1" — which reads as a complete threshold.
// Cut at the last word boundary instead. When a single token runs past the whole
// limit there is no boundary to use, so drop a trailing partial number rather
// than show half of one.
function truncateAtSafeBoundary(text: string, cut: number) {
  const slice = text.slice(0, cut);
  // Audit L111, second boundary case (Codex review on PR #2610): when the cut
  // itself lands on whitespace, the slice already ends on a COMPLETE token, so
  // backing up to the previous space deletes a whole value. "…ANC below 1500"
  // became "…ANC below" — worse than the original defect, because it still reads
  // as a finished clinical instruction with the threshold silently removed.
  if (/\s/.test(text.charAt(cut)) || /\s$/.test(slice)) return slice.trimEnd();
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > 0) return slice.slice(0, lastSpace).trimEnd();
  return slice.replace(/[\d.,]*\d[\d.,]*$/, "").trimEnd() || slice.trimEnd();
}

function normalizedSourceText(text: string) {
  if (!text) return "";
  // Bound the input text to prevent regex backtracking stalls on huge (e.g. 200k-char) blocks (#747FC0)
  const bounded = text.length > 4000 ? text.slice(0, 4000) : text;
  const useful = clinicalProseUsefulness(bounded);
  return normalizeText(
    (sourceTextForCompactDisplay(useful.text || bounded) || sourceTextForDisplay(bounded))
      .replace(/\bsource mentions\s*:?\s*/gi, "")
      // Audit M9: this scrub removes a document code such as
      // "Procedure PAE-PRO-0338/16". With the `i` flag it also matched any
      // lowercase hyphenated word, so "protocol re-challenge",
      // "policy co-prescribing" and "procedure post-operative" lost the subject
      // of the sentence in a rendered Safety finding. The keyword stays
      // case-insensitive by spelling; the code itself must be upper case and
      // must contain a digit, which every real code does.
      .replace(
        /\b(?:[Pp]rocedure|[Pp]olicy|[Pp]rotocol)\s+(?=[A-Z0-9/-]*\d)[A-Z]{2,}(?:-[A-Z0-9]+)+(?:\/\d+)?\b[\s.:-]*/g,
        "",
      )
      .replace(/\bpage\s+\d+\s+of\s+\d+\b[\s.:-]*/gi, "")
      .replace(/\bchunk\s*(?:id|index)?\s*[:#=-]?\s*[a-z0-9_-]+\b[\s.:-]*/gi, ""),
  );
}

function excerptAroundMatch(normalized: string, matchIndex: number, matchLength: number) {
  if (normalized.length <= conciseTextLimit) return normalized;
  if (matchIndex + matchLength <= conciseTextCut) {
    return `${truncateAtSafeBoundary(normalized, conciseTextCut)}...`;
  }
  const innerBudget = conciseTextLimit - 6; // reserve room for leading and trailing "..."
  const matchEnd = matchIndex + matchLength;
  const targetStart = Math.max(0, Math.floor((matchIndex + matchEnd - innerBudget) / 2));
  let start = targetStart;
  if (start > 0) {
    const prevSpace = normalized.lastIndexOf(" ", start);
    const nextSpace = normalized.indexOf(" ", start);
    start =
      prevSpace >= 0 && start - prevSpace <= 20
        ? prevSpace + 1
        : nextSpace >= 0 && nextSpace < matchIndex
          ? nextSpace + 1
          : start;
  }
  const availableEnd = Math.min(normalized.length, start + innerBudget);
  const tail = normalized.slice(start);
  const prefix = start > 0 ? "..." : "";
  if (availableEnd >= normalized.length) {
    return `${prefix}${tail.trimEnd()}`;
  }
  const cutLength = Math.max(1, innerBudget - prefix.length);
  return `${prefix}${truncateAtSafeBoundary(tail, cutLength)}...`;
}

function citationFromSource(source: ClientSearchResult): ClientCitation {
  return {
    chunk_id: source.id,
    document_id: source.document_id,
    title: source.title,
    file_name: source.file_name,
    page_number: source.page_number,
    chunk_index: source.chunk_index,
    similarity: source.similarity,
    source_metadata: source.source_metadata,
  };
}

function hasQueryConceptOverlap(text: string, terms: string[]) {
  if (terms.length === 0) return true;
  const haystack = text.toLowerCase();
  return terms.some((term) => {
    const lowered = term.toLowerCase().trim();
    if (!lowered) return false;
    if (isSafetyMedicineToken(lowered)) {
      SAFETY_MEDICINE_TOKEN_RE.lastIndex = 0;
      for (const match of haystack.matchAll(SAFETY_MEDICINE_TOKEN_RE)) {
        if (sameQueriedMedicine(match[0].toLowerCase(), lowered)) return true;
      }
      return new RegExp(String.raw`(?<![a-z0-9])${escapeRegExp(lowered)}(?![a-z0-9])`).test(haystack);
    }
    return haystack.includes(lowered);
  });
}

const SAFETY_MEDICINE_TOKEN_RE = new RegExp(
  String.raw`\b(?:${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})\b`,
  "gi",
);

const MEDICINE_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["paracetamol", "acetaminophen", "panadol", "panamax", "tylenol"],
  ["ibuprofen", "nurofen"],
  ["oxycodone", "endone"],
  ["targin", "oxycodone/naloxone", "oxycodone-naloxone", "oxycodone naloxone"],
  ["sodium valproate", "valproic acid", "valproate", "epilim"],
  ["diazepam", "valium"],
  ["quetiapine", "seroquel"],
  ["olanzapine", "zyprexa"],
  ["risperidone", "risperdal"],
  ["clozapine", "clozaril", "clopine"],
  ["aripiprazole", "abilify"],
  ["paliperidone", "invega"],
  ["lurasidone", "latuda"],
  ["sertraline", "zoloft"],
  ["fluoxetine", "prozac", "lovan"],
  ["citalopram", "cipramil"],
  ["escitalopram", "lexapro"],
  ["venlafaxine", "efexor", "effexor"],
  ["desvenlafaxine", "pristiq"],
  ["duloxetine", "cymbalta"],
  ["mirtazapine", "avanza"],
  ["amitriptyline", "endep"],
  ["agomelatine", "valdoxan"],
  ["bupropion", "wellbutrin", "zyban"],
  ["methylphenidate", "ritalin", "concerta"],
  ["lisdexamfetamine", "vyvanse"],
  ["lamotrigine", "lamictal"],
  ["carbamazepine", "tegretol"],
  ["alprazolam", "xanax"],
  ["temazepam", "temaze"],
  ["zolpidem", "stilnox"],
  ["zopiclone", "imovane"],
  ["promethazine", "phenergan"],
  ["levothyroxine", "thyroxine"],
];

const MEDICINE_CANONICAL_GROUP = new Map<string, number>();
MEDICINE_SYNONYM_GROUPS.forEach((group, index) => {
  for (const name of group) MEDICINE_CANONICAL_GROUP.set(name, index);
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sameQueriedMedicine(med: string, term: string): boolean {
  const normMed = med.replace(/\s+/g, " ").trim();
  const normTerm = term.replace(/\s+/g, " ").trim();
  if (normMed === normTerm) return true;
  const medGroup = MEDICINE_CANONICAL_GROUP.get(normMed);
  const termGroup = MEDICINE_CANONICAL_GROUP.get(normTerm);
  if (medGroup !== undefined && medGroup === termGroup) return true;
  // Whole-token containment only across word/space/hyphen boundaries, never substring prefixes (citalopram != escitalopram).
  if (
    normTerm.includes(" ") &&
    new RegExp(String.raw`(?<![a-z0-9])${escapeRegExp(normMed)}(?![a-z0-9])`).test(normTerm)
  ) {
    return true;
  }
  if (
    normMed.includes(" ") &&
    new RegExp(String.raw`(?<![a-z0-9])${escapeRegExp(normTerm)}(?![a-z0-9])`).test(normMed)
  ) {
    return true;
  }
  return false;
}

function excerptNamesUnqueriedMedicine(excerpt: string, coreTerms: string[]): boolean {
  const loweredTerms = coreTerms.map((term) => term.toLowerCase());
  SAFETY_MEDICINE_TOKEN_RE.lastIndex = 0;
  for (const match of excerpt.matchAll(SAFETY_MEDICINE_TOKEN_RE)) {
    const med = match[0].toLowerCase();
    if (!loweredTerms.some((term) => sameQueriedMedicine(med, term))) {
      return true;
    }
  }
  return false;
}

const DOSE_SCHEDULE_WORDS = new Set([
  "mg",
  "mgs",
  "milligram",
  "milligrams",
  "mcg",
  "ug",
  "µg",
  "μg",
  "microgram",
  "micrograms",
  "nanogram",
  "nanograms",
  "g",
  "gram",
  "grams",
  "kg",
  "kilogram",
  "kilograms",
  "ml",
  "millilitre",
  "millilitres",
  "milliliter",
  "milliliters",
  "litre",
  "litres",
  "liter",
  "liters",
  "unit",
  "units",
  "iu",
  "to",
  "once",
  "twice",
  "thrice",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "other",
  "alternate",
  "alternating",
  "time",
  "times",
  "a",
  "an",
  "per",
  "each",
  "every",
  "for",
  "in",
  "at",
  "of",
  "on",
  "the",
  "by",
  "mouth",
  "oral",
  "orally",
  "sublingual",
  "sublingually",
  "buccal",
  "topical",
  "rectal",
  "subcut",
  "subcutaneous",
  "subcutaneously",
  "intramuscular",
  "intravenous",
  "day",
  "days",
  "d",
  "kg",
  "m2",
  "m²",
  "hour",
  "hours",
  "hr",
  "hrs",
  "h",
  "week",
  "weeks",
  "wk",
  "wks",
  "month",
  "months",
  "daily",
  "nightly",
  "weekly",
  "fortnightly",
  "monthly",
  "hourly",
  "alternate",
  "qd",
  "qod",
  "hs",
  "prn",
  "nocte",
  "mane",
  "morning",
  "mornings",
  "afternoon",
  "evening",
  "evenings",
  "night",
  "nights",
  "bedtime",
  "single",
  "taken",
  "given",
  "administered",
  "used",
  "dosed",
  "total",
  "divided",
  "extended",
  "modified",
  "sustained",
  "controlled",
  "immediate",
  "instant",
  "slow",
  "long",
  "acting",
  "release",
  "dispersible",
  "chewable",
  "soluble",
  "effervescent",
  "enteric",
  "coated",
  "xr",
  "sr",
  "cr",
  "er",
  "mr",
  "xl",
  "la",
  "depot",
  "tablet",
  "tablets",
  "tab",
  "tabs",
  "capsule",
  "capsules",
  "cap",
  "caps",
  "solution",
  "suspension",
  "syrup",
  "injection",
  "patch",
  "patches",
  "spray",
  "drops",
  "sachet",
  "sachets",
  "dose",
  "doses",
  "max",
  "maximum",
  "up",
  "as",
  "needed",
  "required",
  "prescribed",
  "directed",
  "indicated",
  "instructed",
  "tolerated",
  "advised",
  "ordered",
  "scheduled",
  "second",
  "third",
  "fourth",
  "maintenance",
  "initial",
  "loading",
  "with",
  "without",
  "food",
  "meal",
  "meals",
  "breakfast",
  "lunch",
  "dinner",
  "snack",
  "snacks",
  "empty",
  "full",
  "stomach",
  "water",
  "milk",
  "juice",
  "bed",
  "rising",
  "waking",
  "and",
  "&",
  "on",
  "am",
  "pm",
  "noon",
  "midnight",
  "mon",
  "tue",
  "tues",
  "wed",
  "thu",
  "thur",
  "thurs",
  "fri",
  "sat",
  "sun",
  "monday",
  "mondays",
  "tuesday",
  "tuesdays",
  "wednesday",
  "wednesdays",
  "thursday",
  "thursdays",
  "friday",
  "fridays",
  "saturday",
  "saturdays",
  "sunday",
  "sundays",
  "weekday",
  "weekdays",
  "weekend",
  "weekends",
  "after",
  "before",
  "during",
  "between",
  "until",
  "again",
  "then",
  "followed",
  "repeat",
  "repeated",
  "subsequently",
  "separately",
  "alternately",
  "alternating",
  "later",
  "earlier",
  "apart",
  "prior",
  "minute",
  "minutes",
  "min",
  "mins",
  "half",
  "quarter",
  "within",
  "about",
  "around",
  "approx",
  "approximately",
  "over",
  "from",
  "till",
]);

const DOSE_SCHEDULE_TOKEN_RE =
  /^(?:[-–—,/]|\d+(?:\.\d+)?(?:[-–—]\d+(?:\.\d+)?)?(?:mg|mgs?|mcg|ug|µg|μg|g|grams?|ml|units?|iu|h|hrs?|d|wks?)?|q\d{1,2}h|q\.?d\.?s?\.?|o\.?d\.?|b\.?d\.?|b\.?i\.?d\.?|t\.?d\.?s\.?|t\.?i\.?d\.?|q\.?i\.?d\.?|p\.?r\.?n\.?|p\.?o\.?|i\.?m\.?|i\.?v\.?|s\.?c\.?)$/i;

function isScheduleAtom(part: string): boolean {
  return (
    DOSE_SCHEDULE_WORDS.has(part.toLowerCase()) ||
    DOSE_SCHEDULE_TOKEN_RE.test(part) ||
    /^(?:\d{1,2}:\d{2}(?:am|pm|h|hrs?)?|\d{1,2}(?:am|pm)|q(?:\d{1,2}(?:[-–]\d{1,2})?(?:h|hrs?|d|days?|wks?|w|m)|am|pm|hs|od|wk|month|mo))$/i.test(
      part,
    )
  );
}

function isDoseSchedulePrefix(rawPrefix: string): boolean {
  const withoutParens = rawPrefix.replace(/\([^()]{0,80}\)/g, " ").trim();
  if (!withoutParens) return true;
  for (const rawToken of withoutParens.split(/\s+/)) {
    const token = rawToken.replace(/^[,;]+|[,;]+$/g, "");
    if (!token) continue;
    for (const slashPart of token.split("/")) {
      if (!slashPart) continue;
      if (isScheduleAtom(slashPart)) continue;
      const hyphenParts = slashPart.split(/[-–—]/);
      if (hyphenParts.length > 1 && hyphenParts.every((sub) => !sub || isScheduleAtom(sub))) {
        continue;
      }
      return false;
    }
  }
  return true;
}

function clauseNamesExplicitUnqueriedPair(clause: string, coreTerms: string[]): boolean {
  const loweredTerms = coreTerms.map((term) => term.toLowerCase());
  const unqueriedMatches: Array<{ canonical: string | number; start: number; end: number }> = [];
  SAFETY_MEDICINE_TOKEN_RE.lastIndex = 0;
  for (const match of clause.matchAll(SAFETY_MEDICINE_TOKEN_RE)) {
    const med = match[0].toLowerCase();
    if (loweredTerms.some((term) => sameQueriedMedicine(med, term))) continue;
    const canonical = MEDICINE_CANONICAL_GROUP.get(med) ?? med;
    const start = match.index ?? 0;
    unqueriedMatches.push({ canonical, start, end: start + match[0].length });
  }
  for (let i = 0; i < unqueriedMatches.length; i += 1) {
    const first = unqueriedMatches[i]!;
    for (let j = i + 1; j < unqueriedMatches.length; j += 1) {
      const second = unqueriedMatches[j]!;
      if (first.canonical === second.canonical) continue;
      const between = clause.slice(first.end, second.start);
      const tailMatch =
        /(?:\/|\+|,?\s*\band\b|\bas\s+well\s+as\b|\balongside\b|\balong\s+with\b|\bcoupled\s+with\b|\baccompanied\s+by\b|\bin\s+(?:combination|conjunction)\s+with\b|\bplus\b|\btogether\s+with\b|\bwith\b|\bcombined\s+with\b|\badded\s+to\b|\bin\s+(?:patients|people|those|adults|children|individuals)\s+(?:taking|on|receiving|prescribed|using|treated\s+with)|\bduring\s+(?:concurrent\s+)?(?:use\s+of|treatment\s+with)|\b(?:co[\s-]?administered|combined|used|given|taken)\s+with)(?:\s+(?:the|a|an|this|that|any|either|oral|iv|im|sc|subcut(?:aneous)?|topical|inhaled|rectal|systemic|parenteral|concurrent|concomitant|high[\s-]?dose|low[\s-]?dose|maintenance|regular|daily|other|another)\b){0,2}\s*$/i.exec(
          between,
        );
      if (tailMatch) {
        const prefixBetween = between.slice(0, tailMatch.index).trim();
        if (
          isDoseSchedulePrefix(prefixBetween) ||
          /^(?:is|are|was|were|may\s+be|can\s+be|should\s+(?:not\s+)?be|must\s+(?:not\s+)?be|appears?\s+to\s+be|remains?)?\s*(?:(?:absolutely|strictly|strongly|completely|totally|explicitly|definitely|generally|usually|typically|routinely|potentially|often|also|still|now|not|always|never)\s+){0,2}(?:unsafe|contraindicated|avoided|hazardous|dangerous|incompatible|prohibited|discouraged|not\s+recommended|cautioned|interacts?|interacting|monitor(?:ed|ing)?|risky|toxic)$/i.test(
            prefixBetween,
          )
        ) {
          return true;
        }
        continue;
      }
      const beforeFirst = clause.slice(Math.max(0, first.start - 48), first.start);
      const hasFrontedCoadminLead =
        /\b(?:when|if)\s+(?:us(?:ed|ing)|given|taken|administer(?:ed|ing)?|prescrib(?:ed|ing)?|combin(?:ed|ing))\s+(?:concurrently\s+|together\s+)?with\s*$/i.test(
          beforeFirst,
        ) || /\b(?:co[\s-]?administ\w*|concurrent\s+use\s+of|combin(?:ing|ation\s+of))\s*$/i.test(beforeFirst);
      const commaIdx = between.indexOf(",");
      if (
        hasFrontedCoadminLead &&
        commaIdx >= 0 &&
        isDoseSchedulePrefix(between.slice(0, commaIdx)) &&
        !/[.;!?]|\b(?:whereas|however|conversely|while)\b/i.test(between.slice(commaIdx + 1))
      ) {
        return true;
      }
    }
  }
  return false;
}

function isSafetyMedicineToken(term: string): boolean {
  SAFETY_MEDICINE_TOKEN_RE.lastIndex = 0;
  return SAFETY_MEDICINE_TOKEN_RE.test(term);
}

function sentenceAtMatch(text: string, matchIndex: number, matchLength: number): string {
  let start = 0;
  for (let i = matchIndex - 1; i >= 0; i -= 1) {
    const ch = text[i];
    if (ch === "\n" || ch === "\r" || ch === "!" || ch === "?" || (ch === "." && !/\d/.test(text[i + 1] ?? ""))) {
      start = i + 1;
      break;
    }
  }
  let end = text.length;
  for (let i = matchIndex + matchLength; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\n" || ch === "\r" || ch === "!" || ch === "?" || (ch === "." && !/\d/.test(text[i + 1] ?? ""))) {
      end = i + 1;
      break;
    }
  }
  return text.slice(start, end).trim();
}

const CLAUSE_BOUNDARY_RE =
  /(?:;|,\s*(?:whereas|while|however|although|though|but|and)\b|\b(?:whereas|while|however|although|though|but)\b)/gi;
const CLAUSE_FINITE_VERB_RE =
  /\b(?:is|are|was|were|be|been|being|has|have|had|can|could|may|might|should|must|will|would|do|does|did|avoid|monitor|check|use|give|take|remain|remains|require|requires|cause|causes|exceed|exceeds|interact|interacts|contraindicat\w*)\b/i;

function clauseAtMatch(sentence: string, matchIndexInSentence: number, matchLength: number): string {
  if (!sentence) return sentence;
  const matchEnd = matchIndexInSentence + matchLength;
  let clauseStart = 0;
  let clauseEnd = sentence.length;
  CLAUSE_BOUNDARY_RE.lastIndex = 0;
  for (const m of sentence.matchAll(CLAUSE_BOUNDARY_RE)) {
    const boundaryStart = m.index ?? 0;
    const boundaryEnd = boundaryStart + m[0].length;
    if (boundaryEnd <= matchIndexInSentence) {
      clauseStart = boundaryStart;
    } else if (boundaryStart >= matchEnd) {
      clauseEnd = boundaryStart;
      break;
    }
  }
  const primaryClause = sentence.slice(clauseStart, clauseEnd);
  const localMatchStart = Math.max(0, matchIndexInSentence - clauseStart);
  const localMatchEnd = Math.min(primaryClause.length, localMatchStart + matchLength);
  let subStart = 0;
  let subEnd = primaryClause.length;
  for (const andMatch of primaryClause.matchAll(/\band\b/gi)) {
    const andIdx = andMatch.index ?? 0;
    const andEnd = andIdx + andMatch[0].length;
    const leftText = primaryClause.slice(subStart, andIdx);
    const rightText = primaryClause.slice(andEnd, subEnd);
    if (!CLAUSE_FINITE_VERB_RE.test(leftText) || !CLAUSE_FINITE_VERB_RE.test(rightText)) continue;
    if (andEnd <= localMatchStart) {
      subStart = andIdx;
    } else if (andIdx >= localMatchEnd) {
      subEnd = andIdx;
      break;
    }
  }
  return primaryClause.slice(subStart, subEnd).trim();
}

type SafetyAnswerInput = Omit<ClientRagAnswerPayload, "sources"> & {
  sources: Array<ClientSearchResult | SearchResult>;
  smartPanel?: Pick<NonNullable<RagAnswer["smartPanel"]>, "query">;
};

/**
 * Collapse findings that are the same passage counted twice.
 *
 * The candidate list below draws from `quoteCards` AND `sources`, and a quote
 * card is an extract of its own parent chunk — same document, same page, its
 * text a substring of the chunk's. Both used to survive, because the dedupe key
 * was the text itself and two different lengths of one passage are two different
 * strings. They could also carry different labels: `safetyPatterns.find` returns
 * the first pattern the text matches, and the longer text reaches severities the
 * extract does not. On the live clozapine answer that rendered as "3 safety
 * notes" over two passages, the first two of them the same words under "Red
 * flag" and "Monitoring".
 *
 * A count is the whole point of this surface, so an inflated one is not cosmetic.
 * Same document, same page, one text containing the other: keep the fuller text,
 * and keep the most severe label of the group — a passage that names both an
 * urgent trigger and a monitoring step is a red flag that also mentions
 * monitoring, not two findings.
 *
 * Applied to every path into this module, including an answer that arrives with
 * `safetyWarnings` already computed, so a future producer of those warnings
 * cannot reintroduce the double count.
 */
export function collapseDuplicateSafetyFindings(findings: SafetyFinding[]): SafetyFinding[] {
  // A single pass is order-greedy: it merges into the FIRST passage-key match,
  // so a finding that contains two already-kept ones lands on the first and
  // leaves the second nested inside it. That matters because this runs twice on
  // the same data — server-side into the payload, then again on the client — and
  // a pass that has not reached a fixed point can return a different count each
  // time, so the chip reads "2 safety notes" before hydration and "1" after.
  // Every iteration that changes anything removes at least one finding, so the
  // input length bounds the loop.
  let current = findings;
  for (let pass = 0; pass < findings.length; pass += 1) {
    const next = collapseSafetyFindingsOnce(current);
    if (next.length === current.length) return next;
    current = next;
  }
  return current;
}

function collapseSafetyFindingsOnce(findings: SafetyFinding[]): SafetyFinding[] {
  const kept: SafetyFinding[] = [];
  const normalized = new Map<SafetyFinding, string>();
  const passageKey = (finding: SafetyFinding) =>
    `${finding.citation?.document_id}:${finding.citation?.page_number ?? "?"}`;

  for (const finding of findings) {
    const text = normalizeText(finding.text).toLowerCase();
    normalized.set(finding, text);
    const duplicateIndex = kept.findIndex((candidate) => {
      const other = normalized.get(candidate) ?? "";
      if (other === text && passageKey(candidate) === passageKey(finding)) return true;
      const contains = other.includes(text) || text.includes(other);
      if (!contains) return false;
      // Same chunk is not a heuristic: a quote card and the source it was cut
      // from carry the same `chunk_id`, so containment there is proof of one
      // passage however short the extract. The length floor below exists only
      // for the cross-chunk case, and applying it here would let a quote under
      // 40 characters double-count against its own parent — the exact defect
      // this function was written for.
      const sameChunk =
        Boolean(candidate.citation?.chunk_id) && candidate.citation?.chunk_id === finding.citation?.chunk_id;
      if (sameChunk) return true;
      if (passageKey(candidate) !== passageKey(finding)) return false;
      // Across chunks, containment only counts when the shorter side is long
      // enough to identify a passage. A stray fragment is a substring of almost
      // anything.
      const shorter = other.length < text.length ? other : text;
      return shorter.length >= minPassageOverlap;
    });

    if (duplicateIndex === -1) {
      kept.push(finding);
      continue;
    }

    const existing = kept[duplicateIndex];
    const existingText = normalized.get(existing) ?? "";
    const fuller = text.length > existingText.length ? finding : existing;
    const severest = safetyKindPriority[finding.kind] < safetyKindPriority[existing.kind] ? finding : existing;
    // The id encodes the kind, so a merge that takes one finding's text and
    // another's severity has to rebuild it rather than keep a `monitoring:` id
    // on a row now labelled "Red flag".
    kept[duplicateIndex] =
      fuller === severest
        ? fuller
        : {
            ...fuller,
            id: `${severest.kind}:${fuller.citation?.chunk_id ?? fuller.id}`,
            kind: severest.kind,
            label: severest.label,
          };
    normalized.set(kept[duplicateIndex], normalizeText(kept[duplicateIndex].text).toLowerCase());
  }

  return kept;
}

/**
 * The label the pattern list alone gives `text`, with none of the extractor's
 * trimming. Tests only: `extractSafetyFindings` cuts every passage to 260
 * characters first, so it cannot hand a pattern the hostile input a
 * linear-time guard needs.
 */
export function __safetyPatternLabelForTests(text: string): string | undefined {
  return safetyPatterns.find((item) => item.pattern.test(text))?.label;
}

export function extractSafetyFindings(answer: SafetyAnswerInput | null | undefined, limit = 5): SafetyFinding[] {
  if (answer?.safetyWarnings) {
    return sortSafetyFindingsBySeverity(collapseDuplicateSafetyFindings(answer.safetyWarnings)).slice(0, limit);
  }
  if (!answer?.grounded) return [];
  if (answer.relevance && !answer.relevance.isSourceBacked) return [];

  const sourceByChunkId = new Map((answer.sources ?? []).map((source) => [source.id, source]));
  const queryTerms = queryCoreTerms(answer.smartPanel?.query ?? "");
  const relevanceTerms = answer.relevance?.matchedTerms ?? [];
  const coreTerms = queryTerms.length ? queryTerms : relevanceTerms;
  const queriedMedicines = coreTerms.filter((term) => isSafetyMedicineToken(term));

  const candidates = [
    ...(answer.quoteCards ?? []).map((quote) => {
      const source = sourceByChunkId.get(quote.chunk_id);
      return {
        id: quote.chunk_id,
        text: quote.quote,
        citation: quote,
        source,
        sourceStrength: quote.source_strength ?? source?.source_strength,
        parentText: source?.content ?? null,
      };
    }),
    ...(answer.sources ?? []).map((source) => ({
      id: source.id,
      text: source.content,
      citation: citationFromSource(source),
      source,
      sourceStrength: source.source_strength,
      parentText: null as string | null,
    })),
  ];

  const seen = new Set<string>();
  const findings: SafetyFinding[] = [];

  for (const candidate of candidates) {
    const rawNormalized = normalizedSourceText(candidate.text);
    const fullText = sanitizeAnswerText(rawNormalized) || rawNormalized;
    if (!fullText) continue;
    const rawParentNormalized = candidate.parentText ? normalizedSourceText(candidate.parentText) : "";
    const parentFullText = rawParentNormalized ? sanitizeAnswerText(rawParentNormalized) || rawParentNormalized : "";
    const sourceBacked = Boolean(
      candidate.source && "relevance" in candidate.source && candidate.source.relevance?.isSourceBacked,
    );
    const moderateOrStrong = candidate.sourceStrength === "strong" || candidate.sourceStrength === "moderate";
    const headingText = [
      candidate.source?.title,
      candidate.source && "section_heading" in candidate.source ? candidate.source.section_heading : undefined,
      candidate.citation?.title,
    ]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .join(" ");
    const headingHasQueriedMedicine =
      queriedMedicines.length > 0 && hasQueryConceptOverlap(headingText, queriedMedicines);
    const fullTextOverlapsQuery =
      hasQueryConceptOverlap(fullText, coreTerms) || hasQueryConceptOverlap(headingText, coreTerms);
    if (answer.relevance && !sourceBacked && !(moderateOrStrong && fullTextOverlapsQuery)) continue;

    let matchedItem: (typeof safetyPatterns)[number] | undefined;
    let matchedText = "";
    for (const item of safetyPatterns) {
      const globalPattern = new RegExp(
        item.pattern.source,
        item.pattern.flags.includes("g") ? item.pattern.flags : `${item.pattern.flags}g`,
      );
      let fallbackExcerpt = "";
      for (const exec of fullText.matchAll(globalPattern)) {
        const matchIndex = exec.index ?? 0;
        const rawExcerpt = excerptAroundMatch(fullText, matchIndex, exec[0].length);
        const excerptText = sanitizeAnswerText(rawExcerpt) || rawExcerpt;
        if (answer.relevance && coreTerms.length > 0) {
          const excerptOverlaps = hasQueryConceptOverlap(excerptText, coreTerms);
          const matchSentence = sentenceAtMatch(fullText, matchIndex, exec[0].length);
          const sentenceStart = fullText.indexOf(matchSentence, Math.max(0, matchIndex - matchSentence.length));
          const matchIndexInSentence = sentenceStart >= 0 ? matchIndex - sentenceStart : 0;
          const matchClause = clauseAtMatch(matchSentence, matchIndexInSentence, exec[0].length);
          const clauseHasQueriedMedicine =
            queriedMedicines.length === 0 || hasQueryConceptOverlap(matchClause, queriedMedicines);
          const clauseHasOtherMedicine = excerptNamesUnqueriedMedicine(matchClause, coreTerms);
          const excerptHasOtherMedicine = excerptNamesUnqueriedMedicine(excerptText, coreTerms);
          const excerptHasQueriedMedicine =
            queriedMedicines.length === 0 || hasQueryConceptOverlap(excerptText, queriedMedicines);
          let effectiveClauseHasQueried = clauseHasQueriedMedicine;
          let effectiveClauseHasOther = clauseHasOtherMedicine;
          let effectiveExcerptHasOther = excerptHasOtherMedicine;
          let effectiveMatchClause = matchClause;
          if (parentFullText && !clauseHasQueriedMedicine && !clauseHasOtherMedicine) {
            const rawQuote = normalizeText(candidate.text);
            const stripEllipsis = (s: string) => {
              const lead = s.match(/^\s*(?:\.\.\.|…)+\s*/);
              const leadLen = lead ? lead[0].length : 0;
              return { leadLen, clean: s.slice(leadLen).replace(/\s*(?:\.\.\.|…)+\s*$/, "") };
            };
            const { leadLen: fullLeadLen, clean: trimmedFullText } = stripEllipsis(fullText);
            const { clean: trimmedRawQuote } = stripEllipsis(rawQuote);
            const anchorMatchInParent = (parentTextToSearch: string): number => {
              const lowerParent = parentTextToSearch.toLowerCase();
              const rawMatchIdx = trimmedRawQuote.toLowerCase().indexOf(exec[0].toLowerCase());
              if (trimmedRawQuote && rawMatchIdx >= 0) {
                const posInParent = lowerParent.indexOf(trimmedRawQuote.toLowerCase());
                if (posInParent >= 0) return posInParent + rawMatchIdx;
              }
              if (trimmedFullText) {
                const fullQuotePos = lowerParent.indexOf(trimmedFullText.toLowerCase());
                if (fullQuotePos >= 0) return fullQuotePos + Math.max(0, matchIndex - fullLeadLen);
              }
              const sentPos = lowerParent.indexOf(matchSentence.toLowerCase());
              if (sentPos >= 0) return sentPos + matchIndexInSentence;
              const ctxStart = Math.max(0, matchIndex - 180);
              const ctxEnd = Math.min(trimmedFullText.length + fullLeadLen, matchIndex + exec[0].length + 180);
              const quoteAnchor = fullText.slice(ctxStart, ctxEnd).replace(/\s*(?:\.\.\.|…)+\s*$/, "");
              const anchorPos = quoteAnchor ? lowerParent.indexOf(quoteAnchor.toLowerCase()) : -1;
              return anchorPos >= 0 ? anchorPos + (matchIndex - ctxStart) : -1;
            };
            let resolvedParentText = parentFullText;
            let parentMatchPos = anchorMatchInParent(parentFullText);
            if (parentMatchPos < 0 && candidate.parentText && candidate.parentText.length > 4000) {
              const rawNormalizedParent = normalizeText(candidate.parentText.slice(0, 200_000));
              const rawParentAnchor = anchorMatchInParent(rawNormalizedParent);
              if (rawParentAnchor >= 0) {
                const sliceStart = Math.max(0, rawParentAnchor - 1500);
                const slicedParent = normalizedSourceText(rawNormalizedParent.slice(sliceStart, sliceStart + 4000));
                const sanitizedSlice = slicedParent ? sanitizeAnswerText(slicedParent) || slicedParent : "";
                if (sanitizedSlice) {
                  const posInSlice = anchorMatchInParent(sanitizedSlice);
                  if (posInSlice >= 0) {
                    resolvedParentText = sanitizedSlice;
                    parentMatchPos = posInSlice;
                  }
                }
              }
            }
            if (parentMatchPos >= 0) {
              const parentSentence = sentenceAtMatch(resolvedParentText, parentMatchPos, exec[0].length);
              const parentSentStart = resolvedParentText.indexOf(
                parentSentence,
                Math.max(0, parentMatchPos - parentSentence.length),
              );
              const parentIdxInSent = parentSentStart >= 0 ? parentMatchPos - parentSentStart : 0;
              const parentClause = clauseAtMatch(parentSentence, parentIdxInSent, exec[0].length);
              effectiveClauseHasQueried =
                queriedMedicines.length === 0 || hasQueryConceptOverlap(parentClause, queriedMedicines);
              effectiveClauseHasOther = excerptNamesUnqueriedMedicine(parentClause, coreTerms);
              effectiveExcerptHasOther =
                effectiveExcerptHasOther || excerptNamesUnqueriedMedicine(parentSentence, coreTerms);
              effectiveMatchClause = parentClause;
            }
          }
          const coadministrationInteractionClause =
            /\b(?:concomitant\w*|co[\s-]?administ\w*|co[\s-]?prescrib\w*|concurrent\w*|coadminist\w*|combin(?:ed|ing|ation)|alongside|along\s+with|coupled\s+with|accompanied\s+by|in\s+conjunction\s+with|(?:us(?:e|ed|ing)|tak(?:e|en|ing)|given?|prescrib(?:e|ed|ing)|administ(?:er|ered|ering)|together)\s+with|added\s+to|adding)\b/i.test(
              effectiveMatchClause,
            );
          const implicitHeadingCoadministration =
            coadministrationInteractionClause && !clauseNamesExplicitUnqueriedPair(effectiveMatchClause, coreTerms);
          const sourceContextHasQueriedMedicine = excerptHasQueriedMedicine || headingHasQueriedMedicine;
          if (
            queriedMedicines.length > 0 &&
            !effectiveClauseHasQueried &&
            effectiveClauseHasOther &&
            !(sourceContextHasQueriedMedicine && implicitHeadingCoadministration)
          ) {
            continue;
          }
          if (!sourceBacked && !excerptOverlaps) continue;
          if (sourceBacked && !excerptOverlaps && !(headingHasQueriedMedicine && implicitHeadingCoadministration)) {
            if (!fallbackExcerpt && !effectiveExcerptHasOther) {
              fallbackExcerpt = excerptText;
            }
            continue;
          }
        }
        matchedItem = item;
        matchedText = excerptText;
        break;
      }
      if (!matchedItem && fallbackExcerpt) {
        matchedItem = item;
        matchedText = fallbackExcerpt;
      }
      if (matchedItem) break;
    }
    if (!matchedItem || !matchedText) continue;

    const text = matchedText;
    const key = `${matchedItem.kind}:${candidate.citation.document_id}:${candidate.citation.page_number}:${text.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    findings.push({
      id: `${matchedItem.kind}:${candidate.id}`,
      kind: matchedItem.kind,
      label: matchedItem.label,
      text,
      citation: candidate.citation,
      href: documentCitationHref(candidate.citation),
    });
  }

  // Collapse duplicates, sort by severity so routine monitoring/caveat entries never crowd out
  // contraindications or red flags (VER-PSA-01), and only then enforce `limit`.
  return sortSafetyFindingsBySeverity(collapseDuplicateSafetyFindings(findings)).slice(0, limit);
}

export function formatSafetyFindingLabel(finding: SafetyFinding) {
  return `${finding.label} · ${formatCitationLabel(finding.citation)}`;
}

const safetyKindPriority: Record<SafetyFindingKind, number> = {
  contraindication: 10,
  red_flag: 20,
  escalation: 30,
  dose_limit: 40,
  monitoring: 50,
  exclusion: 60,
  caveat: 70,
};

export function sortSafetyFindingsBySeverity(findings: SafetyFinding[]): SafetyFinding[] {
  return [...findings].sort((left, right) => safetyKindPriority[left.kind] - safetyKindPriority[right.kind]);
}

/**
 * What the reader is being asked to do, which is not the same question as how
 * severe the finding is.
 *
 * The three tiers exist so routine monitoring stops being painted amber.
 * `docs/design-system/TOKENS.md` reserves the clinical status colours for
 * "source state and sanctioned urgency only", and an answer whose every finding
 * is a warning colour teaches the reader that the warning colours mean nothing —
 * which is exactly the state a contraindication cannot afford them to be in.
 *
 * `stop` earns `--danger`, `act` earns `--warning`, and `know` deliberately
 * earns neither.
 */
export type SafetyFindingTone = "stop" | "act" | "know";

const safetyKindTone: Record<SafetyFindingKind, SafetyFindingTone> = {
  contraindication: "stop",
  red_flag: "stop",
  escalation: "act",
  dose_limit: "act",
  monitoring: "know",
  exclusion: "know",
  caveat: "know",
};

export function safetyFindingTone(kind: SafetyFindingKind): SafetyFindingTone {
  return safetyKindTone[kind];
}

/**
 * The findings collapsed to one entry per kind, in severity order, for the
 * rail of clinical points under an answer.
 *
 * Grouped by kind rather than listed per finding because `SafetyFinding` has no
 * short title: it carries `label` ("Contraindication") and `text` (the whole
 * passage), and a rail of full passages is the panel this rail exists to
 * replace. The count keeps two monitoring findings from rendering as two
 * identical pills.
 */
export type SafetyFindingGroup = {
  kind: SafetyFindingKind;
  label: string;
  tone: SafetyFindingTone;
  count: number;
};

export function groupSafetyFindingsByKind(findings: SafetyFinding[]): SafetyFindingGroup[] {
  const groups = new Map<SafetyFindingKind, SafetyFindingGroup>();
  for (const finding of sortSafetyFindingsBySeverity(findings)) {
    const existing = groups.get(finding.kind);
    if (existing) {
      existing.count += 1;
      continue;
    }
    groups.set(finding.kind, {
      kind: finding.kind,
      label: finding.label,
      tone: safetyFindingTone(finding.kind),
      count: 1,
    });
  }
  return [...groups.values()];
}
