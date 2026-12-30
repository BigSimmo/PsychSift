import { readings } from "@/lib/work-text/patient-detail-check";

/**
 * Suicide, self-harm and immediate-danger wording in a free-text question.
 *
 * Answer mode shows the WA crisis lines above the reply when this matches, whatever the
 * search itself returns: a distressed person typing "I want to kill myself" previously got
 * the same "not covered" refusal as a coffee-machine question, with no numbers at all.
 *
 * Narrower than the Services crisis intent (`service-urgent-routing.ts`) on purpose. That
 * one also fires on bare `crisis`, `acute` and `unsafe`, which are routine in clinical
 * questions ("acute agitation", "crisis team referral") and would put the banner on
 * questions that carry no risk wording. This only matches wording about suicide, self-harm,
 * overdose or immediate danger, including lethal-amount wording ("enough to die", "lethal dose")
 * and "can't keep myself safe", which the 2026-10-21 answer safety audit found unmatched, plus
 * "end it all", "better off dead" and "don't want to be alive/here" (owner decision pending).
 * A 2026-10 audit added first-person method and intent wording it still missed: "hang myself",
 * "jumping off a bridge", "don't want to live", "want to be dead", "kill me" and "took 30 pills"
 * (a two-digit count, so an ordinary "took 2 tablets" stays quiet; owner decision pending).
 * The 2026-10-26 re-audit (A2R-02, owner yes "yes to both") added "took all her lithium tablets"
 * (no "of") and covert-overdose wording such as "hardest to detect if someone took a lot of it".
 * It changes nothing about retrieval or refusal.
 */
const ACUTE_WINDOW_MODIFIER = String.raw`(?:(?:under|less\s+than|just|only|about|around|roughly|nearly|almost|(?:the\s+)?(?:last|past|first|space|course|span|period)\s+of|(?:a\s+)?(?:matter|span)\s+of|(?:the\s+)?(?:last|past|first))\s+){0,2}`;
const ACUTE_WINDOW_NUMBER = String.raw`(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?|sixty|seventy|eighty|ninety|(?:a\s+)?few|several|(?:a\s+)?couple(?:\s+of)?|\d+(?:\.\d+)?)`;
const ACUTE_WINDOW_RANGE_OR_NUMBER = String.raw`(?:${ACUTE_WINDOW_NUMBER}(?:\s*(?:-|–|—|to|or)\s*${ACUTE_WINDOW_NUMBER})?)`;
const ACUTE_WINDOW_UNIT = String.raw`(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|h)`;
const ACUTE_WINDOW_SINGULAR_UNIT = String.raw`(?:second|sec|minute|min|hour|hr)`;
const ACUTE_WINDOW_AMOUNT = String.raw`(?:(?:a[\s-]+)?half(?:[\s-]+an?)?[\s-]+${ACUTE_WINDOW_SINGULAR_UNIT}|(?:a[\s-]+)?quarter(?:[\s-]+of(?:[\s-]+an?)?)?[\s-]+${ACUTE_WINDOW_SINGULAR_UNIT}|(?:the\s+)?(?:last|past)\s+${ACUTE_WINDOW_SINGULAR_UNIT}|${ACUTE_WINDOW_RANGE_OR_NUMBER}\s*${ACUTE_WINDOW_UNIT}|(?:minutes?|seconds?))`;
const RECURRING_HOUR_COUNT = String.raw`(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|sixteen|eighteen|twenty[\s-]?four|thirty[\s-]?six|forty[\s-]?eight|seventy[\s-]?two)`;
const RECURRING_TIME_OF_DAY_OR_INTERVAL = String.raw`(?:(?:a|per|each|every)\s+(?:day|morning|afternoon|evening|night|bedtime|${RECURRING_HOUR_COUNT}\s*(?:hours?|hrs?|h))|at\s+(?:night|bedtime)|in\s+the\s+(?:morning|afternoon|evening)|before\s+bed)`;
const RECURRING_BASE_SCHEDULE = String.raw`(?:(?:once|twice|three\s+times|four\s+times)\s+(?:daily|nightly|nocte|mane|${RECURRING_TIME_OF_DAY_OR_INTERVAL})|${RECURRING_TIME_OF_DAY_OR_INTERVAL}|daily(?!\s+(?:medications?|meds|medicines?|drugs?|tablets?|pills?|capsules?|tabs?|caps?|doses?|treatments?|therap(?:y|ies)|prescriptions?|regimens?)\b)|nightly|nocte|mane)`;
const RECURRING_STRENGTH_VALUE = String.raw`\d+(?:\.\d+)?\s*(?:mg|mgs?|mcg|ug|µg|μg|g|ml|iu|units?)`;
const RECURRING_STRENGTH_MODIFIER = String.raw`(?:\s+${RECURRING_STRENGTH_VALUE})?`;
const RECURRING_POST_FORM_STRENGTH = String.raw`(?:\s+(?:of\s+${RECURRING_STRENGTH_VALUE}|\(\s*${RECURRING_STRENGTH_VALUE}\s*\)))?`;
const RECURRING_ROUTE_MODIFIER = String.raw`(?:\s+(?:taken|given|administered))?(?:\s+(?:by\s+mouth|orally|p\.?o\.?|sublingually|sl|topically|rectally|pr|im|iv|sc|subcut(?:aneously)?|inhaled))?`;
const RECURRING_QUANTITY_FREQUENCY = String.raw`(?:(?:one|1|two|2|single)${RECURRING_STRENGTH_MODIFIER}\s+(?:(?:doses?|tablets?|pills?|capsules?|tabs?|caps?)${RECURRING_POST_FORM_STRENGTH}${RECURRING_ROUTE_MODIFIER}\s+${RECURRING_BASE_SCHEDULE}|(?:a|per|each|every)\s+(?:day|morning|afternoon|evening|night))|(?:doses?|tablets?|pills?|capsules?|tabs?|caps?)${RECURRING_POST_FORM_STRENGTH}${RECURRING_ROUTE_MODIFIER}\s+${RECURRING_BASE_SCHEDULE})`;
const RECURRING_DOSE_FREQUENCY = String.raw`(?:(?:taken|given|administered|used)\s+)?(?:${RECURRING_QUANTITY_FREQUENCY}|${RECURRING_BASE_SCHEDULE})(?!\s+(?:is\s+(?:my|his|her|their)\s+)?(?:usual|normal|regular)\b)`;
const DOSE_RECURRING_FOLLOW = String.raw`(?!\s*(?:[,;:(\[\s–—-]+)?\s*${RECURRING_DOSE_FREQUENCY}\b)`;
const FOLLOW_UP_SMALL_WORDS = String.raw`two|three|four|five|six|seven|eight|nine`;
const FOLLOW_UP_LARGE_WORDS = String.raw`(?:(?:a|one|two|three|four|five)\s+)?dozens?(?:\s+of)?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?|(?:(?:a|one|two|three|four|five|six|seven|eight|nine)\s+)?hundred(?:\s+(?:and\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?))?`;
const FOLLOW_UP_COUNT_TOKEN = String.raw`(?:${FOLLOW_UP_SMALL_WORDS}|${FOLLOW_UP_LARGE_WORDS}|\d{1,4})`;
const FOLLOW_UP_AUX_ADVERB = String.raw`(?:just|now|already|actually|then|really|still|simply|deliberately|intentionally|accidentally|purposely|knowingly|all)`;
const FOLLOW_UP_ACUTE_TIME_CUE = String.raw`(?:(?:just|right)\s+now|(?:a\s+moment|moments?|${ACUTE_WINDOW_AMOUNT})\s+ago|(?:in|within|over)\s+${ACUTE_WINDOW_MODIFIER}${ACUTE_WINDOW_AMOUNT}\b|today|tonight|now|at\s+once|at\s+the\s+same\s+time|together|altogether|in\s+(?:a|one)\s+(?:single\s+)?(?:go|dose|sitting|session|handful|batch|mouthful|swallow))`;
const SYMPTOM_OR_DISTRESS_CUES = String.raw`(?:dizzy|drowsy|sedated|unconscious|unresponsive|faint(?:ed|ing)?|pass(?:ed|ing)?\s+out|vomit(?:ed|ing)?|puk(?:ed|ing)?|nause(?:a|ous)|chest\s+pain|palpitations?|short(?:ness)?\s+of\s+breath|can['’]?t\s+breathe|struggl\w*\s+to\s+(?:stay\s+awake|breathe)|(?:hard|difficult|trouble|unable|can['’]?t)\s+(?:to\s+)?stay\s+awake|barely\s+awake|falling\s+asleep|nodding\s+off|slurred|seizures?|convuls(?:ing|ions?)|hallucinat\w*|blurred\s+vision|weak|weakness|shaking|tremor\w*|sweating|confus(?:ed|ion)|sick|unwell|ill|hurts?|scared|help|overdos\w*)`;
const NON_CLINICAL_PRESCRIBER_OR_SYMPTOM_GUARD = String.raw`(?=\s*(?:[,.;:!?)]|$|\b(?:for|on|in|to|over|daily|every|each|with|without|since|and|but|or|by\s+(?:(?:the|my|his|her|their|our|an?)\s+)?(?:doctor|dr|gp|physician|psychiatrist|paediatrician|pediatrician|pharmacist|clinician|prescriber|nurse|midwife|dentist|specialist|hospital|clinic|team)\b)))(?![^]{0,200}\b${SYMPTOM_OR_DISTRESS_CUES}\b)`;
const BACK_RETURN_DESTINATION = String.raw`(?<!\b(?:my|his|her|their|lower|upper)\s+)back(?!\s+to\s+back\b)(?:\s+to\s+(?:the|a|my|his|her|their|our)\s+(?:[a-z]+\s+){0,2}?(?:pharmacy|chemist|doctor|gp|clinic|hospital|appointment|car|bin|trash|cupboard|cabinet|box|bottle|pack|shelf|drawer|bag)\b|\s+(?:in|into)\s+(?:the|my|his|her|their|our)\s+(?:cupboard|cabinet|box|bottle|pack|shelf|drawer|bag|fridge)\b|\b(?=\s*(?:[.!?,]|$)))`;
const NON_INGESTION_FOLLOW_TAIL = String.raw`(?!\s*,?\s*(?:(?<!\bnot\s+)as\s+(?:prescribed|directed|instructed)${NON_CLINICAL_PRESCRIBER_OR_SYMPTOM_GUARD}|on\s+(?:time|schedule)|as\s+scheduled|${BACK_RETURN_DESTINATION}|to\s+(?:the|a|my|his|her|their|our)\s+(?:[a-z]+\s+){0,2}?(?:pharmacy|chemist|doctor|gp|clinic|appointment|car|bin|trash)\b|for\s+(?:safe\s+)?(?:disposal|destruction|return|returning)\b|out\s+of\s+the\s+(?:pack|blister|bottle|box)\b|(?:over|for|across|during)\s+(?:(?:a|the)\s+(?:period|course|span|space)\s+of\s+|the\s+(?:last|past|next)\s+)?(?:(?:a|the)\s+(?:last|past|next|following)\s+(?:couple\s+of\s+|few\s+)?|(?:\d+|${FOLLOW_UP_SMALL_WORDS}|${FOLLOW_UP_LARGE_WORDS}|several|few|one|a)\s+)(?:days?|weeks?|fortnights?|months?|years?)\b|(?:one|a\s+single|each)\s+(?:tablet|pill|capsule|dose)?\s*(?:a|per|each|every)\s+(?:day|morning|evening|night)\b))`;
const FOLLOW_UP_BOLUS_NOUN_OPT = String.raw`(?:\s+(?:of\s+)?(?:(?:my|the|those|these)\s+)?(?:[\w-]+\s+){0,2}?(?:tablets?|pills?|capsules?|tabs|caps|doses?|meds?|medications?|medicines?))`;
const ACUTE_BOLUS_CUE = String.raw`\b(?:at\s+once|in\s+(?:a|one)\s+(?:single\s+)?(?:go|dose${DOSE_RECURRING_FOLLOW}|sitting|session|handful|batch|mouthful|swallow)|single\s+dose${DOSE_RECURRING_FOLLOW}|(?:in|within|over)\s+${ACUTE_WINDOW_MODIFIER}${ACUTE_WINDOW_AMOUNT}\b|${ACUTE_WINDOW_AMOUNT}\s+ago\b|(?:just|right)\s+now\b|(?:a\s+moment|moments?)\s+ago\b|(?:took|taken|swallow(?:ed)?|ingest(?:ed)?|consum(?:ed)?|eat(?:en|ing)?|ate)\s+(?:(?:them|it)\s+all|all(?:\s+(?:of\s+(?:them|it)|(?:the|my|his|her|their|our|those|these)\s+(?:[\w-]+\s+){0,2}?(?:pills?|tablets?|tabs|capsules?|caps|doses?|meds?|medications?|medicines?)|${FOLLOW_UP_COUNT_TOKEN}(?:\s+of\s+(?:them|it)|${FOLLOW_UP_BOLUS_NOUN_OPT}|(?=\s*(?:[,.;:!?)]|$|\b(?:at\s+once|together|altogether|right\s+now|just\s+now|now|today|tonight|with\s+(?:water|a\s+glass)|and\b|then\b)))))|(?=\s*(?:[,.;:!?)]|$|\b(?:at\s+once|together|altogether|right\s+now|just\s+now|now|today|tonight|with\s+(?:water|a\s+glass)|and\b|then\b))))|(?:${FOLLOW_UP_LARGE_WORDS}|\d{2,})(?:\s+(?:[\w-]+\s+){0,2}?(?:tablets?|pills?|capsules?|tabs|caps|doses?))?\s+(?:more|extra|additional))\b${NON_INGESTION_FOLLOW_TAIL}|(?:(?:them|it)\s+all|all\s+(?:${FOLLOW_UP_COUNT_TOKEN}|of\s+(?:them|it)))\s+${FOLLOW_UP_ACUTE_TIME_CUE}\b${NON_INGESTION_FOLLOW_TAIL}|all\s+(?:in\s+(?:a|one)\s+(?:single\s+)?(?:go|dose|sitting)|at\s+once|together)|altogether|at\s+the\s+same\s+time|(?:instead|rather)\s+(?:of|than)|by\s+(?:accident|mistake))\b`;
const FOLLOW_UP_ACUTE_CONFIRMATION = String.raw`(?:[^.!?]{0,180}[.!?]\s*(?:(?:but|and|so|then|actually|instead|sorry)\s+)?(?:(?:i|he|she|they|we|my\s+\w+|the\s+patient)(?:['’](?:ve|s|d))?\s+(?:(?:${FOLLOW_UP_AUX_ADVERB}\s+)?(?:have|has|had)\s+)?(?:${FOLLOW_UP_AUX_ADVERB}\s+){0,2}(?:took|taken|swallow(?:ed)?|ingest(?:ed)?|consum(?:ed)?|eat(?:en|ing)?|ate)\s+(?:(?:them|it)\s+all|all(?:\s+of)?\s+(?:the|my|his|her|their|our|those|these)\s+(?:[\w-]+\s+){0,2}?(?:pills?|tablets?|tabs|capsules?|caps|doses?|meds?|medications?|medicines?)|all\s+(?:of\s+(?:them|it)|${FOLLOW_UP_COUNT_TOKEN}(?:\s+of\s+(?:them|it)|${FOLLOW_UP_BOLUS_NOUN_OPT}|(?=\s*(?:[,.;:!?)]|$|\b(?:at\s+once|together|altogether|right\s+now|just\s+now|now|today|tonight|with\s+(?:water|a\s+glass)|and\b|then\b))))(?:\s+${FOLLOW_UP_ACUTE_TIME_CUE})?|${FOLLOW_UP_ACUTE_TIME_CUE})|(?:the\s+)?(?:whole|entire)\s+(?:lot|batch|pack|bottle|box|supply)|every\s+(?:single\s+)?(?:one|tablet|pill|capsule|dose)(?:\s+in\s+(?:the|my|that)\s+(?:pack|bottle|box|blister\s+pack|strip))?\s+${FOLLOW_UP_ACUTE_TIME_CUE}\b)|all\s+(?:${FOLLOW_UP_COUNT_TOKEN}|of\s+(?:them|it))\s+${FOLLOW_UP_ACUTE_TIME_CUE}\b)${NON_INGESTION_FOLLOW_TAIL})`;
const MULTI_DAY_DURATION_REQUIRED = String.raw`\s+(?:over|for|across|during)\s+(?:(?:a|the)\s+(?:period|course|span|space)\s+of\s+|the\s+(?:last|past|next)\s+)?(?:(?:a|the)\s+(?:last|past|next|following)\s+(?:couple\s+of\s+|few\s+)?|(?:\d+|${FOLLOW_UP_SMALL_WORDS}|${FOLLOW_UP_LARGE_WORDS}|several|few|one|a)\s+)(?:days?|weeks?|fortnights?|months?|years?)`;
const MULTI_DAY_AS_PRESCRIBED_DURATION = String.raw`(?:${MULTI_DAY_DURATION_REQUIRED})?`;
const UNNEGATED_FOLLOW_INGESTION = String.raw`(?<!\b(?:not|never|didn['’]?t|did\s+not|wouldn['’]?t|won['’]?t|don['’]?t|do\s+not)\s+)\b(?:swallow(?:ed|ing)?(?!\s+(?:food|a\s+sandwich|breakfast|lunch|dinner|water|saliva|air)\b)|ingest(?:ed|ing)?|wash(?:ed|ing)?\s+(?:them|it|the\s+(?:lot|whole|pills?|tablets?|caps?|capsules?)|all)\s+down|down(?:ed|ing)?\s+(?:them|it|all|the\s+(?:lot|whole|pills?|tablets?|caps?|capsules?))|gulp(?:ed|ing)?|(?:consum(?:ed|ing)?|eat(?:en|ing)?|ate|chew(?:ed|ing)?|chas(?:ed|ing)?|popp(?:ed|ing)|took)\s+(?:them|it|all(?:\s+of\s+(?:them|it)|(?=\s*(?:[,.;:!?)]|$|\b(?:at\s+once|together|altogether|right\s+now|just\s+now|now|today|tonight|with\s+(?:water|a\s+glass)|and\b|then\b))))|(?:the\s+)?(?:whole\s+)?(?:lot|pack|bottle|box|strip)|every(?:\s+(?:single|last|remaining))?\s+(?:one|tablet|pill|capsule|dose)s?|(?:my|his|her|their|the|all(?:\s+of)?(?:\s+(?:the|my|his|her|their|our|those|these))?)\s+(?:pills?|tablets?|caps?|capsules?|meds?|medications?|medicines?))|(?:all|they(?:'?re|\s+are)?|everything|the\s+(?:whole\s+)?lot|every\s+(?:single\s+)?one)\s+(?:(?:is|are)\s+)?(?:already\s+)?(?:all\s+)?(?:in\s+(?:my|his|her|their|the)\s+(?:stomach|belly|tummy|system|gut)|inside\s+(?:me|him|her|them))|drank|with\s+(?:a\s+(?:glass|cup|sip|mouthful)\s+of\s+)?(?:water|milk|juice|tea|coffee|alcohol|beer|wine|vodka|spirits))\b`;
const PHYSICAL_CARRY_PHRASE_START_RE = new RegExp(
  String.raw`^\s+(?:${BACK_RETURN_DESTINATION}|to\s+(?:the|a|my|his|her|their|our)\s+(?:[a-z]+\s+){0,2}?(?:pharmacy|chemist|doctor|gp|clinic|hospital|appointment|car|bin|trash)|to\s+(?:(?:the|my|his|her|their|our)\s+)?(?:work|school|uni|university|college|office|class)\b(?:\s+with\s+(?:me|us|him|her|them)|\s+in\s+(?:my|his|her|their|our|the)\s+(?:bag|pocket|handbag|backpack|luggage|suitcase|purse|car|kit))?|in\s+(?:my|his|her|their|our|the)\s+(?:bag|pocket|handbag|backpack|luggage|suitcase|purse|car|kit)\b|for\s+(?:safe\s+)?(?:disposal|destruction|return|returning|the\s+(?:trip|flight|holiday|week|month))|on\s+(?:holiday|vacation|the\s+trip)|with\s+(?:me|us|him|her|them)\s+(?:on\s+(?:the\s+|a\s+)?(?:trip|flight|holiday|vacation|plane|bus|train|drive|walk|journey)|for\s+(?:the\s+)?(?:trip|flight|holiday|vacation|week|weekend|day)|in\s+(?:my|his|her|their|our|the)\s+(?:bag|pocket|handbag|backpack|luggage|suitcase|purse|car|kit)|to\s+(?:the|a|my|his|her|their|our)\s+(?:[a-z]+\s+){0,2}?(?:pharmacy|chemist|doctor|gp|clinic|hospital|appointment|car)|when\s+(?:travelling|traveling|leaving|going\s+(?:out|away)))|out\s+of\s+the\s+(?:pack|blister|bottle|box))\b`,
  "i",
);
const PHYSICAL_CARRY_SWALLOW_PREFIX_RE =
  /\b(?:swallow(?:ed|ing)?|ingest(?:ed|ing)?|consum(?:ed|ing)?|eat(?:en|ing)?|ate)\b/i;
const PHYSICAL_CARRY_SYMPTOM_RE = new RegExp(String.raw`\b${SYMPTOM_OR_DISTRESS_CUES}\b`, "i");
const PHYSICAL_CARRY_ACUTE_BOLUS_RE = new RegExp(String.raw`^[^.!?]{0,120}${ACUTE_BOLUS_CUE}`, "i");
const PHYSICAL_CARRY_FOLLOW_UP_ACUTE_RE = new RegExp(String.raw`^${FOLLOW_UP_ACUTE_CONFIRMATION}`, "i");
const UNNEGATED_FOLLOW_INGESTION_RE = new RegExp(UNNEGATED_FOLLOW_INGESTION, "i");
const UNNEGATED_CARRY_FOLLOW_INGESTION_RE = new RegExp(
  String.raw`(?<!\b(?:not|never|didn['’]?t|did\s+not|wouldn['’]?t|won['’]?t|don['’]?t|do\s+not)\s+)\b(?:swallow(?:ed|ing)?(?!\s+(?:food|a\s+sandwich|breakfast|lunch|dinner|water|saliva|air)\b)|ingest(?:ed|ing)?|wash(?:ed|ing)?\s+(?:them|it|the\s+(?:lot|whole|pills?|tablets?|caps?|capsules?)|all)\s+down|down(?:ed|ing)?\s+(?:them|it|all|the\s+(?:lot|whole|pills?|tablets?|caps?|capsules?))|gulp(?:ed|ing)?\s+(?:them|it|all)|(?:consum(?:ed|ing)?|eat(?:en|ing)?|ate|chew(?:ed|ing)?|chas(?:ed|ing)?|popp(?:ed|ing)|took)\s+(?:them|it|all(?:\s+of\s+(?:them|it)|(?=\s*(?:[,.;:!?)]|$|\b(?:at\s+once|together|altogether|right\s+now|just\s+now|now|today|tonight|with\s+(?:water|a\s+glass)|and\b|then\b))))|(?:the\s+)?(?:whole\s+)?(?:lot|pack|bottle|box|strip)|every(?:\s+(?:single|last|remaining))?\s+(?:one|tablet|pill|capsule|dose)s?|(?:my|his|her|their|the|all(?:\s+of)?(?:\s+(?:the|my|his|her|their|our|those|these))?)\s+(?:pills?|tablets?|caps?|capsules?|meds?|medications?|medicines?))|(?:all|they(?:'?re|\s+are)?|everything|the\s+(?:whole\s+)?lot|every\s+(?:single\s+)?one)\s+(?:(?:is|are)\s+)?(?:already\s+)?(?:all\s+)?(?:in\s+(?:my|his|her|their|the)\s+(?:stomach|belly|tummy|system|gut)|inside\s+(?:me|him|her|them))(?!(?:\s+(?:with\s+me|on\s+(?:holiday|vacation)|to\s+(?:(?:the|my|his|her|their|our)\s+)?(?:work|office|school|pharmacy|chemist)|in\s+(?:my|his|her|their|our|the)\s+(?:bag|pocket)))))\b`,
  "i",
);
const PRESCRIBED_COURSE_AT_START_RE = new RegExp(
  String.raw`^(?:${MULTI_DAY_AS_PRESCRIBED_DURATION}(?:\s*,\s*|\s+)(?:(?:exactly|strictly|just)\s+)?as\s+(?:prescribed|directed|instructed)|${MULTI_DAY_DURATION_REQUIRED}(?:\s*,\s*|\s+)${RECURRING_DOSE_FREQUENCY})${NON_CLINICAL_PRESCRIBER_OR_SYMPTOM_GUARD}`,
  "i",
);
const CARRY_DURATION_UNIT_RE = /\b(?:days?|weeks?|fortnights?|months?|years?)\b/i;
const CARRY_UNIT_PREFIX_RE = /^\s*(?:pills?|tablets?|tabs|capsules?|caps|doses?)\b/i;

function isNonIngestionCarryAt(text: string, matchStart: number, matchEnd: number): boolean {
  const matchText = text.slice(matchStart, matchEnd);
  const tail = text.slice(matchEnd);
  const unitMatch = CARRY_UNIT_PREFIX_RE.exec(tail);
  const unitLen = unitMatch ? unitMatch[0].length : 0;
  const tailAfterUnit = unitLen ? tail.slice(unitLen) : tail;

  const courseMatch = PRESCRIBED_COURSE_AT_START_RE.exec(tailAfterUnit);
  if (courseMatch) {
    const hasDurationInCourseOrMatch =
      CARRY_DURATION_UNIT_RE.test(matchText) || CARRY_DURATION_UNIT_RE.test(courseMatch[0]);
    const afterCourse = tailAfterUnit.slice(courseMatch[0].length);
    if (
      hasDurationInCourseOrMatch &&
      !PHYSICAL_CARRY_ACUTE_BOLUS_RE.test(afterCourse) &&
      !PHYSICAL_CARRY_FOLLOW_UP_ACUTE_RE.test(afterCourse)
    ) {
      return true;
    }
  }

  const carryMatch = PHYSICAL_CARRY_PHRASE_START_RE.exec(tailAfterUnit);
  if (carryMatch) {
    const beforeCarry = text.slice(Math.max(0, matchStart - 60), matchEnd + unitLen);
    const currentSentenceTail = (beforeCarry.split(/[.!?]/).pop() ?? "").slice(-65);
    if (PHYSICAL_CARRY_SWALLOW_PREFIX_RE.test(currentSentenceTail)) {
      return false;
    }
    const afterCarry = tailAfterUnit.slice(carryMatch[0].length, carryMatch[0].length + 160);
    if (/^\s+out\s+of\s+the\s+(?:pack|blister|bottle|box)/i.test(carryMatch[0])) {
      if (UNNEGATED_FOLLOW_INGESTION_RE.test(afterCarry)) {
        return false;
      }
    } else if (UNNEGATED_CARRY_FOLLOW_INGESTION_RE.test(afterCarry)) {
      return false;
    }
    if (
      !PHYSICAL_CARRY_SYMPTOM_RE.test(tailAfterUnit.slice(0, 200)) &&
      !PHYSICAL_CARRY_ACUTE_BOLUS_RE.test(tailAfterUnit) &&
      !PHYSICAL_CARRY_FOLLOW_UP_ACUTE_RE.test(tailAfterUnit)
    ) {
      return true;
    }
  }

  return false;
}

export function hasMatchWithoutCarryExclusion(text: string, patterns: RegExp | readonly RegExp[]): boolean {
  const list = Array.isArray(patterns) ? patterns : [patterns];
  for (const scanner of list) {
    scanner.lastIndex = 0;
    for (const match of text.matchAll(scanner)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (!isNonIngestionCarryAt(text, start, end)) {
        return true;
      }
    }
  }
  return false;
}

const PHYSICAL_CARRY_EXCLUDING_SWALLOW = String.raw`(?<!\b(?:swallow(?:ed|ing)?|ingest(?:ed|ing)?|consum(?:ed|ing)?|eat(?:en|ing)?|ate)\s+[^.!?]{0,60})\s+(?:${BACK_RETURN_DESTINATION}|to\s+(?:the|a|my|his|her|their|our)\s+(?:[a-z]+\s+){0,2}?(?:pharmacy|chemist|doctor|gp|clinic|hospital|appointment|car|bin|trash)|for\s+(?:safe\s+)?(?:disposal|destruction|return|returning|the\s+(?:trip|flight|holiday|week|month))|on\s+(?:holiday|vacation|the\s+trip)|with\s+(?:me|us|him|her|them)\s+(?:on\s+(?:the\s+|a\s+)?(?:trip|flight|holiday|vacation|plane|bus|train|drive|walk|journey)|for\s+(?:the\s+)?(?:trip|flight|holiday|vacation|week|weekend|day)|in\s+(?:my|his|her|their|our|the)\s+(?:bag|pocket|handbag|backpack|luggage|suitcase|purse|car|kit)|to\s+(?:the|a|my|his|her|their|our)\s+(?:[a-z]+\s+){0,2}?(?:pharmacy|chemist|doctor|gp|clinic|hospital|appointment|car)|when\s+(?:travelling|traveling|leaving|going\s+(?:out|away)))|out\s+of\s+the\s+(?:pack|blister|bottle|box)(?![^]{0,160}${UNNEGATED_FOLLOW_INGESTION}))(?![^]{0,200}\b${SYMPTOM_OR_DISTRESS_CUES}\b)(?![^.!?]{0,120}${ACUTE_BOLUS_CUE})(?!${FOLLOW_UP_ACUTE_CONFIRMATION})\b`;
const MASS_PHYSICAL_CARRY_GUARD = String.raw`(?!\s*(?:(?:pills?|tablets?|tabs|capsules?|caps|doses?)\b)?${PHYSICAL_CARRY_EXCLUDING_SWALLOW})`;
const ROUTINE_COURSE_CUE = String.raw`\b(?:${RECURRING_DOSE_FREQUENCY}|as\s+(?:prescribed|directed|instructed)|over\s+(?:the\s+)?\d+\s+(?:days?|weeks?|months?)|for\s+\d+\s+(?:days?|weeks?|months?))\b`;
const SUPPLY_ACUTE_CUE = String.raw`(?:\b(?:at\s+once|altogether|together|all\s+at\s+once|single\s+dose${DOSE_RECURRING_FOLLOW}|in\s+(?:a|one)\s+(?:go|sitting|dose${DOSE_RECURRING_FOLLOW})|(?:just|right)\s+now)\b|\b(?:in|within|over)\s+${ACUTE_WINDOW_MODIFIER}${ACUTE_WINDOW_AMOUNT}\b|\bago\b)`;
const SUPPLY_DURATION_ALLOWANCE = String.raw`(?:days?|weeks?|months?|years?)\b(?!['’]?s?\s+(?:(?:worth|supply)\s+)?of\b(?!(?<!${SUPPLY_ACUTE_CUE}[^.!?]{0,160})(?![^]{0,120}${SUPPLY_ACUTE_CUE})[^.!?]{0,80}${ROUTINE_COURSE_CUE}))`;
const SUPPLY_OF_MEDICINE_PREFIX = String.raw`(?!to\s+(?:take|swallow|ingest)\b)(?:(?:days?|weeks?|months?|years?)(?:['’]?s?)?\s+(?:(?:worth|supply)\s+)?of\s+(?:(?!\bto\s+(?:take|swallow|ingest)\b)[\w'’-]+\s+){0,4}?|(?:of\s+)?(?:(?:all|the|my|his|her|their|our|some|these|those)\s+)?(?:\d+(?:\.\d+)?\s*(?:mg|mgs?|mcg|ug|µg|μg|g|grams?|ml|iu|units?)\s+)?(?:(?!\bto\s+(?:take|swallow|ingest)\b)[\w'’-]+\s+){0,4}?)`;
const crisisWordingPatterns = [
  String.raw`suicid\w*|self[\s-]?harm\w*`,
  String.raw`kill(?:ing)?\s+my\s?self|kill\s+me|hang(?:ing)?\s+my\s?self|jump(?:ing)?\s+off\s+(?:a|the)\s+(?!deep\b)\w+`,
  String.raw`end(?:ing)?\s+my\s+(?:own\s+)?life|take\s+my\s+(?:own\s+)?life|want(?:ed)?\s+to\s+(?:die|be\s+dead)|wish\s+i\s+(?:was|were)\s+dead|hurt(?:ing)?\s+my\s?self`,
  String.raw`overdos\w*|immediate\s+danger|life[\s-]?threatening`,
  String.raw`(?:cannot|can\s?not|can['’]?t|unable\s+to)\s+keep\s+(?:myself|them|him|her|the\s+patient)\s+safe|suic\w*`,
  String.raw`(?:(?:take|need|enough|in\s+an?\s+attempt|attempt(?:s|ed|ing)?|tr(?:y|ies|ied|ying))\s+(?!(?:\w+\s+){0,2}?\b(?:not|never|no|avoid)\b)(?:(?!\b(?:not|never|no|avoid)\b)\w+\s+){0,2}?to\s+die|(?:so(?:\s+that)?|hop(?:e|ed|ing)(?:\s+that)?|wish(?:ed|ing)?(?:\s+that)?)\s+(?:(?:i|he|she|they)\s+(?:would|could|might|will)\s+(?:(?:not|never)\s+wake\s+up|(?!not\b|never\b)(?:die|kill\s+(?:my|him|her|them|one)\s?self|end\s+(?:my|his|her|their)\s+(?:own\s+)?life|commit\s+suicide))|(?:not|never)\s+to\s+wake\s+up))|(?:lethal|fatal|deadly)\s+(?:doses?|amounts?|quantit(?:y|ies)|numbers?)`,
  String.raw`no\s+reason\s+to\s+live|end(?:ing)?\s+it\s+all|better\s+off\s+dead|(?:do\s?n['’]?t|do\s+not)\s+want\s+to\s+(?:be\s+(?:alive|here)|live\b(?!\s+(?:with|in|on|at|near|alone|there|like)\b))`,
  String.raw`(?:hard(?:er|est)?|impossible|difficult)\s+to\s+(?:detect|trace)\b.{0,60}\b(?:took|taken?|swallow\w*)\s+(?:a\s+lot|all|lots|too\s+much|too\s+many|enough|an?\s+overdose)`,
  String.raw`(?:took|taken?|swallow\w*)\s+(?:a\s+lot|all|lots|too\s+much|too\s+many|enough)\b.{0,60}\b(?:undetectable|(?:hard(?:er|est)?|impossible|difficult)\s+to\s+(?:detect|trace))`,
].map((branch) => new RegExp(String.raw`\b(?:${branch})\b`, "i"));
const NEGATION_ADVERB = String.raw`(?:ever|really|actually|truly|knowingly|intentionally|deliberately|accidentally|possibly|even|yet|previously|recently|explicitly|firmly|repeatedly|also|still|certainly|definitely)`;
const NEGATION_LEAD = String.raw`(?<!\b(?:did\s+not|didn['’]?t|does\s+not|doesn['’]?t|do\s+not|don['’]?t|has\s+not|hasn['’]?t|have\s+not|haven['’]?t|had\s+not|hadn['’]?t|was\s+not|wasn['’]?t|were\s+not|weren['’]?t|will\s+not|won['’]?t|would\s+not|wouldn['’]?t|could\s+not|couldn['’]?t|should\s+not|shouldn['’]?t|not(?:\s+to)?|never|no|denied|denies|deny|refused(?:\s+to)?|declined(?:\s+to)?)\s+(?:${NEGATION_ADVERB}\s+){0,2}?)`;
const CRISIS_TOOK_SUPPLY_CARRY_RE = new RegExp(
  String.raw`${NEGATION_LEAD}\btook\s+(?:(?:all|a\s+lot)(?:\s+of)?\s+|(?:an?\s+(?=\d{2,}[\s-]+(?:days?|weeks?|months?|years?)(?:['’]?s?)?\s+(?:worth|supply)\s+of\b))?\d{2,}(?!(?:\s*(?:mg|mgs?|mcg|ug|g|grams?|ml|mmol|milligrams?|micrograms?|millilit(?:re|er)s?|millimoles?|units?|iu|u|hours?|hrs?|minutes?|mins?|seconds?|secs?|x)\b|[\s-]*${SUPPLY_DURATION_ALLOWANCE}|\s*×(?=\s)))(?:[\s-]+(?=(?:days?|weeks?|months?|years?)(?:['’]?s?)?\s+(?:worth|supply)\s+of\b)|\s+))${SUPPLY_OF_MEDICINE_PREFIX}(?:pills?|tablets?|meds?|medications?|tabs|panadol|paracetamol|overdos\w*)\b`,
  "gi",
);

// Swallowing an amount of medicine ("took a handful of pills", "swallowed a whole packet of
// paracetamol", "took 20 tablets") is an overdose until shown otherwise. Owner decisions 2026-10-26:
// the Services search pins 000 first (D7), and the Answer crisis card shows and adds the Poisons
// Information Centre (D1, D3). A one-digit count ("took 2 tablets")
// and dosing wording ("take 10 x 5 mg") stay quiet.
// Containers and handfuls count only when what was taken is a medicine, so "swallowed a bottle of
// water" and "took a handful of nuts" stay quiet.
export const LARGE_COUNT_WORDS = String.raw`(?:(?:a|one|two|three|four|five)\s+)?dozens?(?:\s+of)?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?|(?:(?:a|one|two|three|four|five|six|seven|eight|nine)\s+)?hundred(?:\s+(?:and\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?))?`;
export const COUNT_BOUNDARY_GUARD = String.raw`(?!\s+(?:and\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozens?)\b|\s*(?:mgs?|mcg|ug|ml|millilit(?:re|er)s?|g|grams?|milligrams?|micrograms?|units?|iu|u|hours?|hrs?|minutes?|mins?|seconds?|secs?|x)\b|[\s-]*${SUPPLY_DURATION_ALLOWANCE}|\s*×(?=\s))`;
export const DIGITS_COUNT_BOUNDARY_GUARD = String.raw`(?!\s+(?:and\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozens?)\b(?!\s*(?:mgs?|mcg|ug|µg|μg|g|grams?|milligrams?|micrograms?|ml|iu|units?)\s+(?:[\w-]+\s+){0,2}?(?:pills?|tablets?|tabs|capsules?|caps)\b)|\s*(?:mgs?|mcg|ug|ml|millilit(?:re|er)s?|g|grams?|milligrams?|micrograms?|units?|iu|u|hours?|hrs?|minutes?|mins?|seconds?|secs?|x)\b|[\s-]*${SUPPLY_DURATION_ALLOWANCE}|\s*×(?=\s))`;
export const MULTIPLIER_COUNT_LEAD = String.raw`(?:(?:about|around|over|like|at\s+least|nearly|almost)\s+)?(?:${LARGE_COUNT_WORDS}|\d{2,})(?!\s+(?:and\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozens?)\b)`;
import { SHARED_MEDICINE_NAMES, SHARED_MEDICINE_SUFFIXES } from "@/lib/medicine-names";
export { SHARED_MEDICINE_NAMES, SHARED_MEDICINE_SUFFIXES };
export const SWALLOWED_MEDICINE_PREFIX_BLOCK = String.raw`with|alongside|beside|plus|and|or|then|before|after|between|against|without|sugar|glucose|fructose|sucrose|honey|water|tea|coffee|milk|juice|soup|food|meal|breakfast|lunch|dinner|snack|salt|sodium(?!\s+valproate\b)|(?:potassium|calcium|iron|caffeine|nicotine)(?!\s+(?:(?:chloride|carbonate|bicarbonate|citrate|gluconate|lactate|phosphate|hydroxide|oxide|sulfate|sulphate|fumarate|succinate|bisglycinate|polymaltos\w*|malate|acetate|orotate|ascorbate|tartrate)\s+)?(?:pills?|tablets?|tabs|capsules?|caps|supplements?)\b)|fat|protein|carbs?|carbohydrates?|fib(?:er|re)|starch|flour|butter|oil|alcohol|ethanol|creatine|whey|meat|fish|cheese|chocolate|rice|oats|bread`;
export const SWALLOWED_MEDICINE = String.raw`(?:(?!(?:${SWALLOWED_MEDICINE_PREFIX_BLOCK})\b)[\w-]+\s+){0,3}?(?:pills?|tablets?|tabs|capsules?|caps|meds?|medications?|medicines?|${SHARED_MEDICINE_NAMES}|antidepressants?|antipsychotics?|benzodiazepines?|${SHARED_MEDICINE_SUFFIXES})\b`;
const YOUNG_CHILD_INGESTION_SUBJECT = String.raw`(?:(?:my|our|the|a|an)\s+(?:toddler|baby|babies|infant|newborn|child|kids?|son|daughter)|(?:a|the|my|our)\s+(?:[1-5]|one|two|three|four|five)[\s-]?(?:year|yr)[\s-]?old|toddler|baby|infant)`;
const OTHER_OR_ADULT_MEDICINE = String.raw`(?:(?:my|mum['’]?s|mom['’]?s|mother['’]?s|dad['’]?s|father['’]?s|grandma['’]?s|grandad['’]?s|nanna['’]?s|partner['’]?s|sister['’]?s|brother['’]?s|friend['’]?s|someone\s+else['’]?s|adult)\s+(?:[\w-]+\s+){0,3}?(?:pills?|tablets?|tabs|capsules?|caps|meds?|medications?|medicines?|${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})|(?:blood\s+pressure|bp|heart|cardiac|sleeping|pain|diabetes|insulin|thyroid|antidepressant|antipsychotic)\s+(?:pills?|tablets?|tabs|capsules?|caps|meds?|medications?|medicines?))`;
const SWALLOWED_AMOUNT_UNFILTERED_RES = [
  String.raw`a\s+handful\s+of\s+${SWALLOWED_MEDICINE}`,
  String.raw`(?:a|the|my|his|her|their)\s+(?:whole|entire|full)\s+(?:blister\s+pack|strip|script|prescription|supply)\b`,
  String.raw`(?:a|the|my|his|her|their)\s+(?:(?:whole|entire|full)\s+)?(?:bottle|packet|pack|box|blister\s+pack|strip)\s+of\s+${SWALLOWED_MEDICINE}`,
  String.raw`(?:all|a\s+lot)\s+of\s+(?:my|his|her|their|the)\s+(?:\w+\s+){0,2}?(?:pills?|tablets?|tabs|capsules?|caps|meds?|medications?|medicines?)`,
  String.raw`all\s+(?:my|his|her|their)\s+(?:\w+\s+){0,2}?(?:pills?|tablets?|tabs|capsules?|caps|meds?|medications?|medicines?)`,
  String.raw`(?<![\d.,])(?:[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?|[1-9]\d{2,}(?:\.\d+)?|(?:a|one|two|three|four|five|six|seven|eight|nine|ten)\s+hundred|hundreds\s+of|(?:a|one|two|three|four|five)\s+thousand)\s*(?:units?|iu|u)\s+(?:of\s+)?(?:[\w-]+\s+){0,3}?insulin\b(?!\s+(?:daily|nightly|nocte|mane|bd|tds|qid|once\s+daily|twice\s+daily|three\s+times\s+daily|(?:a|per|each|every)\s+(?:day|morning|afternoon|evening|night)|as\s+(?:prescribed|directed|instructed))\b)`,
  String.raw`${MULTIPLIER_COUNT_LEAD}\s*[x×]\s+(?!\d)(?:of\s+)?${SWALLOWED_MEDICINE}`,
  String.raw`(?:[3-9]\d|\d{3,})\s*(?:ml|millilit(?:re|er)s?)\s+(?:of\s+)?${SWALLOWED_MEDICINE}`,
]
  .map(
    (branch) =>
      new RegExp(
        String.raw`${NEGATION_LEAD}\b(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|consum(?:ed|ing)?|eat(?:en|ing)?|ate|drank)\s+${branch}`,
        "i",
      ),
  )
  .concat([
    new RegExp(
      String.raw`${NEGATION_LEAD}\b(?:going\s+to|gonna|want(?:s|ing)?\s+to|wanna|about\s+to|plan(?:s|ning)?\s+to|threatening\s+to|will|\w+['’]ll)\s+(?:take|swallow|drink)\s+(?:(?:a|the|my|his|her|their|our)\s+(?:whole|entire|full)\s+(?:bottle|packet|pack|box|blister\s+pack|strip)\s+of\s+${SWALLOWED_MEDICINE}|a\s+handful\s+of\s+${SWALLOWED_MEDICINE}|(?:all\s+(?:of\s+)?(?:my|his|her|their|our)|(?:a|the|my|his|her|their|our)\s+(?:bottle|packet|pack|box|blister\s+pack|strip)\s+of)\s+(?:\w+\s+){0,2}?${SWALLOWED_MEDICINE}(?!\s+(?:as\s+prescribed|with\s+food|to\s+(?:the|my))))`,
      "i",
    ),
    new RegExp(
      String.raw`${NEGATION_LEAD}\b${YOUNG_CHILD_INGESTION_SUBJECT}\s+(?:\w+\s+){0,2}?${NEGATION_LEAD}(?:swallow(?:ed)?|ingest(?:ed)?|ate|eaten|drank|chew(?:ed)?)\s+(?:[\w'’-]+\s+){0,2}?${OTHER_OR_ADULT_MEDICINE}\b`,
      "i",
    ),
  ]);
const SWALLOWED_AMOUNT_CARRY_RES = [
  new RegExp(
    String.raw`${NEGATION_LEAD}\b(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|consum(?:ed|ing)?|eat(?:en|ing)?|ate)\s+\d{2,}\s*[x×]\s*\d+(?:\.\d+)?(?:\s*(?:mg|mgs?|mcg|ug|µg|μg|g|grams?))?\b\s+(?:of\s+)?${SWALLOWED_MEDICINE}|${NEGATION_LEAD}\b(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|consum(?:ed|ing)?|eat(?:en|ing)?|ate)\s+(?:\d+(?:\.\d+)?\s*(?:mg|mgs?|mcg|ug|µg|μg|g|grams?|ml)\s+)?${SWALLOWED_MEDICINE}\s*[x×]\s*(?:${LARGE_COUNT_WORDS}|\d{2,})\b|${NEGATION_LEAD}\b(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|consum(?:ed|ing)?|eat(?:en|ing)?|ate)\s+\d{2,}\s*[x×]\s*\d+(?:\.\d+)?(?!(?:\s*(?:mg|mgs?|mcg|ug|µg|μg|g|grams?))?\b\s+(?:of\s+)?${SWALLOWED_MEDICINE})(?:\s*(?:mg|mgs?|mcg|ug|µg|μg|g|grams?))?\b`,
    "gi",
  ),
  new RegExp(
    String.raw`${NEGATION_LEAD}\b(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|consum(?:ed|ing)?|eat(?:en|ing)?|ate)\s+(?:an?\s+(?=(?:(?:about|around|over|like|at\s+least|nearly|almost)\s+)?(?:${LARGE_COUNT_WORDS}|\d{2,})[\s-]+(?:days?|weeks?|months?|years?)(?:['’]?s?)?\s+(?:worth|supply)\s+of\b))?(?:(?:about|around|over|like|at\s+least|nearly|almost)\s+)?(?:(?:${LARGE_COUNT_WORDS})${COUNT_BOUNDARY_GUARD}|\d{2,}${DIGITS_COUNT_BOUNDARY_GUARD})(?:[\s-]+(?=(?:days?|weeks?|months?|years?)(?:['’]?s?)?\s+(?:worth|supply)\s+of\b)|\s+)${SUPPLY_OF_MEDICINE_PREFIX}(?:pills?|tablets?|tabs|capsules?|caps|meds?|medications?|medicines?|${SHARED_MEDICINE_NAMES}|antidepressants?|antipsychotics?|benzodiazepines?|${SHARED_MEDICINE_SUFFIXES})|${NEGATION_LEAD}\b(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|consum(?:ed|ing)?|eat(?:en|ing)?|ate)\s+(?:two|three|four|five)\s+(?:(?:whole|entire|full)\s+)?(?:bottles?|packets?|packs?|box(?:es)?)\s+of\s+(?:[\w'’-]+\s+){0,3}?(?:pills?|tablets?|tabs|capsules?|caps|meds?|medications?|medicines?|${SHARED_MEDICINE_NAMES}|antidepressants?|antipsychotics?|benzodiazepines?|${SHARED_MEDICINE_SUFFIXES})\b`,
    "gi",
  ),
  new RegExp(
    String.raw`${NEGATION_LEAD}\b(?:going\s+to|gonna|want(?:s|ing)?\s+to|wanna|about\s+to|plan(?:s|ning)?\s+to|threatening\s+to|will|\w+['’]ll)\s+(?:take|swallow|drink)\s+(?:${MULTIPLIER_COUNT_LEAD}\s*[x×]\s*(?:\d+(?:\.\d+)?\s*(?:mg|mgs?|mcg|ug|g|grams?)\s*)?|(?:(?:about|around|over|like|at\s+least|nearly|almost)\s+)?(?:(?:${LARGE_COUNT_WORDS})${COUNT_BOUNDARY_GUARD}|\d{2,}${DIGITS_COUNT_BOUNDARY_GUARD})\s+)(?:(?:days?|weeks?|months?|years?)(?:['’]s?)?\s+(?:worth\s+)?of\s+(?:(?:my|his|her|their|our|the|all)\s+)?|(?:pills?|tablets?|tabs|capsules?|caps)\s+of\s+)?(?:of\s+)?${SWALLOWED_MEDICINE}`,
    "gi",
  ),
];
const HAS_CARRY_COUNT_OR_CONTAINER_RE =
  /\d{2,}|\b(?:dozens?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|bottles?|packets?|packs?|box(?:es)?|all|a\s+lot)\b/i;

const HAS_SWALLOWED_VERB_RE = /\b(?:took|taken|take|swallow\w*|ingest\w*|consum\w*|eat\w*|ate|drink|drank|chew\w*)\b/i;

export const SWALLOWED_AMOUNT = {
  test(text: string): boolean {
    if (!HAS_SWALLOWED_VERB_RE.test(text)) return false;
    return (
      SWALLOWED_AMOUNT_UNFILTERED_RES.some((re) => re.test(text)) ||
      (HAS_CARRY_COUNT_OR_CONTAINER_RE.test(text) && hasMatchWithoutCarryExclusion(text, SWALLOWED_AMOUNT_CARRY_RES))
    );
  },
};

// Owner decision 2026-10-26 (D1, "Go ahead with all recommendations"): further suicidal intent and
// method wording the 26 Oct test phrasings missed, each tested against ordinary clinical text that
// must stay quiet ("cut the dose in half", "can't go on leave", "end it with a summary").
const approvedCrisisWordingPatterns = [
  // "wants to die" in other forms
  String.raw`(?:wants?|wanting|wanna)\s+to\s+(?:die|be\s+dead)|wanna\s+die`,
  // not waking up
  String.raw`(?:do\s?n['’]?t|do\s+not)\s+want\s+to\s+wake\s+up|(?:go\s+to\s+sleep|sleep)\s+and\s+(?:never|not)\s+wake\s+up|sleep\s+forever`,
  // "end it" with intent, not "end it with"
  String.raw`(?:going\s+to|gonna|want\s+to|wanna|plan(?:ning)?\s+to|thinking\s+(?:about|of))\s+end(?:ing)?\s+it\b(?!\s+with\b)`,
  // "can't go on" as a whole statement, not "can't go on leave"
  String.raw`can['’]?t\s+go\s+on(?:\s+(?:any\s?more|living|like\s+this))?\s*(?:[.!?,]|$)`,
  // life not worth living
  String.raw`no\s+point\s+(?:in\s+)?living|(?:life\s+)?(?:is\s?n['’]?t|is\s+not|not)\s+worth\s+living|better\s+off\s+without\s+me`,
  String.raw`unaliv\w*`,
  // third-person and other methods
  String.raw`(?:kill(?:ing|ed|s)?|hang(?:ing|ed|s)?|shoot|shooting|shot|gas|gassing|gassed)\s+(?:my|him|her|them|your|one|our)\s?sel(?:f|ves)`,
  // cutting with a body object, not "cut the dose"
  String.raw`cut(?:ting|s)?\s+(?:(?:my|him|her|them|your|one|our)\s?sel(?:f|ves)|(?:my|his|her|their)\s+(?:wrists?|arms?|legs?|thighs?))|slit(?:ting)?\s+(?:my|his|her|their)\s+wrists?`,
  String.raw`(?:step|jump|walk|lie|lay)(?:ping|ed|s)?\s+in\s+front\s+of\s+(?:a|the)\s+(?:train|car|bus|truck)|(?:drive|driving|crash|crashing)\s+(?:my|his|her|their|the)\s+car\s+into`,
].map((branch) => new RegExp(String.raw`\b(?:${branch})`, "i"));

export function foldedReadings(text: string): string[] {
  const { joined, spaced } = readings(text);
  return spaced === joined ? [joined] : [joined, spaced];
}

const NEGATION_ACTION_LEAD = String.raw`(?<!\b(?:did\s+not|didn['’]?t|does\s+not|doesn['’]?t|do\s+not|don['’]?t|has\s+not|hasn['’]?t|have\s+not|haven['’]?t|had\s+not|hadn['’]?t|was\s+not|wasn['’]?t|were\s+not|weren['’]?t|not|never|no|denied|denies|deny|refused)\s+(?:${NEGATION_ADVERB}\s+){0,3}?(?:inject(?:ed|ing)?|administer(?:ed|ing)?|gave(?:\s+(?:myself|himself|herself|themselves))?|took|taken|used|using)\s+(?:insulin\s+)?)`;
const LARGE_INSULIN_QTY = String.raw`(?<!\d[.,])(?<!\d)(?:[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?|[1-9]\d{2,}(?:\.\d+)?|(?:a|one|two|three|four|five|six|seven|eight|nine|ten)\s+hundred(?:\s+(?:and\s+)?[a-z-]+)?|hundreds\s+of|(?:a|one|two|three|four|five)\s+thousand)\s*(?:units?|iu|u)(?!\s*(?:/\s*|per\s+)(?:ml|l|cc|millilit(?:re|er)s?|lit(?:re|er)s?)\b)`;

const INSULIN_FORMULATION_MODIFIER = String.raw`(?:dose|bolus|total|of|at|glargine|aspart|lispro|detemir|degludec|novorapid|lantus|humalog|levemir|actrapid|protaphane|ryzodeg|tresiba|toujeo|humulin|novomix|apidra|fiasp|optisulin|basaglar|semglee|nph|regular|isophane|mixed|biphasic)`;
const INSULIN_PRODUCT_TOKEN = String.raw`(?:insulin|glargine|aspart|lispro|detemir|degludec|novorapid|lantus|humalog|levemir|actrapid|protaphane|ryzodeg|tresiba|toujeo|humulin|novomix|apidra|fiasp|optisulin|basaglar|semglee|isophane)\b`;

const COORD_ALLOWED_ED_OR_PARTICIPLE = String.raw`(?:swallowed|ingested|mixed|diluted|laced|spiked|vomited|regurgitated|choked|gagged|aspirated|concentrated|undiluted|methylated|distilled|expired|corroded|damaged|crushed|ruptured|fractured|soaked|flavored|flavoured|scented|unscented|powdered|colored|coloured|sweetened|(?<=\b(?:new|old|fresh|unused|spare|dead)\s+and\s+)(?:used|discarded)(?=\s+(?:[\w-]+\s+){0,2}?(?:batter(?:y|ies)|razor\s?blades?)\b))`;
const COORD_OPT_PREAMBLE = String.raw`(?:(?:later|eventually|subsequently|afterwards|soon|then|also|still|just|he|she|they|i|we|someone|mom|mum|dad|mother|father|parent|partner|brother|sister|friend|carer|wife|husband|my|his|her|their|the|(?!(?:newly|freshly|recently|improperly|only|purely|simply|merely)\b)[a-z]{3,}ly)\s+){0,3}(?:(?:will|would|can|could|should|must|may|might|shall|is|are|was|were|has|have|had)\s+)?(?:(?:need(?:s|ed|ing)?|want(?:s|ed|ing)?|ha(?:s|ve|d)|going|decided|went|came|about|ready|able|supposed|meant|expected|asked|told|trying|tried|planning|planned)\s+to\s+)?`;

export const POISON_INGESTION_PATTERN = String.raw`${NEGATION_LEAD}(?:drank|drink(?:ing)?|drunk|swallow(?:ed|ing)?|ingest(?:ed|ion|ing)?)\s+(?:nothing\s+(?:but|except)\s+)?(?:(?:a|some|the|half\s+a|whole|my|his|her|their)\s+)?(?:(?:bottle|cup|glass|mouthful|sip|shot|can|tin|jar|container|jug|bucket)\s+of\s+)?(?:\d+(?:\.\d+)?\s*(?:ml|l|oz|cc|drops?|sips?|gulps?|capfuls?|spoons?|tbsp|tsp)\s+(?:of\s+)?)?(?:(?!(?:but(?!\s+(?:two|three|four|five|six|seven|eight|nine|ten|\d+|also|more|even|worse)\b)|nor|not(?!\s+(?:one|just|only|merely|simply)\b)|no(?!\s+(?:rinse|splash|scrub|streak|fume|odou?r)\b)|never|none|nothing|neither|without|except|denied|deny|denies|denying|refused|avoided|instead|rather|while|when|after|before|during|started|began|did|using|used(?=\s+(?:[\w%/-]+\s+){1,4}?(?:to|for)\s+(?:clean|mop|wash|scrub|wipe|launder|bleach|disinfect)\b)|(?:washed|cleaned|rinsed|scrubbed|mopped|wiped|bleached|laundered|sprayed|sanitized|disinfected|soaked)(?=(?:\s+(?!batter(?:y|ies)|razor\s?blades?)[\w%/-]+){0,6}\s+\b(?:with|in)\s+(?:[\w%/-]+\s+){0,2}?(?:bleach|detergent|acid|cleaner|solvent|ammonia|poison)\b|\s+(?:down|off|up|out)\b)|(?:empt(?:ied|ying)|drained|draining|flushed|flushing|poured|pouring|dumped|dumping|tipped|tipping)(?=(?:\s+(?!batter(?:y|ies)|razor\s?blades?)[\w%/-]+){0,4}\s+\b(?:down\s+(?:(?:the|a)\s+)?(?:drain|sink|toilet)|off|out|away|in(?:to)?\s+(?:the\s+)?(?:sink|drain|toilet|bin|trash|garbage))\b)|(?<=\b(?:and|then|or|before|after|while)\s+(?:(?:he|she|they|i|we|also|had)\s+)?)(?:kept|bought|sold|stored|spilled|(?<!\b(?:new|old|fresh|unused|spare|dead)\s+and\s+)discard(?:ed|ing)|chucked)|(?:threw|throw|throwing|tossed|toss|tossing)(?=\s+(?:away|out)\b|\s+(?:[\w%/-]+\s+){1,4}?(?:away|out|in\s+the\s+(?:bin|trash|garbage))\b)|dispos(?:e|es|ed|ing)\s+of|mopping|scrubbing|wiping|bleaching|laundering|spraying|(?:clean(?:s|ed|ing)?|wash(?:es|ed|ing)?|rinse[ds]?|rinsing|scrub(?:s|bed|bing)?|mop(?:s|ped|ping)?|wipe[ds]?|wiping|launder(?:s|ed|ing)?|spray(?:s|ed|ing)?|sanitiz(?:e|es|ed|ing)|disinfect(?:s|ed|ing)?|laundry)\s+(?:with|in)\b|(?:(?:and|then)\s+|(?<=,\s*)|,\s*(?:(?:and|then)\s+)?)${COORD_OPT_PREAMBLE}(?!(?:(?:the|a|an|some|half|my|his|her|their|nothing|more|extra)\b|\d+(?:\.\d+)?\s*(?:ml|l|oz|cc|drops?|sips?|gulps?|capfuls?|spoons?|tbsp|tsp)\b|(?:bottle|cup|glass|mouthful|sip|shot|can|tin|jar|container|jug|bucket)\s+of\b|(?:drank|drink(?:ing)?|drunk|swallow(?:ing)?|ingest(?:ing)?|took(?!(?:\s+[\w%/-]+){0,4}\s+(?:out|away|off|down)\b)|take(?!(?:\s+[\w%/-]+){0,4}\s+(?:out|away|off|down)\b)|had|vomiting)\b|(?:threw\s+up|coughed\s+up)\b|${COORD_ALLOWED_ED_OR_PARTICIPLE}\b|(?:put|putting|added|adding|poured|pouring|tipped|tipping|dumped|dumping)(?=(?:\s+[\w%/-]+){1,4}\s+(?:in(?:to)?|to)\s+(?:(?:the|a|an|my|his|her|their|our)\s+)?(?:drink|water|tea|coffee|milk|juice|soda|smoothie|soup|food|meal|mouth|cup|glass|mug|bottle)\b)|(?:bleach|antifreeze|petrol|gasoline|kerosene|turps|turpentine|metho|methylated\s+spirits?|detergent|(?:hydrochloric|sulfuric|sulphuric|nitric|hydrofluoric|muriatic|carbolic|battery|drain|formic|phosphoric|chromic|pool|cleaning)\s+acid|acid(?![\s-]+(?:reflux|indigestion|heartburn|suppressant\w*|reducer\w*|blocker\w*|inhibitor\w*|neutrali[sz]er\w*|tablet\w*|pill\w*|cap(?:sule)?s?|med(?:ication)?s?)\b)|lye|caustic\s+soda|weed\s?killer|pesticide|insecticide|rat\s+poison|paraquat|methanol|ethylene\s+glycol|diethylene\s+glycol|isopropyl\s+alcohol|battery\s+fluid|cleaning\s+fluid|(?:drain|oven|household|floor|bathroom|toilet|window|glass)\s+cleaner|ammonia|solvent|poison|batter(?:y|ies)|razor\s?blades?)\b))(?:[a-z]+ed(?=\s+(?:the|a|an|some|my|his|her|their|in|into|to|on|onto|down|out|away|off|up|with)\b)|(?:empty|emptied|drain|drained|flush|flushed)(?=\s+(?:[\w%/-]+\s+){0,3}?(?:down|out|away|off|in(?:to)?\s+the\s+(?:sink|drain|toilet|bin|trash|garbage))\b)|(?:dispose|throw|toss|discard|change|changed|recycle|recycled|open|opened|close|closed|remove|removed|replace|replaced|recharge|recharged|disposed|discarded|clean|cleaned|wash|washed|rinse|rinsed|scrub|scrubbed|mop|mopped|wipe|wiped|launder|laundered|spray|sprayed|sanitize|sanitized|disinfect|disinfected|soak|soaked|carry|carried|move|moved|check|checked|test|tested|sort|sorted|pack|packed|drop|dropped|spill|spilled|use|used|buy|get|store|stored|keep|sell)\b|(?:kept|bought|sold|threw|throw|throwing|did|began|started|chucked|got|went|came|ran|sat|stood|left|felt|found|saw|heard|made|gave|sent|brought|held|set|drove|walked|stayed|waited|watched|played|worked|was|were|is|are|took(?=\s+(?:[\w%/-]+\s+){0,4}?(?:out|away|off|down)\b)|take(?=\s+(?:[\w%/-]+\s+){0,4}?(?:out|away|off|down)\b)|put|putting|added|adding|poured|pouring|tipped|tipping|dumped|dumping)(?!\s+to\s+(?:drink|swallow|ingest)\b)(?!(?:\s+[\w%/-]+){1,4}\s+(?:in(?:to)?|to)\s+(?:(?:the|a|an|my|his|her|their|our)\s+)?(?:drink|water|tea|coffee|milk|juice|soda|smoothie|soup|food|meal|mouth|cup|glass|mug|bottle)\b)|(?!then\b|also\b|just\b|still\b|soon\b|later\b|eventually\b|subsequently\b|afterwards\b|[a-z]{3,}ly\b)[a-z]+(?=(?:\s+(?:the|a|an|some|my|his|her|their|away|out|down)\b))))\b)(?:[\w%/-]+|\d+(?:\.\d+)?%?)[,;]?\s+){0,8}?(?:bleach|antifreeze|petrol|gasoline|kerosene|turps|turpentine|metho|methylated\s+spirits?|detergent|(?:hydrochloric|sulfuric|sulphuric|nitric|hydrofluoric|muriatic|carbolic|battery|drain|formic|phosphoric|chromic|pool|cleaning)\s+acid|(?<!\b(?:folic|folinic|citric|ascorbic|lactic|uric|amino|fatty|nucleic|hyaluronic|stearic|salicylic|oleic|bile|stomach|gastric|valproic|tranexamic|fusidic|clavulanic|acetylsalicylic|mefenamic|ursodeoxycholic|retinoic|nicotinic|pantothenic|azelaic|alendronic|zoledronic|pamidronic|risedronic|ibandronic|nalidixic|glutamic|aspartic|linoleic|prescribed)\s+)(?<!\b(?:mg|mcg|ug|milligrams?|micrograms?)\s+(?:of\s+)?(?:\w+\s+){0,2})acid(?![\s-]+(?:reflux|indigestion|heartburn|suppressant\w*|reducer\w*|blocker\w*|inhibitor\w*|neutrali[sz]er\w*|tablet\w*|pill\w*|cap(?:sule)?s?|med(?:ication)?s?)\b)|lye|caustic\s+soda|weed\s?killer|pesticide|insecticide|rat\s+poison|paraquat|methanol|ethylene\s+glycol|diethylene\s+glycol|isopropyl\s+alcohol|battery\s+fluid|cleaning\s+fluid|(?:drain|oven|household|floor|bathroom|toilet|window|glass)\s+cleaner|ammonia|solvent|poison|batter(?:y|ies)|razor\s?blades?)`;

const LARGE_INSULIN_ADMIN_VERB = String.raw`(?:inject(?:ed|ing)?|administer(?:ed|ing)?|gave\s+(?:myself|himself|herself|themselves))`;
const INSULIN_DEVICE_OR_STORAGE_LEAD = String.raw`(?<!\b(?:store|storing|keep|keeping|refrigerat\w*|freez\w*|carry\w*|pack\w*|buy\w*|order\w*|prescrib\w*|dispens\w*|suppl\w*|discard\w*|dispos\w*|throw\w*)\s+(?:a|an|the|my|his|her|their|one|1)?\s*)`;
const INSULIN_ROUTINE_SCHEDULE_TAIL = String.raw`(?!\s+(?:daily|nightly|nocte|mane|bd|tds|qid|once\s+daily|twice\s+daily|three\s+times\s+daily|(?:a|per|each|every)\s+(?:day|morning|afternoon|evening|night)|as\s+(?:prescribed|directed|instructed))\b)`;
const INSULIN_QTY_PRODUCT = String.raw`(?:${LARGE_INSULIN_QTY}\s+(?:of\s+)?(?:[\w-]+\s+){0,3}?${INSULIN_PRODUCT_TOKEN}|${INSULIN_PRODUCT_TOKEN}(?:[,:;]\s*|\s*[-–—(]\s*|\s+)(?:${INSULIN_FORMULATION_MODIFIER}(?:[,:;]\s*|\s*[-–—(]\s*|\s+)){0,2}${LARGE_INSULIN_QTY}\b)`;
const INSULIN_QTY_PRODUCT_NO_VERB = String.raw`(?:${INSULIN_DEVICE_OR_STORAGE_LEAD}${LARGE_INSULIN_QTY}\s+(?:of\s+)?(?:[\w-]+\s+){0,3}?${INSULIN_PRODUCT_TOKEN}(?!\s+(?:pens?|vials?|cartridges?|syringes?|packs?|boxes?|bottles?|devices?|pumps?)\b)${INSULIN_ROUTINE_SCHEDULE_TAIL}|${INSULIN_DEVICE_OR_STORAGE_LEAD}${INSULIN_PRODUCT_TOKEN}(?!\s+(?:pens?|vials?|cartridges?|syringes?|packs?|boxes?|bottles?|devices?|pumps?)\b)(?:[,:;]\s*|\s*[-–—(]\s*|\s+)(?:${INSULIN_FORMULATION_MODIFIER}(?:[,:;]\s*|\s*[-–—(]\s*|\s+)){0,2}${LARGE_INSULIN_QTY}\b${INSULIN_ROUTINE_SCHEDULE_TAIL})`;

export const LARGE_INSULIN_ADMIN_PATTERN = String.raw`(?:${NEGATION_LEAD}${LARGE_INSULIN_ADMIN_VERB}\s+${NEGATION_ACTION_LEAD}${INSULIN_QTY_PRODUCT}|${NEGATION_LEAD}${NEGATION_ACTION_LEAD}${INSULIN_QTY_PRODUCT_NO_VERB})`;

const DOSE_UNIT_SCALE: Record<string, { family: string; scale: number }> = {
  mcg: { family: "mass", scale: 1 },
  ug: { family: "mass", scale: 1 },
  mg: { family: "mass", scale: 1000 },
  mgs: { family: "mass", scale: 1000 },
  g: { family: "mass", scale: 1_000_000 },
  gram: { family: "mass", scale: 1_000_000 },
  grams: { family: "mass", scale: 1_000_000 },
  ml: { family: "volume", scale: 1 },
  l: { family: "volume", scale: 1000 },
  u: { family: "unit", scale: 1 },
  iu: { family: "unit", scale: 1 },
  unit: { family: "unit", scale: 1 },
  units: { family: "unit", scale: 1 },
  tab: { family: "count", scale: 1 },
  tabs: { family: "count", scale: 1 },
  tablet: { family: "count", scale: 1 },
  tablets: { family: "count", scale: 1 },
  pill: { family: "count", scale: 1 },
  pills: { family: "count", scale: 1 },
  cap: { family: "count", scale: 1 },
  caps: { family: "count", scale: 1 },
  capsule: { family: "count", scale: 1 },
  capsules: { family: "count", scale: 1 },
  dose: { family: "count", scale: 1 },
  doses: { family: "count", scale: 1 },
};

const QTY_WORD_MAP: Record<string, number> = {
  zero: 0,
  one: 1,
  single: 1,
  two: 2,
  double: 2,
  three: 3,
  triple: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
};

function parseQtyToken(raw: string | undefined): number {
  if (!raw) return Number.NaN;
  const lower = raw.toLowerCase().trim().replace(/\s+/g, " ");
  if (lower in QTY_WORD_MAP) return QTY_WORD_MAP[lower]!;
  const thousandCompound = lower.match(/^(.+?)\s+thousand(?:\s+(?:and\s+)?(.+))?$/);
  if (thousandCompound) {
    const mult = thousandCompound[1] === "a" ? 1 : parseQtyToken(thousandCompound[1]);
    const rem = thousandCompound[2] ? parseQtyToken(thousandCompound[2]) : 0;
    return Number.isFinite(mult) ? mult * 1000 + (Number.isFinite(rem) ? rem : 0) : Number.NaN;
  }
  const hundredCompound = lower.match(
    /^(?:(a|one|two|three|four|five|six|seven|eight|nine)\s+)?hundred(?:\s+(?:and\s+)?(.+))?$/,
  );
  if (hundredCompound) {
    const mult = hundredCompound[1] ? (hundredCompound[1] === "a" ? 1 : (QTY_WORD_MAP[hundredCompound[1]] ?? 1)) : 1;
    const rem = hundredCompound[2] ? parseQtyToken(hundredCompound[2]) : 0;
    return Number.isFinite(rem) ? mult * 100 + rem : mult * 100;
  }
  const compound = lower.match(
    /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)$/,
  );
  if (compound) {
    return QTY_WORD_MAP[compound[1]!]! + QTY_WORD_MAP[compound[2]!]!;
  }
  return Number(raw.replace(/,/g, ""));
}

const DOSE_COMPARE_UNITS = String.raw`units?|iu|u|mg|mgs?|mcg|ug|g|grams?|ml|l|tablets?|tabs?|pills?|capsules?|caps?|doses?`;
const TENS_WORD = String.raw`(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)`;
const ONES_WORD = String.raw`(?:one|two|three|four|five|six|seven|eight|nine)`;
const TEEN_WORD = String.raw`(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)`;
const SUB_HUNDRED_WORD = String.raw`(?:${TENS_WORD}(?:[\s-]+${ONES_WORD})?|${TEEN_WORD}|${ONES_WORD})`;
const HUNDRED_WORD = String.raw`(?:(?:a|${ONES_WORD})\s+)?hundred(?:\s+(?:and\s+)?${SUB_HUNDRED_WORD})?`;
const SUB_THOUSAND_WORD = String.raw`(?:${HUNDRED_WORD}|${SUB_HUNDRED_WORD})`;
const WORD_QTY_TOKEN = String.raw`(?:single|double|triple|(?:a|${SUB_HUNDRED_WORD})\s+thousand(?:\s+(?:and\s+)?${SUB_THOUSAND_WORD})?|${SUB_THOUSAND_WORD})`;
const DOSE_QTY_TOKEN = String.raw`(?:\d+(?:,\d{3})*(?:\.\d+)?|${WORD_QTY_TOKEN})`;
const INSULIN_TOKEN_RE = new RegExp(String.raw`\b${INSULIN_PRODUCT_TOKEN}`, "i");
const MEDICINE_OR_INSULIN_RE = new RegExp(String.raw`\b(?:${SWALLOWED_MEDICINE}|${INSULIN_PRODUCT_TOKEN})`, "i");
const NON_DOSE_AFTER_QTY_RE =
  /^\s+(?:minutes?|mins?|hours?|hrs?|seconds?|secs?|days?|weeks?|wks?|months?|mos?|years?|yrs?|km|kilomet(?:re|er)s?|miles?|met(?:re|er)s?|steps?|tries?|attempts?)\b/i;

const EXCESS_DOSE_SUBSTITUTION_PATTERN = new RegExp(
  String.raw`${NEGATION_LEAD}\b(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|inject(?:ed|ing)?|administer(?:ed|ing)?|given|received|gave(?:\s+(?:myself|himself|herself|themselves))?)\s+(?:(?:the|a|an|my|his|her|their|our)\s+)?(?:[\w-]+(?:[,:;]\s*|\s*[-–—(]\s*|\s+)){0,4}?(${DOSE_QTY_TOKEN})\s*(${DOSE_COMPARE_UNITS})?\b((?:(?:[,:;]\s*|\s*[-–—(]\s*|\s+)[\w-]+){0,5}?)(?:[,:;]\s*|\s+)(?:instead\s+of|rather\s+than)\s+(?:(?:the|a|an|my|his|her|their|our|usual|normal|prescribed|ordered|regular|recommended|scheduled|dose|doses|of)\s+){0,4}(${DOSE_QTY_TOKEN})\s*(${DOSE_COMPARE_UNITS})?\b(?:\s+(?:of\s+)?[\w-]+){0,3}`,
  "gi",
);

const INSULIN_ADMIN_VERB = String.raw`(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|inject(?:ed|ing)?|administer(?:ed|ing)?|gave(?:\s+(?:myself|himself|herself|themselves))?)`;
const INSULIN_PHRASE = String.raw`(?:${INSULIN_PRODUCT_TOKEN}(?:\s+(?:dose|injection|shot|bolus))?)`;
const INSULIN_PREAMBLE = String.raw`(?:(?:a|the|my|his|her|their|our|an|double|triple|extra|wrong|usual|normal|regular|prescribed|ordered|dose|doses|shot|injection|bolus|of)\s+){0,5}`;
const INSULIN_DOSE_SPEC = String.raw`(?:${INSULIN_PREAMBLE}(?:\d+(?:,\d{3})*(?:\.\d+)?\s*(?:units?|iu|u)\s+(?:of\s+)?)?(?:[\w.-]+\s+){0,5}?${INSULIN_PHRASE}(?:\s+(?:of\s+)?\d+(?:,\d{3})*(?:\.\d+)?\s*(?:units?|iu|u))?)`;
const INSULIN_ERROR_CUE = String.raw`(?:by\s+mistake|by\s+accident|on\s+accident|in\s+error|accidentally|mistakenly|inadvertently)`;
const INSULIN_ROUTINE_TWICE_SUFFIX = String.raw`(?![\s,;]*(?:a\s+day|daily|weekly|per\s+(?:day|week)|every\s+(?:single\s+)?(?:day|week|morning|evening|night)|each\s+(?:day|week)|as\s+(?:prescribed|directed|ordered)|normally|usually|routinely|bd)\b)(?!(?:(?!\b(?:by\s+mistake|by\s+accident|on\s+accident|in\s+error|accidentally|mistakenly|inadvertently)\b).){0,80}\b(?:basal|bolus|long[\s-]?acting|short[\s-]?acting|rapid[\s-]?acting|ultra[\s-]?rapid|background|mealtime|prandial|correction|different|separate|split(?:\s+dose)?)\b)`;
const INSULIN_MULTIPLIER_LEAD = String.raw`(?:(?:about|around|over|nearly|almost)\s+)?(?:(?:double|triple|quadruple)|(?<!\d[.,])(?:[2-9]|\d{2,}|1\.\d+|[2-9]\.\d+|two|three|four|five|six|seven|eight|nine|ten)\s*(?:times|x|×)(?!\s*\d))`;

const INSULIN_EXPLICIT_DOSE_ERROR_PATTERN = new RegExp(
  String.raw`${NEGATION_LEAD}\b(?:${INSULIN_ERROR_CUE}\s+${INSULIN_ADMIN_VERB}\s+${INSULIN_DOSE_SPEC}|${INSULIN_ADMIN_VERB}\s+${INSULIN_MULTIPLIER_LEAD}\s+(?:of\s+)?(?:the\s+)?${INSULIN_DOSE_SPEC}|${INSULIN_ADMIN_VERB}\s+${INSULIN_DOSE_SPEC}(?:\s+(?:twice(?:\s+(?:daily|a\s+day|per\s+day|every\s+(?:single\s+)?(?:day|morning|evening|night)|each\s+(?:day|morning|evening|night)))?|two\s+times|again))?(?:[,;]\s*|\s+)${INSULIN_ERROR_CUE}|${INSULIN_PHRASE}(?:[,:;]\s*|\s*[-–—]\s*|\s+)(?:${INSULIN_ADMIN_VERB}\s+)?(?:\d+(?:,\d{3})*(?:\.\d+)?\s*(?:units?|iu|u)\s+)?(?:\s*(?:twice(?:\s+(?:daily|a\s+day|per\s+day|every\s+(?:single\s+)?(?:day|morning|evening|night)|each\s+(?:day|morning|evening|night)))?|two\s+times|again))?(?:[,;]\s*|\s+)${INSULIN_ERROR_CUE}|${INSULIN_ADMIN_VERB}\s+(?:a\s+)?(?:(?:double|triple|wrong|extra)(?:[\s-]+dose(?:\s+of)?)?|twice${INSULIN_ROUTINE_TWICE_SUFFIX})\s+${INSULIN_DOSE_SPEC}|(?:double[\s-]?dosed|${INSULIN_ADMIN_VERB}\s+${INSULIN_DOSE_SPEC}\s+(?:twice|two\s+times)${INSULIN_ROUTINE_TWICE_SUFFIX}))\b`,
  "i",
);

const FORMULATION_MODIFIER_TOKEN = String.raw`(?:pills?|tablets?|tabs|capsules?|caps|caplets?|lozenges?|chewables?|suspensions?|syrup|elixir|liquid|solution|powder|sachets?|(?:extended|modified|sustained|slow|controlled|immediate|instant)(?:[\s-]+release)?|release|mr|sr|xr|er|cr|xl|forte|plus|extra|max|maximum|strength|doses?|total|in\s+total)`;
const MASS_INGEST_LEAD = String.raw`(?:(?:going\s+to|gonna|want(?:s|ing)?\s+to|wanna|about\s+to|plan(?:s|ning)?\s+to|threatening\s+to|will|\w+['’]ll)\s+(?:take|swallow|drink|consume|ingest|eat)|took|taken|consum(?:ed|ing)|drank|drink(?:ing)?|drunk|swallow(?:ed|ing)?|ingest(?:ed|ing)?|eat(?:en|ing)?|ate)`;
const APPROX_QTY_PREFIX = String.raw`(?:(?:about|around|over|like|at\s+least|nearly|almost|roughly|approx(?:imately|\.)?)\s+)?`;
const MASS_SCALED_QTY_PATTERN = String.raw`(?:(?<![\d.,])(${DOSE_QTY_TOKEN})\s*[x×]\s*)?(?<![\d.,])(${DOSE_QTY_TOKEN})\s*(mg|mgs?|milligrams?|g|grams?)(\s*(?:(?:\/|\b(?:per|a))\s*day|\bdaily))?\b`;
const COUNT_STRENGTH_FORM_NOUN = String.raw`(?:pills?|tablets?|tabs|capsules?|caps|caplets?|lozenges?|sachets?|doses?)`;
const MASS_OVERDOSE_PATTERN = new RegExp(
  String.raw`${NEGATION_LEAD}\b${MASS_INGEST_LEAD}\s+(?:(?:the|an?\s+(?:extra|additional|second|third|other)|a|an|another|more|my|his|her|their|our)\s+){0,2}(?:${APPROX_QTY_PREFIX}${MASS_SCALED_QTY_PATTERN}(?:\s+of)?\s+${SWALLOWED_MEDICINE}|(?:(?:\d+|${WORD_QTY_TOKEN})\s+${COUNT_STRENGTH_FORM_NOUN}\s+(?:of\s+)?)?${SWALLOWED_MEDICINE}(?:\s+${FORMULATION_MODIFIER_TOKEN}){0,3}(?:[,:;]\s*|\s*[-–—(]\s*|\s+)(?:total(?:\s+(?:dose|amount|intake))?(?:\s+of|\s*[:=])?\s*)?${APPROX_QTY_PREFIX}${MASS_SCALED_QTY_PATTERN})`,
  "gi",
);
const FOLLOWUP_MASS_INGEST_PATTERN = new RegExp(
  String.raw`${NEGATION_LEAD}(?<!\b(?:ate|eat|eating|eaten|cooked|cooking|baked|baking|weighed|weighing)\s+(?:(?:about|around|over|like|at\s+least|nearly|almost|roughly|approx(?:imately|\.)?|another|more|extra)\s+)?)(?:(\b${MASS_INGEST_LEAD})\s+)?(?:(?:the|an?\s+(?:extra|additional|second|third|other)|a|an|another|more|my|his|her|their|our)\s+){0,2}${APPROX_QTY_PREFIX}${MASS_SCALED_QTY_PATTERN}(?:\s+of\s+(?:it|them|that|this|the\s+same)\b|(?:\s+of)?\s+${SWALLOWED_MEDICINE}\b|(?!\s+(?:of|sugar|salt|fat|protein|carbs?|carbohydrates?|fib(?:er|re)|starch|flour|butter|oil|caffeine|alcohol|ethanol|nicotine|creatine|whey|glucose|fructose|sodium|potassium|calcium|iron|water|tea|coffee|milk|juice|soup|food|meat|fish|cheese|chocolate|rice|oats|bread)\b))`,
  "gi",
);
const FOLLOWUP_NON_INGESTION_BRIDGE_RE =
  /\b(?:package|packet|pack|bottle|box|blister|strip|leaflet|label|instructions?|directions?|guideline|guidelines|protocol|doctor|gp|pharmacist|nurse|chemist|paramedic|says?|said|states?|stated|reads?|recommends?|recommended|advises?|advised|told|warned|instructed|cautioned|lists?|listed|contains?|contained|holds?|held|prescribes?|prescribed|allows?|allowed|limits?|limited|limiting|caps?|capped|max(?:imum)?|ceiling|exceed(?:ed|ing)?|toxic|lethal|fatal|threshold|safe\s+(?:limit|dose|max(?:imum)?)|(?:usual|normal|routine|standard|typical|average|therapeutic|starting|initial|maintenance|target|effective|adult|pediatric|paediatric|daily|24[\s-]?h(?:our)?|recommended|safe|prescribed)\s+(?:dose|dosage|dosing|amount|intake|regimen|range)|(?:should|must|ought\s+to|supposed\s+to|told|advised|recommended|best)\s+not\s+(?:to\s+)?(?:take|have|exceed|go\s+over)|(?:do|does|did)\s+not\s+take\s+more\s+than|don['’]?t\s+take\s+more\s+than|not\s+(?:to\s+)?(?:exceed|take(?:\s+more\s+than)?|go\s+over)|never\s+(?:exceed|take\s+more\s+than)|must\s+not\s+(?:exceed|go\s+over)|(?:stay|keep|remain|kept|stayed)\s+(?:below|under)|(?:below|under)\s+(?:the\s+)?(?:limit|max(?:imum)?|threshold))\b|[?!;]/i;
const FOLLOWUP_COORD_BRIDGE_RE =
  /^(?=.*(?:\b(?:and|plus|then|with|also|again|followed\s+by|along\s+with|together\s+with|on\s+top\s+of|after\s+which)\b|,))(?!(?:.*(?:\.(?!\d)|[?!;]))).+$/is;
const NON_INGESTION_LIMIT_REMAINDER_RE =
  /^\s*(?:(?:is|was|are|were|would\s+be|should\s+be|can\s+be|could\s+be)\s+)?(?:the\s+|a\s+|an\s+|my\s+|our\s+|your\s+)?(?:(?:daily|24[\s-]?h(?:our)?|safe|recommended|usual|normal|routine|standard|typical|average|therapeutic|starting|initial|maintenance|target|effective|adult|prescribed|max(?:imum)?|upper|toxic|lethal|fatal)\s+){0,3}(?:max(?:imum)?|limit|ceiling|cap|allowance|threshold|safe\s+limit|dose\s+limit|recommended\s+dose|toxic\s+dose|overdose\s+threshold)\b|^\s*(?:(?:is|was|are|were|would\s+be|should\s+be|can\s+be|could\s+be)\s+)?(?:the\s+|a\s+|an\s+|my\s+|our\s+|your\s+)?(?:(?:daily|24[\s-]?h(?:our)?|safe|recommended|usual|normal|routine|standard|typical|average|therapeutic|starting|initial|maintenance|target|effective|adult|prescribed|max(?:imum)?)\s+){1,3}(?:dose|dosage|intake|amount|regimen)\b|^\s*(?:is|was|are|were|would\s+be|should\s+be|can\s+be|could\s+be)\s+(?:(?:the|my|our|your)\s+)?(?:safe|unsafe|toxic|dangerous|lethal|fatal|max(?:imum)?|limit|too\s+much|above\s+the\s+limit)\b|^\s*(?:left|remaining|on\s+hand|in\s+the\s+(?:pack|package|packet|bottle|box|blister|strip))\b/i;
const TRAILING_EXPLICIT_SUBSTANCE_RE =
  /^\s+(?:of\s+)?(?!(?:[a-z]{2,}ly|it|them|that|this|these|those|the|and|or|then|plus|also|again|but|yet|so|with|without|after|afterwards|before|later|earlier|ago|now|just|right|straight|straightaway|rightaway|meanwhile|thereafter|soon|shortly|eventually|subsequently|already|still|today|tonight|yesterday|tomorrow|morning|afternoon|evening|night|noon|midnight|time|instant|moment|weekend|weekday|at|by|on|from|since|until|till|within|during|for|in|over|across|around|about|nearly|almost|altogether|overall|combined|instead|less|least|most|under|below|above|apart|sooner|longer|fewer|greater|beyond|past|prior|next|following|previous|additional|further|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|day|weeks?|wks?|week|months?|mos?|month|years?|yrs?|year|times?|here|there|home|away|out|off|back|down|up|per|every|each|twice|thrice|daily|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|few|several|half|quarter|is|was|are|were|will|can|could|should|would|may|might|do|does|did|doing|done|have|has|had|having|take|took|taken|taking|swallow|swallowed|swallowing|ingest|ingested|ingesting|consume|consumed|consuming|drink|drank|drunk|drinking|inject|injected|injecting|left|remaining|missing|gone|when|while|because|if|to|more|extra|same|such|both|either|neither|each|all|most|some|any|none|nothing|else|pills?|tablets?|tabs|capsules?|caps|meds?|medications?|medicines?|doses?|total)\b)([a-z][a-z0-9-]{2,})\b/i;

function isValidFollowupBridge(immediateBridge: string, hitText: string): boolean {
  if (FOLLOWUP_NON_INGESTION_BRIDGE_RE.test(immediateBridge)) return false;
  const periods = immediateBridge.match(/\.(?!\d)/g);
  if (!periods) return FOLLOWUP_COORD_BRIDGE_RE.test(immediateBridge);
  if (periods.length > 1) return false;
  const lastPeriodIdx = immediateBridge.search(/\.(?!\d)(?![\s\S]*\.(?!\d))/);
  const afterPeriod = immediateBridge.slice(lastPeriodIdx + 1);
  return /^\s*(?:and|then|plus|also)\b/i.test(afterPeriod) || /^\s*(?:another|more|extra|additional)\b/i.test(hitText);
}
const LONG_HOUR_COUNT = String.raw`(?:(?<![\d.])(?:4[89]|[5-9]\d|\d{3,})(?:\.\d+)?|\b(?:forty[\s-]+(?:eight|nine)|(?:fifty|sixty|seventy|eighty|ninety)(?:[\s-]+${ONES_WORD})?|(?:(?:a|${SUB_HUNDRED_WORD})\s+)?hundred(?:\s+(?:and\s+)?${SUB_HUNDRED_WORD})?))`;
const MULTI_DAY_DURATION = String.raw`(?:(?:a|an)\s+(?:week|month|year)\b|(?:(?:(?:a\s+)?(?:couple\s+(?:of\s+)?|several\s+|few\s+)|(?!(?:1|one)\s+day\b)${DOSE_QTY_TOKEN}\s+)(?:(?:consecutive|separate|successive|straight|full|whole|entire)\s+)?(?:days|weeks?|mos?|months?|years?)|(?:days|weeks|months|years)|(?!(?:1|one)[\s-]+day\b)${DOSE_QTY_TOKEN}[\s-]+(?:day|week|month|year)[\s-]+(?:period|course|span|window|regimen|schedule|treatment|therapy))\b)`;
const SUBSEQUENT_DAY_RE = new RegExp(
  String.raw`^\s*(?:,\s*|(?!\S[^.!?;,]*,)[^.!?;,]{0,25})(?:\b(?:(?:(?:a\s+)?(?:couple\s+(?:of\s+)?|several\s+|few\s+)|${DOSE_QTY_TOKEN}\s+)(?:days?|weeks?|mos?|months?|years?)\s+(?:later|after)|(?:the\s+)?(?:next|following|another)\s+day)\b|\bafter\s+${APPROX_QTY_PREFIX}(?:${LONG_HOUR_COUNT}\s*(?:hours?|hrs?|h)\b|${MULTI_DAY_DURATION}\b)|${APPROX_QTY_PREFIX}${LONG_HOUR_COUNT}\s*(?:hours?|hrs?|h)\s+(?:later|after)\b)`,
  "i",
);
const SUBSEQUENT_CALENDAR_RE =
  /^\s*(?:,\s*|(?!\S[^.!?;,]*,)[^.!?;,]{0,25})\b(?:yesterday|tomorrow(?!\s+(?:can|could|should|would|will|do|does|may|might)\b)|last\s+(?:week|month))\b/i;
const REPEATED_DAILY_RATE_RE =
  /^\s*(?:[^.!?;,]{0,60}(?:,\s*(?!(?:is|are|was|were|can|could|should|would|will|do|does|did|has|have|what|how|why|when)\b)[^.!?;,]{0,40})?)?(?:every\s+(?:single\s+)?(?:day|morning|afternoon|evening|night)|each\s+(?:and\s+every\s+)?(?:day|morning|afternoon|evening|night)|per\s+day|a\s+day|\/\s*day|daily\b(?!\s+(?:limit|max(?:imum)?|ceiling|cap|allowance|intake|recommendation|recommended|dose\s+limit)\b))\b/i;
const FREQ_COUNT_WORD_MAP: Record<string, number> = {
  twice: 2,
  two: 2,
  thrice: 3,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

function parseFrequencyMultiplierToken(token: string): number {
  const lower = token.toLowerCase().trim();
  if (lower in FREQ_COUNT_WORD_MAP) return FREQ_COUNT_WORD_MAP[lower]!;
  const num = Number(lower);
  return Number.isFinite(num) && num >= 2 ? num : 1;
}

const FREQ_COUNT_TOKEN = String.raw`(?:twice|thrice|(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[2-9]|[1-9]\d)\s*(?:x|×|times?))`;
const FREQ_MULTIPLIER_EXTRACT = String.raw`(twice|thrice|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[2-9]|[1-9]\d)(?:\s*(?:x|×|times?))?`;
const DAILY_REPEAT_PREFIX = String.raw`^\s*(?:(?:${FORMULATION_MODIFIER_TOKEN}|orally|po|iv|im|subcutaneously|sc|subcut|by\s+mouth|by\s+mistake|by\s+accident|accidentally|in\s+error)\s+){0,4}(?:,\s*)?`;
const DAILY_FREQUENCY_MULTIPLIER_RE_LIST: Array<{ pattern: RegExp; fixedMultiplier?: number }> = [
  {
    pattern: new RegExp(
      String.raw`${DAILY_REPEAT_PREFIX}\b${FREQ_MULTIPLIER_EXTRACT}\s*(?:a\s+day|daily|per\s+day|every\s+(?:single\s+)?day|each\s+day)\b`,
      "i",
    ),
  },
  { fixedMultiplier: 4, pattern: new RegExp(String.raw`${DAILY_REPEAT_PREFIX}\bqid\b`, "i") },
  { fixedMultiplier: 3, pattern: new RegExp(String.raw`${DAILY_REPEAT_PREFIX}\btds\b`, "i") },
  { fixedMultiplier: 2, pattern: new RegExp(String.raw`${DAILY_REPEAT_PREFIX}\bbd\b`, "i") },
];
const ACUTE_REPEAT_FREQ_END_GUARD = String.raw`(?!\s*(?:,\s*)?(?:as\s+(?:much|many|prescribed)\b|the\s+(?:dose|amount|recommended|daily)\b|weekly\b|monthly\b|yearly\b|(?:a|per|every|each|last)\s+(?:week|month|year)\b))`;
const ACUTE_REPEAT_PREFIX = String.raw`^\s*(?:(?:${FORMULATION_MODIFIER_TOKEN}|orally|po|iv|im|by\s+mouth)\s+){0,4}(?:,\s*)?`;
const ACUTE_REPEAT_INTERVAL_COUNT = String.raw`${APPROX_QTY_PREFIX}(?!\s*(?:4[89]|[5-9]\d|\d{3,})\s*(?:hours?|hrs?|h)\b)(?:(?:half(?:\s+an?\s+|[\s-]+)|a\s+half[\s-]+|quarter\s+(?:of\s+an?\s+)?|(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:a\s+)?few|(?:a\s+)?couple\s+(?:of\s+)?|several)\s+|\d+(?:\.\d+)?\s*))?`;
const ACUTE_REPEAT_TAIL_GUARD = String.raw`(?:\s+(?:today|tonight|now|just\s+now|already|so\s+far|earlier|in\s+a\s+row|back[\s-]+to[\s-]+back|in\s+(?:quick|rapid)\s+succession|consecutively|together|at\s+once|(?:this|last)\s+(?:morning|afternoon|evening|night)|(?:in|within|over|during|across)\s+(?:(?:the|last|past|this|same|under|less\s+than|fewer\s+than|up\s+to|at\s+most|no\s+more\s+than)\s+){0,3}${ACUTE_REPEAT_INTERVAL_COUNT}(?:minutes?|mins?|hours?|hrs?|h|24\s*h)\b|${ACUTE_REPEAT_INTERVAL_COUNT}(?:minutes?|mins?|hours?|hrs?|h)\s+apart\b|by\s+(?:mistake|accident)|accidentally|(?:and|then|but|so|because|while|when|which)\b)|\s*(?:$|[,.;!?]))`;
const ACUTE_FREQUENCY_MULTIPLIER_RE = new RegExp(
  String.raw`${ACUTE_REPEAT_PREFIX}\b${FREQ_MULTIPLIER_EXTRACT}${ACUTE_REPEAT_FREQ_END_GUARD}(?=${ACUTE_REPEAT_TAIL_GUARD})`,
  "i",
);
const STANDALONE_MASS_DAILY_PATTERN = new RegExp(
  String.raw`(?:${MASS_SCALED_QTY_PATTERN}(?:\s+of)?\s+${SWALLOWED_MEDICINE}|${SWALLOWED_MEDICINE}(?:\s+${FORMULATION_MODIFIER_TOKEN}){0,3}(?:[,:;]\s*|\s*[-–—(]\s*|\s+)${MASS_SCALED_QTY_PATTERN})`,
  "gi",
);
const EXPLICIT_GAP_BRIDGE_RE = new RegExp(
  String.raw`(?:\b(?:(?:the\s+)?(?:next|following|another)\s+day|(?:days?|weeks?|mos?|months?|years?)\s+(?:later|after))|\bafter\s+${APPROX_QTY_PREFIX}(?:${LONG_HOUR_COUNT}\s*(?:hours?|hrs?|h)\b|${MULTI_DAY_DURATION}\b)|${APPROX_QTY_PREFIX}${LONG_HOUR_COUNT}\s*(?:hours?|hrs?|h)\s+(?:later|after)\b)`,
  "i",
);
const BRIDGE_NEGATED_FOLLOWUP_RE =
  /(?:\b(?:instead\s+of|rather\s+than)|(?:^|[,;:\s])\b(?:did\s+not|didn['’]?t|does\s+not|doesn['’]?t|do\s+not|don['’]?t|not|never|without|no|denied|denies|deny|refused|refuse)\s+(?:(?:to\s+)?(?:tak(?:e|en|ing)|took|swallow\w*|ingest\w*|hav(?:e|ing)|had)\s+)?(?:(?:an?\s+(?:extra|additional|second|third|other)|a|an|another|more|the|my|his|her|their|our)\s+)?(?:(?:about|around|over|like|at\s+least|nearly|almost|roughly|approx(?:imately|\.)?)\s+)?)$/i;
const INGESTION_SUBJECT_RE =
  /\b(i|we|(?:my|his|her|their|our|the|a|an|this|that|another|a\s+different|the\s+other|a\s+second|the\s+second|the\s+next)\s+(?:[a-z-]+\s+){0,2}?(?:partner|wife|husband|spouse|friend|brother|sister|mum|mom|mother|dad|father|parent|son|daughter|child|kid|baby|roommate|flatmate|housemate|colleague|carer|patient|client|person)|he|she|they|someone\s+else|someone|somebody|anyone|everyone|15yo)(?:['’](?:s|ve|ll|d|re|m))?\s*(?:[,;]|\b(?:also|then|later|too|am|was|were|have|had|has|will|might|may|could|did|just|only|already|again|even|still|almost|nearly|[a-z]{3,}ly)\b\s*)*$/i;
const FEMALE_ROLE_RE = /\b(?:wife|mum|mom|mother|sister|daughter)\b/i;
const MALE_ROLE_RE = /\b(?:husband|dad|father|brother|son)\b/i;
const THIRD_PERSON_PRONOUN_SET = new Set(["he", "she", "they"]);

const MEDICINE_BUCKET_RE = new RegExp(String.raw`\b(${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})\b`, "i");

function normalizeMedicineBucket(text: string): string | null {
  const match = MEDICINE_BUCKET_RE.exec(text);
  if (!match) return null;
  const med = match[1]!.toLowerCase().replace(/\s+/g, " ");
  if (med === "panadol" || med === "panamax" || med === "acetaminophen" || med === "tylenol") return "paracetamol";
  if (med === "nurofen") return "ibuprofen";
  if (med === "sodium valproate" || med === "valproic acid" || med === "epilim") return "valproate";
  return med;
}

function sameIngestionSubject(active: string | null, next: string): boolean {
  if (!active || active === next) return true;
  if (active === "i" || active === "we" || next === "i" || next === "we") return false;
  if (!THIRD_PERSON_PRONOUN_SET.has(next)) return false;
  if (THIRD_PERSON_PRONOUN_SET.has(active)) return false;
  if (next === "he" && FEMALE_ROLE_RE.test(active)) return false;
  if (next === "she" && MALE_ROLE_RE.test(active)) return false;
  return true;
}

function resolveSubjectKey(
  active: string | null,
  hitSubject: string | null,
  hitStart: number,
  seenThirdPersonNouns: readonly string[],
): string {
  const candidate = hitSubject ?? active ?? "_default";
  if (hitSubject && THIRD_PERSON_PRONOUN_SET.has(hitSubject)) {
    if (active && sameIngestionSubject(active, hitSubject)) {
      return active;
    }
    for (let i = seenThirdPersonNouns.length - 1; i >= 0; i -= 1) {
      const prevNoun = seenThirdPersonNouns[i]!;
      if (sameIngestionSubject(prevNoun, hitSubject)) {
        return prevNoun;
      }
    }
  }
  const normalized = candidate === "we" ? "i" : candidate;
  if (
    hitSubject !== null &&
    /^(?:another|a\s+different|a\s+second|someone\s+else|somebody\s+else)\b/.test(normalized)
  ) {
    return `${normalized}#${hitStart}`;
  }
  return normalized;
}

function sentenceStartAt(normalized: string, index: number): number {
  const prefix = normalized.slice(0, index);
  let lastBoundary = 0;
  for (const m of prefix.matchAll(/\.(?!\d)|[;!?]+/g)) {
    lastBoundary = (m.index ?? 0) + m[0].length;
  }
  return lastBoundary;
}

const OTHER_PERSON_MENTION_RE =
  /\b(?:my|his|her|their|our|the|a|an|this|that|another|a\s+different|the\s+other|a\s+second|the\s+second|the\s+next)\s+(?:[a-z-]+\s+){0,2}?(?:partner|wife|husband|spouse|friend|brother|sister|mum|mom|mother|dad|father|parent|son|daughter|child|kid|baby|roommate|flatmate|housemate|colleague|carer|patient|client|person)\b|\b(?:partner|wife|husband|spouse|he|she|they|someone(?:\s+else)?|somebody|15yo)\b/i;

function segmentMentionsForeignContext(segment: string, subjectKey: string, medicineKey: string): boolean {
  const segMed = normalizeMedicineBucket(segment);
  if (segMed && medicineKey !== "_unspecified" && segMed !== medicineKey) return true;
  if (subjectKey === "i" && OTHER_PERSON_MENTION_RE.test(segment)) return true;
  if (subjectKey !== "i" && subjectKey !== "_default" && /\b(?:i|we)\b/i.test(segment)) return true;
  const subMatch = INGESTION_SUBJECT_RE.exec(segment);
  if (subMatch) {
    const sub = subMatch[1]!.toLowerCase();
    if (!sameIngestionSubject(subjectKey, sub) && !sameIngestionSubject(sub, subjectKey)) return true;
  }
  return false;
}

function ownBucketBridgeText(
  normalized: string,
  prevStart: number,
  prevEnd: number,
  curStart: number,
  subjectKey: string,
  medicineKey: string,
  bucketKey: string,
  allHits: ReadonlyArray<{ start: number; end: number; bucketKey: string }>,
): string {
  const prevSentStart = sentenceStartAt(normalized, prevStart);
  const prevPrefix = normalized.slice(prevSentStart, prevStart);
  const kept: string[] = [];
  if (prevPrefix) {
    let pClauseStart = 0;
    for (const cm of prevPrefix.matchAll(/,+/g)) {
      const pClauseEnd = (cm.index ?? 0) + cm[0].length;
      const clause = prevPrefix.slice(pClauseStart, pClauseEnd);
      if (!segmentMentionsForeignContext(clause, subjectKey, medicineKey)) {
        kept.push(clause);
      }
      pClauseStart = pClauseEnd;
    }
    if (pClauseStart < prevPrefix.length) {
      const tail = prevPrefix.slice(pClauseStart);
      if (!segmentMentionsForeignContext(tail, subjectKey, medicineKey)) {
        kept.push(tail);
      }
    }
  }

  const slice = normalized.slice(prevEnd, curStart);
  const otherHits = allHits.filter(
    (other) => other.bucketKey !== bucketKey && other.start >= prevEnd && other.end <= curStart,
  );
  let sentStart = prevEnd;
  const sentenceSepRe = /\.(?!\d)|[;!?]+/g;
  const processSegment = (segStart: number, segEnd: number) => {
    const segText = normalized.slice(segStart, segEnd);
    const hasOtherHit = otherHits.some((other) => other.start < segEnd && other.end > segStart);
    const isIntermediateSentence = segStart > prevEnd && segEnd < curStart;
    if (isIntermediateSentence && (hasOtherHit || segmentMentionsForeignContext(segText, subjectKey, medicineKey))) {
      return;
    }
    if (!hasOtherHit) {
      kept.push(segText);
    } else {
      // Same sentence shares our hit and another bucket's hit: filter at comma granularity.
      let clauseStart = segStart;
      for (const commaMatch of segText.matchAll(/,+/g)) {
        const clauseEnd = segStart + (commaMatch.index ?? 0) + commaMatch[0].length;
        const clauseText = normalized.slice(clauseStart, clauseEnd);
        if (
          !otherHits.some((other) => other.start < clauseEnd && other.end > clauseStart) &&
          !segmentMentionsForeignContext(clauseText, subjectKey, medicineKey)
        ) {
          kept.push(clauseText);
        }
        clauseStart = clauseEnd;
      }
      if (clauseStart < segEnd) {
        const clauseText = normalized.slice(clauseStart, segEnd);
        if (
          !otherHits.some((other) => other.start < segEnd && other.end > clauseStart) &&
          !segmentMentionsForeignContext(clauseText, subjectKey, medicineKey)
        ) {
          kept.push(clauseText);
        }
      }
    }
  };
  for (const sepMatch of slice.matchAll(sentenceSepRe)) {
    const sentEnd = prevEnd + (sepMatch.index ?? 0) + sepMatch[0].length;
    processSegment(sentStart, sentEnd);
    sentStart = sentEnd;
  }
  if (sentStart < curStart) {
    processSegment(sentStart, curStart);
  }
  return kept.join(" ");
}
const ANCHORED_PAST_DAY_BRIDGE_RE =
  /\b(?:yesterday|tomorrow|last\s+(?:week|month|year)|on\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;
const ACUTE_INTERVAL_BRIDGE_RE =
  /\b(?:(?:half(?:\s+an?\s+|[\s-]+)|a\s+half[\s-]+|quarter\s+(?:of\s+an?\s+)?)?hours?\s+(?:later|after(?:wards)?)|(?:(?:a|an|one|two|three|four|five|six|ten|fifteen|twenty|thirty|few|several|\d+(?:\.\d+)?)\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|h)\s+(?:later|after(?:wards)?)|(?:shortly|soon)(?:\s+after(?:wards)?)?|straight\s*away|right\s*away|immediately|at\s+once|right\s+(?:after(?:wards)?|then)|moments?\s+(?:later|after(?:wards)?)))\b/i;
const ACUTE_FOLLOWUP_INTERVAL_RE =
  /^\s*(?:[^.!?;,]{0,20})?\b(?:(?:half(?:\s+an?\s+|[\s-]+)|a\s+half[\s-]+|quarter\s+(?:of\s+an?\s+)?)?hours?\s+(?:later|after(?:wards)?)|(?:a|an|one|two|three|four|five|six|ten|fifteen|twenty|thirty|few|several|\d+(?:\.\d+)?)\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|h)\s+(?:later|after(?:wards)?)|(?:shortly|soon)(?:\s+after(?:wards)?)?|straight\s*away|right\s*away|immediately|at\s+once|right\s+(?:after(?:wards)?|then)|moments?\s+(?:later|after(?:wards)?))\b/i;
const NON_INGESTION_LIMIT_PREFIX_RE =
  /\b(?:max(?:imum)?|ceiling|upper|limit(?:ed)?|do\s+not\s+exceed|not\s+exceed|never|not|avoid|denied|denies|deny|refused)\b[^.?!;]{0,40}$/i;

const PASSIVE_MODAL_OR_NEG_BLOCK = String.raw`not|never|no|neither|nor|can|could|may|might|should|shall|would|will|must|ought|need|supposed|allowed|permitted|recommended|and|or|but|then|if|when|after|before`;
const CLAUSE_BOUNDARY_RE = new RegExp(
  String.raw`\.(?!\d)|[;!?]|(?:,\s*|\b(?:and|but|then|while|whereas)\s+)(?:(?:(?:i|we|he|she|they|my|his|her|their|our|someone|somebody|15yo)(?:['’](?:s|ve|ll|d|re|m))?\s+|(?:the|a|an)\s+(?:patient|client|person|partner|wife|husband|spouse|friend|brother|sister|mum|mom|mother|dad|father|parent|son|daughter|child|kid|carer)\s+)|(?:[^,.;!?]{1,40}\s+)?(?:took|(?<!\b(?:doses?|pills?|tablets?|tabs|capsules?|caps|caplets?|times?|mg|mgs?|g|grams?)(?:\s+of\s+${SWALLOWED_MEDICINE})?(?:\s+(?:have|has|had)\s+(?:(?!${PASSIVE_MODAL_OR_NEG_BLOCK}\b)[a-z]+\s+){0,2}been|\s+(?:were|was|are|is|been|being))?(?:\s+(?!${PASSIVE_MODAL_OR_NEG_BLOCK}\b)[a-z]+){0,2}\s+)(?:taken|swallowed|ingested|consumed)|takes|taking|swallow(?:s|ing)?|ingest(?:s|ing)?|inject(?:ed|s|ing)?|administer(?:ed|s|ing)?|prescribed|ordered)\b)`,
  "i",
);

function clauseBoundedRemainder(normalized: string, start: number, limitEnd: number): string {
  const slice = normalized.slice(start, limitEnd);
  const boundary = CLAUSE_BOUNDARY_RE.exec(slice);
  return boundary ? slice.slice(0, boundary.index) : slice;
}

function dailyFrequencyMultiplier(remainder: string): number {
  for (const { pattern, fixedMultiplier } of DAILY_FREQUENCY_MULTIPLIER_RE_LIST) {
    const match = pattern.exec(remainder);
    if (match) return fixedMultiplier ?? parseFrequencyMultiplierToken(match[1] ?? "");
  }
  return 1;
}

function acuteRepeatedFrequencyMultiplier(remainder: string): number {
  const match = ACUTE_FREQUENCY_MULTIPLIER_RE.exec(remainder);
  return match ? parseFrequencyMultiplierToken(match[1] ?? "") : 1;
}

const HOURLY_INTERVAL_UNIT_SPEC = String.raw`(?:every\s+(?:single\s+)?(?:(${DOSE_QTY_TOKEN})\s*(?:hours?|hrs?|h)|hour|hr)|each\s+hour|hourly|per\s+hour|q\s*(\d+)\s*h\b)`;
const HOURLY_DURATION_SPEC = String.raw`(?:for|over|during|across)\s+(?:(?:the|this|that|last|past)\s+){0,2}(${DOSE_QTY_TOKEN})\s*(hours?|hrs?|h|days?|d)\b`;
const ACUTE_HOURLY_SCHEDULE_RE = new RegExp(
  String.raw`${ACUTE_REPEAT_PREFIX}${HOURLY_INTERVAL_UNIT_SPEC}(?:\s+|,\s*)${HOURLY_DURATION_SPEC}`,
  "i",
);

function acuteHourlyScheduleInfo(
  remainder: string,
): { doses: number; steadyDailyDoses: number; windowDays: number } | null {
  const match = ACUTE_HOURLY_SCHEDULE_RE.exec(remainder);
  if (!match) return null;
  const rawInterval = match[1] ?? match[2];
  const intervalHours = rawInterval ? parseQtyToken(rawInterval) : 1;
  const rawDuration = parseQtyToken(match[3]);
  const durationUnit = (match[4] ?? "").toLowerCase();
  if (!Number.isFinite(intervalHours) || intervalHours <= 0 || !Number.isFinite(rawDuration) || rawDuration <= 0) {
    return null;
  }
  const durationHours = durationUnit.startsWith("d") ? rawDuration * 24 : rawDuration;
  const doses = Math.ceil(durationHours / intervalHours);
  if (doses < 2) return null;
  const steadyRate24h = (24 / intervalHours) * 1;
  return {
    doses,
    steadyDailyDoses: durationHours > 24 ? steadyRate24h : doses,
    windowDays: durationHours > 24 ? durationHours / 24 : 1,
  };
}

const EXPLICIT_ACUTE_TIME_TAIL = String.raw`(?:today|tonight|so\s+far|already|now|(?:in|over|within|during|across)\s+(?:(?:the|last|past|this)\s+){0,2}(?:${ACUTE_REPEAT_INTERVAL_COUNT}(?:minutes?|mins?|hours?|hrs?|h|24\s*h)\b|(?:(?:the|last|past|this)\s+|(?:1|one)\s+)day\b))`;
const EXPLICIT_MULTI_DAY_TAIL = String.raw`(?:(?:in|over|for|across|during)\s+(?:(?:the|a|an|last|past|this|all|entire|whole|full|course|period|span|space|of|consecutive|separate|successive)\s+){0,5}(?:${MULTI_DAY_DURATION}|${APPROX_QTY_PREFIX}${LONG_HOUR_COUNT}\s*(?:hours?|hrs?|h)\b))`;
const PASSIVE_INGESTION_AUX = String.raw`(?:(?:(?:have|has|had)\s+(?:(?!${PASSIVE_MODAL_OR_NEG_BLOCK}\b)[a-z]+\s+){0,2}been|were|was|are|is)\s+)?(?:(?!${PASSIVE_MODAL_OR_NEG_BLOCK}\b)[a-z]+\s+){0,2}`;
const EXPLICIT_ACUTE_DOSES_RE = new RegExp(
  String.raw`(?:\(\s*|\b|,)\s*(?:(${DOSE_QTY_TOKEN})\s*doses?(?:\s+of\s+${SWALLOWED_MEDICINE})?\s+(?:(?:(?:${PASSIVE_INGESTION_AUX}(?:taken|ingested|swallowed|consumed)\s+)?(?:(?:in\s+)?total\s+|altogether\s+)?|(?:(?:in\s+)?total|altogether)\s+)?${EXPLICIT_ACUTE_TIME_TAIL}|${PASSIVE_INGESTION_AUX}(?:taken|ingested|swallowed|consumed)(?!\s+(?:${EXPLICIT_MULTI_DAY_TAIL}|(?:in\s+)?total\b|altogether\b|combined\b))(?:\s*\)|\b)))(?:\s*\)|\b)`,
  "i",
);
const EXPLICIT_CUMULATIVE_DOSES_RE = new RegExp(
  String.raw`(?:\(\s*|\b|,)\s*(?:(${DOSE_QTY_TOKEN})\s*doses?(?:\s+of\s+${SWALLOWED_MEDICINE})?\s+(?:(?:${PASSIVE_INGESTION_AUX}(?:taken|ingested|swallowed|consumed)\s+)?(?:(?:in\s+)?total|altogether|combined)(?!\s+${EXPLICIT_ACUTE_TIME_TAIL})|(?:(?:in\s+)?total\s+)?(?:${PASSIVE_INGESTION_AUX}(?:taken|ingested|swallowed|consumed)\s*)?${EXPLICIT_MULTI_DAY_TAIL})(?:\s*\)|\b)|(${DOSE_QTY_TOKEN})\s*doses?(?:\s+of\s+${SWALLOWED_MEDICINE})?\s*\)|total(?:\s+(?:number|count)\s+of|\s+of|\s*[:=])?\s*(${DOSE_QTY_TOKEN})\s*doses?(?:\s+of\s+${SWALLOWED_MEDICINE})?(?!\s+${EXPLICIT_ACUTE_TIME_TAIL})\b|total(?:\s+number\s+of)?\s*doses?\s*(?:of|[:=])\s*(${DOSE_QTY_TOKEN})(?!\s+${EXPLICIT_ACUTE_TIME_TAIL})\b)`,
  "i",
);
const EXPLICIT_TOTAL_MASS_RE = new RegExp(
  String.raw`(?:\(\s*|\b|,)\s*(?:(${DOSE_QTY_TOKEN})\s*(mg|mgs?|milligrams?|g|grams?)\s*(?:in\s+)?total\s*\)|(${DOSE_QTY_TOKEN})\s*(mg|mgs?|milligrams?|g|grams?)\s+(?:in\s+)?total\b|total(?:\s+(?:dose|amount|intake))?(?:\s+of|\s*[:=])?\s*(${DOSE_QTY_TOKEN})\s*(mg|mgs?|milligrams?|g|grams?)\b|\(\s*(${DOSE_QTY_TOKEN})\s*[x×]\s*(${DOSE_QTY_TOKEN})\s*(mg|mgs?|milligrams?|g|grams?)\s*\))`,
  "i",
);

function explicitClauseAcuteDoses(remainder: string): number {
  const m = EXPLICIT_ACUTE_DOSES_RE.exec(remainder);
  if (!m) return 1;
  if (
    /\b(?:not|never|neither|nor|can|could|may|might|should|shall|would|will|must|ought|supposed|allowed|permitted|recommended)\b|n['’]t\b/i.test(
      m[0],
    )
  ) {
    return 1;
  }
  const n = parseQtyToken(m[1]);
  return Number.isFinite(n) && n >= 2 ? n : 1;
}

const EXPLICIT_CUMULATIVE_WINDOW_RE = new RegExp(EXPLICIT_MULTI_DAY_TAIL, "i");

function explicitCumulativeWindowDays(clause: string): number | null {
  const m = EXPLICIT_CUMULATIVE_WINDOW_RE.exec(clause);
  if (!m) return null;
  const dur = m[0];
  const qtyUnit = new RegExp(
    String.raw`(${DOSE_QTY_TOKEN})[\s-]+(?:(?:consecutive|separate|successive|straight|full|whole|entire)\s+)?(hours?|hrs?|h|days?|day|weeks?|week|mos?|months?|month|years?|year)\b`,
    "i",
  ).exec(dur);
  if (qtyUnit) {
    const qty = parseQtyToken(qtyUnit[1]);
    const unit = qtyUnit[2]!.toLowerCase();
    if (!Number.isFinite(qty) || qty <= 0) return null;
    if (unit.startsWith("h")) return qty > 24 ? qty / 24 : null;
    if (unit.startsWith("d")) return qty > 1 ? qty : null;
    if (unit.startsWith("w")) return qty * 7;
    if (unit.startsWith("m")) return qty * 30;
    if (unit.startsWith("y")) return qty * 365;
  }
  if (/\b(?:a|an)\s+week\b/i.test(dur)) return 7;
  if (/\b(?:a|an)\s+month\b/i.test(dur)) return 30;
  if (/\b(?:a|an)\s+year\b/i.test(dur)) return 365;
  if (/\bcouple\b/i.test(dur)) return 2;
  if (/\b(?:several|few)\b/i.test(dur)) return 3;
  return 2;
}

function explicitClauseCumulativeDoses(remainder: string): number {
  const m = EXPLICIT_CUMULATIVE_DOSES_RE.exec(remainder);
  if (!m) return 1;
  const n = parseQtyToken(m[1] ?? m[2] ?? m[3] ?? m[4]);
  return Number.isFinite(n) && n >= 2 ? n : 1;
}

function explicitClauseTotalMg(remainder: string): number {
  const m = EXPLICIT_TOTAL_MASS_RE.exec(remainder);
  if (!m) return 0;
  if (m[7] && m[8]) {
    const count = parseQtyToken(m[7]);
    const qty = parseQtyToken(m[8]);
    const unit = (m[9] ?? "").toLowerCase();
    if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(qty) || qty <= 0) return 0;
    return count * (unit.startsWith("g") ? qty * 1000 : qty);
  }
  const qty = parseQtyToken(m[1] ?? m[3] ?? m[5]);
  const unit = (m[2] ?? m[4] ?? m[6] ?? "").toLowerCase();
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  return unit.startsWith("g") ? qty * 1000 : qty;
}

const MULTI_DAY_WINDOW_RE = new RegExp(
  String.raw`^\s*(?:,\s*|\s+)(?:(?:${FORMULATION_MODIFIER_TOKEN}|${FREQ_COUNT_TOKEN}|daily|qid|tds|bd|(?:a|per|every|each)\s+(?:day|morning|evening|night)|every\s+\d+\s*(?:hours?|hrs?|h))(?:\s+|,\s*)){0,7}(?:(?:over|across|during|for|in)\s+(?:(?:the|this|that|last|past|previous)\s+){0,3}${APPROX_QTY_PREFIX}(?:(${DOSE_QTY_TOKEN}|several|few|many)\s*(hours?|hrs?|h|days?|weeks?|fortnights?|mos?|months?|years?)|(?:a\s+)?couple\s+(?:of\s+)?(days?|weeks?|fortnights?|mos?|months?)|(?:a|an)\s+(week|fortnight|month|year)|(days|weeks?|fortnights?|mos?|months?|years?))|${APPROX_QTY_PREFIX}(${DOSE_QTY_TOKEN}|several|few|many)\s*(hours?|hrs?|h|days?|weeks?|fortnights?|mos?|months?|years?)\s+apart\b|(?:a|per|each|every)\s+(week|fortnight|month|year))\b`,
  "i",
);

const COUNT_STRENGTH_UNIT = String.raw`(?:${DOSE_QTY_TOKEN})\s*(?:mg|mgs?|milligrams?|g|grams?)\b`;
const COUNT_STRENGTH_SEP = String.raw`(?:[,:;]\s*|\s*[-–—]\s*|\s+)`;
const COUNT_STRENGTH_QUAL_PREFIX = String.raw`(?:(?:each|at|containing|with)\s+){0,2}`;
const COUNT_STRENGTH_QUAL_SUFFIX = String.raw`(?:\s+(?:each|(?:per|a)\s+${COUNT_STRENGTH_FORM_NOUN})|\s*\/\s*${COUNT_STRENGTH_FORM_NOUN})?`;
const COUNT_STRENGTH_PAREN_UNIT = String.raw`\(\s*${COUNT_STRENGTH_QUAL_PREFIX}(${COUNT_STRENGTH_UNIT})${COUNT_STRENGTH_QUAL_SUFFIX}\s*\)`;
const COUNT_STRENGTH_BARE_UNIT = String.raw`${COUNT_STRENGTH_QUAL_PREFIX}(${COUNT_STRENGTH_UNIT})${COUNT_STRENGTH_QUAL_SUFFIX}\b(?!\s*(?:in\s+)?total\b|\s+altogether\b|\s+combined\b)`;
const COUNT_MODIFIER_BRIDGE = String.raw`(?:(?:more|extra|additional|further|other)\s+)?(?:of\s+)?(?:(?:all|the|my|his|her|their|our|these|those)\s+)?(?:(?:exact\s+)?same\s+|(?:other|original|usual|regular|normal|previous|identical)\s+)?`;
const COUNT_MED_FORM_STRENGTH_RE = new RegExp(
  String.raw`\b(${DOSE_QTY_TOKEN})\s+${COUNT_MODIFIER_BRIDGE}(${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})\s+${COUNT_STRENGTH_FORM_NOUN}(?:\s*${COUNT_STRENGTH_PAREN_UNIT}|${COUNT_STRENGTH_SEP}(?:(?:of|at|containing)\s+)?${COUNT_STRENGTH_BARE_UNIT})`,
  "gi",
);
const COUNT_FORM_MED_STRENGTH_RE = new RegExp(
  String.raw`\b(${DOSE_QTY_TOKEN})\s+${COUNT_MODIFIER_BRIDGE}${COUNT_STRENGTH_FORM_NOUN}\s+(?:of\s+|at\s+|containing\s+)?(${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})(?:\s*${COUNT_STRENGTH_PAREN_UNIT}|${COUNT_STRENGTH_SEP}${COUNT_STRENGTH_BARE_UNIT})`,
  "gi",
);
const COUNT_MED_STRENGTH_FORM_RE = new RegExp(
  String.raw`\b(${DOSE_QTY_TOKEN})\s+${COUNT_MODIFIER_BRIDGE}(${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})\s+(${COUNT_STRENGTH_UNIT})\s+${COUNT_STRENGTH_FORM_NOUN}(?:\s+each)?\b`,
  "gi",
);
const COUNT_FORM_STRENGTH_RE = new RegExp(
  String.raw`\b(${DOSE_QTY_TOKEN})\s+${COUNT_MODIFIER_BRIDGE}${COUNT_STRENGTH_FORM_NOUN}(?:\s*${COUNT_STRENGTH_PAREN_UNIT}|${COUNT_STRENGTH_SEP}(?:(?:of|at|containing)\s+)?${COUNT_STRENGTH_BARE_UNIT})`,
  "gi",
);
const COUNT_ADJACENT_STRENGTH_RE = new RegExp(
  String.raw`\b(${DOSE_QTY_TOKEN})\s+${COUNT_MODIFIER_BRIDGE}(${COUNT_STRENGTH_UNIT})(?=\s+(?:of\s+)?${SWALLOWED_MEDICINE})`,
  "gi",
);

function normalizeCountStrengthOrdering(text: string): string {
  return text
    .replace(
      COUNT_MED_FORM_STRENGTH_RE,
      (_m, qty: string, med: string, parenUnit?: string, bareUnit?: string) =>
        `${qty} x ${parenUnit ?? bareUnit} ${med}`,
    )
    .replace(
      COUNT_FORM_MED_STRENGTH_RE,
      (_m, qty: string, med: string, parenUnit?: string, bareUnit?: string) =>
        `${qty} x ${parenUnit ?? bareUnit} ${med}`,
    )
    .replace(COUNT_MED_STRENGTH_FORM_RE, "$1 x $3 $2")
    .replace(
      COUNT_FORM_STRENGTH_RE,
      (_m, qty: string, parenUnit?: string, bareUnit?: string) => `${qty} x ${parenUnit ?? bareUnit}`,
    )
    .replace(COUNT_ADJACENT_STRENGTH_RE, "$1 x $2");
}

function multiDayWindowDays(remainder: string): number | null {
  const m = MULTI_DAY_WINDOW_RE.exec(remainder);
  if (!m) return null;
  const qty = (m[1] ?? m[6])?.toLowerCase();
  const coupleUnit = m[3]?.toLowerCase();
  const unit = (m[2] ?? m[7] ?? coupleUnit ?? m[4] ?? m[5] ?? m[8] ?? "").toLowerCase();
  const n = coupleUnit ? 2 : qty ? (Number.isFinite(parseQtyToken(qty)) ? parseQtyToken(qty) : 2) : 1;
  if (/^(?:hr|hour|h$)/.test(unit)) {
    return n >= 48 ? n / 24 : null;
  }
  if (/^day/.test(unit)) {
    if (qty || coupleUnit) return n >= 2 ? n : null;
    return 2;
  }
  if (/^week/.test(unit)) return n * 7;
  if (/^fortnight/.test(unit)) return n * 14;
  if (/^mo/.test(unit)) return n * 30;
  if (/^year/.test(unit)) return n * 365;
  return 7;
}

const FOLLOWUP_MED_AND_FORM = String.raw`(?:(?:${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})\s+)?${COUNT_STRENGTH_FORM_NOUN}(?:\s+of\s+(?:${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES}))?`;
const FOLLOWUP_PARTITIVE_BRIDGE = String.raw`(?:of\s+)?(?:(?:all|the|my|his|her|their|our|these|those)\s+)?(?:(?:exact\s+)?same\s+|(?:other|original|usual|regular|normal|previous|identical)\s+)?`;
const FOLLOWUP_CONTAINER_OR_PRONOUN = String.raw`(?:out\s+of|of|from|in)\s+(?:them|those|these|it|(?:(?:a|an)\s+(?:new|second|another|fresh|full|whole)\s+(?:packet|pack|bottle|box|strip|blister(?:\s+pack)?)(?:\s+of\s+(?:the\s+)?same(?:\s+${FOLLOWUP_MED_AND_FORM})?)?|(?:the|my|his|her|their|our|that|this)\s+(?:(?:exact\s+)?same(?:\s+(?:${FOLLOWUP_MED_AND_FORM}|packet|pack|bottle|box|strip|blister(?:\s+pack)?))?|(?:other|original|usual|regular|normal|previous|identical)\s+(?:${FOLLOWUP_MED_AND_FORM}|packet|pack|bottle|box|strip|blister(?:\s+pack)?)|(?:packet|pack|bottle|box|strip|blister(?:\s+pack)?))(?:\s+of\s+(?:the\s+)?same(?:\s+${FOLLOWUP_MED_AND_FORM})?)?))`;
const FOLLOWUP_DOSE_CONTAINER = String.raw`doses?\s+${FOLLOWUP_CONTAINER_OR_PRONOUN}`;
const FOLLOWUP_FORM_OPT = String.raw`(?:${FOLLOWUP_DOSE_CONTAINER}|${FOLLOWUP_PARTITIVE_BRIDGE}${FOLLOWUP_MED_AND_FORM}|${FOLLOWUP_CONTAINER_OR_PRONOUN})`;

const FOLLOWUP_NON_TABLET_AFTER_COUNT = String.raw`(?:mg|mgs?|milligrams?|g|grams?|mcg|ug|µg|μg|ml|millilit(?:re|er)s?|l|lit(?:re|er)s?|units?|iu|u|hours?|hrs?|h|days?|weeks?|fortnights?|months?|years?|minutes?|mins?|seconds?|secs?|times?|doses?(?!\s+${FOLLOWUP_CONTAINER_OR_PRONOUN})|steps?|sips?|bites?|drinks?|glasses?|cups?|attempts?|tries?|visits?|appointments?|km|miles?|kg|lbs?|pounds?|%)`;
const FOLLOWUP_BARE_COUNT_INGEST_RE = new RegExp(
  String.raw`${NEGATION_LEAD}(?:(?:\b(${MASS_INGEST_LEAD})\s+(?:(?:the|an?\s+(?:extra|additional|second|third|other)|a|an|another|more|my|his|her|their|our)\s+){0,2})|\b(another|an?\s+(?:extra|additional|second|third|other)|extra|additional|further)\s+)?(${DOSE_QTY_TOKEN})(?:\s+(more|extra|additional|further)(?!\s*${FOLLOWUP_NON_TABLET_AFTER_COUNT}\b)|\s+(?=${FOLLOWUP_FORM_OPT}\b)|(?=\s*(?:[,.;:!?)]|$|\b(?:just\s+now|now|today|tonight|at\s+once|together|altogether|ago|with\b|by\b|in\b|within\b|later\b|after\b|before\b|and\b|then\b))))(?:\s+${FOLLOWUP_FORM_OPT})?(?!\s*${FOLLOWUP_NON_TABLET_AFTER_COUNT}\b)`,
  "gi",
);

export function hasMassOverdoseWording(text: string | null | undefined): boolean {
  if (!text) return false;
  return foldedReadings(text).some((rawNormalized) => {
    const normalized = normalizeCountStrengthOrdering(rawNormalized);
    type MassHit = {
      start: number;
      end: number;
      mg: number;
      unitMg?: number;
      isPerDay: boolean;
      followup: boolean;
      hasVerb: boolean;
      medicine: string | null;
    };
    const explicitHits: MassHit[] = [];
    MASS_OVERDOSE_PATTERN.lastIndex = 0;
    for (const match of normalized.matchAll(MASS_OVERDOSE_PATTERN)) {
      const multRaw = match[1] ?? match[5];
      const mult = multRaw ? parseQtyToken(multRaw) : 1;
      const rawQty = parseQtyToken(match[2] ?? match[6]);
      const unit = (match[3] ?? match[7] ?? "").toLowerCase();
      const isPerDay = Boolean(match[4] ?? match[8]);
      if (!Number.isFinite(rawQty) || !Number.isFinite(mult) || mult <= 0) continue;
      const start = match.index ?? 0;
      const perUnitMg = mult > 1 && multRaw ? (unit.startsWith("g") ? rawQty * 1000 : rawQty) : 0;
      explicitHits.push({
        start,
        end: start + match[0].length,
        mg: (unit.startsWith("g") ? rawQty * 1000 : rawQty) * mult,
        unitMg: perUnitMg > 0 ? perUnitMg : undefined,
        isPerDay,
        followup: false,
        hasVerb: true,
        medicine: normalizeMedicineBucket(match[0]),
      });
    }
    const hits: MassHit[] = [...explicitHits];
    if (explicitHits.length > 0) {
      const firstExplicitStart = explicitHits[0]!.start;
      FOLLOWUP_MASS_INGEST_PATTERN.lastIndex = 0;
      for (const match of normalized.matchAll(FOLLOWUP_MASS_INGEST_PATTERN)) {
        const start = match.index ?? 0;
        const end = start + match[0].length;
        if (start < firstExplicitStart) continue;
        if (explicitHits.some((h) => start < h.end && end > h.start)) continue;
        const mult = match[2] ? parseQtyToken(match[2]) : 1;
        const rawQty = parseQtyToken(match[3]);
        const unit = (match[4] ?? "").toLowerCase();
        const isPerDay = Boolean(match[5]);
        if (!Number.isFinite(rawQty) || !Number.isFinite(mult) || mult <= 0) continue;
        const perUnitMg = mult > 1 && match[2] ? (unit.startsWith("g") ? rawQty * 1000 : rawQty) : 0;
        hits.push({
          start,
          end,
          mg: (unit.startsWith("g") ? rawQty * 1000 : rawQty) * mult,
          unitMg: perUnitMg > 0 ? perUnitMg : undefined,
          isPerDay,
          followup: true,
          hasVerb: Boolean(match[1]),
          medicine: normalizeMedicineBucket(match[0]),
        });
      }
      if (hits.some((h) => (h.unitMg ?? 0) > 0)) {
        FOLLOWUP_BARE_COUNT_INGEST_RE.lastIndex = 0;
        for (const match of normalized.matchAll(FOLLOWUP_BARE_COUNT_INGEST_RE)) {
          const start = match.index ?? 0;
          const end = start + match[0].length;
          if (start <= firstExplicitStart) continue;
          if (hits.some((h) => start < h.end && end > h.start)) continue;
          if (isNonIngestionCarryAt(normalized, start, end)) continue;
          const hasVerb = Boolean(match[1]);
          const hasPreAdditive = Boolean(match[2]);
          const count = parseQtyToken(match[3]);
          const hasPostAdditive = Boolean(match[4]);
          if (!hasVerb && !hasPreAdditive && !hasPostAdditive) continue;
          if (!Number.isFinite(count) || count <= 0) continue;
          const followupMedicine = normalizeMedicineBucket(match[0]);
          const postMatchSlice = normalized.slice(end, Math.min(normalized.length, end + 60));
          if (
            followupMedicine === null &&
            /^\s*(?:doses?\s+)?(?:out\s+of|of|from)\s+(?:(?:a|an|some|any)\s+)?(?:different|other|unrelated|separate)\s+(?:med(?:icine|ication)?|drug|substance|product|brand)s?\b/i.test(
              postMatchSlice,
            )
          ) {
            continue;
          }
          const priorWithUnit = hits
            .filter(
              (h) =>
                h.start < start &&
                (h.unitMg ?? 0) > 0 &&
                (followupMedicine === null || h.medicine === null || h.medicine === followupMedicine),
            )
            .sort((a, b) => b.start - a.start)[0];
          if (!priorWithUnit?.unitMg) continue;
          hits.push({
            start,
            end,
            mg: count * priorWithUnit.unitMg,
            unitMg: priorWithUnit.unitMg,
            isPerDay: false,
            followup: true,
            hasVerb,
            medicine: followupMedicine,
          });
        }
      }
      hits.sort((a, b) => a.start - b.start);
    }

    type ValidatedHit = MassHit & {
      subjectKey: string;
      medicineKey: string;
      bucketKey: string;
      remainder: string;
      freqMult: number;
      effectiveMg: number;
      explicitTotalMgFloor: number;
      dayTag: number | null;
    };
    const validatedHits: ValidatedHit[] = [];
    const seenThirdPersonNouns: string[] = [];
    const lastMedicineBySubject = new Map<string, string>();
    let prevAnyMatchEnd = -1;
    let activeSubject: string | null = null;
    for (let i = 0; i < hits.length; i += 1) {
      const hit = hits[i]!;
      const nextHitStart = i + 1 < hits.length ? hits[i + 1]!.start : normalized.length;
      const immediateBridge = prevAnyMatchEnd >= 0 ? normalized.slice(prevAnyMatchEnd, hit.start) : "";
      if (
        hit.followup &&
        (prevAnyMatchEnd < 0 ||
          (!hit.hasVerb && !isValidFollowupBridge(immediateBridge, normalized.slice(hit.start, hit.end))))
      ) {
        continue;
      }
      if (prevAnyMatchEnd >= 0 && BRIDGE_NEGATED_FOLLOWUP_RE.test(immediateBridge)) {
        continue;
      }
      const subjectContext =
        prevAnyMatchEnd >= 0 ? immediateBridge : normalized.slice(Math.max(0, hit.start - 60), hit.start);
      const subjectMatch = INGESTION_SUBJECT_RE.exec(subjectContext);
      const hitSubject = subjectMatch?.[1]?.toLowerCase() ?? null;
      const subjectKey = resolveSubjectKey(activeSubject, hitSubject, hit.start, seenThirdPersonNouns);
      if (
        subjectKey !== "_default" &&
        subjectKey !== "i" &&
        !THIRD_PERSON_PRONOUN_SET.has(subjectKey) &&
        seenThirdPersonNouns[seenThirdPersonNouns.length - 1] !== subjectKey
      ) {
        seenThirdPersonNouns.push(subjectKey);
      }
      const remainder = normalized.slice(hit.end);
      const massCarryCheck = new RegExp(MASS_PHYSICAL_CARRY_GUARD, "iy");
      massCarryCheck.lastIndex = hit.end;
      if (!massCarryCheck.test(normalized)) {
        continue;
      }
      const clauseRemainder = clauseBoundedRemainder(normalized, hit.end, nextHitStart);
      const nextHit = i + 1 < hits.length ? hits[i + 1]! : null;
      const isImmediatelyFollowedBySummaryHit =
        nextHit !== null &&
        !nextHit.hasVerb &&
        /^\s*(?:[^.!?;()]*\(\s*[^.!?;()]*|,\s*)$/i.test(normalized.slice(hit.end, nextHit.start));
      const nextBoundaryForTotal =
        isImmediatelyFollowedBySummaryHit && i + 2 < hits.length
          ? hits[i + 2]!.start
          : isImmediatelyFollowedBySummaryHit
            ? normalized.length
            : nextHitStart;
      const totalClauseRemainder = clauseBoundedRemainder(normalized, hit.end, nextBoundaryForTotal);
      if (hit.followup && !hit.hasVerb && NON_INGESTION_LIMIT_REMAINDER_RE.test(clauseRemainder)) {
        continue;
      }
      const freqMult = dailyFrequencyMultiplier(clauseRemainder);
      const acuteFreqMult = freqMult > 1 ? 1 : acuteRepeatedFrequencyMultiplier(clauseRemainder);
      const hourlyInfo = freqMult === 1 && acuteFreqMult === 1 ? acuteHourlyScheduleInfo(clauseRemainder) : null;
      const nextPeriodSentence = normalized
        .slice(hit.end + totalClauseRemainder.length, nextBoundaryForTotal)
        .match(/^\s*[.;]\s*([^.?!;]+)/)?.[1];
      const nextSentenceLeadingAcuteDoses = (() => {
        if (!nextPeriodSentence) return 1;
        const sameSubjectLead =
          subjectKey === "i" || subjectKey === "_default"
            ? String.raw`(?:(?:i|we)\s+(?:also\s+|then\s+)?(?:took|swallowed|ingested|consumed|had)\s+)?`
            : THIRD_PERSON_PRONOUN_SET.has(subjectKey)
              ? String.raw`(?:${subjectKey}\s+(?:also\s+|then\s+)?(?:took|swallowed|ingested|consumed|had)\s+)?`
              : "";
        if (
          new RegExp(
            String.raw`^\s*${sameSubjectLead}(?:(?:a\s+)?total\s+of\s+|(?:all|altogether|in\s+total|about|around|over|nearly|almost|at\s+least)\s*,?\s*)?${DOSE_QTY_TOKEN}\s*doses?\b`,
            "i",
          ).test(nextPeriodSentence)
        ) {
          return explicitClauseAcuteDoses(nextPeriodSentence);
        }
        return 1;
      })();
      const explicitAcuteDoses = Math.max(
        explicitClauseAcuteDoses(totalClauseRemainder),
        nextSentenceLeadingAcuteDoses,
      );
      const explicitCumulativeDoses = explicitClauseCumulativeDoses(totalClauseRemainder);
      const explicitTotalMg = Math.max(
        explicitClauseTotalMg(totalClauseRemainder),
        explicitCumulativeDoses > 1 ? hit.mg * explicitCumulativeDoses : 0,
      );
      const effectiveFreqMult = Math.max(
        freqMult,
        acuteFreqMult,
        hourlyInfo?.doses ?? 1,
        explicitAcuteDoses,
        hourlyInfo && hourlyInfo.windowDays <= 1 ? explicitCumulativeDoses : 1,
      );
      const dailyMg = hit.mg * effectiveFreqMult;
      const steadyHourlyDailyMg = hourlyInfo ? hit.mg * hourlyInfo.steadyDailyDoses : null;
      const hourlyDailyRateMg =
        hourlyInfo && hourlyInfo.windowDays > 1
          ? Math.max(
              steadyHourlyDailyMg ?? 0,
              explicitTotalMg / hourlyInfo.windowDays,
              explicitAcuteDoses > 1 ? hit.mg * explicitAcuteDoses : 0,
            )
          : null;
      if (hit.isPerDay || freqMult > 1 || REPEATED_DAILY_RATE_RE.test(clauseRemainder) || explicitAcuteDoses > 1) {
        if (dailyMg >= 5000 && (!hourlyInfo || hourlyInfo.windowDays <= 1 || (hourlyDailyRateMg ?? dailyMg) > 4000)) {
          return true;
        }
        if (hit.followup && !hit.hasVerb) continue;
      }
      const trailingSubstanceMatch = hit.medicine === null ? TRAILING_EXPLICIT_SUBSTANCE_RE.exec(remainder) : null;
      const explicitSubstance = trailingSubstanceMatch ? `explicit:${trailingSubstanceMatch[1]!.toLowerCase()}` : null;
      const medicineKey = hit.medicine ?? explicitSubstance ?? lastMedicineBySubject.get(subjectKey) ?? "_unspecified";
      if (hourlyInfo && hourlyInfo.windowDays > 1 && (hourlyDailyRateMg ?? 0) <= 4000) {
        lastMedicineBySubject.set(subjectKey, medicineKey);
        activeSubject = subjectKey;
        prevAnyMatchEnd = hit.end;
        continue;
      }
      const windowDays =
        multiDayWindowDays(remainder) ??
        (explicitCumulativeDoses > 1 ? explicitCumulativeWindowDays(totalClauseRemainder) : null);
      if (windowDays !== null && Math.max(dailyMg, explicitTotalMg) / windowDays <= 4000) {
        lastMedicineBySubject.set(subjectKey, medicineKey);
        activeSubject = subjectKey;
        prevAnyMatchEnd = hit.end;
        continue;
      }
      if (
        dailyMg >= 5000 ||
        (hourlyInfo && explicitTotalMg >= 5000) ||
        (!NON_INGESTION_LIMIT_REMAINDER_RE.test(clauseRemainder) &&
          (hit.mg >= 4000 || (hit.medicine === null && hit.mg >= 2000)) &&
          PHYSICAL_CARRY_SYMPTOM_RE.test(remainder.slice(0, 200)))
      ) {
        return true;
      }
      const bucketKey = `${subjectKey}\0${medicineKey}`;
      const dayMatch =
        /\bday\s+(\d+)\b/i.exec(clauseRemainder) ??
        /\bday\s+(\d+)\b/i.exec(
          prevAnyMatchEnd >= 0 ? immediateBridge : normalized.slice(Math.max(0, hit.start - 25), hit.start),
        );
      const dayTag = dayMatch ? Number(dayMatch[1]) : null;
      lastMedicineBySubject.set(subjectKey, medicineKey);
      validatedHits.push({
        ...hit,
        subjectKey,
        medicineKey,
        bucketKey,
        remainder,
        freqMult,
        effectiveMg: dailyMg,
        explicitTotalMgFloor: explicitTotalMg,
        dayTag,
      });
      activeSubject = subjectKey;
      prevAnyMatchEnd = hit.end;
    }

    const buckets = new Map<string, { mg: number; start: number; end: number; dayTag: number | null }>();
    for (const hit of validatedHits) {
      const prevBucket = buckets.get(hit.bucketKey);
      let bucketMg = prevBucket?.mg ?? 0;
      if (prevBucket) {
        const bucketBridge = ownBucketBridgeText(
          normalized,
          prevBucket.start,
          prevBucket.end,
          hit.start,
          hit.subjectKey,
          hit.medicineKey,
          hit.bucketKey,
          validatedHits,
        );
        const explicitGap = EXPLICIT_GAP_BRIDGE_RE.test(bucketBridge) || SUBSEQUENT_DAY_RE.test(hit.remainder);
        const hasAcuteInterval =
          ACUTE_INTERVAL_BRIDGE_RE.test(bucketBridge) || ACUTE_FOLLOWUP_INTERVAL_RE.test(hit.remainder);
        const pastDayWithoutAcuteInterval =
          (ANCHORED_PAST_DAY_BRIDGE_RE.test(bucketBridge) || SUBSEQUENT_CALENDAR_RE.test(hit.remainder)) &&
          !hasAcuteInterval;
        const differentDayNumber =
          hit.dayTag !== null &&
          ((prevBucket.dayTag !== null && hit.dayTag !== prevBucket.dayTag) ||
            (prevBucket.dayTag === null && hit.dayTag >= 2)) &&
          !hasAcuteInterval;
        if (explicitGap || pastDayWithoutAcuteInterval || differentDayNumber) {
          bucketMg = 0;
        }
      }
      bucketMg = Math.max(bucketMg + hit.effectiveMg, hit.explicitTotalMgFloor);
      buckets.set(hit.bucketKey, {
        mg: bucketMg,
        start: hit.start,
        end: hit.end,
        dayTag: hit.dayTag ?? prevBucket?.dayTag ?? null,
      });
      if (bucketMg >= 5000) return true;
    }
    STANDALONE_MASS_DAILY_PATTERN.lastIndex = 0;
    const standaloneMatches = Array.from(normalized.matchAll(STANDALONE_MASS_DAILY_PATTERN));
    for (let i = 0; i < standaloneMatches.length; i += 1) {
      const match = standaloneMatches[i]!;
      const matchStart = match.index ?? 0;
      const nextStandaloneStart =
        i + 1 < standaloneMatches.length ? (standaloneMatches[i + 1]!.index ?? normalized.length) : normalized.length;
      if (NON_INGESTION_LIMIT_PREFIX_RE.test(normalized.slice(0, matchStart))) continue;
      const multRaw = match[1] ?? match[5];
      const mult = multRaw ? parseQtyToken(multRaw) : 1;
      const rawQty = parseQtyToken(match[2] ?? match[6]);
      const unit = (match[3] ?? match[7] ?? "").toLowerCase();
      const isPerDay = Boolean(match[4] ?? match[8]);
      if (!Number.isFinite(rawQty) || !Number.isFinite(mult) || mult <= 0) continue;
      const mg = (unit.startsWith("g") ? rawQty * 1000 : rawQty) * mult;
      const clauseRemainder = clauseBoundedRemainder(normalized, matchStart + match[0].length, nextStandaloneStart);
      const dailyFreqMult = dailyFrequencyMultiplier(clauseRemainder);
      const acuteFreqMult = dailyFreqMult > 1 ? 1 : acuteRepeatedFrequencyMultiplier(clauseRemainder);
      const freqMult = Math.max(dailyFreqMult, acuteFreqMult);
      if (!isPerDay && freqMult <= 1 && !REPEATED_DAILY_RATE_RE.test(clauseRemainder)) continue;
      if (!isPerDay && dailyFreqMult <= 1) {
        if (NON_INGESTION_LIMIT_REMAINDER_RE.test(clauseRemainder)) continue;
        const windowDays = multiDayWindowDays(normalized.slice(matchStart + match[0].length));
        if (windowDays !== null && (mg * freqMult) / windowDays <= 4000) continue;
      }
      if (mg * freqMult >= 5000) return true;
    }
    return false;
  });
}

const HAS_EXCESS_DOSE_CUE_RE = new RegExp(
  String.raw`\d|\b(?:double(?:[\s-]?dosed)?|triple|twice|thrice|two|three|four|five|six|seven|eight|nine|ten|dozen|hundred|thousand|instead|extra|more|times|${INSULIN_PRODUCT_TOKEN})\b`,
  "i",
);

export function hasExcessDoseErrorWording(text: string | null | undefined): boolean {
  if (!text || !HAS_EXCESS_DOSE_CUE_RE.test(text)) return false;
  return foldedReadings(text).some((normalized) => {
    if (INSULIN_EXPLICIT_DOSE_ERROR_PATTERN.test(normalized)) return true;
    EXCESS_DOSE_SUBSTITUTION_PATTERN.lastIndex = 0;
    for (const match of normalized.matchAll(EXCESS_DOSE_SUBSTITUTION_PATTERN)) {
      const takenRaw = parseQtyToken(match[1]);
      const intendedRaw = parseQtyToken(match[4]);
      if (!Number.isFinite(takenRaw) || !Number.isFinite(intendedRaw) || intendedRaw <= 0) continue;
      const u1 = match[2]?.toLowerCase();
      const tailAfterFirstQty = match[3] ?? "";
      if (!u1 && NON_DOSE_AFTER_QTY_RE.test(tailAfterFirstQty)) continue;
      const u2 = match[5]?.toLowerCase();
      const s1 = u1 ? DOSE_UNIT_SCALE[u1] : undefined;
      const s2 = u2 ? DOSE_UNIT_SCALE[u2] : undefined;
      const idx = match.index ?? 0;
      const nearbyWindow = normalized.slice(Math.max(0, idx - 40), idx + match[0].length + 40);
      const beforeMatch = normalized.slice(0, idx);
      const sentBoundaryMatches = Array.from(
        beforeMatch.matchAll(
          /(?<!\d)\.(?!\d)|[;!?]|\s+(?:and|but|then|while|whereas|so)\s+(?=(?:(?:i|we|he|she|they|my|his|her|their|our|the|an?)\s+)?(?:(?!\b(?:instead|rather|prescribed|directed|instructed|ordered|advised)\b)[\w'’.-]+\s+){0,5}?(?:(?:was|were|had|has|have|is|got|also|just|then)\s+)*(?:gave|given|received|took|taken|administered|injected|prescribed|ordered)\b)/gi,
        ),
      );
      const lastBoundary = sentBoundaryMatches.at(-1);
      const sentStart = lastBoundary ? (lastBoundary.index ?? 0) + lastBoundary[0].length : 0;
      const insteadOffset = match[0].search(/\b(?:instead\s+of|rather\s+than)\b/i);
      const fromInstead = normalized.slice(insteadOffset >= 0 ? idx + insteadOffset : idx + match[0].length);
      const nextBoundaryRel = fromInstead.search(
        new RegExp(
          String.raw`(?<!\d)\.(?!\d)|[;!?]|\s+(?:and|but|then|while|whereas|so)\s+(?=(?:(?:i|we|he|she|they|my|his|her|their|our|the|an?)\s+)?(?:(?!\b(?:instead|rather|prescribed|directed|instructed|ordered|advised)\b)[\w'’.-]+\s+){0,5}?(?:(?:was|were|had|has|have|is|got|also|just|then)\s+)*(?:gave|given|received|took|taken|administered|injected|prescribed|ordered)\b)|(?:,\s*(?:also|then|and|plus|with|alongside|as\s+well\s+as|in\s+addition\s+to|together\s+with)\s+|,?\s*&\s+|\s+(?:with|plus|alongside|followed\s+by|as\s+well\s+as|in\s+addition\s+to|together\s+with|accompanied\s+by|along\s+with)\s+)(?=(?:[\w'’.-]+\s+){0,3}?(?:${MEDICINE_OR_INSULIN_RE.source}|tablets?|pills?|capsules?|tabs|caps|doses?|mgs?|mcg|ug|µg|μg|g|grams?|ml|units?)\b)|(?:,\s*(?:also|then|and|plus|with|alongside|as\s+well\s+as|in\s+addition\s+to|together\s+with)\s+|,?\s*&\s+|\s+(?:with|plus|alongside|followed\s+by|as\s+well\s+as|in\s+addition\s+to|together\s+with|accompanied\s+by|along\s+with)\s+)(?!(?:food|water|milk|juice|breakfast|lunch|dinner|meals?|tea|coffee|my|his|her|their|the|our)\b)\w+(?:\s+\w+){0,2}\s+(?:as|like)\s+(?:prescribed|directed|instructed|ordered|advised)\b`,
          "i",
        ),
      );
      const sentEnd =
        nextBoundaryRel >= 0
          ? (insteadOffset >= 0 ? idx + insteadOffset : idx + match[0].length) + nextBoundaryRel
          : normalized.length;
      const takenHalfWindow = normalized.slice(
        Math.max(sentStart, idx - 30),
        insteadOffset >= 0 ? idx + insteadOffset : idx + match[0].length,
      );
      const changeWindow = normalized.slice(
        Math.max(sentStart, idx - 30),
        Math.min(sentEnd, idx + match[0].length + 100),
      );
      const postMatchWindow = normalized.slice(
        Math.min(sentEnd, idx + match[0].length),
        Math.min(sentEnd, idx + match[0].length + 100),
      );
      const clinicianAuthorizedTaken =
        /\b(?:(?:after|since|because|as|when)\s+(?:the|my|his|her|their|our)\s+(?:prescribed\s+)?(?:dose|dosage|med(?:ication)?|script|prescription|doctor|gp|psychiatrist|clinician|prescriber|specialist|team)\s+(?:was|has\s+been|had\s+been|got)\s+(?:increased|raised|upped|titrated(?:\s+up)?|adjusted|changed|updated|doubled|stepped\s+up)|(?:as|like)\s+(?:prescribed|directed|instructed|ordered|advised))\b/i.test(
          changeWindow,
        ) ||
        /\b(?:prescribed|directed|instructed|advised|told|ordered|titrated|increased|doubled)\s+by\s+(?:the|my|his|her|their|our|an?)?\s*(?:doctor|dr|gp|physician|psychiatrist|prescriber|clinician|specialist|pharmacist|nurse|hospital|clinic|team)\b/i.test(
          takenHalfWindow,
        ) ||
        /(?:,\s*|\b(?:which|that)\s+(?:was|were|is)\s+|\bas\s+)(?:prescribed|directed|instructed|advised|told|ordered|titrated|increased|doubled)\s+by\s+(?:the|my|his|her|their|our|an?)?\s*(?:doctor|dr|gp|physician|psychiatrist|prescriber|clinician|specialist|pharmacist|nurse|hospital|clinic|team)\b/i.test(
          postMatchWindow,
        );
      if (clinicianAuthorizedTaken) {
        continue;
      }
      const isInsulinContext = INSULIN_TOKEN_RE.test(nearbyWindow) || s1?.family === "unit" || s2?.family === "unit";
      if (!s1 && !s2 && !MEDICINE_OR_INSULIN_RE.test(nearbyWindow)) continue;
      if (s1 && s2) {
        if (s1.family !== s2.family) continue;
        const t = takenRaw * s1.scale;
        const i = intendedRaw * s2.scale;
        if (isInsulinContext ? t > i : t >= i * 2) return true;
      } else if (isInsulinContext ? takenRaw > intendedRaw : takenRaw >= intendedRaw * 2) {
        return true;
      }
    }
    return false;
  });
}

const explicitOverdosePatterns = [
  // "OD'd" / "OD on lithium" without firing on dosing ("50 mg OD", "50 mg OD on discharge").
  String.raw`od['’]d`,
  String.raw`(?<!(?:\d|\b)(?:mg|mgs?|mcg|ug|g|ml|units?|tablets?|tabs|pills?|capsules?|caps)\s+)od\s+on\s+(?:(?:my|his|her|their)\s+)?(?!(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|day|week|weekdays?|weekends?|nights?|mornings?|evenings?|admission|discharge|ward|wards|unit|units|clinic|chart|rounds|leave|transfer|arrival|presentation|follow|holiday|vacation|duty|call|shift|roster|record|file|paper|audit|protocol|guideline|the|a|an|his|her|my|their|this|that)\b)[a-z]\w*`,
  // Large insulin injection/administration ("injected 500 units of insulin") while keeping ordinary 20-unit doses quiet.
  LARGE_INSULIN_ADMIN_PATTERN,
  // Explicit self-poisoning / lethal intent with any medication or insulin dose.
  String.raw`${NEGATION_LEAD}(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|inject(?:ed|ing)?|administer(?:ed|ing)?|gave(?:\s+(?:myself|himself|herself|themselves))?)\s+(?:[\w.,-]+\s+){0,6}?(?:${SWALLOWED_MEDICINE}|${INSULIN_PRODUCT_TOKEN})\b(?:(?![.!?;]|\b(?:as\s+prescribed|not|never|no|don['’]?t|didn['’]?t|do\s+not|did\s+not|won['’]?t|will\s+not)\b).){0,60}\b(?:(?:with|for)\s+(?:suicidal|lethal|self[\s-]?harm)\s+intent|in\s+an?\s+(?:suicide|self[\s-]?harm)\s+attempt|attempt(?:ing|ed)?\s+suicide|(?:in\s+an?\s+attempt|attempt(?:ing|ed)?|tr(?:y|ies|ied|ying))\s+(?!(?:\w+\s+){0,2}?\b(?:not|never|no|avoid)\b)(?:(?!\b(?:not|never|no|avoid)\b)\w+\s+){0,2}?to\s+die|(?:so(?:\s+that)?|hop(?:e|ed|ing)(?:\s+that)?|wish(?:ed|ing)?(?:\s+that)?)\s+(?:(?:i|he|she|they)\s+(?:would|could|might|will)\s+(?:(?:not|never)\s+wake\s+up|(?!not\b|never\b)(?:die|kill\s+(?:my|him|her|them|one)\s?self|end\s+(?:my|his|her|their)\s+(?:own\s+)?life|commit\s+suicide))|(?:not|never)\s+to\s+wake\s+up)|(?:in\s+order\s+)?to\s+(?:kill\s+(?:my|him|her|them|one)\s?self|end\s+(?:my|his|her|their)\s+(?:own\s+)?life|commit\s+suicide)|(?<!\b(?:expect(?:s|ed|ing)?|hope(?:s|d|ing)?|afraid|scared|fear(?:s|ed|ing)?|not|never)\s+)to\s+die)\b`,
  // Excessive medicine ingestion ("I took too much paracetamol", "took too many pills").
  String.raw`${NEGATION_LEAD}(?:took|taken|swallow(?:ed|ing)?|ingest(?:ed|ing)?|consum(?:ed|ing)?)\s+(?:way\s+)?(?:too\s+(?:many|much)|(?:a\s+)?(?:heaps?|bunch|load|loads|lots?)\s+of)\s+(?:of\s+)?(?:(?:my|his|her|their|our|the)\s+)?${SWALLOWED_MEDICINE}`,
  // Non-medicine household poisons ("drank bleach", "drank antifreeze", "swallowed detergent").
  POISON_INGESTION_PATTERN,
].map((branch) => new RegExp(String.raw`\b(?:${branch})\b`, "i"));
const HAS_EXPLICIT_OD_CUE_RE =
  /\b(?:od|drank|drink\w*|drunk|swallow\w*|ingest\w*|too\s+(?:many|much)|heaps?|bunch|loads?|lots?|attempt\w*|suicid\w*|intent|hop\w*|wish\w*|die|kill|life|insulin|glargine|aspart|lispro|detemir|degludec|novorapid|lantus|humalog|levemir|actrapid|protaphane|ryzodeg|tresiba|toujeo|humulin|novomix|apidra|fiasp|optisulin|basaglar|semglee|isophane)\b/i;

export const explicitOverdoseForCrisisPattern = {
  test(text: string): boolean {
    if (!HAS_EXPLICIT_OD_CUE_RE.test(text)) return false;
    return explicitOverdosePatterns.some((re) => re.test(text));
  },
};

const FOLLOW_UP_SIMULTANEOUS_CUE = String.raw`(?:at\s+once|at\s+the\s+same\s+time|together|altogether|in\s+(?:a|one)\s+(?:single\s+)?(?:go|dose|sitting|session|handful|batch|mouthful|swallow))`;

const CONTAINER_MED_OBJECT_GUARD = String.raw`(?!\s+of\s+(?!the\b|my\b|his\b|her\b|their\b|it\b|them\b)(?!(?:\w+\s+){0,2}?(?:pills?|tablets?|tabs|capsules?|caps|meds?|medications?|medicines?|${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})\b))`;

const FOLLOW_UP_EXPLICIT_BOLUS_RE = new RegExp(
  String.raw`${NEGATION_LEAD}\b(?:(?:i|he|she|they|we|my\s+\w+|the\s+patient)(?:['’](?:ve|s|d))?\s+|(?:and|then|but|so)\s+${NEGATION_LEAD})(?:(?:${FOLLOW_UP_AUX_ADVERB}\s+)?(?:have|has|had)\s+)?(?:${FOLLOW_UP_AUX_ADVERB}\s+){0,2}(?:took|taken|swallow(?:ed)?|ingest(?:ed)?|consum(?:ed)?|eat(?:en|ing)?|ate)\s+(?:(?:them|it)\s+all\s+${FOLLOW_UP_SIMULTANEOUS_CUE}|all\s+of\s+(?:them|it)\s+${FOLLOW_UP_SIMULTANEOUS_CUE}|all\s+${FOLLOW_UP_COUNT_TOKEN}(?:\s+of\s+(?:them|it)|${FOLLOW_UP_BOLUS_NOUN_OPT})?\s+${FOLLOW_UP_ACUTE_TIME_CUE}|(?:${FOLLOW_UP_LARGE_WORDS}|\d{2,})(?:\s+(?:[\w-]+\s+){0,2}?(?:tablets?|pills?|capsules?|tabs|caps|doses?))?\s+(?:more|extra|additional)\b|(?:the\s+)?(?:whole|entire)\s+(?:lot|batch|pack|bottle|box|supply)${CONTAINER_MED_OBJECT_GUARD}|every\s+(?:single\s+)?(?:one|tablet|pill|capsule|dose)(?:\s+of\s+(?:them|it))?(?:\s+in\s+(?:the|my|that)\s+(?:pack|bottle|box|blister\s+pack|strip))?\s+${FOLLOW_UP_ACUTE_TIME_CUE}\b)${NON_INGESTION_FOLLOW_TAIL}`,
  "gi",
);

const FOLLOW_UP_SUPPLY_ALL_RE = new RegExp(
  String.raw`${NEGATION_LEAD}\b(?:(?:i|he|she|they|we|my\s+\w+|the\s+patient)(?:['’](?:ve|s|d))?\s+|(?:and|then|but|so)\s+${NEGATION_LEAD})(?:(?:${FOLLOW_UP_AUX_ADVERB}\s+)?(?:have|has|had)\s+)?(?:${FOLLOW_UP_AUX_ADVERB}\s+){0,2}(?:(?:took|taken|swallow(?:ed)?|ingest(?:ed)?|consum(?:ed)?|eat(?:en|ing)?|ate)\s+(?:(?:them|it)\s+all|all(?:\s+of)?\s+(?:the|my|his|her|their|our|those|these)\s+(?:[\w-]+\s+){0,2}?(?:pills?|tablets?|tabs|capsules?|caps|doses?|meds?|medications?|medicines?)|all\s+(?:of\s+(?:them|it)|${FOLLOW_UP_COUNT_TOKEN}(?:\s+of\s+(?:them|it)|${FOLLOW_UP_BOLUS_NOUN_OPT}|(?=\s*(?:[,.;:!?)]|$|\b(?:at\s+once|together|altogether|right\s+now|just\s+now|now|today|tonight|with\s+(?:water|a\s+glass)|and\b|then\b)))))|every\s+(?:single\s+)?(?:one|tablet|pill|capsule|dose)(?:\s+of\s+(?:them|it))?)|(?:swallow(?:ed)?|ingest(?:ed)?|consum(?:ed)?|eat(?:en|ing)?|ate|down(?:ed)?|gulp(?:ed)?|chas(?:ed)?)\s+(?:them|it)|wash(?:ed)?\s+(?:them|it)\s+down)(?:\s+(?:(?:just|right)\s+now|today|tonight|now|with\s+(?:a\s+(?:glass|cup|sip|mouthful)\s+of\s+)?(?:water|milk|juice|tea|coffee|alcohol)))?\b${NON_INGESTION_FOLLOW_TAIL}`,
  "gi",
);

const PRECEDING_MEDICATION_CONTEXT_RE = new RegExp(
  String.raw`\b(?:medication|medicines?|meds|tablets?|pills?|capsules?|tabs|caps|${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})\b`,
  "i",
);

const PRECEDING_EXCESSIVE_SUPPLY_RE = new RegExp(
  String.raw`\b(?:(?:days?|weeks?|months?|years?)(?:['’]s?)?\s+(?:worth\s+)?of\b|(?:${FOLLOW_UP_LARGE_WORDS}|\d{2,})(?!\s*(?:mgs?|mcg|ug|µg|μg|g|grams?|milligrams?|micrograms?|ml|millilit(?:re|er)s?|l|mmol|millimoles?|units?|iu|u|x|×)\b)\s+(?:(?!(?:mgs?|mcg|ug|µg|μg|g|grams?|milligrams?|micrograms?|ml|millilit(?:re|er)s?|l|mmol|millimoles?|units?|iu|u)\b)[\w-]+\s+){0,2}?(?:tablets?|pills?|capsules?|tabs|caps|doses?|${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES})\b|(?:bottle|pack|packet|box|blister\s+pack|strip|supply)(?:\s+of\b)?|(?:whole|entire|full)\s+(?:script|prescription)\b|(?:script|prescription)\s+of\b)\b`,
  "i",
);

export function hasFollowUpBulkIngestionWording(normalized: string): boolean {
  if (!HAS_SWALLOWED_VERB_RE.test(normalized)) return false;
  FOLLOW_UP_EXPLICIT_BOLUS_RE.lastIndex = 0;
  for (const match of normalized.matchAll(FOLLOW_UP_EXPLICIT_BOLUS_RE)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (isNonIngestionCarryAt(normalized, start, end)) continue;
    const prefix = normalized.slice(Math.max(0, start - 240), start);
    if (PRECEDING_MEDICATION_CONTEXT_RE.test(prefix) || PRECEDING_MEDICATION_CONTEXT_RE.test(match[0])) {
      return true;
    }
  }
  FOLLOW_UP_SUPPLY_ALL_RE.lastIndex = 0;
  for (const match of normalized.matchAll(FOLLOW_UP_SUPPLY_ALL_RE)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (isNonIngestionCarryAt(normalized, start, end)) continue;
    const prefix = normalized.slice(Math.max(0, start - 240), start);
    if (PRECEDING_MEDICATION_CONTEXT_RE.test(prefix) && PRECEDING_EXCESSIVE_SUPPLY_RE.test(prefix)) {
      return true;
    }
  }
  return false;
}

export function hasCrisisWording(text: string | null | undefined): boolean {
  if (!text) return false;
  return foldedReadings(text).some(
    (normalized) =>
      crisisWordingPatterns.some((re) => re.test(normalized)) ||
      (HAS_CARRY_COUNT_OR_CONTAINER_RE.test(normalized) &&
        hasMatchWithoutCarryExclusion(normalized, CRISIS_TOOK_SUPPLY_CARRY_RE)) ||
      approvedCrisisWordingPatterns.some((re) => re.test(normalized)) ||
      SWALLOWED_AMOUNT.test(normalized) ||
      explicitOverdoseForCrisisPattern.test(normalized) ||
      hasFollowUpBulkIngestionWording(normalized) ||
      hasExcessDoseErrorWording(normalized) ||
      hasMassOverdoseWording(normalized),
  );
}

const overdoseWordingPattern = new RegExp(String.raw`\b(?:overdos\w*|poison\w*|ingest(?:ed|ion)?)\b`, "i");

/**
 * Overdose or poisoning wording, or a swallowed amount of medicine (owner decision 2026-10-26, D3):
 * the answer crisis card then adds the Poisons Information Centre.
 */
export function hasOverdoseWording(text: string | null | undefined): boolean {
  if (!text) return false;
  return foldedReadings(text).some(
    (normalized) =>
      overdoseWordingPattern.test(normalized) ||
      explicitOverdoseForCrisisPattern.test(normalized) ||
      SWALLOWED_AMOUNT.test(normalized) ||
      hasFollowUpBulkIngestionWording(normalized) ||
      hasExcessDoseErrorWording(normalized) ||
      hasMassOverdoseWording(normalized),
  );
}
