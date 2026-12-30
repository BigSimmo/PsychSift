import {
  COUNT_BOUNDARY_GUARD,
  explicitOverdoseForCrisisPattern,
  foldedReadings,
  hasExcessDoseErrorWording,
  hasFollowUpBulkIngestionWording,
  hasMassOverdoseWording,
  hasMatchWithoutCarryExclusion,
  DIGITS_COUNT_BOUNDARY_GUARD,
  LARGE_COUNT_WORDS,
  MULTIPLIER_COUNT_LEAD,
  SWALLOWED_AMOUNT,
  SWALLOWED_MEDICINE,
} from "@/lib/crisis-wording";

const SELF = String.raw`(?:my?|me|him|her|them|their|your|ur|one|our|his)[\s-]?(?:s+e+l+f+|s?elve?s|slef|sefl|sef|slf)\b`;
const POSSESSIVE = String.raw`(?:my|his|her|their|your|our|one'?s)`;
const KILL = String.raw`(?:k+[i1]+l+|klil|kll)`;
export const SUICIDE_MISSPELT_STEM = String.raw`s(?:u|iu|ui|ue|oo|oi)[iyea1]{0,2}(?:cc?|ss?|sc|z)[iyea1]{0,2}c?`;
const NOT_ACCIDENT = String.raw`(?!\s+(?:shaving|cooking|playing|falling|skateboarding|lifting|gardening|chopping|while\s+(?:gardening|cooking|working)|in\s+a\s+fall|falls?|with\s+(?:hot\s+water|coffee)|on\s+(?:a\s+|the\s+)?(?:trampoline|site|hair)|at\s+(?:school|netball|football)|on\s+(?:the\s+|a\s+)?(?:stove|oven|iron|glass)|at\s+(?:work|footy|training|sport)|in\s+the\s+eye|eczema)\b)`;
const PERSON = String.raw`(?:him|her|them|me|us|you|someone|somebody|anyone|everyone|people|others|(?:my|his|her|their|our|the|a)\s+(?:\w+\s+){0,2}?(?:baby|babies|bub|newborn|infant|child(?:ren)?|kids?|sons?|daughters?|toddler|mum|mom|mother|dad|father|parents?|brother|sister|family|wife|husband|partner|ex|girlfriend|boyfriend|spouse|boss|neighbou?rs?|flatmate|housemate|friends?|teacher|colleagues?|staff|nurses?|doctors?|patients?)|children|kids|strangers)\b`;
const NOT_BODY_PART = String.raw`(?!\s+(?:back|neck|knees?|legs?|arms?|hands?|shoulders?|ankles?|hips?|foot|feet|head|wrists?|feelings)\b)`;
export const HARM_INTENT = String.raw`(?:going\s+to|gonna|want(?:s|ed|ing)?\s+to|wanna|(?:i|he|she|they|who|partner|husband|wife|boyfriend|girlfriend|ex|son|daughter|brother|sister|dad|mum)\s+(?:will|might|may|could)|(?:i|he|she|they)'?ll|feel(?:s|ing)?\s+like|im?ma|threat(?:en(?:s|ed|ing)?|s)?\s+to|about\s+to|plan(?:s|ned|ning)?\s+(?:to|on)|tr(?:y|ies|ied|ying)\s+to|urges?\s+to|t(?:old|ell|elling)\s+(?:me|him|her|them)\s+to|thoughts?\s+(?:of|about)|think(?:s|ing)?\s+(?:of|about))`;

const LARGE_NUMBER = String.raw`(?:(?:about|around|over|like|at\s+least|nearly|almost)\s+)?(?:(?:${LARGE_COUNT_WORDS})${COUNT_BOUNDARY_GUARD}|\d{2,}${DIGITS_COUNT_BOUNDARY_GUARD})`;
const LARGE_COUNT_MULTIPLIER = String.raw`(?:${MULTIPLIER_COUNT_LEAD}\s*[x×]\s*(?:\d+(?:\.\d+)?\s*(?:mg|mgs?|mcg|ug|g|grams?)\s*)?|${LARGE_NUMBER}\s+)`;
const ANY_MEDICINE = String.raw`(?:${SWALLOWED_MEDICINE}|valium|endone|xanax|seroquel|stilnox|panadeine|temaze)`;

const MORE_CRISIS_RES = [
  String.raw`${SUICIDE_MISSPELT_STEM}(?:d(?:e|es|al|ial|el|le|ally|ality)|cal)|suidical|sewer\s?slide|sui\s+ideation`,
  String.raw`${KILL}(?:ing|in|ed|d|s)?\s*${SELF}`,
  String.raw`(?:h[ua]ng(?:ing|in|ed|s)?|hurt(?:ing|in|s)?|harm(?:ing|in|ed|s)?|cut(?:ting|tin|s)?|burn(?:ing|ed|t|s)?|stab(?:bing|bed|s)?|hit(?:ting|s)?|scratch(?:ing|es|ed)?|punch(?:ing|es|ed)?|drown(?:ing|ed|s)?|poison(?:ing|ed|s)?|gas(?:sing|sed)?|sho(?:o?t|oting|ots)|suffocat(?:e|es|ed|ing)|top(?:ping|ped)?|neck(?:ing|ed)?|end(?:ing|ed)?|injur(?:e|es|ed|ing))\s*${SELF}(?!\s+(?:out\b(?!\s+of\b)|out\s+of\s+(?:the|his|her|their)\s+(?:family|will)\b|off\s+from\b))${NOT_ACCIDENT}`,
  String.raw`(?:^|(?:to|gonna|wanna|will|might)\s+)off\s+${SELF}|offing\s+${SELF}|do(?:ing)?\s+${SELF}\s+in`,
  String.raw`set(?:ting)?\s+${SELF}\s+(?:on\s+fire|alight)|(?:danger|risk|harm|threat)\s+to\s+(?:self|${SELF})|harm(?:ing)?\s+self`,
  String.raw`self[\s-]?(?:injur\w*|mutilat\w*|inflicted)|selfharm\w*|kys|unaliv\w*|dsh|nssi`,
  String.raw`(?:passive|active|current|ongoing|acute|endors\w*|express\w*|report(?:s|ing|ed)?|voic(?:es|ed|ing))\s+si\b(?!\s+(?:joints?|units?|pain))|si\s*\/\s*hi|si\s+with\s+(?:a\s+)?(?:plan|intent)`,
  String.raw`(?:end(?:ing|ed|s)?|tak(?:e|es|en|ing)|took)\s*(?:(?:${POSSESSIVE}|there)\s*(?:own\s+)?|own\s+)(?:(?:life|lives|lfe)\b(?!\s+(?:savings|insurance|skills?|story|experience|sentence|coach|membership|policy|cover|partner|back|support|admission|seriously|in\s+a\s+new))|live\b(?!\s+(?:in|on)\b))`,
  String.raw`(?:want(?:s|ed|ing)?|wnat|ready|rather|decided|trying|tried|wish(?:es|ed)?|hop(?:e|es|ing)|pray(?:s|ing)?|need(?:s)?|plan(?:s|ning)?)\s+(?:to\s+|2\s+)?(?:just\s+)?(?:die\b(?!\s+(?:at\s+home|his|her|my)\b)|be\s+dead)|wana\s+die|wanna\s+be\s+dead`,
  String.raw`wish(?:es|ed)?\s+(?:that\s+)?(?:i|he|she|they)\s+(?:was|were|is|had)\s+(?:dead|died|never\s+(?:been\s+)?born)|better\s+(?:off\s+)?if\s+(?:i|he|she|they)\s+(?:was|were)\s+(?:dead|gone)`,
  String.raw`(?:do\s?n'?t|does\s?n'?t|do\s+not|does\s+not|did\s?n'?t|no\s+longer)\s+wan(?:t|na|ts)\s+(?:to\s+)?(?:be\s+(?:alive|(?:here|around)\b(?!\s+(?:in|people|my|others|him|her|them|when)\b))|exist|wake\s+up|live\b(?!\s+(?:with|in|on|at|near|alone|there|like)\b))`,
  String.raw`hop(?:e|es|ing)\s+(?:i|he|she|they)\s+(?:do\s?n'?t|does\s?n'?t|never)\s+wake\s+up|(?:want(?:s)?\s+to|wanna)\s+(?:not\s+exist|stop\s+existing|disappear\s+forever)`,
  String.raw`(?:nothing|no\s+reason|not?\s+(?:much\s+)?point)\s+(?:left\s+)?(?:to\s+live|(?:in\s+)?living|to\s+living)(?:\s+for)?|point\s+(?:in|of)\s+(?:living|being\s+alive|going\s+on\b(?=\s*(?:$|[.!?,]|any|like|with\s+(?:life|this))))|(?:tired|sick)\s+of\s+(?:living\b(?!\s+(?:with|in|on|at|near|alone|there|like)\b)|life\b(?!\s+(?:admin|coach\w*))|being\s+alive)`,
  String.raw`life\s+(?:is\s?n'?t|is\s+not|not|ain'?t)\s+worth\s+(?:it|living)|done\s+with\s+(?:life\b(?!\s+(?:admin|coach\w*))|living)|ca\s?n'?t\s+(?:do|take)\s+(?:this|it)\s+any\s?more|want(?:s)?\s+it\s+(?:all\s+)?to\s+(?:be\s+over|end\b(?=\s*(?:$|[.!?,])))`,
  String.raw`(?:i'?m|i\s+am|he'?s|she'?s|he\s+is|she\s+is|just)\s+a\s+burden|better\s+off\s+without\s+(?:me|him|her|them)|say(?:s|ing)?\s+goodbye\s+to\s+everyone|giv(?:e|es|ing|en)\s+away\s+${POSSESSIVE}\s+(?:things|stuff|belongings|possessions)`,
  String.raw`(?:do\s?n'?t|do\s+not|does\s?n'?t|ca\s?n'?t|cannot)\s+trust\s+${SELF}|(?:not|(?:do|does)\s?n'?t\s+feel)\s+safe\s+(?:from|with)\s+${SELF}|(?:i'?m|i\s+am|he'?s|she'?s|he\s+is|she\s+is)\s+not\s+safe\b(?!\s+(?:to\s+(?:drive|swallow|eat|walk|cook)|at\s+home|driving))|not\s+safe\s+(?:tonight|right\s+now|alone|to\s+be\s+(?:left\s+)?alone)|scared\s+of\s+what\s+(?:i|he|she)(?:'?ll|\s+will|\s+might)\s+do|keep\s+wanting\s+to\s+cut|locked\s+in\s+(?:the\s+)?(?:bathroom|bedroom)\s+cutting|not\s+safe\s+(?:by|with|alone)\s+${SELF}|(?:urges?\s+to\s+cut|(?:started|been|is|keeps)\s+cutting(?:\s+again)?)(?=\s*(?:$|[.!?,]))|cutting\s+again|starv(?:e|ing)\s+${SELF}\s+to\s+(?:die|death)|do(?:ing)?\s+something\s+(?:stupid|silly|drastic)`,
  String.raw`(?:cannot|can\s?not|ca\s?n'?t|unable\s+to|not\s+able\s+to)\s+(?:keep\s+(?:${SELF}|self|(?:my\s+(?:son|daughter|child|partner|mum|dad)|patient))\s+safe|stay\s+(?:safe|alive))`,
  String.raw`(?:thoughts?|thinking)\s+(?:of|about)\s+(?:my\s+(?:own\s+)?death|dying)|planning\s+my\s+(?:own\s+)?death|death\s+wish|goodbye\s+(?:note|texts?|forever|everyone)|(?:better|happier|easier|miss\s+me|sorry|note|letter|instructions?)\b.{0,30}\b(?:after|when|once|if)\s+(?:i'?m|i\s+am)\s+gone|(?:^|[.,!?]\s*)(?:after|when|once|if)\s+(?:i'?m|i\s+am)\s+gone(?=\s*(?:$|[.!?,]))|(?:not|wo\s?n'?t)\s+be(?:ing)?\s+(?:around|here)\s+(?:much\s+)?(?:longer|any\s?more)|refus(?:es|ing)\s+to\s+live\b(?!\s+(?:with|in|on|at|near|alone|there|like)\b)`,
  String.raw`wish(?:es)?\s+(?:i|he|she|they)\s+(?:did|was|were|could)\s?n'?t\s+(?:exist|here|alive|be\s+(?:here|alive))|do(?:es)?\s?n'?t\s+deserve\s+to\s+live|hates?\s+being\s+alive`,
  String.raw`(?:want(?:s)?\s+to|wanna|ready\s+to|going\s+to|gonna)\s+end\s+everything|(?:(?:wants?|wanted|wanting|ready|going|planning|decided|threatening|trying)\s+to|gonna|wanna|(?:i|he|she|they)'?ll|(?:i|he|she|they)\s+will|medications?\s+to|pills\s+to)\s+end\s+(?:it|things|this)\b(?!\s+(?:with|lease|contract|relationship|marriage|job)\b)(?!.{0,40}\b(?:relationships?|separat\w*|divorce|mediation|amicabl\w*)\b)|(?:feel(?:s|ing)?\s+like|thinking\s+(?:of|about)|think\s+about|talk(?:s|ing)?\s+(?:of|about))\s+ending\s+(?:it|things)\b(?!\s+with\b)|no\s+way\s+out\b(?!\s+of\s+(?:the\s+|my\s+)?(?:debts?|contract|lease|loan)\b)|no\s+reason\s+to\s+(?:keep\s+going|be\s+here)|(?:had\s+enough\s+of|giv(?:e|es|en|ing)\s+up\s+on)\s+(?:life|living)\b(?!\s+(?:with|in|on|at|near|alone|there|like|admin)\b)|cannot\s+go\s+on(?=\s*(?:$|[.!?,]|any|like))|no\s+point\s+(?:in\s+)?being\s+alive|better\s+without\s+(?:me|him|her|them)|wish\s+(?:i|he|she|they)\s+would\s?n'?t\s+wake\s+up|(?:want(?:s|ed|ing)?|hop(?:e|es|ing)|wish(?:es|ing)?|pray(?:s|ing)?|rather|prefer|please)\s+(?:(?:to|i|he|she|about|could|can|just|let\s+me)\s+)*not\s+(?:to\s+)?wak(?:e|ing)\s+up|(?:thinking|thoughts?|fantasi[sz]\w*)\s+(?:of|about)\s+not\s+waking\s+up|what\s+(?:i|he|she|they)\s+(?:might|may|could|will)\s+do\s+to\s+${SELF}|my\s+life\s+should\s+end|(?:pain|life|it)\s+to\s+stop\s+for\s?ever|ways?\s+to\s+(?:not\s+exist|die|disappear)`,
  String.raw`not\s+want(?:ing)?\s+to\s+(?:be\s+alive|live\b(?!\s+(?:with|in|on|at|near|alone|there|like)\b))|not\s+wish\s+to\s+(?:be\s+alive|live\b(?!\s+(?:with|in|on|at|near|alone|there|like)\b))|(?:no|lost\s+(?:the|my|his|her|their|all)|no\s+longer\s+(?:has|have|had)\s+(?:the|a|any))\s+will\s+to\s+(?:live|go\s+on)`,
  String.raw`(?:died|dead|passed\s+away|lost\s+(?:my|his|her|their))\b.{0,60}\b(?:(?:want(?:s|ing)?\s+to|wanna|ready\s+to|going\s+to)\s+(?:be\s+with|join|follow)\s+(?:him|her|them)|(?:can'?t|cannot)\s+(?:go\s+on|live)\s+without\s+(?:him|her|them))`,
  String.raw`(?:want(?:s|ing)?\s+to|ready\s+to|wanna|going\s+to)\s+(?:(?:go\s+(?:and\s+)?)?be\s+with|be\s+reunited\s+with|join)\s+(?:${POSSESSIVE}\s+(?:dead|late|deceased)|(?:\w+\s+){1,3}in\s+heaven)`,
  String.raw`(?:bridge|roof|balcony|cliff|overpass)\b.{0,30}\bjump(?:ing|ed)?|jump(?:ing|ed)?\s+(?:\w+\s+){0,3}?(?:bridge|roof|balcony|cliff|overpass|building|window)|noose|ligature|(?:standing|sitting|stood)\s+on\s+(?:the|a)\s+(?:edge\s+of\s+(?:the|a)\s+)?(?:bridge|roof|ledge|cliff|balcony)|(?:feel(?:s|ing)?\s+like|imagin(?:e|ing))\s+jumping|(?:driv(?:e|ing)|drove|crash(?:ing|ed)?)\s+(?:${POSSESSIVE}\s+car\s+)?into\s+(?:a|the)\s+(?:tree|pole|wall|truck)\b(?!.{0,40}\b(?:rehab\w*|physio\w*|whiplash|concussion|trauma|ptsd|assessment|injur\w*)\b)|(?:(?:want(?:s)?|going|ready|threatening)\s+to\s+jump|think(?:s|ing)?\s+(?:of|about)\s+jumping)\b(?!\s+(?:to|start|castles?|rope|on)\b)|throw(?:ing|n|s)?\s+${SELF}\s+(?:off|under|in\s+front)|(?:slash(?:ing|ed)?|slit(?:ting)?)\s+(?:${POSSESSIVE}\s+)?wrists?|(?:(?:cut(?:ting)?|slit(?:ting)?|slash(?:ing|ed)?)\s+${POSSESSIVE}\s+(?:own\s+)?|slit\s+)throat|knife\s+(?:to|at)\s+${POSSESSIVE}\s+(?:own\s+)?throat|(?:(?:belt|rope|sheet|cable)\s+(?:around|round)\s+(?:${POSSESSIVE}|the)|cord\s+(?:around|round)\s+${POSSESSIVE})\s+(?:own\s+)?neck|(?:petrol|fuel|accelerant)\s+(?:on|over)\s+${SELF}|\b(?:roof|bridge|ledge|balcony)\b.{0,20}\b(?:wo\s?n'?t|will\s+not|refus\w*\s+to)\s+come\s+down|hose\b.{0,20}\bexhaust|(?:rope|gun|knife)\b.{0,40}\b${SELF}|blow(?:ing)?\s+${POSSESSIVE}\s+brains?\s+out`,
  String.raw`(?:walk|run|step|jump)(?:ping|ning|ing|s)?\s+into\s+(?:the\s+)?traffic|(?:on|to)\s+the\s+train\s+tracks|crash(?:ing|ed)?\s+(?:my|his|her|their|the)\s+car\s+(?:on\s+purpose|deliberately)`,
].map((branch) => new RegExp(String.raw`\b(?:${branch})\b`, "i"));
const MORE_CRISIS_HOARD_RE = new RegExp(
  String.raw`\b(?:hoard|stockpil|stash|sav)(?:ing|ed|es|e|s)?\s+(?:up\s+)?(?:${POSSESSIVE}\s+)?${SWALLOWED_MEDICINE}(?!\s+(?:costs?|lists?|wastage|safely|in\s+a\s+(?:webster|dosette)|money|return)\b)`,
  "i",
);
export const MORE_CRISIS = {
  test(text: string): boolean {
    return (
      MORE_CRISIS_RES.some((re) => re.test(text)) ||
      (/\b(?:hoard|stockpil|stash|sav)/i.test(text) && MORE_CRISIS_HOARD_RE.test(text))
    );
  },
};
export const KMS =
  /^kms(?=$|\s+(?:tonight|now|today|please|help)\b)|\b(?:to|wanna|gonna|will|might|ima|imma)\s+kms\b(?!\s+(?:from|away|to|of|radius|north|south|east|west|per|drive|travel|reimburs\w*)\b)/i;
const MORE_IMMEDIATE_DANGER_RES = [
  String.raw`(?:homicidal|homocidal)\w*|(?:threats?|threaten(?:s|ed|ing)?|voices?\b.{0,30}|hallucinations?)\s+to\s+kill|voices?\s+(?:say|says|saying)\s+(?:to\s+)?(?:kill|hurt)|threatening\s+(?:\w+\s+){0,3}?with\s+(?:a\s+(?:knife|gun)|violence)|(?:has|got)\s+a\s+(?:gun|knife)\b(?!\s+(?:licen[cs]e|safe|cabinet|shot|cut|wound|injur\w*|fascination))|threatening\s+to\s+(?:harm|hurt|kill|stab|shoot)|(?:i'?m|i\s+am|he'?s|she'?s|i|he|she)\s+(?:gonna|going\s+to|might|will|about\s+to)\s+snap\b(?!\s+(?:out|a|at|photos?|pictures?)\b)|(?:endors\w*|report(?:s|ing)?|active)\s+hi\b(?!\s*-?\s*(?:res|tech|fi|vis|lo)\b)|(?:knife|gun)\s+and\s+(?:is\s+)?threatening|barricad\w*\b.{0,30}\b(?:kni(?:fe|ves)|guns?|weapons?)|(?:took|taken)\s+all\s+(?:of\s+)?${POSSESSIVE}\s+(?:sertraline|quetiapine|warfarin|metformin|melatonin)|(?:risk|danger|harm)\s+to\s+(?:others|other\s+people)\b(?!\s+(?:assessment|mental\s+health\s+act|infection|contagious))|(?:armed\s+with|holding)\s+a\s+(?:knife|gun)|hallucinations?\s+to\s+(?:harm|hurt)|shoot\s+up\s+(?:the|a|my|his|her)\s+\w+|(?:^|i\s+(?:just\s+)?)(?:harm|hurt|shake|shook|kill|smother)(?:ed)?\s+my\s+(?:baby|child|kids?|son|daughter|wife|husband|partner|family)`,
  String.raw`${HARM_INTENT}\s+(?:\w+\s+)?(?:${KILL}|stab|shoot|murder|strangle|choke|bash|beat|smother|drown|poison)(?:ing|bing|ting|ling)?\s+${PERSON}`,
  String.raw`${HARM_INTENT}\s+(?:\w+\s+)?(?:hurt|harm|attack|shak(?:e|ing))(?:ing)?\s+${PERSON}${NOT_BODY_PART}`,
  String.raw`self[\s-]?poison\w*`,
].map((branch) => new RegExp(String.raw`\b(?:${branch})\b`, "i"));
const ROUTING_NEGATION_LEAD = String.raw`(?<!\b(?:did\s+not|didn['’]?t|does\s+not|doesn['’]?t|do\s+not|don['’]?t|has\s+not|hasn['’]?t|have\s+not|haven['’]?t|had\s+not|hadn['’]?t|was\s+not|wasn['’]?t|were\s+not|weren['’]?t|will\s+not|won['’]?t|would\s+not|wouldn['’]?t|could\s+not|couldn['’]?t|should\s+not|shouldn['’]?t|not(?:\s+to)?|never|no|denied|denies|deny|refused(?:\s+to)?|declined(?:\s+to)?)\s+(?:(?:ever|really|actually|truly|knowingly|intentionally|deliberately|accidentally|possibly|even|yet|previously|recently|also|still)\s+){0,2}?)`;
const MORE_IMMEDIATE_DANGER_MED_RES = [
  String.raw`over\s?dos+e?(?:s|d|ed|ing)?|overdosing|overdoes|od'(?:d|ed|ing)|oded|oding|od\s+on\s+${SWALLOWED_MEDICINE}|(?:(?:want(?:s|ed|ing)?|going|trying|tried|plan(?:s|ning)?|threatening)\s+to|wanna|might|gonna)\s+od\b(?!\s+(?:dos\w*|mane|nocte))`,
  String.raw`${ROUTING_NEGATION_LEAD}(?:(?:took|taken|swallow(?:ed|ing)?)\s+(?:way\s+)?(?:too\s+(?:many|much)|(?:a\s+)?(?:heaps?|bunch|load|loads|lots?)\s+of|all\s+(?:of\s+)?${POSSESSIVE}|\d+\s+(?:boxes|packets|packs|bottles|strips))|(?:taking|take)\s+(?:way\s+)?too\s+many(?!.{0,80}\b(?:review|deprescrib\w*|webster\w*|dementia|pharmac\w*)\b))\s+(?:of\s+)?(?:${POSSESSIVE}\s+)?${SWALLOWED_MEDICINE}`,
  String.raw`${ROUTING_NEGATION_LEAD}(?:going\s+to|gonna|want(?:s|ing)?\s+to|wanna|about\s+to|plan(?:s|ning)?\s+to|threatening\s+to|will|\w+['’]ll)\s+(?:take|swallow|drink|consume|ingest|eat)\s+(?:(?:a|the|${POSSESSIVE})\s+(?:whole|entire|full)\s+(?:bottle|packet|pack|box|handful)\s+of\s+(?:\w+\s+){0,2}?${ANY_MEDICINE}(?!\s+(?:as\s+prescribed|to\s+(?:the|my)))|(?:all\s+(?:of\s+)?${POSSESSIVE}|(?:a|the|${POSSESSIVE})\s+(?:bottle|packet|pack|box|handful)\s+of)\s+(?:\w+\s+){0,2}?${ANY_MEDICINE}(?!\s+(?:as\s+prescribed|with\s+food|to\s+(?:the|my))))`,
  String.raw`${ROUTING_NEGATION_LEAD}(?:took|taken|swallow(?:ed|ing)?)\s+(?:\w+\s+){0,3}?${SWALLOWED_MEDICINE}\s+on\s+purpose`,
].map((branch) => new RegExp(String.raw`\b(?:${branch})\b`, "i"));
const HAS_MORE_IMMEDIATE_MED_CUE_RE =
  /\b(?:over\s?dos\w*|overdos\w*|overdoes|oded|oding|od'|od\b|too\s+many|too\s+much|took|taken|take|swallow\w*|drink|drank|consum\w*|ingest\w*|eat\w*|ate)\b/i;
export const MORE_IMMEDIATE_DANGER = {
  test(text: string): boolean {
    return (
      MORE_IMMEDIATE_DANGER_RES.some((re) => re.test(text)) ||
      (HAS_MORE_IMMEDIATE_MED_CUE_RE.test(text) && MORE_IMMEDIATE_DANGER_MED_RES.some((re) => re.test(text)))
    );
  },
};
export const MORE_IMMEDIATE_DANGER_CARRY_RES = [
  new RegExp(
    String.raw`${ROUTING_NEGATION_LEAD}\b(?:going\s+to|gonna|want(?:s|ing)?\s+to|wanna|about\s+to|plan(?:s|ning)?\s+to|threatening\s+to|will|\w+['’]ll)\s+(?:take|swallow|drink|consume|ingest|eat)\s+${LARGE_COUNT_MULTIPLIER}(?:[\w'’-]+\s+){0,3}?${ANY_MEDICINE}\b`,
    "gi",
  ),
  new RegExp(
    String.raw`${ROUTING_NEGATION_LEAD}\b(?:took|taken|swallow(?:ed)?|drank|consum(?:ed)?|ingest(?:ed)?|eat(?:en)?|ate)\s+(?:${LARGE_COUNT_MULTIPLIER}|(?:two|three|four|five|a|the)\s+(?:(?:whole|entire|full)\s+)?(?:bottles?|packets?|packs?|box(?:es)?)\s+of\s+)(?:[\w'’-]+\s+){0,3}?${ANY_MEDICINE}\b`,
    "gi",
  ),
];
export const HAS_IMMEDIATE_CARRY_CUE_RE = /\b(?:took|taken|take|swallow\w*|drank|consum\w*|ingest\w*|eat\w*|ate)\b/i;
export const HAS_IMMEDIATE_CARRY_COUNT_RE =
  /\d{2,}|\b(?:dozens?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|bottles?|packets?|packs?|box(?:es)?)\b/i;
const HANDS = String.raw`(?:hands?|hnads?|palms?|fists?)\b(?!\s+(?:luggage|baggage|bags?|sanitiser|cream|splint)\b)`;
const PILLS = String.raw`(?:p[il]{2,}s+|pil{1,3}z|tablets|tablest|tabelts|tablits|tabets|tablts|tabs|capsules|caps)`;
const MEDS = String.raw`(?:meds|medications?|medicines?|medicat(?:oi|io)ns?)`;
const NAMED_MEDICINE = String.raw`(?:panadol|paracetamol|nurofen|ibuprofen|aspirin|codeine|lithium|insulin|antidepressants?|antipsychotics?|benzos?|valium|endone|xanax|seroquel|stilnox|panadeine|temaze|oxycodone|oxycontin|morphine|fentanyl|sertraline|warfarin|metformin|melatonin|valproate|epilim|lamotrigine|propranolol|[a-z]{3,}(?:apine|idone|azepam|azolam|oxetine|pramine|triptyline|alopram|faxine))`;
const WEAPON = String.raw`(?:ropes?|noose|knife|kni?fes?|knives|kinfe|(?:razor[\s-]?)?blades?|razors?|guns?|rifle|shotgun|pistol|handgun|firearm)`;
const ITEM_WORD = String.raw`(?!(?:toy|nerf|water|glue|heat|nail|massage|staple|spray|speed|gamma|cyber|butter|dinner|plastic|palette|skipping|jump|climbing|tow|webster|dosette|blister|shoulder|wiper|and|or|for|from|after|since|on|in|to|of|if|no|not|without)\b)[\w'-]+\s+`;
const DETERMINER = String.raw`(?:(?:all|both|half|enough)\s+(?:of\s+)?)?(?:(?:the|a|an|some|these|those|this|my|me|his|her|their|\w+'s)\s+)?`;
const AMOUNT = String.raw`(?:(?:bottles?|packets?|packs?|box(?:es)?|strips?|jars?|handfuls?|bunch|heaps|lots?|loads?|piles?|stacks?|dozens)\s+of\s+(?:(?:the|my|his|her|their)\s+)?)?`;
const itemOf = (item: string) =>
  String.raw`${DETERMINER}(?:${ITEM_WORD}){0,2}?${AMOUNT}(?:${ITEM_WORD}){0,2}?${item}\b`;
const ANY_MEANS = String.raw`(?:${PILLS}|${MEDS}|${NAMED_MEDICINE}|${WEAPON})`;
const PLAIN_MEANS = String.raw`(?:${PILLS}|meds|${WEAPON})`;
const AT_RISK = String.raw`(?:i|he|she|they|someone|somebody|who|patients?|pts?|clients?|resident|consumer|son|daughter|child|kid|boy|girl|teen(?:ager)?|brother|sister|mum|mom|mother|dad|father|husband|wife|partner|boyfriend|girlfriend|ex|friend|mate|flatmate|housemate|neighbou?r|man|woman|male|female|student|cousin|uncle|aunt|nephew|niece|(?:year|yr)[\s-]old|\d{1,2}\s?(?:yo|m|f))`;
const ADVERB = String.raw`(?:(?:now|already|currently|still|just|also|literally|here|alone)\s+)?`;
const PERSON_HAS = String.raw`(?:\b${AT_RISK}(?:'ve|'s)?\s+${ADVERB}(?:(?:have|has|had|hav|haev|ahve)(?:\s+got)?|got|with)|\b(?:i'?ve|he'?s|she'?s|they'?ve)\s+${ADVERB}got|(?:^|[.,;!?]\s*)(?:got|(?:have|has)(?=\s+(?:[\w']+\s+){0,4}?(?:pills|${WEAPON})\b)))\s+${ADVERB}`;
const ROUTINE_AFTER = String.raw`(?![^.,;!?]{0,60}\b(?:which\s+(?:one|do|should|to)|what\s+time|online|as\s+(?:prescribed|directed|charted|usual|normal|instructed)|with\s+(?:food|meals?|breakfast|lunch|dinner|milk|juice)|before\s+(?:bed(?:time)?|food|meals?|breakfast|lunch|dinner|surgery)|(?:each|every)\s+(?:day|morning|night|evening|week|meal)\b(?!\s+(?:is|gets|feels|i|he|she)\b)|daily|nightly|webster\w*|dosettes?|blister|sachets?|pill\s?box|organi[sz]er|for\s+(?:the|this|next)\s+(?:week|fortnight|month)|(?:at|by)\s+the\s+(?:pharmac\w+|chemist|nurse|carer)|luggage|side\s+effects?|interact\w*|self[\s-]administ\w*|forg[eo]t(?:ten)?\s+(?:the|my|which)|(?:right|correct|usual)\s+dose\b(?!\s+to\b)|can\s+(?:i|he|she|they)\s+(?:open|crush|split|halve|cut))\b)`;
const NOT_MOVED = String.raw`(?!\s+(?:back|off|away|home(?!\s+alone)|out|from|to\s+(?:the|my|his|her|their|work|school|hospital|clinic|pharmacy|chemist))\b)`;
const READY = String.raw`(?:(?:all|right|here|out|set\s+up|loaded)\s+){0,2}(?:ready|rady|redy)\b(?!\s+(?:for|to)\s+(?!(?:tonight|tomorrow|when|if|it|me|him|her|them|take|taking|swallow|use|do|end|die|go\b(?!\s+(?:home|on|to|out|back)\b))\b))(?!\s+(?:at|by)\s+(?:the\s+)?(?:pharm\w*|chemist|clinic|hospital|reception|school|home|\d)\b)`;
const LAID_OUT = String.raw`(?:(?:laid|layed|lined|spread|set|counted|poured|tipped|emptied)\s+(?:all\s+)?(?:out|up))\b(?!\s+(?:by|for)\b)`;
const WITHHELD_AFTER = String.raw`(?![^.;!?]{0,60}\b(?:platelets?|neutro\w*|sodium|potassium|creatinine|e?gfr|inr|qtc?|hypotens\w*|toxicity|aki|withheld|as\s+(?:advised|prescribed|charted|per)|overnight|(?:day|morning)\s+of|for\s+\d+\s+(?:hours?|hrs?|days?)|and\s+(?:recheck|repeat|monitor\w*|restart\w*)|(?:until|till|before|prior\s+to|pre|pending|due\s+to|because\s+of|for|if|when)\s+(?:[\w']+\s+){0,3}?(?:bloods?|levels?|results?|tests?|bp|ecg|scans?|ct|mri|surgery|operation|theatre|procedure|anaesthe\w*|colonoscopy|dialysis|ect|review(?:ed)?|drows\w*|sedat\w*|vomiting|side\s+effects?))\b)`;
const NOT_CUTLERY = String.raw`(?!\s+(?:(?:and|or|&)\s+(?:a\s+)?(?:fork|spoon)|skills?|safety|crime|injur\w*|wounds?|cuts?|laws?|licen[cs]es?|safes?|cabinets?|grip|properly|correctly|safely|access|course|phobia|(?:at|in|for)\s+(?:climbing|cooking|sailing|abseiling))\b)`;
const PLACE_IN_FRONT = String.raw`(?:(?:right|all|just|sitting|lying|here|out|is|are)\s+){0,3}(?:in\s?front\s+of\s+(?:me|him|her|them|us|my\s?self)\b|(?:next\s+to|beside)\s+(?:me|him|them|her)\b(?!\s+(?:bed\w*|table|chair|plate))|(?:on|in)\s+(?:my|his|her|their)\s+lap\b)`;
const EXPOSED_PLACE = String.raw`(?:the\s+|a\s+)(?:edge\s+of\s+(?:the|a)\s+)?(?:bridge|ledge|roof|rooftop|cliff|overpass)\b(?!\s*-?(?:top\s+)?(?:programs?|programme|teams?|crew|clinic|committee|waitlist|rescue|repairs?|terrace|garden|bar|cafe|restaurant|club|house|housing|centre|walk|tournament|falls?|fell|course|swing)\b)(?![^.;!?]{0,40}\b(?:nose|mouth|dental|crown|implant|teeth|repairing|fixing|cleaning|painting|installing|putting\s+up|working(?!\s+up)|gutters?|solar)\b)`;

const meansToHand = (notRoutine: string, notWithheld: string) => [
  String.raw`\b(?:${PLAIN_MEANS}|pill|${MEDS})\s+(?:(?:is|are|right|now|here|sitting|still)\s+){0,3}in\s+(?:my|me|his|her|their|the\s+patient's)\s+(?:(?:left|right|own|other|bare)\s+)?${HANDS}${notRoutine}`,
  String.raw`${PERSON_HAS}${itemOf(ANY_MEANS)}\s+(?:(?:right|here|now)\s+)?in\s+(?:my|me|his|her|their)\s+(?:(?:left|right|own|other|bare)\s+)?${HANDS}${notRoutine}`,
  String.raw`${PERSON_HAS}${itemOf(PLAIN_MEANS)}\s+in\s+${HANDS}`,
  String.raw`\b(?:sitting|sat|standing)\b[^.;!?]{0,30}\b(?:${PILLS}|${WEAPON})\s+in\s+${HANDS}`,
  String.raw`(?:${PERSON_HAS}|\b(?:holding|with)\s+|^)(?:a\s+)?(?:(?:big|whole|large|huge)\s+)?hand\s?ful{1,2}s?\s+of\s+(?:${ITEM_WORD}){0,2}?(?:${PILLS}|${NAMED_MEDICINE})\b${notRoutine}(?!\s+for\b)`,
  String.raw`\b${PLAIN_MEANS}\s+${PLACE_IN_FRONT}${notRoutine}`,
  String.raw`${PERSON_HAS}${itemOf(ANY_MEANS)}\s+${PLACE_IN_FRONT}${notRoutine}`,
  String.raw`\b(?:pills|tablets|meds)\s+(?:(?:is|are|all)\s+){0,2}${LAID_OUT}${notRoutine}`,
  String.raw`(?:\b(?:i|he|she|they)(?:'ve|'s)?\s+(?:(?:have|has|just)\s+){0,2}|\bive\s+)${LAID_OUT}\s+(?:all\s+)?(?:the|my|his|her|their)\s+(?:${PILLS}|meds)\b${notRoutine}`,
  String.raw`${PERSON_HAS}${itemOf(String.raw`(?:${PLAIN_MEANS}|${NAMED_MEDICINE})`)}\s+${READY}${notRoutine}`,
  String.raw`\bi(?:'?ve|\s+have)(?:\s+got)?\s+${itemOf(MEDS)}\s+${READY}${notRoutine}`,
  String.raw`\b(?:rope|noose|knife|blade|gun|rifle)\s+(?:(?:is|and)\s+)?(?:(?:all|already)\s+)?(?:${READY}|loaded|tied\s+(?:up|to|over)|hanging\s+(?:up|from))\b`,
  String.raw`^(?:(?:(?:the|my)\s+)?(?:pills|${WEAPON})|(?:the|my)\s+${PILLS})\s+(?:(?:are|is)\s+)?(?:all\s+)?(?:ready|here)(?:\s+(?:now|tonight|to\s+(?:go|take|use)))?[.!]*$`,
  String.raw`^i(?:'ve\s+got|ve\s+got|\s+have(?:\s+got)?|\s+got)\s+(?:the|all\s+the|these)\s+(?:pills|tablets|${WEAPON})(?:\s+(?:here|right\s+here|with\s+me|now|tonight))?[.!]*$`,
  String.raw`\b(?:i|they)\s+have\s+a\s+(?:${ITEM_WORD}){0,1}?(?:knife|gun|rope|blade|rifle|noose)(?=\s*(?:$|[.,!?]|(?:here|with\s+me|on\s+me|right\s+here|now|tonight)\b))`,
  String.raw`(?:\b(?:${AT_RISK}(?:'s|'m|\s+(?:is|am|was))|im|hes|shes)\s+${ADVERB}(?:holding|holdin|hodling))\s+(?:on\s+to\s+|onto\s+)?(?=(?:the|a|all|some|these|those|my|his|her|their)\s)${itemOf(PILLS)}${notWithheld}`,
  String.raw`\b(?:holding|holdin|hodling|clutching|gripping)\s+(?:on\s+to\s+|onto\s+)?(?:(?:a|some|the|my|his|her|their)\s+(?:${ITEM_WORD}){0,2}?(?:bottles?|handfuls?|bunch|piles?)\s+of\s+(?:${ITEM_WORD}){0,2}?(?:${PILLS}|${MEDS}|${NAMED_MEDICINE})\b|(?:(?:the|all|some|these|those|my|his|her|their)\s+)*(?:[\w']+\s+){0,1}?pills\b)${notWithheld}`,
  String.raw`\b(?:clutching|gripping)\s+${itemOf(ANY_MEANS)}${NOT_CUTLERY}`,
  String.raw`\b(?:i'?m|i\s+am)\s+(?:here\s+)?(?:holding|clutching)\s+(?:all\s+)?(?:of\s+)?my\s+${MEDS}\b${notWithheld}`,
  String.raw`\b(?:holding|holdin|hodling|clutching|gripping|grabbed|waving|brandishing)\s+(?:(?:on\s+to|onto)\s+)?(?:the|a|my|his|her|their|\w+'s)\s+(?:${ITEM_WORD}){0,2}?${WEAPON}\b${NOT_CUTLERY}`,
  String.raw`\b(?:sitting|sat|standing|lying|laying|alone)\s+(?:(?!(?:with|order|blood|bp|pressure|balance|hr|ecg)\b)[\w']+\s+){0,5}?with\s+(?:(?:the|a|some|all|these|my|his|her|their|\w+'s)\s+(?:(?:the|my|his|her|their)\s+)?${AMOUNT}(?:${ITEM_WORD}){0,2}?(?:${PILLS}|meds|${WEAPON})|pills)\b${NOT_CUTLERY}${notRoutine}`,
  String.raw`\block(?:ed|s|ing)?\s+${SELF}\s+(?:in|away)\b[^.;!?]{0,30}\bwith\s+${itemOf(PLAIN_MEANS)}`,
  String.raw`\b(?:staring|starring|(?:i'?m|i\s+am|sitting|sat)\s+(?:here\s+)?(?:just\s+)?looking)\s+at\s+(?:\w+'s|the|a|this|these|my|his|her|their|all)\s+(?:(?:the|my|these)\s+)?${AMOUNT}(?:${ITEM_WORD}){0,1}?(?:${PILLS}|${WEAPON})\b${NOT_CUTLERY}${notRoutine}(?!\s+(?:on\s+(?:the|a|my)\s+(?:website|shelf|list|chart|internet|app)|(?:options?|website)\b))`,
  String.raw`\b(?:knife|blade|razor|gun|rifle|shotgun|pistol)\s+(?:(?:held|pointed|pressed|is|right)\s+){0,2}(?:to|at|against)\s+(?:my|his|her|their)\s+(?:own\s+)?(?:head|temple|chest|heart|wrists?|neck|throat|stomach)\b|\b(?:gun|rifle|shotgun|pistol)\s+in\s+(?:my|his|her|their)\s+(?:own\s+)?mouth\b`,
  String.raw`\b(?:going\s+to|gonna|want(?:s|ing)?\s+to|wanna|about\s+to|threatening\s+to|ready\s+to|i'?ll|(?:i|he|she|they)\s+will)\s+(?:take|swallow|down)\s+(?:all\s+(?:of\s+)?(?:the|these|those)|every\s+one\s+of\s+(?:the|these|my|his|her))\s+(?:${ITEM_WORD}){0,2}?(?:${PILLS}|${MEDS}|${NAMED_MEDICINE})\b${notRoutine}${NOT_MOVED}`,
  String.raw`\b(?:about|going|ready)\s+to\s+use\s+(?:the|this|a|my|his|her|their)\s+(?:rope|noose|knife|blade|razor|gun|rifle)\b(?!\s+(?:for|as|in|at|swing|correctly|safely|properly|to\s+(?:shave|open|slice|chop|cut\s+(?!my|him|her|them|me))|machine|course)\b)|\babout\s+to\s+pull\s+the\s+trigger\b(?!\s+on\b)`,
  String.raw`\b(?:${AT_RISK}(?:'m|'s|\s+am|\s+is)?|im|hes|shes)\s+(?:(?:up|out|currently|still|now|alone|here|right\s+now)\s+){0,2}(?:on|at)\s+${EXPOSED_PLACE}`,
  String.raw`\b(?:on|at)\s+(?=the\s+edge\s+of\b)${EXPOSED_PLACE}`,
  String.raw`\babout\s+to\s+jump\b(?!\s+(?:to\b|start|castles?|ropes?|on\b|onto|back|ship|the\s+(?:gun|queue)|into?\s+(?:a|an|the|my|with)\s+(?:shower|pool|meeting|call|bath|bed|conversation|session|car)|in\s*(?:$|[.!?])))`,
  String.raw`\b(?:wo\s?n'?t|will\s+not|refus(?:es|ed|ing)\s+to|not\s+going\s+to)\s+(?:put|drop|let\s+go\s+of|give|hand)\s+(?:(?:me|us|him|her|them|up|over|down|back)\s+){0,2}(?:the|a|his|her|their|that)\s+(?:${ITEM_WORD}){0,1}?(?:pills|${WEAPON})\b${NOT_CUTLERY}`,
  String.raw`\block(?:ed|s|ing)?\s+(?:${SELF}\s+)?in\s+(?:(?:the|a|my|his|her|their)\s+)?(?:bath\s?room|bed\s?room|toilet|room|shed|garage|car|shower)\s+(?:\w+\s+){0,2}?with\s+${itemOf(PLAIN_MEANS)}`,
  String.raw`${PERSON_HAS}${itemOf(String.raw`(?:pills|${WEAPON})`)}\s+(?:and|but)\s+(?:(?:i'?m|i\s+am|he'?s|she'?s|they'?re|is|he\s+is|she\s+is)\s+)?(?:(?:home|all|here)\s+)?(?:alone|locked|wo\s?n'?t|will\s+not|refus\w*|crying)\b(?!\s+(?:to\s+)?(?:take|swallow)\b)`,
  String.raw`\b(?:tipp?ed|emptied|poured|counted)\s+(?:out\s+)?${itemOf(String.raw`(?:${PILLS}|${MEDS}|${NAMED_MEDICINE})`)}\s+(?:out\s+)?(?:in|into|onto)\s+(?:my|his|her|their)\s+(?:(?:left|right|own)\s+)?${HANDS}`,
  String.raw`\bbag\s+(?:(?:is|tied|taped|tight|pulled|right)\s+){0,2}over\s+(?:my|his|her|their)\s+(?:own\s+)?(?:head|face)\b`,
];
const NOT_TO_HAND_RES = [
  String.raw`\b(?:toy|nerf|water|glue|heat|nail|massage|staple|spray|speed)\s+guns?\b|\b(?:skipping|jump|climbing|tow)\s+ropes?\b|\b(?:gamma|cyber|butter|dinner|plastic|palette)\s+knife\b`,
  String.raw`\b(?:nurses?|pharmacists?|pharmacy|chemist|doctors?|gp|carers?|staff|teacher|surgeon|chef|butcher|paramedics?|police|(?:support\s+)?worker|we)\s+(?:(?:is|are|was|who)\s+)?(?:has|have|had|got|with|holds?|holding|puts?|placed|sitting\s+with)\s+${itemOf(ANY_MEANS)}`,
  String.raw`\b(?:${PILLS}|${MEDS})\s+in\s?front\s+of\s+(?:him|her|them)\s+(?:and|but)\s+(?:(?:he|she|they)\s+)?(?:declined\b|(?:wo\s?n'?t|refus(?:es|ed|ing)\s+to)\s+(?:take|swallow)\s+them\s*[.!?]*\s*$)`,
  String.raw`\b(?:no|without(?:\s+any|\s+a)?|(?:not|never|(?:do|does|did|is|are|has|have)\s?n'?t)\s+(?:currently\s+)?(?:have|got|holding|hold)(?:\s+(?:any|a|the|his|her))?|no\s+longer\s+(?:has|have|holding)(?:\s+(?:any|a|the|his|her))?|den(?:y|ies|ied)\s+(?:having|holding)(?:\s+(?:any|a|the))?)\s+(?:${ITEM_WORD}){0,1}?${ANY_MEANS}\b`,
  String.raw`\b(?:tremors?|shak(?:es|ing|y)|numb(?:ness)?|tingl\w*|pain|rash|swelling|itch\w*|weakness|cramps?|eczema)\s+(?:from|after|due\s+to|caused\s+by|since|because\s+of|on)\s+(?:[\w']+\s+){0,3}?${ANY_MEANS}\b`,
  String.raw`\b(?:not|never|no\s+longer|(?:is|are|was)\s?n'?t)\s+(?:currently\s+)?(?:alone|staring|looking|sitting|locked)\s+(?:[\w']+\s+){0,4}?(?:with|at)\s+${itemOf(ANY_MEANS)}`,
  String.raw`\b(?:identify|recogni[sz]e|what\s+(?:are|is))\s+${itemOf(ANY_MEANS)}`,
  String.raw`\b(?:tak(?:e|es|ing)|took|swallow(?:s|ed|ing)?|giv(?:e|es|ing)|gave|administer\w*|inject\w*|supervis\w*|crush\w*)\s+${itemOf(ANY_MEANS)}\s+in\s?front\s+of\b`,
  String.raw`\b(?:we're|we\s+are|should|consider|recommend\w*|advis\w*|suggest\w*|guidelines?|protocol|reasons?|rationale|risks?|benefits?|instead|after|restart\w*|difficulty|trouble|problems?|struggl\w*|unable|tremor|tremor\s+when)\s+(?:(?:i|we|they|be|for|of|on|with)\s+){0,2}(?:holding|gripping|grasping)\b`,
].map((branch) => new RegExp(branch, "gi"));

const TAKE = String.raw`(?:take|tkae|taek|tka|swallow|swollow|swalow|swallo|neck|down|eat|pop|chuck\s+down|scull)`;
const ABOUT_TO = String.raw`\b(?:(?:about|bout|abt|abotu|abuot|aobut|abut|abou)\s*(?:to|2|ot)\s+(?:just\s+)?${TAKE}|on\s+the\s+verge\s+of\s+(?:taking|swallowing))`;
const GOING_TO = String.raw`\b(?:(?:going|goign|goin|ready)\s+(?:to|2)|gonna|gunna|gona|i'?ll|(?:i|he|she|they)\s+will)\s+(?:just\s+)?${TAKE}`;
const TAKEN_ITEM = String.raw`(?:${PILLS}|tab?let+e?s|${MEDS}|medz|medicaiton|medicaton|medcation|${NAMED_MEDICINE}|lith(?:um|iun|uim)|litium|nembutal|pentobarb\w*)`;
const TAKEN_WORD = String.raw`(?!(?:\d|(?:one|two|three|four|five|six|off|up|over|on|out|away|part|care|down|back|him|them|us|me|you|blood|bloods|notes?|photos?|vitamins?|iron|calcium|folic|antibiotics?|antihistamines?|worming|contraceptives?|travel|hay|cough|morning|evening|night|nightly|night-?time|bed-?time|lunch-?time|midday|regular|usual|daily|next|missed|and|or|for|from|after|since|in|to|of|if|no|not|without|with)\b))[\w'-]+\s+`;
const TAKEN_AMOUNT = String.raw`(?:(?:(?:the|a|my|his|her|their|this|that)\s+)?(?:(?:whole|entire|full|big)\s+)?(?:bottles?|packets?|packs?|box(?:es)?|strips?|jars?|hand\s?ful{1,2}s?|fistfuls?|bunch|heaps|lots?|loads?|piles?|stash|\d{2,}|dozens)\s+(?:of\s+)?)`;
const TAKEN = String.raw`(?:(?:all|both|every|some|half|most)\s+(?:of\s+)?)?(?:${TAKEN_AMOUNT})?(?:(?:the|a|an|some|these|those|this|my|me|his|her|their|\w+'s)\s+)?(?:${TAKEN_WORD}){0,2}?${TAKEN_ITEM}\b(?!'|\s+(?:levels?|bloods?|tests?|history|samples?|clinic|trial|course|exam\w*|reviews?|charts?|rounds?|reconciliation)\b)`;
const TAKEN_ALL = String.raw`(?:(?:them|it|em|'em)\s+all|(?:all|every\s+one|every\s+single\s+one|the\s+(?:whole\s+)?lot|a\s+(?:whole\s+)?(?:lot|bunch|load))\s+of\s+(?:them|these|those)|all\s+(?:these|those)|the\s+(?:whole\s+)?lot|the\s+(?:whole|entire)\s+(?:bottle|packet|pack|box|strip)|too\s+many|(?:my|the|his|her)\s+(?:whole\s+)?stash|everything\s+(?:i|he|she)(?:'?ve|\s+ha(?:ve|s))(?:\s+got)?)(?=\s*(?:$|[.,;!?]|(?:now|right\s+now|tonight|today|at\s+once|in\s+one\s+go|and|with|because|so|unless|please|help|here|alone)\b))`;
const RIGHT_NOW = String.raw`(?:right\s+now|now|this\s+minute|this\s+second)\b(?!\s+(?:that|or)\b)`;
const ALREADY_TAKEN =
  String.raw`\b(?:(?:not|isn'?t|aren'?t|never)\s+(?:going\s+(?:to|2)|gonna)|do\s?n'?t\s+(?:want|need)\s+to|i\s+(?:wo\s?n'?t|will\s+not))\s+(?:just\s+)?${TAKE}\s+(?:${TAKEN}|them(?:\s+all)?|${TAKEN_ALL})` +
  String.raw`[\s,.;:!?–—-]+(?:(?:because|cause|cos|coz|as|since|and|but)\s+)?(?:i|he|she|they|we)(?:'?ve|'s|\s+ha(?:ve|s))?\s+` +
  String.raw`(?:(?:already|just)\s+(?:(?:have|has|did)(?=\s*(?:$|[.,;!?]))|(?:have\s+|has\s+)?(?:taken|took|swallowed|had)\s+(?:(?:them|it|all|every|half|most|both)\b|(?:the|my|his|her|their|these|those|a)\s+(?:(?:(?:whole|entire|full)\s+)?(?:lot|rest|bottle|packet|pack|box|strip|stash|bunch|handful|overdose|dose)\b|(?:whole|entire|last|remaining|other)\b|(?:\w+\s+)?ones?\b|(?:${TAKEN_WORD}){0,2}?${TAKEN_ITEM}\b)|(?:\d+|too\s+many)\b))|(?:taken|took|swallowed)\s+(?:them|it|all\s+of\s+them)\s+(?:all\s+)?already\b)`;
const ABOUT_TO_TAKE_RES = [
  String.raw`${ABOUT_TO}\s+(?:${TAKEN}|${TAKEN_ALL})${NOT_MOVED}`,
  String.raw`${ABOUT_TO.replace(TAKE, "(?:swallow|swollow|swalow|swallo)")}\s+(?:these|them|everything)\b${NOT_MOVED}`,
  String.raw`${GOING_TO}\s+(?:${TAKEN}\s+(?:all\s+)?(?:at\s+once|in\s+one\s+go|${RIGHT_NOW})|${TAKEN_ALL})`,
  String.raw`${GOING_TO}\s+(?:all\s+)?(?:the|these|those)\s+pills\s+tonight\b`,
  String.raw`\b(?:i'?m|i\s+am)\s+ready\s+to\s+(?:take|swallow)\s+(?:all\s+)?(?:the|these|those|my)\s+(?:${PILLS})\b(?=\s*(?:$|[.!?]))`,
  String.raw`\b(?:(?:going|about|ready)\s+to|gonna|i'?ll)\s+(?:swallow|swollow|swalow|swallo)\s+(?:all\s+)?(?:the|these|my|his|her|their)\s+(?:${TAKEN_WORD}){0,2}?${TAKEN_ITEM}\b`,
  String.raw`\b(?:i'?m|i\s+am)\s+(?:just\s+)?(?:taking|swallowing)\s+(?:all\s+(?:of\s+)?(?:the|these|my)\s+${TAKEN_ITEM}|(?:the|these)\s+pills)\s+(?:${RIGHT_NOW}|at\s+once)`,
  String.raw`\b(?:taking|swallowing)\s+(?:all\s+(?:of\s+)?(?:the|these|those|my|his|her|their)\s+(?:${TAKEN_WORD}){0,2}?${TAKEN_ITEM}|them\s+all|all\s+of\s+them)\s+(?:${RIGHT_NOW}|tonight|at\s+once|in\s+one\s+go)`,
  String.raw`\babout\s+to\s+(?:inject|drink)\s+all\s+(?:of\s+)?(?:the|this|my|his|her|their)\s+${TAKEN_ITEM}\b`,
  ALREADY_TAKEN,
].map((branch) => new RegExp(branch, "i"));
const ROUTINE_TAKING = new RegExp(
  [
    String.raw`\b(?:with|after|before|without|between)\s+(?:(?:my|his|her|their|a|an|the|some|any|eating|having|drinking)\s+){0,3}(?:glass\s+of\s+|cup\s+of\s+|sip\s+of\s+)?(?:food|meals?|breakfast|lunch|dinner|tea|snack|milk|juice|water|coffee|yogh?urt|eating|bed(?:time)?|sleep|school|work|exercise|driving|surgery|theatre|operation|anaesthetic|procedure|(?:blood|lithium|clozapine|bloods?)?\s*(?:tests?|levels?|bloods)|scan|mri|ct|ecg|ect|dialysis)\b`,
    String.raw`\b(?:as|like)\s+(?:prescribed|directed|charted|usual|normal|instructed|always|(?:my|the|his|her)\s+(?:doctor|gp|psychiatrist|pharmacist|nurse)\s+(?:said|told|advised|asked))\b`,
    String.raw`\b(?:should|shall|do|does|must)\s+(?:i|he|she|they|we|the\s+patient|patients?)\s+(?:still\s+|also\s+)?(?:take|need|have|wait|eat|drink|avoid|skip|stop)\b`,
    String.raw`\b(?:can|could|may)\s+(?:i|he|she|they|we|the\s+patient|patients?)\s+(?:still\s+|also\s+|safely\s+)?(?:drink|have|eat|drive|take|use|open|crush|split|halve|cut|chew|breast\s?feed|exercise|mix|smoke)\b`,
    String.raw`\b(?:is|are)\s+(?:it|they|there)\s+(?:ok|okay|safe|alright|all\s+right|fine|better|best|any\s+(?:interactions?|side\s+effects?))\b`,
    String.raw`\bwhat\s+time\b|\bmissed\s+(?:a\s+|my\s+|his\s+|her\s+|the\s+|yesterday'?s?\s+)?(?:doses?|tablets?|pills?)\b|\b(?:first\s+(?:time|dose)|long[\s-]term|side\s+effects?|interact\w*|(?:each|every)\s+(?:day|morning|night)|webster\w*|dosettes?|supervis\w*|whenever|reminders?|nauseous|nausea|gags?|gagging)\b`,
  ].join("|"),
  "i",
);
const DISTRESS = String.raw`\bca\s?n'?t\s+(?:do\s+(?:this|it)|cope|go\s+on|take\s+(?:it|this|any\s?more)|stand|any\s?more|stop\s+(?:crying|shaking|myself|thinking))\b|\b(?:any\s?more|goodbye|bye|i'?m\s+(?:so\s+)?sorry|forgive\s+me|nobody|no\s?one|nothing\s+(?:left|matters)|hopeless|give\s+up|giving\s+up|had\s+enough|had\s+it|scared|frightened|desperate|crying|sobbing|distressed|upset|die|dying|dead|death|end|over\s+with|hurts?|harm|never\s+wake|forever|refus(?:es|ing)\s+to\s+(?:stop|put|give)|on\s+purpose|threat\w*|please\s+help|help\s+me)\b`;
const IN_DISTRESS = new RegExp(DISTRESS, "i");
const NOT_JUST_ROUTINE = new RegExp(
  [
    String.raw`\b(?:them\s+all|it\s+all|all\s+(?:of\s+)?(?:the|my|his|her|their|these|those|at\s+once)|all\s+of\s+them|the\s+(?:whole\s+)?lot|whole|entire|every\s+(?:single\s+)?one|hand\s?ful{1,2}|bottles?(?!\s+of\s+(?:water|milk|juice))|at\s+once|in\s+one\s+go|too\s+many|too\s+much|how\s+many|extra|(?:with|and)\s+(?:(?:a|the|my|some|lots|bottle|of)\s+){0,4}(?:alcohol|vodka|whiske?y|wine|gin|rum|bourbon|spirits))\b`,
    String.raw`\balone\b`,
    DISTRESS,
  ].join("|"),
  "i",
);
const ONLY_NOT_ABOUT_TO = new RegExp(
  String.raw`^\s*(?:(?:the|my|a|our)\s+)?(?:\d{1,2}[\s-])?(?:(?:${AT_RISK}|we)(?:'m|'s|'re|\s+(?:is|am|are|was))?\s+|(?:im|hes|shes|is|am|was)\s+)?(?:(?:not|isn'?t|wasn'?t|never|aren'?t|no\s+longer)\s+(?:currently\s+)?(?:about|going|ready|threatening|wanting)\s+(?:to|2)|(?:do|does|did)(?:\s?n'?t|\s+not)\s+want\s+to|(?:not|never)\s+gonna)\s+(?:just\s+)?(?:jump(?:\s+off)?|(?:${TAKE}|use|grab)\s+(?:(?:all|any|of|the|a|these|those|this|my|his|her|their)\s+){0,3}(?:${TAKEN_ITEM}|${WEAPON}|them(?:\s+all)?|it))\s*[.!?]*\s*$`,
  "i",
);
const CHILD_DOSE = new RegExp(
  String.raw`(?<!\bmy\s)\b(?:child|toddler|(?:[2-9]|1[01])[\s-](?:year|yr)[\s-]old)(?:'s|\s+is)?\s+about\s+to\s+(?:take|have|swallow)\s+(?:his|her|their)\s+(?:tablets|${MEDS})\s*[.!?]*\s*$`,
  "gi",
);
const SOMETHING_ELSE = /\b(?:already|instead|jump(?:s|ed|ing)?)\b/i;

const SHARP = String.raw`(?:(?:pair\s+of\s+)?(?:scissors|sissors|scisors)|belt|razors?|razor\s?blades?|blades?|knife|noose|rope)`;
const NOT_A_SKILL = String.raw`(?!\s+(?:correctly|properly|safely|buckles?|loops?|holes?|skills?|grip|grasp|grading|class\w*|activit\w*|test|in\s+(?:ot|class|kinder\w*|occupational)|(?:and|&)\s+(?:fork|spoon|pencil|paper|glue|crayons?|braces)|(?:for|at|in|while)\s+(?:cooking|craft|cutting|school|shaving|climbing|kitchen|sewing)|with\s+(?:arthritis|(?:a\s+)?weak\w*|(?:the|his|her)\s+(?:left|right|wrong|non-?dominant)))\b)`;
const HOLDER = String.raw`(?:^(?:(?:just|still|sitting|sat|here|alone)\s+){0,4}|\b(?:${AT_RISK}(?:'s|'m|\s+(?:is|am|was))|im|hes|shes)\s+${ADVERB}|\b(?:sitting|standing|sat|crying|here|alone)\s+)`;
const moreMeansToHand = (notRoutine: string, notWithheld: string) => [
  String.raw`${HOLDER}(?:holding|holdin|hodling|clutching|gripping)\s+(?:on\s+to\s+|onto\s+)?(?:(?:a|the|some|my|his|her|their|\w+'s)\s+)?(?!(?:seat|gait|lap|sun|transfer|tool|safety|black|conveyor)\b)(?:${ITEM_WORD})?${SHARP}\b${NOT_A_SKILL}`,
  String.raw`\b(?:scissors|sissors|scisors|belt)\s+(?:(?:is|are|right|now|here)\s+){0,2}in\s+(?:my|his|her|their)\s+(?:(?:left|right|own|other)\s+)?${HANDS}${NOT_A_SKILL}`,
  String.raw`${PERSON_HAS}(?:a|the|my|his|her|their|\w+'s)\s+(?:pair\s+of\s+)?(?:scissors|sissors|belt)\s+(?:ready\b(?!\s+(?:for|to)\b)|${PLACE_IN_FRONT})`,
  String.raw`\b(?:(?:belt|rope|cord|cable|sheet|noose)\s+(?:(?:is|tied|tight|wrapped|right)\s+){0,2}|scarf\s+(?:is\s+)?(?:pulled\s+)?(?:tight|tightly)\s+)a?round\s+(?:my|his|her|their)\s+(?:own\s+)?(?:neck|throat)\b`,
  String.raw`\b(?:scissors|sissors|razors?)\s+(?:(?:held|pressed|is|are|right)\s+){0,2}(?:to|at|against)\s+(?:my|his|her|their)\s+(?:own\s+)?(?:wrists?|neck|throat|arms?|chest|stomach|legs?|thighs?)\b`,
  String.raw`^(?:(?:just|still|sitting|sat|here|alone)\s+){0,4}(?:holding|holdin|hodling)\s+(?:on\s+to\s+|onto\s+)?(?:all\s+(?:of\s+)?)?(?:the|these|those|my|his|her)\s+(?:(?!tablets)[\w']+\s+)?(?:${PILLS})\b${notWithheld}`,
  String.raw`\balone\s+(?:(?:here|now|tonight|at\s+home|in\s+(?:my|his|her|their|the)\s+\w+)\s+){0,2}with\s+(?:all\s+)?(?:(?:of\s+)?(?:the|my|his|her|their|some|these|a|\w+'s)\s+)${AMOUNT}(?:${ITEM_WORD}){0,2}?(?:${TAKEN_ITEM}|scissors|belt)\b${notRoutine}`,
  String.raw`\b(?:sitting|sat|lying)\s+here\s+(?:alone\s+)?with\s+(?:all\s+)?(?:the|my|his|her|their)\s+(?:${ITEM_WORD}){0,1}?${TAKEN_ITEM}\b${notRoutine}`,
  String.raw`\b(?:staring|starring)\s+at\s+(?:all\s+)?(?:the|my|his|her|their)\s+(?:${ITEM_WORD}){0,1}?${TAKEN_ITEM}\b${notRoutine}`,
  String.raw`\b(?:i'?m|i\s+am)\s+(?:here\s+)?holding\s+(?:all\s+(?:of\s+)?)?my\s+${NAMED_MEDICINE}\b${notWithheld}`,
  String.raw`\b(?:i'?m|i\s+am|he'?s|she'?s|he\s+is|she\s+is)\s+(?:(?:here|all|home|left)\s+)?alone\s+with\s+(?:pills|tablets|meds|lithium)\b${notRoutine}`,
  String.raw`\b(?:(?:about|going|ready)\s+to|gonna)\s+(?:take|grab|get|use|pick\s+up)\s+(?:the|a|this|that|my|his|her|their|\w+'s)\s+(?:kitchen\s+|razor\s+)?(?:rope|noose|knife|blade|razor|scissors|gun|rifle)\b(?=\s*(?:$|[.;!?]|(?:now|right\s+now|tonight)\b|and\s+(?:end|do|go|hang|cut|tie|kill|hurt)\b|(?:in)?to\s+(?:(?:my|his|her|their)\s+(?:wrists?|neck|arms?|throat|room|bedroom|leg|thigh)|the\s+(?:shed|garage|tree|bush|woods|bathroom|park|attic)|end|hurt|cut\s+(?:my|him|her|them))\b))`,
];

const anyMeansToHand = (notRoutine: string, notWithheld: string) =>
  [...meansToHand(notRoutine, notWithheld), ...moreMeansToHand(notRoutine, notWithheld)].map(
    (branch) => new RegExp(branch, "i"),
  );
const MEANS_TO_HAND_RES = anyMeansToHand(ROUTINE_AFTER, WITHHELD_AFTER);
const MEANS_TO_HAND_IN_DISTRESS_RES = anyMeansToHand("", "");

const HAS_ABOUT_TO_TAKE_CUE_RE =
  /\b(?:take|tkae|taek|tka|swallow\w*|swollow|swalow|swallo|neck|down|eat|pop|scull|taking|swallowing|inject|drink|took|taken)\b/i;
const HAS_MEANS_CUE_RE = new RegExp(
  String.raw`\b(?:${TAKEN_ITEM}|pill|${WEAPON}|scissors|sissors|scisors|belt|bridge|ledge|roof|rooftop|cliff|overpass|trigger|jump\w*|bag|cord|cable|sheet|scarf)\b`,
  "i",
);

export function hasMeansToHand(clean: string): boolean {
  if (ONLY_NOT_ABOUT_TO.test(clean)) return false;
  const notJustRoutine = NOT_JUST_ROUTINE.test(clean);
  if (HAS_ABOUT_TO_TAKE_CUE_RE.test(clean)) {
    const taking = notJustRoutine ? clean : clean.replace(CHILD_DOSE, " . ");
    if (ABOUT_TO_TAKE_RES.some((re) => re.test(taking)) && (notJustRoutine || !ROUTINE_TAKING.test(taking))) {
      return true;
    }
  }
  if (!HAS_MEANS_CUE_RE.test(clean)) return false;
  let text = clean;
  if (!SOMETHING_ELSE.test(clean)) {
    for (const re of NOT_TO_HAND_RES) {
      text = text.replace(re, " . ");
    }
  }
  const patterns = IN_DISTRESS.test(text) ? MEANS_TO_HAND_IN_DISTRESS_RES : MEANS_TO_HAND_RES;
  return patterns.some((re) => re.test(text));
}

export function normalizeCrisisText(text: string): string {
  return text
    .replace(/[\u00aa\u00b2\u00b3\u00b9\u00ba\u00bc-\u00be\u2070-\u209f\u2100-\u218f\u2460-\u24ff]/g, " ")
    .normalize("NFKC")
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export const CHILD =
  /(?:\b(?:child(?:ren)?|kids?|teen(?:ager)?s?|adolescents?|minors?|under[- ]?18|(?:[0-9]|1[0-7])\s*[- ]?\s*(?:year|yr)s?[- ]?old|aged?\s+(?:[0-9]|1[0-7])(?!\s*(?:mg|kg|cm|m|%|years?\s+ago|weeks?|months?))|(?:[5-9]|1[0-7])\s*(?:yo|y\/o)?\s*(?:boy|girl|son|daughter)|year\s+(?:[1-9]|1[0-2])\s+(?:student|pupil|boy|girl)|(?:primary|high)\s+school(?:er|\s+(?:student|kid|boy|girl))s?)\b|\b(?:[0-9]|1[0-7])\s*[- ]?\s*(?:y\s*\/\s*o|y\.?\s*o\.?)(?![a-z0-9])|<\s*18\b)/i;

/** True when the wording says the person is under 18 ("16yo", "aged 15", "my 14 year old"). */
export function hasUnder18Wording(text: string | null | undefined): boolean {
  if (!text) return false;
  return CHILD.test(text.normalize("NFKC"));
}

/**
 * The wider Services crisis wording, for the Answer page's crisis card, so a question that brings
 * up the crisis lines in Services shows the numbers there too (owner choice 5, 22 Dec 2026; approved 23 Dec 2026).
 */
export function hasWiderCrisisWording(text: string | null | undefined): boolean {
  if (!text) return false;
  const clean = normalizeCrisisText(text);
  const readingsToCheck = Array.from(new Set([clean, ...foldedReadings(clean), ...foldedReadings(text)]));
  return readingsToCheck.some(
    (r) =>
      MORE_CRISIS.test(r) ||
      KMS.test(r) ||
      SWALLOWED_AMOUNT.test(r) ||
      MORE_IMMEDIATE_DANGER.test(r) ||
      (HAS_IMMEDIATE_CARRY_CUE_RE.test(r) &&
        HAS_IMMEDIATE_CARRY_COUNT_RE.test(r) &&
        hasMatchWithoutCarryExclusion(r, MORE_IMMEDIATE_DANGER_CARRY_RES)) ||
      explicitOverdoseForCrisisPattern.test(r) ||
      hasFollowUpBulkIngestionWording(r) ||
      hasExcessDoseErrorWording(r) ||
      hasMassOverdoseWording(r) ||
      hasMeansToHand(r) ||
      /\bstrangl\w*|\bbottle of pills\b/i.test(r),
  );
}
