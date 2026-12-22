import { hasCrisisWording, SWALLOWED_AMOUNT, SWALLOWED_MEDICINE } from "@/lib/crisis-wording";
import type { ServiceRecord, ServiceSearchMatch } from "@/lib/service-ranker";

export type ServiceUrgentIntent =
  | "emergency"
  | "camhs_crisis"
  | "regional_after_hours"
  | "regional_daytime"
  | "adult_metro_crisis"
  | "aboriginal_crisis"
  | "aod_urgent"
  | "family_violence"
  | "sexual_assault"
  | "suicide_aftercare"
  | "suicide_postvention"
  | "youth_crisis_lines";

// `self[- ]?harm\w*` so "self harming", "self-harmed" and "selfharm" are all crisis wording.
const CRISIS =
  /\b(?:suicid\w*|crisis|acute|unsafe|self[- ]?harm\w*|mental health emergency|kill (?:myself|oneself|themselves|himself|herself)|end (?:my|one['’]?s|their|his|her) life|take (?:my|one['’]?s|their|his|her) own life|hang (?:myself|oneself|themselves|himself|herself)|bottle of pills|(?:want(?:s|ed|ing)?|wanna)\s+to\s+(?:die|be\s+dead)|wanna\s+die)\b/i;
const IMMEDIATE_DANGER =
  /\b(?:actively suicidal|immediate danger|life[- ]?threatening|severe injury|overdose|about to (?:kill|harm)|cannot keep (?:myself|them|him|her|the patient) safe|emergency (?:now|in progress)|strangl\w*|chok(?:ing|ed)?|can[’']?t breathe|cannot breathe)\b/i;
// Crisis wording the patterns above miss: other tenses and persons, common misspellings, slang,
// overdose shorthand and threats to other people. Services search also reads the Answer card's
// wording list (`hasCrisisWording`), so a phrase that shows the crisis numbers there can no longer
// miss them here. When wording is unclear it leans towards showing the crisis lines; a word is only
// left out where it is routine in ordinary searches ("OD" for once daily, "kms", "SI joint").
// DRAFT: this wording is clinical content and needs the owner's sign-off before release.
const SELF = String.raw`(?:my?|him|her|them|their|your|one|our|his)[\s-]?(?:s+e+l+f+|s?elve?s|slef|sefl|sef|slf)\b`;
const POSSESSIVE = String.raw`(?:my|his|her|their|your|our|one'?s)`;
const KILL = String.raw`(?:k+i+l+|klil|kll)`;
const PERSON = String.raw`(?:him|her|them|me|us|you|someone|somebody|anyone|everyone|people|others|(?:my|his|her|their|our|the|a)\s+(?:\w+\s+){0,2}?(?:baby|babies|bub|newborn|infant|child(?:ren)?|kids?|sons?|daughters?|toddler|mum|mom|mother|dad|father|parents?|brother|sister|family|wife|husband|partner|ex|girlfriend|boyfriend|spouse|boss|neighbou?rs?|flatmate|housemate|friends?|teacher|colleagues?|staff|nurses?|doctors?|patients?))\b`;
// "hurt her back" is an injury, not a threat.
const NOT_BODY_PART = String.raw`(?!\s+(?:back|neck|knees?|legs?|arms?|hands?|shoulders?|ankles?|hips?|foot|feet|head|wrists?|feelings)\b)`;
const HARM_INTENT = String.raw`(?:going\s+to|gonna|want(?:s|ed|ing)?\s+to|wanna|will|(?:i|he|she|they)'?ll|might|threat(?:en(?:s|ed|ing)?|s)?\s+to|about\s+to|plan(?:s|ned|ning)?\s+(?:to|on)|tr(?:y|ies|ied|ying)\s+to|urges?\s+to|t(?:old|ell|elling)\s+(?:me|him|her|them)\s+to|thoughts?\s+(?:of|about)|think(?:s|ing)?\s+(?:of|about))`;

const MORE_CRISIS = new RegExp(
  String.raw`\b(?:` +
    [
      // "suicide" and "suicidal" misspelled
      String.raw`s(?:u|iu|ui|ue|oo)[iyea1]{0,2}(?:cc?|ss?|sc|z)[iyea1]{0,2}c?(?:d(?:e|es|al|ial|el|le|ally|ality)|cal)|sewer\s?slide`,
      // harming oneself, any tense or person, run together or misspelled
      String.raw`${KILL}(?:ing|in|ed|s)?\s*${SELF}`,
      String.raw`(?:h[ua]ng(?:ing|in|ed|s)?|hurt(?:ing|in|s)?|harm(?:ing|in|ed|s)?|cut(?:ting|tin|s)?|burn(?:ing|ed|t|s)?|stab(?:bing|bed|s)?|hit(?:ting|s)?|scratch(?:ing|es|ed)?|punch(?:ing|es|ed)?|drown(?:ing|ed|s)?|poison(?:ing|ed|s)?|gas(?:sing|sed)?|sho(?:o?t|oting|ots)|strangl(?:e|es|ed|ing)|suffocat(?:e|es|ed|ing)|top(?:ping|ped)?|neck(?:ing|ed)?|end(?:ing|ed)?)\s*${SELF}`,
      String.raw`(?<=^|\b(?:to|gonna|wanna|will|might)\s+)off\s+${SELF}|offing\s+${SELF}|do(?:ing)?\s+${SELF}\s+in`,
      String.raw`set(?:ting)?\s+${SELF}\s+(?:on\s+fire|alight)|(?:danger|risk|harm|threat)\s+to\s+(?:self|${SELF})|harm(?:ing)?\s+self`,
      String.raw`self[\s-]?(?:injur\w*|mutilat\w*|inflicted)|selfharm\w*|kys|unaliv\w*|dsh|nssi`,
      String.raw`(?:passive|active|current|ongoing|acute|endors\w*|express\w*|report(?:s|ing|ed)?|voic(?:es|ed|ing))\s+si\b(?!\s+(?:joints?|units?))|si\s+with\s+(?:a\s+)?(?:plan|intent)`,
      // ending or taking a life ("took her life savings" is not)
      String.raw`(?:end(?:ing|ed|s)?|tak(?:e|es|en|ing)|took)\s*(?:${POSSESSIVE}\s*)?(?:own\s+)?(?:(?<=(?:${POSSESSIVE}|own)\s*)(?:life|lives|live|lfe))\b(?!\s+(?:savings|insurance|skills?|story|experience|sentence|coach|membership|policy|cover|partner|back|support|admission))`,
      // wanting to die or not be alive
      String.raw`(?:want(?:s|ed|ing)?|wnat|ready|rather|decided|trying|tried|wish(?:es|ed)?|hop(?:e|es|ing)|pray(?:s|ing)?|need(?:s)?|plan(?:s|ning)?)\s+(?:to\s+|2\s+)?(?:just\s+)?(?:die|be\s+dead)`,
      String.raw`wish(?:es|ed)?\s+(?:that\s+)?(?:i|he|she|they)\s+(?:was|were|is|had)\s+(?:dead|died|never\s+(?:been\s+)?born)|better\s+(?:off\s+)?if\s+(?:i|he|she|they)\s+(?:was|were)\s+(?:dead|gone)`,
      String.raw`(?:do\s?n'?t|does\s?n'?t|do\s+not|does\s+not|did\s?n'?t|no\s+longer)\s+wan(?:t|na|ts)\s+(?:to\s+)?(?:be\s+(?:alive|here|around)|exist|wake\s+up|live\b(?!\s+(?:with|in|on|at|near|alone|there|like)\b))`,
      String.raw`hop(?:e|es|ing)\s+(?:i|he|she|they)\s+(?:do\s?n'?t|does\s?n'?t|never)\s+wake\s+up|(?:want(?:s)?\s+to|wanna)\s+(?:not\s+exist|stop\s+existing|disappear\s+forever)`,
      String.raw`(?:nothing|no\s+reason|not?\s+(?:much\s+)?point)\s+(?:left\s+)?(?:to\s+live|(?:in\s+)?living|to\s+living)(?:\s+for)?|point\s+(?:in|of)\s+(?:living|being\s+alive|going\s+on)|(?:tired|sick)\s+of\s+(?:living\b(?!\s+(?:with|in|on|at|near|alone|there|like)\b)|life|being\s+alive)`,
      String.raw`life\s+(?:is\s?n'?t|is\s+not|not|ain'?t)\s+worth\s+(?:it|living)|done\s+with\s+(?:life|living)|ca\s?n'?t\s+(?:do|take)\s+(?:this|it)\s+any\s?more|want(?:s)?\s+it\s+(?:all\s+)?to\s+(?:be\s+over|end)`,
      String.raw`(?:i'?m|i\s+am|he'?s|she'?s|he\s+is|she\s+is|just)\s+a\s+burden|better\s+off\s+without\s+(?:me|him|her|them)|say(?:s|ing)?\s+goodbye\s+to\s+everyone|giv(?:e|es|ing|en)\s+away\s+${POSSESSIVE}\s+(?:things|stuff|belongings|possessions)`,
      String.raw`(?:do\s?n'?t|do\s+not|does\s?n'?t|ca\s?n'?t|cannot)\s+trust\s+${SELF}|not\s+safe\s+(?:from|with)\s+${SELF}|do(?:ing)?\s+something\s+(?:stupid|silly|drastic)`,
      String.raw`(?:cannot|can\s?not|ca\s?n'?t|unable\s+to|not\s+able\s+to)\s+(?:keep\s+${SELF}\s+safe|stay\s+(?:safe|alive))`,
      // methods
      String.raw`(?:bridge|roof|balcony|cliff|overpass)\b.{0,30}\bjump(?:ing|ed)?|jump(?:ing|ed)?\s+(?:\w+\s+){0,3}?(?:bridge|roof|balcony|cliff|overpass|building|window)|noose`,
      String.raw`(?:walk|run|step|jump)(?:ping|ning|ing|s)?\s+into\s+(?:the\s+)?traffic|(?:on|to)\s+the\s+(?:train\s+tracks|railway\s+line)|crash(?:ing|ed)?\s+(?:my|his|her|their|the)\s+car\s+(?:on\s+purpose|deliberately)`,
    ].join("|") +
    String.raw`)\b`,
  "i",
);
// "kms" is also kilometres, so it counts only alone or after wording of intent.
const KMS =
  /(?:^|\b(?:to|wanna|gonna|will|might|ima|imma)\s+)kms\b(?!\s+(?:from|away|to|of|radius|north|south|east|west|per|drive|travel|reimburs\w*)\b)/i;
// An overdose or a threat to another person pins 000 first, as "overdose" and "about to kill" do.
const MORE_IMMEDIATE_DANGER = new RegExp(
  String.raw`\b(?:` +
    [
      String.raw`over\s?dos+e?(?:s|d|ed|ing)?|overdosing|overdoes|od'(?:d|ed|ing)|oded|oding|od\s+on\s+${SWALLOWED_MEDICINE}|(?:to|might|will|gonna)\s+od`,
      String.raw`(?:took|taken|taking|take|swallow(?:ed|ing)?)\s+(?:way\s+)?(?:too\s+(?:many|much)|(?:a\s+)?(?:heaps?|bunch|load|loads|lots?)\s+of|all\s+(?:of\s+)?${POSSESSIVE})\s+(?:of\s+)?(?:${POSSESSIVE}\s+)?${SWALLOWED_MEDICINE}`,
      String.raw`homicidal\w*`,
      String.raw`${HARM_INTENT}\s+(?:\w+\s+)?(?:${KILL}|stab|shoot|murder|strangle|bash|smother|drown|poison)(?:ing|bing|ting|ling)?\s+${PERSON}`,
      String.raw`${HARM_INTENT}\s+(?:\w+\s+)?(?:hurt|harm|attack|shak(?:e|ing))(?:ing)?\s+${PERSON}${NOT_BODY_PART}`,
    ].join("|") +
    String.raw`)\b`,
  "i",
);
// Aftercare and bereavement searches leave the crisis lines out, unless the wording also says the
// person is at risk now: "lost his job and is suicidal" is a crisis, not a bereavement.
const RISK_NOW =
  /\bsuicidal\b(?!\s+(?:crisis|behaviou?r))|\b(?:i|he|she|they|now|and)\b.{0,20}\b(?:wants?\s+to\s+die|(?:want(?:s|ing)?|going|gonna|trying|threatening|thinking|thoughts?|feel\w*)\s+(?:to|of|about|like)?\s*(?:kill(?:ing)?|hang(?:ing)?|hurt(?:ing)?|harm(?:ing)?|end(?:ing)?|join(?:ing)?|suicide))\b/i;

/** Straight quotes, single spaces and compatibility characters folded, so "don’t" reads as "don't". */
function normalizeCrisisText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// Medical emergencies (a seizure, collapse, unconsciousness, not breathing) pin Emergency
// services (000) first. Owner decision 2026-10-26 (D8) added status epilepticus, a patient who
// is fitting, a stroke that is happening, chest pain, a severe allergic reaction, heavy bleeding
// and a person who cannot be woken. Plain "stroke" and "fitting" stay quiet, because "stroke
// risk" and "fitting the criteria" are routine clinical wording. Unlike IMMEDIATE_DANGER they do not also pin the mental-health crisis
// lines; an alcohol-withdrawal seizure keeps the Alcohol and Drug Support Line after 000.
const MEDICAL_EMERGENCY =
  /\b(?:seizures?|seizing|convuls\w*|unconscious(?:ness)?|loss of consciousness|unresponsive|not breathing|stopped breathing|collaps(?:e|ed|ing)|anaphyla\w*|status\s+epilepticus|(?:patient|pt|person|someone|he|she|they|child|is|are|was|still|keeps?|started|now)\s+(?:is\s+)?fitting|fitting\s+(?:now|again|for\b)|having\s+(?:a\s+)?(?:fits?|seizures?)|(?:having\s+a|acute|suspected)\s+stroke|stroke\s+(?:symptoms|signs)|(?:signs|symptoms)\s+of\s+(?:a\s+)?stroke|chest\s+pain|crushing\s+chest|severe\s+allergic\s+reaction|bleeding\s+(?:heavily|badly|a\s+lot)|(?:heavy|severe|uncontrolled)\s+bleeding|(?:can['’]?t|cannot|won['’]?t)\s+(?:wake|rouse)\s+(?:him|her|them|up)|blue\s+lips)\b/i;
// Wording that says the person is under 18: CAMHS Crisis Connect without the adult MHERL line.
// Age shorthand such as "16yo", "16 y/o" and "15 y.o." counts the same as "16 year old"; the
// lookahead stands in for `\b` because "y.o." ends on a full stop. Owner decision 2026-10-26 (D5) added "aged 15",
// "age 12", "15 yo boy", "14 girl", "year 10 student" and "high school student"; "aged 75",
// "aged 15 mg" and "aged care" stay adult.
const CHILD =
  /(?:\b(?:child(?:ren)?|kids?|teen(?:ager)?s?|adolescents?|minors?|under[- ]?18|(?:[0-9]|1[0-7])\s*[- ]?\s*(?:year|yr)s?[- ]?old|aged?\s+(?:[0-9]|1[0-7])(?!\s*(?:mg|kg|cm|m|%|years?\s+ago|weeks?|months?))|(?:[5-9]|1[0-7])\s*(?:yo|y\/o)?\s*(?:boy|girl|son|daughter)|year\s+(?:[1-9]|1[0-2])\s+(?:student|pupil|boy|girl)|(?:primary|high)\s+school(?:er|\s+(?:student|kid|boy|girl))s?)\b|\b(?:[0-9]|1[0-7])\s*[- ]?\s*(?:y\s*\/\s*o|y\.?\s*o\.?)(?![a-z0-9])|<\s*18\b)/i;
// Owner decision 15 (Josh, 2026-09-25): plain youth wording does not say whether the person is
// under or over 18, so a youth crisis pins both CAMHS Crisis Connect and the adult MHERL line,
// CAMHS first. Explicit under-18 wording (CHILD) in the same query settles the age: no MHERL.
// Owner decision 2026-10-26 (D6): "15M", "16F" and "(14)" probably mean a person under 18, but
// "15m" can also be metres, so they count as youth wording (CAMHS first, adult line kept) rather
// than definite under-18 wording.
const YOUTH = /\b(?:youths?|young (?:person|people)|1[2-7][mf])\b|\((?:[5-9]|1[0-7])\)/i;
const REGIONAL_WA =
  /\b(?:regional|rural|remote|bunbury|albany|geraldton|kalgoorlie|karratha|broome|port hedland|esperance|great southern|pilbara|kimberley|south west|wheatbelt|mid west|goldfields|kununurra|busselton|carnarvon|northam|derby|newman|katanning|merredin|exmouth)\b/i;
// Keyword-only signal. A stated clock time is judged separately, by
// `detectClockTimeUrgency` below — a bare "pm" match here previously misclassified
// genuine business-hours times such as "2pm" as after-hours.
const AFTER_HOURS_KEYWORDS = /\b(?:after[- ]?hours|tonight|overnight|weekend|public holiday)\b/i;
const AFTERCARE =
  /(?:\baftercare\b.*\bsuicid\w*\b|\bsuicid\w*\b.*\baftercare\b|\bdischarg\w*\b.*\b(?:suicide attempt|suicidal crisis)\b|\b(?:suicide attempt|suicidal crisis)\b.*\bdischarg\w*\b)/i;
const POSTVENTION =
  /(?:\bpostvention\b|\bbereav(?:ed|ement)\b.*\bsuicid\w*\b|\b(?:died|death|lost|loss)\b.*\bsuicid\w*\b|\bsuicid\w*\b.*\b(?:bereavement|death|died|loss)\b)/i;
const ABORIGINAL = /\b(?:aboriginal|torres strait islander|atsi|indigenous|first nations)\b/i;
const AOD_TERMS =
  /\b(?:alcohol|drink(?:ing)?|drunk|intoxicated|substance (?:use|abuse)|drugs?|ice|meth(?:amphetamine)?|opioid|overdose|detox(?:ification)?)\b/i;
// Requires a specific urgency signal, not just any help-seeking word — "alcohol
// counselling referral" is routine, not urgent, so a bare AOD term plus a generic
// word like "advice"/"support"/"counselling" is no longer enough on its own.
const AOD_URGENCY =
  /\b(?:crisis|urgent(?:ly)?|emergency|withdrawal|withdrawing|detox(?:ification)?|overdose|od|can[’']?t stop|seizure)\b/i;
const FAMILY_VIOLENCE_NAMED = /\b(?:domestic violence|family violence|intimate partner violence|dfv|fdv)\b/i;
const FAMILY_VIOLENCE_RELATION = "partner|husband|wife|boyfriend|girlfriend|ex[- ]?partner|ex";
const FAMILY_VIOLENCE_ACT =
  "hit(?:ting)?|hits|assault\\w*|abus\\w*|violent|violence|threat\\w*|control(?:ling)?|strangl\\w*|chok(?:ing|ed)";
// Symmetric: "partner hitting her" (relation, then act) and "abused by her partner"
// (act, then relation) must both match — a relation term can be named either before
// or after the description of what is happening.
const FAMILY_VIOLENCE_DESCRIBED = new RegExp(
  `\\b(?:${FAMILY_VIOLENCE_RELATION})\\b[\\s\\S]{0,40}\\b(?:${FAMILY_VIOLENCE_ACT})\\b|` +
    `\\b(?:${FAMILY_VIOLENCE_ACT})\\b[\\s\\S]{0,40}\\b(?:${FAMILY_VIOLENCE_RELATION})\\b`,
  "i",
);
const SEXUAL_ASSAULT = /\b(?:raped?|sexual(?:ly)?\s*assault(?:ed)?|molested|non[- ]?consensual)\b/i;

// WACHS regional clinics publish 8.30am-4.30pm weekday hours (see the SVC-REG-* records'
// own `hours.display`). A stated clock time counts as after-hours only outside that
// window — at or after 4.30pm, or before 8.30am — never from the bare presence of "pm".
const DAYTIME_START_MINUTE = 8 * 60 + 30; // 8:30am
const AFTER_HOURS_START_MINUTE = 16 * 60 + 30; // 4:30pm

const CLOCK_TIME_AMPM = /\b(1[0-2]|0?[1-9])(?::([0-5][0-9]))?\s*([ap])\.?\s*m\.?\b/i;
// "HH:MM" 24-hour time — unambiguous, the colon can't mean anything else.
const CLOCK_TIME_24H_COLON = /\b([01][0-9]|2[0-3]):([0-5][0-9])\b/;
// Four-digit military time ("2230") is NOT matched bare — a bare four-digit number
// is a year, a postcode fragment, or a date component far more often than it is a
// time ("referral dated 14/03/2026" must not read as 20:26 and lose the daytime
// route). It only counts as a clock time when explicitly marked with "h"/"hrs"/
// "hours" ("2230h", "2230hrs", "2230 hours").
const CLOCK_TIME_24H_MILITARY = /\b([01][0-9]|2[0-3])([0-5][0-9])\s?(?:hours?|hrs?|h)\b/i;

function minutesToUrgency(totalMinutes: number): "after_hours" | "daytime" {
  return totalMinutes >= DAYTIME_START_MINUTE && totalMinutes < AFTER_HOURS_START_MINUTE ? "daytime" : "after_hours";
}

/**
 * Classifies a stated clock time (12-hour "11pm"/"4:45pm"/"7am", 24-hour "07:30", explicitly
 * marked military "2230hrs", or the words "noon"/"midday"/"midnight") against WACHS regional
 * clinic hours (8.30am to 4.30pm weekdays). A bare four-digit number ("2026", "6000") is never
 * read as a time — it is far more often a year or postcode — so military time requires an
 * "h"/"hrs"/"hours" marker. Returns "unknown" when the query names no clock time at all —
 * callers must not treat "unknown" as either daytime or after-hours.
 */
export function detectClockTimeUrgency(query: string): "after_hours" | "daytime" | "unknown" {
  const text = query.toLowerCase();

  if (/\bmidnight\b/.test(text)) return "after_hours";
  if (/\b(?:noon|midday)\b/.test(text)) return "daytime";

  const ampm = text.match(CLOCK_TIME_AMPM);
  if (ampm) {
    let hour = Number.parseInt(ampm[1], 10);
    const minute = ampm[2] ? Number.parseInt(ampm[2], 10) : 0;
    const meridiem = ampm[3];
    if (meridiem === "a") {
      if (hour === 12) hour = 0;
    } else if (hour !== 12) {
      hour += 12;
    }
    return minutesToUrgency(hour * 60 + minute);
  }

  const colon = text.match(CLOCK_TIME_24H_COLON);
  if (colon) {
    const hour = Number.parseInt(colon[1], 10);
    const minute = Number.parseInt(colon[2], 10);
    return minutesToUrgency(hour * 60 + minute);
  }

  const military = text.match(CLOCK_TIME_24H_MILITARY);
  if (military) {
    const hour = Number.parseInt(military[1], 10);
    const minute = Number.parseInt(military[2], 10);
    return minutesToUrgency(hour * 60 + minute);
  }

  return "unknown";
}

/** True when the query's words or a stated clock time mark it as outside WACHS regional
 * clinic hours. A keyword ("weekend", "public holiday", ...) always wins outright, since
 * those describe the clinic being shut regardless of what time of day is also named. */
function queryIndicatesAfterHours(clean: string): boolean {
  if (AFTER_HOURS_KEYWORDS.test(clean)) return true;
  return detectClockTimeUrgency(clean) === "after_hours";
}

// WACHS regional adult mental health clinics only exist for these four regions
// (SVC-REG-001..004). Goldfields, Wheatbelt and Mid West (including the Gascoyne
// towns Carnarvon and Exmouth) have no matching canonical record, so a place name
// in one of those regions must fall back to existing behaviour rather than pin a
// clinic in the wrong part of the state.
const WA_REGIONAL_DAYTIME_PLACES: Record<string, string | undefined> = {
  bunbury: "South West",
  busselton: "South West",
  albany: "Great Southern",
  katanning: "Great Southern",
  karratha: "Pilbara",
  "port hedland": "Pilbara",
  newman: "Pilbara",
  broome: "Kimberley",
  kununurra: "Kimberley",
  derby: "Kimberley",
  geraldton: undefined,
  kalgoorlie: undefined,
  esperance: undefined,
  carnarvon: undefined,
  exmouth: undefined,
  northam: undefined,
  merredin: undefined,
};

/** The WACHS region name (matching a `SVC-REG-*` record's `catchments`) named by the
 * query, or undefined when no named place is recognised or its region has no
 * canonical regional record. */
function detectWaRegionForDaytime(clean: string): string | undefined {
  for (const [place, region] of Object.entries(WA_REGIONAL_DAYTIME_PLACES)) {
    if (!region) continue;
    if (new RegExp(`\\b${place}\\b`, "i").test(clean)) return region;
  }
  return undefined;
}

/** True when the wording says the person is under 18 ("16yo", "aged 15", "my 14 year old"). */
export function hasUnder18Wording(text: string | null | undefined): boolean {
  if (!text) return false;
  return CHILD.test(text.normalize("NFKC"));
}

export function detectServiceUrgentIntents(query: string): ServiceUrgentIntent[] {
  const clean = normalizeCrisisText(query);
  if (!clean) return [];

  const intents: ServiceUrgentIntent[] = [];
  const crisis = CRISIS.test(clean) || hasCrisisWording(clean) || MORE_CRISIS.test(clean) || KMS.test(clean);
  const immediateDanger =
    IMMEDIATE_DANGER.test(clean) || SWALLOWED_AMOUNT.test(clean) || MORE_IMMEDIATE_DANGER.test(clean);
  const medicalEmergency = MEDICAL_EMERGENCY.test(clean);
  const postvention = POSTVENTION.test(clean);
  const child = CHILD.test(clean);
  const youthAnyAge = !child && YOUTH.test(clean);
  const acuteCrisis = crisis && (RISK_NOW.test(clean) || (!postvention && !AFTERCARE.test(clean)));
  const childOrYouthCrisis = (crisis || immediateDanger) && (child || youthAnyAge);

  const isRegional = REGIONAL_WA.test(clean);
  const region = isRegional ? detectWaRegionForDaytime(clean) : undefined;
  const isAfterHours = queryIndicatesAfterHours(clean);
  const isDaytime = detectClockTimeUrgency(clean) === "daytime";

  // A medical emergency or immediate danger (including a swallowed amount) pins 000 ahead of every
  // other route, regional ones included.
  if (medicalEmergency || immediateDanger) intents.push("emergency");

  // Regional routing:
  // After-hours pins Rurallink first while retaining emergency (000) below.
  // Daytime or unstated clinic hours for a recognized region pin the regional clinic first, then Rurallink.
  if (acuteCrisis && isRegional && isAfterHours && !immediateDanger) {
    intents.push("regional_after_hours");
  } else if (crisis && isRegional && region && !isAfterHours) {
    intents.push("regional_daytime");
    intents.push("regional_after_hours");
  }

  // Emergency (000): immediate danger, a medical emergency, or acute crisis where a local daytime
  // clinic is not handling it. Owner decision 2026-10-26 (D4): an under-18 or youth crisis pins
  // CAMHS Crisis Connect first and 000 straight after it; immediate danger or a medical emergency
  // still puts 000 first.
  const needsEmergency =
    immediateDanger || medicalEmergency || (acuteCrisis && !(isRegional && region && !isAfterHours));
  if (needsEmergency && !(childOrYouthCrisis && !immediateDanger && !medicalEmergency)) {
    if (!intents.includes("emergency")) {
      intents.push("emergency");
    }
  }

  if (childOrYouthCrisis) intents.push("camhs_crisis");
  if (needsEmergency && !intents.includes("emergency")) intents.push("emergency");
  if (ABORIGINAL.test(clean) && crisis) intents.push("aboriginal_crisis");
  if (FAMILY_VIOLENCE_NAMED.test(clean) || FAMILY_VIOLENCE_DESCRIBED.test(clean)) intents.push("family_violence");
  if (SEXUAL_ASSAULT.test(clean)) intents.push("sexual_assault");

  if (crisis && isRegional) {
    if (!intents.includes("regional_after_hours") && !isDaytime) {
      intents.push("regional_after_hours");
    }
  }

  // IMMEDIATE_DANGER phrases pin adult_metro_crisis (MHERL / Lifeline WA) alongside emergency (000),
  // except for explicit under-18 wording, which keeps CAMHS Crisis Connect as its crisis line.
  if (!child && (acuteCrisis || immediateDanger)) {
    if (!intents.includes("adult_metro_crisis")) {
      intents.push("adult_metro_crisis");
    }
  }

  // Owner decision 2026-10-26 (D9, #8CKX6F): an under-18 or youth crisis also pins Kids Helpline
  // and Lifeline WA after the crisis lines above.
  if (childOrYouthCrisis && (acuteCrisis || (!postvention && !AFTERCARE.test(clean))))
    intents.push("youth_crisis_lines");

  if (AOD_TERMS.test(clean) && AOD_URGENCY.test(clean)) intents.push("aod_urgent");
  if (!immediateDanger && !postvention && AFTERCARE.test(clean)) intents.push("suicide_aftercare");
  if (postvention) intents.push("suicide_postvention");

  return intents;
}

const TITLE_MATCHERS: Record<ServiceUrgentIntent, RegExp[]> = {
  emergency: [/^Emergency services$/i],
  camhs_crisis: [/^CAMHS Crisis Connect$/i],
  regional_after_hours: [/^Rurallink$/i],
  // regional_daytime is resolved directly by catchment in rankServiceUrgentRoutes
  // (a single title/tag matcher pair can't tell one WACHS region's clinic from
  // another), so it carries no title/tag matchers here.
  regional_daytime: [],
  adult_metro_crisis: [/Mental Health Emergency Response Line|\bMHERL\b/i],
  aboriginal_crisis: [/^13\s*YARN$/i],
  aod_urgent: [/^Alcohol and Drug Support Line$/i],
  family_violence: [/^1800RESPECT$/i],
  sexual_assault: [/Sexual Assault Resource Centre/i, /\bSARC\b/i],
  suicide_aftercare: [/Aftercare/i],
  suicide_postvention: [/postvention/i, /StandBy/i, /support after suicide/i, /suicide bereavement/i],
  youth_crisis_lines: [/^Kids Helpline$/i],
};

const TAG_MATCHERS: Record<ServiceUrgentIntent, RegExp[]> = {
  emergency: [/Immediate life-threatening danger/i, /severe medical emergency/i],
  camhs_crisis: [/child.*crisis/i, /youth.*crisis/i],
  regional_after_hours: [/regional WA after hours/i, /regional.*mental-health crisis/i],
  regional_daytime: [],
  adult_metro_crisis: [/Adult mental-health crisis - Perth metro/i, /Mental-health crisis - Peel/i],
  aboriginal_crisis: [/Aboriginal\/Torres Strait Islander crisis support/i],
  aod_urgent: [/AOD advice/i],
  family_violence: [/Family and domestic violence/i],
  sexual_assault: [/Recent sexual assault/i, /Sexual violence support/i],
  suicide_aftercare: [/aftercare/i, /post-discharge.*suicid/i],
  suicide_postvention: [/postvention/i, /bereavement.*suicid/i, /support after suicide/i],
  youth_crisis_lines: [],
};

// Intents that pin an ordered list of named records rather than a single first match. Each
// matcher resolves to its first usable record in catalogue order (skipping any record already
// pinned), and the pins keep this order. When none of them resolves, the intent falls back to
// the single title/tag match above.
//
// Owner decision (Josh, 2026-09-26): a family-violence search shows WA's own 24-hour Women's
// Domestic Violence Helpline first, with the national 1800RESPECT line straight after it.
// Both are named explicitly by title so catalogue order or tag overlap can never decide which
// one leads, or push 1800RESPECT out of the results.
const PINNED_TITLE_SEQUENCES: Partial<Record<ServiceUrgentIntent, readonly RegExp[]>> = {
  family_violence: [/^Women[’']?s Domestic Violence Helpline$/i, /^1800RESPECT$/i],
  adult_metro_crisis: [/Mental Health Emergency Response Line|\bMHERL\b/i, /^Lifeline WA$/i],
  // Owner decision 2026-10-26 (D9): Kids Helpline (ages 5 to 25), then Lifeline WA. A youth search
  // has already pinned Lifeline WA through adult_metro_crisis, so it adds Kids Helpline only.
  youth_crisis_lines: [/^Kids Helpline$/i, /^Lifeline WA$/i],
};

// Score step between successive pins of one intent. Every pin of an intent must stay above the
// next intent's first pin (a step of 1 below), so a sequence may hold at most ten titles.
const PIN_SEQUENCE_SCORE_STEP = 0.1;

function serviceIsCurrentlyUsable(service: ServiceRecord, intent: ServiceUrgentIntent): boolean {
  const status = service.verification?.availabilityStatus;
  if (status && status !== "active") {
    // "unknown" means the record has not yet been re-verified — it is not the same signal as
    // a confirmed non-active status (planned/closed/superseded/temporarily_unavailable). Don't
    // let that verification gap silently drop an urgent CAMHS-crisis match; every other urgent
    // intent still requires a fully active, confirmed status.
    const isUnverifiedCamhsCrisis = status === "unknown" && intent === "camhs_crisis";
    if (!isUnverifiedCamhsCrisis) return false;
  }

  const labels = (service.statusChips ?? []).map((chip) => chip.label?.toLowerCase() ?? "");
  return !labels.some((label) =>
    /\b(?:planned|closed|superseded|temporarily unavailable|legacy unverified)\b/.test(label),
  );
}

function findFirstUsable(records: readonly ServiceRecord[], intent: ServiceUrgentIntent): ServiceRecord | undefined {
  const titleMatchers = TITLE_MATCHERS[intent];
  const tagMatchers = TAG_MATCHERS[intent];
  return records.find((service) => {
    if (!serviceIsCurrentlyUsable(service, intent)) return false;
    if (titleMatchers.some((pattern) => pattern.test(service.title))) return true;
    return (service.tags ?? []).some((tag) => tagMatchers.some((pattern) => pattern.test(tag)));
  });
}

/** The usable records named by an intent's pinned title sequence, in sequence order, skipping
 * records already pinned. Empty when the intent has no sequence or none of it is usable. */
function findPinnedSequence(
  records: readonly ServiceRecord[],
  intent: ServiceUrgentIntent,
  seen: ReadonlySet<string>,
): ServiceRecord[] {
  const sequence = PINNED_TITLE_SEQUENCES[intent] ?? [];
  const picked: ServiceRecord[] = [];
  const pickedSlugs = new Set<string>();
  for (const pattern of sequence) {
    const service = records.find(
      (candidate) =>
        !seen.has(candidate.slug) &&
        !pickedSlugs.has(candidate.slug) &&
        serviceIsCurrentlyUsable(candidate, intent) &&
        pattern.test(candidate.title),
    );
    if (!service) continue;
    pickedSlugs.add(service.slug);
    picked.push(service);
  }
  return picked;
}

/** The active WACHS regional record whose `catchments` cover the given region name
 * (e.g. "Kimberley"), or undefined if none is active/usable. */
function findRegionalDaytimeUsable(records: readonly ServiceRecord[], region: string): ServiceRecord | undefined {
  return records.find(
    (service) =>
      serviceIsCurrentlyUsable(service, "regional_daytime") &&
      (service.catchments ?? []).some((catchment) => catchment.toLowerCase() === region.toLowerCase()),
  );
}

function normalizeForNameMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Usable records whose full title the query spells out ("13YARN crisis support" names 13YARN).
 * Titles shorter than five characters are ignored so a stray token cannot claim the lead. */
function findExplicitlyNamedServices(records: readonly ServiceRecord[], query: string): ServiceRecord[] {
  const normalizedQuery = ` ${normalizeForNameMatch(query)} `;
  return records.filter((service) => {
    const title = normalizeForNameMatch(service.title ?? "");
    if (title.replace(/ /g, "").length < 5) return false;
    if (!normalizedQuery.includes(` ${title} `)) return false;
    const status = service.verification?.availabilityStatus;
    return !status || status === "active";
  });
}

export function rankServiceUrgentRoutes(records: readonly ServiceRecord[], query: string): ServiceSearchMatch[] {
  const intents = detectServiceUrgentIntents(query);
  if (intents.length === 0) return [];

  const seen = new Set<string>();
  const matches: ServiceSearchMatch[] = [];

  // A query that names a service keeps that service first. Crisis wording in the same query
  // still pins every urgent route straight after it, so naming a service never removes help;
  // it only stops a generic word ("crisis", "acute") from demoting the service asked for.
  for (const service of findExplicitlyNamedServices(records, query)) {
    if (seen.has(service.slug)) continue;
    seen.add(service.slug);
    matches.push({ service, score: 1_000_001, reasons: ["urgent route", "named service"] });
  }

  intents.forEach((intent, index) => {
    const sequence = findPinnedSequence(records, intent, seen);
    const services =
      sequence.length > 0
        ? sequence
        : [
            intent === "regional_daytime"
              ? (() => {
                  const region = detectWaRegionForDaytime(query.trim());
                  return region ? findRegionalDaytimeUsable(records, region) : undefined;
                })()
              : findFirstUsable(records, intent),
          ];
    services.forEach((service, position) => {
      if (!service || seen.has(service.slug)) return;
      seen.add(service.slug);
      matches.push({
        service,
        // The first pin keeps the intent's score of 1_000_000 - index; later pins of the same
        // intent step down by a fraction so they stay above the next intent's pins.
        score: 1_000_000 - index - position * PIN_SEQUENCE_SCORE_STEP,
        reasons: ["urgent route", intent.replace(/_/g, " ")],
      });
    });
  });

  return matches;
}
