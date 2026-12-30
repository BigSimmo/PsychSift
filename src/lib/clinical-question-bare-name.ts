import type { PatientDetailProblem } from "@/lib/work-text/patient-detail-check";
import { clinicalVocabularyMatches } from "@/lib/clinical-vocabulary";
import { SHARED_MEDICINE_NAMES, SHARED_MEDICINE_SUFFIXES } from "@/lib/medicine-names";

const KNOWN_MEDICINE_TOKEN_RE = new RegExp(
  String.raw`^(?:${SHARED_MEDICINE_NAMES}|${SHARED_MEDICINE_SUFFIXES}|ketamine|esketamine|arketamine|prazosin|terazosin|doxazosin|tamsulosin|tirzepatide|semaglutide|liraglutide|dulaglutide|exenatide|dexmedetomidine|memantine|donepezil|rivastigmine|galantamine|nalmefene|suboxone|suvorexant|lemborexant|daridorexant|zaleplon|ramelteon|buspirone|[a-z]{2,}(?:zosin|glutide|patide|orexant|setron|triptan|glitazone|gliflozin|gliptin|lukast|navir|mab|nib))$`,
  "i",
);

const PUBLIC_GEO_AND_POPULATION_PHRASES_RE =
  /\b(?:(?:western|south|north(?:ern)?|east(?:ern)?|central)\s+australia|new\s+south\s+wales|northern\s+territory|australian\s+capital\s+territory|new\s+(?:zealand|caledonia|guinea)|(?:aboriginal\s+(?:and\s+)?)?torres\s+strait(?:\s+islander(?:s)?)?|first\s+nations|united\s+(?:states|kingdom|arab\s+emirates)|northern\s+ireland|(?:north|south|east|west|central|south[\s-]?east|north[\s-]?east|north[\s-]?west|south[\s-]?west)\s+(?:africans?|africa|koreans?|korea|sudanese|sudan|asians?|asia|americans?|america|europeans?|europe|pacific(?:\s+islanders?)?)|(?:(?:black|white|native|latin|asian|african|hispanic|caribbean|indian|indigenous|aboriginal|pacific|mixed|arab|british|irish|scottish|welsh|english|european|chinese|japanese|korean|vietnamese|filipino|pakistani|bangladeshi|turkish|greek|italian|lebanese|mediterranean|sudanese|somali|ethiopian)\s+(?:african|caribbean|asian|american|british|australian|european|indian|islander|peoples?)s?(?:\s+(?:african|caribbean|asian|american|islander)s?)?|(?:african|afro|indo|anglo)[\s-]+(?:caribbean|american|asian|australian|british)s?)|middle\s+eastern(?:ers?)?|hong\s+kong|sri\s+lanka|costa\s+rica|puerto\s+rico|saudi\s+arabia|papua\s+new\s+guinea|czech\s+republic|dominican\s+republic|sierra\s+leone|burkina\s+faso|cape\s+verde|east\s+timor|timor[\s-]?leste|cook\s+islands|solomon\s+islands|middle\s+east|latin\s+america|sub[\s-]?saharan\s+africa|(?:greater|metropolitan|regional|rural|remote)\s+(?:perth|sydney|melbourne|brisbane|adelaide|darwin|hobart|canberra|victoria|queensland|tasmania)|gold\s+coast|sunshine\s+coast|blue\s+mountains|hunter\s+valley|far\s+north\s+queensland)\b/gi;

export function stripKnownPublicGeoAndPopulationPhrases(text: string): string {
  return text.replace(PUBLIC_GEO_AND_POPULATION_PHRASES_RE, (matched: string, offset: number, source: string) => {
    const words = matched.trim().split(/\s+/);
    const firstGeo = words[0];
    const lastGeo = words[words.length - 1];
    const beforeMatch = source.slice(0, offset).match(/([A-Za-z][A-Za-z'’-]*)\s+$/);
    const afterMatch = source.slice(offset + matched.length).match(/^\s+([A-Za-z][A-Za-z'’-]*)/);
    if (
      (beforeMatch &&
        firstGeo &&
        (readsAsName(beforeMatch[1]!, firstGeo) || readsAsReversedName(beforeMatch[1]!, firstGeo))) ||
      (afterMatch && lastGeo && (readsAsName(lastGeo, afterMatch[1]!) || readsAsReversedName(lastGeo, afterMatch[1]!)))
    ) {
      return matched;
    }
    return " , ";
  });
}

/**
 * A bare first and last name ("Sarah Jones lithium level 1.4") and a street address
 * ("8 Smith St") in a Clinical question, which Work's check reads past because it looks for a
 * title, a patient word or an age beside the name. The Clinical question check holds both back
 * before anything is sent to the answer service (owner decision, 25 Oct 2026).
 *
 * A name is recognised by its first word: a given name from the list below, followed by a
 * surname in the same case ("Sarah Jones", "sarah jones", "SARAH JONES"). Leading with given
 * names is what keeps ordinary questions safe: a capitalised pair such as "Lithium Toxicity",
 * "Bipolar Disorder" or "Mental Health" starts with no given name, so it is never read as one.
 *
 * The list leaves out given names that are also everyday or clinical words ("Will", "May",
 * "Grace", "Max", "Mark", "Iris", "Christian") or places a question names ("Victoria",
 * "Sydney", "Darwin", "Austin"). tests/clinical-question-patient-check.test.ts checks that none
 * of them is a medicine in the medication lexicon. Eponyms ("Charles Bonnet", "Hans Asperger"),
 * hospitals ("Fiona Stanley", "Sir Charles Gairdner") and place words after a name ("Alma
 * Street", "Marian Centre") are read past.
 *
 * Like the rest of the check it catches some names, not all: a given name it does not list, or
 * a surname alone, still gets through.
 */

const GIVEN_NAMES: ReadonlySet<string> = new Set(
  `
aaron abigail adam ahmed aidan alan albert alexander alexandra alexis alice alison allan allison amanda amelia
amy andrea andrew angela angus anna annabelle anne annette annie anthony archie arlo asha ashley ava barbara belinda
benjamin bethany beverley beverly bianca bradley bram brendan brenda brett brian bridget brittany bronwyn bruce caitlin
callum cameron carla carl carmen caroline cassandra catherine charles charlie charlotte chloe christina
christine christopher claire clare colin connor craig cynthia daniel danielle darren david deborah debbie
denise dennis derek diana diane dimitri donald donna douglas dylan edward eleanor elena eli elijah elizabeth
ella ellen elliot elowen emily emma eric erin ethan eva evelyn felicity felix fiona frances freya gabriel gabrielle gary gemma
geoffrey george georgina gerald gillian glenn gordon graham gregory hamish hannah harold harriet harrison
hayley heidi helen henry holly hugh hugo ian imogen isaac isabella isabelle isla jacob jacqueline james jamie jane
janet janice jared jarrod jason jeffrey jennifer jenny jeremy jesse jessica jillian joanna joanne joel john
jonathan joseph josephine joshua judith julia julian julie justin karen katherine kathleen kathryn katie
keith kelly kenneth kevin kieran kimberly kirsty kristen kristy kyle lachlan laura lauren lawrence leah
leanne liam linda lindsay lisa logan lorraine louise lucas lucinda lucy luke lydia madeleine madison maeve
malcolm margaret maria marian marie marion martin matilda matthew maureen megan melanie melissa michael
michelle milo mitchell mohammed monica muhammad nadia naomi natalie natasha nathan neil nicholas nicola nicole
nigel noah oliver olivia orla oscar otis owen pamela patricia patrick paul paula pauline peter philip phillip
philippa phoebe priya rachel rebecca rhys richard robert roberta rodney rowan rosemary russell ruth ryan sally
samantha samuel sarah scott sean shane shannon sharon shaun sheila simon simone sophia sophie stephanie
stephen steven stuart susan tamara tanya teresa theresa thomas tarun timothy toby todd tracey tracy trevor
troy valerie vanessa vincent warren wayne wendy william xanthe xavier yvonne zachary zara zoe
mary jack ben sam kate alex chris tom tim dan jake josh beth jess liz tess rosie millie levi ezra theo leo
jayden jaxon tahlia talia shania kayla mikayla jordan tyson brodie cody riley harley kobe zac zach hayden
mick steve dave mike pete ken jon
minh thanh duc huy linh hai trang tuan khanh phuong quang thuy hoa
bao lin wei ming jing yan hui xin jun lei hao xiao ying lili mei ling jian zhen qing qiang tao feng jie peng yong chao gang xiang kai
arjun rahul rohan raj ravi vikram sanjay ajay amit anil sunil deepak suresh ramesh rajesh mahesh ganesh
kiran priyanka anjali deepika kavya mira neha pooja sneha divya lakshmi meera nisha sunita anita rekha shreya ananya
aditi aditya arun vijay harpreet gurpreet manpreet jaspreet simran navneet aarav ishaan vivek nikhil
omar ali mohammad muhammed mohamad hassan hussein ibrahim yusuf youssef khalid karim tariq bilal hamza mustafa mahmoud ahmad amir ayesha
aisha fatima fatma mariam maryam zainab layla leila noor nour yasmin samira amina hiba rania salma khadija
kwame kofi abena chidi chinedu chukwuemeka emeka ngozi adaeze amara tunde femi yemi amadou mamadou fatou
aminata abdi fatuma hodan deng achol garang mohamed mohamud
aroha rangi tane wiremu hemi manaia nikau sione mele tevita malia
siobhan niamh aoife ciaran declan jarrah kirra bindi marlee jedda kalinda kaya tanika
giulia giuseppe giovanni marco luca matteo alessandro francesca chiara lorenzo sofia joao pedro carlos
juan jose luis miguel javier diego lucia ines nikolai ivan sergei olga natalia katarina anastasia marek
dmitri piotr tomasz agnieszka katarzyna stefan andreas klaus ingrid astrid lars sven erik nils elif mehmet emre
hiroshi yuki haruto sakura kenji takeshi akira hana jin hyun
`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * Surnames common in Australia that anchor a name from the other side: a surname-first name
 * ("Nguyen Thi Lan", "Chen Wei"), or a given name the list above does not hold ("Wei Chen" is
 * caught either way, "Xiaoling Chen" only by this). Surnames that are also eponyms, everyday words
 * or a test name ("Wilson", "Williams", "Turner", "Brown", "Young", "Hamilton", "Bell", "Park",
 * "Li") are left out, so "Wilson disease" and "Young Mania Rating Scale" pass.
 */
const SURNAMES: ReadonlySet<string> = new Set(
  `
nguyen tran pham huynh hoang phan bui ngo duong vu vo dang
chen wang zhang liu yang huang zhao zhou xu zhu guo luo gao liang zheng xie cao deng
singh kaur patel sharma kumar gupta kulkarni desai khan ahmed hussain rahman siddiqui mohamed mohammed
okafor obi diallo mensah haddad nasser khoury
kim lee choi kang cho yoon tanaka sato suzuki takahashi watanabe yamamoto nakamura kobayashi
smith jones taylor thompson anderson walker thomas jackson harris robinson clarke ryan kelly murphy bennett malik
campbell stewart mitchell roberts johnson evans edwards davis bryant harding sterling vincent verma veldhorst zvonkov
garcia rodriguez martinez lopez hernandez gonzalez silva santos ferreira costa rossi russo bianchi romano
ivanov petrov kowalski nowak muller schmidt fischer weber yilmaz
`
    .split(/\s+/)
    .filter(Boolean),
);

/** Exported for the lexicon test only: the surnames that anchor a bare name. */
export const BARE_NAME_SURNAMES: readonly string[] = [...SURNAMES];

/** Exported for the lexicon test only: the given names a bare name must start with. */
export const BARE_NAME_GIVEN_NAMES: readonly string[] = [...GIVEN_NAMES];

/**
 * Eponyms written after a person's given name ("Hans Asperger"), taken from the owner's list
 * plus a few more read in psychiatry. A surname here is never read as a patient's.
 */
const EPONYM_SURNAMES: ReadonlySet<string> = new Set([
  "asperger",
  "tourette",
  "korsakoff",
  "korsakov",
  "wernicke",
  "capgras",
  "munchausen",
  "munchhausen",
  "lewy",
  "huntington",
  "parkinson",
  "alzheimer",
  "cotard",
  "clerambault",
  "ekbom",
  "bonnet",
  "fregoli",
  "ganser",
  "kluver",
  "bucy",
  "kraepelin",
  "bleuler",
  "freud",
  "jung",
  "maudsley",
  "magenis",
  "cade",
]);

/**
 * Named people, hospitals and services whose surname is too common to read past on its own,
 * so the whole pair is listed. Matched without regard to case.
 */
const KNOWN_PAIRS: readonly string[] = [
  "aaron beck",
  "albert ellis",
  "carl rogers",
  "john bowlby",
  "donald winnicott",
  "melanie klein",
  "fiona stanley",
  "fiona wood",
  "peter maccallum",
  "john hunter",
  "john curtin",
  "charles darwin",
  "thomas embling",
  "graham farmer",
  "john cade",
  "mary jane",
  "sally anne",
  "lee silverman",
  "miller fisher",
  "kurt schneider",
  "marsha linehan",
];

const CONTEXTUAL_EPONYM_PAIRS: Readonly<Record<string, RegExp>> = {
  "stevens johnson": /^\s+(?:syndrome|disease|rash|reaction|spectrum)\b/iu,
  "guillain barre": /^\s+(?:syndrome|neuropathy|variant)\b/iu,
  "brown sequard": /^\s+(?:syndrome|hemisection)\b/iu,
  "von willebrand": /^\s+(?:disease|factor|syndrome|disorder)\b/iu,
  "wolff parkinson": /^\s+white(?:\s+(?:syndrome|pattern))?\b/iu,
  "parkinson white": /^\s+(?:syndrome|pattern)\b/iu,
  "charcot marie": /^\s+tooth(?:\s+(?:disease|neuropathy|syndrome))?\b/iu,
  "creutzfeldt jakob": /^\s+(?:disease|syndrome)\b/iu,
  "wernicke korsakoff": /^\s+(?:syndrome|psychosis|encephalopathy|disorder)\b/iu,
  "john cunningham": /^\s+virus\b/iu,
};

/** Words that name a place, a service or a tool rather than finish a person's name ("Alma Street", "Marian Centre"). */
const NOT_A_SURNAME: ReadonlySet<string> = new Set([
  "hospital",
  "hospitals",
  "health",
  "clinic",
  "centre",
  "center",
  "house",
  "institute",
  "unit",
  "ward",
  "service",
  "services",
  "foundation",
  "university",
  "college",
  "campus",
  "school",
  "memorial",
  "medical",
  "street",
  "road",
  "avenue",
  "drive",
  "lane",
  "terrace",
  "parade",
  "highway",
  "park",
  "springs",
  "river",
  "valley",
  "beach",
  "bay",
  "island",
  "guideline",
  "guidelines",
  "protocol",
  "scale",
  "criteria",
  "syndrome",
  "disease",
  "disorder",
  "test",
  "model",
  "method",
  "therapy",
  "rule",
  "score",
  "questionnaire",
  "inventory",
  "index",
  "prescribing",
  "society",
  "association",
  "council",
  "trust",
  "network",
  "program",
  "programme",
  "city",
  "freeway",
  "quay",
  "virus",
  "viruses",
  "bacteria",
  "bacillus",
  "triad",
  "phenomenon",
  "reflex",
  "manoeuvre",
  "maneuver",
  "receptor",
]);

/** Words that follow a given name in a sentence and are never a surname ("for sarah with ...", "john and"). */
const FUNCTION_WORDS: ReadonlySet<string> = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "with",
  "without",
  "on",
  "in",
  "at",
  "to",
  "of",
  "for",
  "from",
  "about",
  "after",
  "before",
  "your",
  "yours",
  "her",
  "hers",
  "his",
  "their",
  "theirs",
  "our",
  "ours",
  "its",
  "my",
  "mine",
  "many",
  "some",
  "most",
  "few",
  "several",
  "all",
  "both",
  "each",
  "every",
  "other",
  "another",
  "such",
  "same",
  "different",
  "various",
  "certain",
  "who",
  "is",
  "was",
  "has",
  "had",
  "have",
  "taking",
  "having",
  "receiving",
  "presenting",
  "re",
  "please",
  // "Bradley et al." cites a paper.
  "et",
]);

/**
 * A title or place word before a name, which makes the name a place ("St George", "Sir Charles
 * Gairdner", "King Edward", "Princess Margaret", "Lake Joondalup"). The pair is read past.
 */
const PLACE_PREFIX =
  /(?<![\p{L}\p{N}'’-])(?:St|Saint|Sir|Dame|Lady|King|Queen|Prince|Princess|Royal|Mount|Mt|Port|Lake|Cape|Fort)\.?\s+\p{L}+/giu;

/** A word and the word after it, overlapping, so every adjacent pair is read. */
const WORD_PAIR = /(?<![\p{L}'’-])(\p{L}+(?:-\p{L}+)?)(?=\s+(\p{L}[\p{L}'’-]*(?:-\p{L}[\p{L}'’-]*)*))/gu;

/** A surname and given name separated by a comma ("SMITH, JOHN", "smith, john", "Smith, john"). */
const COMMA_NAME_PAIR = /(?<![\p{L}'’-])(\p{L}+),\s*(\p{L}[\p{L}'’-]*)/gu;

/** Two-letter clinical/workplace abbreviations that must not trigger short uppercase name pairs. */
const SHORT_NON_SURNAME_UPPER: ReadonlySet<string> = new Set([
  "wa",
  "nt",
  "nz",
  "uk",
  "us",
  "eu",
  "ed",
  "gp",
  "cl",
  "mh",
  "im",
  "iv",
  "po",
  "pr",
  "sc",
  "bd",
  "od",
  "mg",
  "ml",
  "hr",
  "bp",
  "rr",
  "qt",
  "ct",
  "mr",
  "ot",
  "pt",
  "qi",
  "qa",
  "id",
  "op",
  "ip",
  "sw",
  "it",
  "pd",
  "ai",
  "ck",
  "na",
  "ca",
  "fe",
  "b1",
  "b2",
  "b6",
  "d3",
]);

const TELEMETRY_UPPER_NON_NAME_WORDS: ReadonlySet<string> = new Set([
  "wa",
  "nt",
  "nz",
  "uk",
  "us",
  "eu",
  "ed",
  "gp",
  "cl",
  "mh",
  "im",
  "iv",
  "po",
  "pr",
  "sc",
  "bd",
  "od",
  "mg",
  "ml",
  "hr",
  "bp",
  "rr",
  "qt",
  "ct",
  "mr",
  "ot",
  "pt",
  "qi",
  "qa",
  "id",
  "op",
  "ip",
  "sw",
  "level",
  "levels",
  "dose",
  "doses",
  "dosing",
  "toxicity",
  "monitoring",
  "therapy",
  "treatment",
  "range",
  "test",
  "tests",
  "rate",
  "care",
  "unit",
  "ward",
  "plan",
  "note",
  "rule",
  "form",
  "guide",
  "guideline",
  "protocol",
  "serum",
  "plasma",
  "blood",
]);

type WordCase = "capitalised" | "lower" | "upper" | "other";

/** "sarah", "SARAH", "Sarah" (and "McDonald", "O'Brien"), or anything else ("iPhone"). */
function caseOf(word: string): WordCase {
  if (word === word.toLowerCase()) return "lower";
  if (word === word.toUpperCase()) return "upper";
  return /^\p{Lu}/u.test(word) ? "capitalised" : "other";
}

/** Folded for comparison: lower case, accents removed ("Münchhausen" is "munchhausen"). */
function fold(word: string): string {
  return word.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** True when the word could finish a name beside a given name or a listed surname. */
function couldBeNamePart(word: string): boolean {
  const folded = fold(word);
  return (
    folded.length >= 2 && !EPONYM_SURNAMES.has(folded) && !NOT_A_SURNAME.has(folded) && !FUNCTION_WORDS.has(folded)
  );
}

/** Both words in the same case: "Sarah Jones", "sarah jones", or in capitals when both are words, not short capitals such as "ECT". */
function sameNameCase(first: string, second: string): boolean {
  const firstCase = caseOf(first);
  if (firstCase !== caseOf(second)) return false;
  if (firstCase === "capitalised" || firstCase === "lower") return true;
  if (firstCase === "upper") {
    if (first.length >= 4 && second.length >= 3) return true;
    const firstFolded = fold(first);
    const secondFolded = fold(second);
    if (
      first.length >= 2 &&
      second.length >= 2 &&
      !SHORT_NON_SURNAME_UPPER.has(firstFolded) &&
      !SHORT_NON_SURNAME_UPPER.has(secondFolded)
    ) {
      return (
        (isGivenNameOrCompound(first) &&
          (SURNAMES.has(secondFolded) ||
            secondFolded === "li" ||
            NON_PROSE_SHORT_SURNAMES.has(secondFolded) ||
            (first.length >= 3 && couldBeNamePart(second)))) ||
        ((SURNAMES.has(firstFolded) || firstFolded === "li" || NON_PROSE_SHORT_SURNAMES.has(firstFolded)) &&
          isGivenNameOrCompound(second))
      );
    }
    return false;
  }
  return false;
}

const NON_PROSE_SHORT_SURNAMES: ReadonlySet<string> = new Set([
  "ng",
  "yu",
  "xu",
  "wu",
  "hu",
  "gu",
  "su",
  "lu",
  "fu",
  "du",
  "ye",
  "ko",
  "ly",
  "ip",
  "le",
  "ho",
  "ma",
  "lo",
  "oh",
  "ha",
]);

function isPatronymicSurname(word: string): boolean {
  if (isKnownClinicalOrNonPersonToken(word) || /^mcqs?$/iu.test(word)) return false;
  return /^(?:o['’]\p{L}{2,}|(?:mc|Mc)[a-z]\p{L}{2,}|Mc\p{Lu}\p{L}{2,}|Mac\p{Lu}\p{L}{2,})$/u.test(word);
}

function isGivenNameOrCompound(word: string): boolean {
  const folded = fold(word);
  if (GIVEN_NAMES.has(folded)) return true;
  const parts = word.split("-");
  if (parts.length !== 2) return false;
  const [left, right] = parts;
  if (!left || !right || left.length < 2 || right.length < 2) return false;
  if (caseOf(left) !== caseOf(right)) return false;
  return GIVEN_NAMES.has(fold(left)) && GIVEN_NAMES.has(fold(right));
}

function readsAsName(first: string, second: string): boolean {
  const secondWord = second.replace(/['’]s$/u, "");
  const firstFolded = fold(first);
  const secondFolded = fold(secondWord);
  // Mixed-case "Sarah jones" or "John smith" only triggers when anchored on both sides (or
  // listed given + listed surname), so "Emily lithium" stays safe.
  if (!sameNameCase(first, secondWord)) {
    const firstCase = caseOf(first);
    const secondCase = caseOf(secondWord);
    const mixedName =
      (firstCase === "capitalised" && secondCase === "lower") ||
      (firstCase === "lower" && secondCase === "capitalised");
    if (!mixedName) return false;
    return (
      (isGivenNameOrCompound(first) && (SURNAMES.has(secondFolded) || isPatronymicSurname(secondWord))) ||
      (SURNAMES.has(firstFolded) && isGivenNameOrCompound(secondWord)) ||
      (isPatronymicSurname(secondWord) &&
        first.length >= 3 &&
        !isKnownClinicalOrNonPersonToken(first) &&
        !SENTENCE_WORDS.has(firstFolded))
    );
  }
  // A given name and then a surname ("Sarah Jones"), or a listed surname on either side ("Nguyen Thi", "Xiaoling Chen").
  if (isGivenNameOrCompound(first) && couldBeNamePart(secondWord)) return true;
  if (SURNAMES.has(firstFolded) && couldBeNamePart(secondWord)) return true;
  if (SURNAMES.has(secondFolded) && couldBeNamePart(first) && !SENTENCE_WORDS.has(firstFolded)) return true;
  // TitleCase ambiguous given names ("Will Bryant", "May Ng") when paired with an anchored surname,
  // keeping "Will Fluoxetine help?" and "Will Venlafaxine cause hypertension?" safe.
  if (
    caseOf(first) === "capitalised" &&
    TELEMETRY_AMBIGUOUS_GIVEN_NAMES.has(firstFolded) &&
    caseOf(secondWord) === "capitalised" &&
    (SURNAMES.has(secondFolded) || isPatronymicSurname(secondWord) || NON_PROSE_SHORT_SURNAMES.has(secondFolded))
  ) {
    return true;
  }
  if (
    isPatronymicSurname(secondWord) &&
    first.length >= 3 &&
    !isKnownClinicalOrNonPersonToken(first) &&
    !SENTENCE_WORDS.has(firstFolded)
  ) {
    return true;
  }
  // Unambiguous short surname or "Li" paired with a listed given name ("Li Qiang", "Qiang Li"),
  // or a non-clinical, non-prose token ("elowen li", "elowen ng", "Elowen Ip"),
  // while keeping "dose of Li in CKD" and "Li toxicity" safe.
  if (
    ((firstFolded === "li" || NON_PROSE_SHORT_SURNAMES.has(firstFolded)) && GIVEN_NAMES.has(secondFolded)) ||
    (GIVEN_NAMES.has(firstFolded) && (secondFolded === "li" || NON_PROSE_SHORT_SURNAMES.has(secondFolded))) ||
    (NON_PROSE_SHORT_SURNAMES.has(secondFolded) &&
      (secondFolded !== "ip" || caseOf(secondWord) !== "lower") &&
      first.length >= 3 &&
      !isKnownClinicalOrNonPersonToken(first) &&
      !SENTENCE_WORDS.has(firstFolded)) ||
    (secondFolded === "li" &&
      first.length >= 3 &&
      !isKnownClinicalOrNonPersonToken(first) &&
      !SENTENCE_WORDS.has(firstFolded))
  ) {
    return true;
  }
  return false;
}

function readsAsCommaName(surname: string, given: string): boolean {
  const surnameFolded = fold(surname);
  const givenFolded = fold(given);
  if (NOT_A_SURNAME.has(surnameFolded) || EPONYM_SURNAMES.has(surnameFolded) || FUNCTION_WORDS.has(surnameFolded)) {
    return false;
  }
  if (NOT_A_SURNAME.has(givenFolded) || FUNCTION_WORDS.has(givenFolded) || SENTENCE_WORDS.has(givenFolded)) {
    return false;
  }
  // Require both sides to be known name tokens when lowercase/all-caps so "depression, anxiety"
  // or "URGENT, PLEASE" stay quiet, while "SMITH, JOHN" and "smith, john" are refused.
  if (
    (GIVEN_NAMES.has(givenFolded) &&
      (SURNAMES.has(surnameFolded) ||
        ((surnameFolded === "li" || NON_PROSE_SHORT_SURNAMES.has(surnameFolded)) &&
          ((caseOf(surname) === "upper" &&
            !SHORT_NON_SURNAME_UPPER.has(surnameFolded) &&
            (caseOf(given) === "upper" || caseOf(given) === "capitalised")) ||
            (!TELEMETRY_AMBIGUOUS_GIVEN_NAMES.has(givenFolded) &&
              (caseOf(surname) === caseOf(given) ||
                (caseOf(surname) === "capitalised" && caseOf(given) === "capitalised"))))))) ||
    (caseOf(surname) === "upper" &&
      !SHORT_NON_SURNAME_UPPER.has(surnameFolded) &&
      (surnameFolded === "li" || NON_PROSE_SHORT_SURNAMES.has(surnameFolded)) &&
      (caseOf(given) === "upper" || caseOf(given) === "capitalised") &&
      couldBeNamePart(given) &&
      !SHORT_NON_SURNAME_UPPER.has(givenFolded) &&
      !TELEMETRY_UPPER_NON_NAME_WORDS.has(givenFolded))
  ) {
    return true;
  }
  if (
    GIVEN_NAMES.has(givenFolded) &&
    surname.length >= 2 &&
    caseOf(surname) === "upper" &&
    caseOf(given) === "capitalised"
  ) {
    return true;
  }
  return false;
}

/**
 * Words that start a question or sit before a name without being part of it ("Can Sarah", "Ask
 * Jane", "Plain Jane"). A surname then a given name ("Testpatient Jane") is read only when the
 * first word is not one of these.
 */
const SENTENCE_WORDS: ReadonlySet<string> = new Set(
  `
can could should would will does did do is are was were what when where which why how give start stop tell ask
call see dear hi hello hey thanks thank ok okay plain calamity if then so also just only does
`
    .split(/\s+/)
    .filter(Boolean),
);

/** A surname then a given name, both capitalised: "Testpatient Jane clozapine", "Hartley Jane". */
function readsAsReversedName(first: string, second: string): boolean {
  if (caseOf(first) !== "capitalised" || caseOf(second) !== "capitalised") return false;
  if (!GIVEN_NAMES.has(fold(second))) return false;
  const firstFolded = fold(first);
  return (
    first.length >= 3 && couldBeNamePart(first) && !SENTENCE_WORDS.has(firstFolded) && !GIVEN_NAMES.has(firstFolded)
  );
}

/** A capitalised given name in a shape that holds only a person: "Jane T.", "Jane (Testpatient)", "Jane's lithium". */
const GIVEN_NAME_SHAPE =
  /(?<![\p{L}'’-])(\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?)(?:\s+\p{Lu}\.(?=\s|$|[,;:)])|\s*\(\s*\p{Lu}[\p{L}'’-]+\s*\)|['’]s(?!\s+wort)(?![\p{L}]))/gu;

/** A senior title that holds a person's name ("Prof Testpatient", "Sr Okafor"), unless the name is an eponym. */
const SENIOR_TITLE = /(?<![\p{L}'’-])(?:Prof|Professor|Sr)\.?\s+(\p{Lu}[\p{L}'’-]+)/gu;

/** A title and one letter typed in lower case ("mrs t on lithium"); a millisecond reading ("480 ms a") is not one. */
const TITLE_AND_LETTER = /(?<!\d\s*)\b(?:[Mm][Rr][Ss]?|[Mm][Xx]|[Mm]iss|ms|Ms)\.?\s+\p{L}(?=$|[\s,.;:)])/u;

/** A given name + middle initial + surname ("Jane A Smith", "Jane A. Smith", "JANE A SMITH", "MARY-JANE J. SMITH"). */
const MIDDLE_INITIAL_NAME_PAIR =
  /(?<![\p{L}'’-])(\p{L}+(?:-\p{L}+)?)\s+(\p{L}\.?)\s+(\p{L}[\p{L}'’-]+)(?![\p{L}'’-])/gu;

/** Multi-part surname with one or two particles ("John de Vries", "John DE VRIES", "Omar el Mansoor", "Anna van der Berg", "Elowen-Jane J. de Vries"). */
const PARTICLE_NAME_PAIR =
  /(?<![\p{L}'’-])(\p{L}+(?:-\p{L}+)?)(?:\s+(\p{L}\.?))?\s+((?:(?:de|del|della|delle|degli|dei|der|den|des|di|da|das|dos|du|el|al|ul|bin|binti|ibn|abu|ten|ter|van|vander|von|zu|zum|zur|la|le|les|lo|los|las)\s+){1,2})(\p{L}[\p{L}'’-]+)(?![\p{L}'’-])/giu;

/** Comma-separated particle surname ("de Vries, John", "van der Berg, Anna", "el Mansoor, Omar"). */
const PARTICLE_COMMA_NAME =
  /(?<![\p{L}'’-])(?:(?:de|del|della|delle|degli|dei|der|den|des|di|da|das|dos|du|el|al|ul|bin|binti|ibn|abu|ten|ter|van|vander|von|zu|zum|zur|la|le|les|lo|los|las)\s+){1,2}(\p{L}+),\s*(\p{L}[\p{L}'’-]*)/giu;

/** Hyphenated particle surname after a given name ("Omar al-Mansoor", "Omar el-Mansoor"). */
const HYPHENATED_PARTICLE_RE =
  /^(de|del|della|der|den|da|di|dos|du|el|al|ul|bin|binti|ibn|abu|ten|ter|van|vander|von)-(\p{L}[\p{L}'’-]+)$/iu;

function readsWithParticle(first: string, particleChunk: string, surname: string): boolean {
  const firstCase = caseOf(first);
  const surnameCase = caseOf(surname);
  const particles = particleChunk.trim().split(/\s+/);
  if (firstCase === "capitalised" && surnameCase === "capitalised") {
    if (particles.some((p) => caseOf(p) === "upper" && /^(?:la|le)$/i.test(p))) return false;
    return readsAsName(first, surname) || readsAsReversedName(first, surname);
  }
  if (firstCase === "lower" && surnameCase === "lower") {
    if (particles.some((p) => caseOf(p) !== "lower")) return false;
    return readsAsName(first, surname) || readsAsReversedName(first, surname);
  }
  if (firstCase === "upper" && surnameCase === "upper") {
    return readsAsName(first, surname) || readsAsReversedName(first, surname);
  }
  if (firstCase === "capitalised" && surnameCase === "upper") {
    if (
      surname.length < 4 ||
      SHORT_NON_SURNAME_UPPER.has(fold(surname)) ||
      particles.some((p) => caseOf(p) === "upper" && /^(?:la|le)$/i.test(p))
    ) {
      return false;
    }
    const firstFolded = fold(first);
    const surnameFolded = fold(surname);
    return (
      (isGivenNameOrCompound(first) && couldBeNamePart(surname)) ||
      (SURNAMES.has(surnameFolded) && couldBeNamePart(first) && !SENTENCE_WORDS.has(firstFolded))
    );
  }
  return false;
}

const EPONYM_OBJECT_WORDS = new Set([
  "scale",
  "virus",
  "bacterium",
  "bacteria",
  "bacillus",
  "syndrome",
  "disease",
  "disorder",
  "triad",
  "phenomenon",
  "manoeuvre",
  "maneuver",
  "receptor",
  "channel",
  "pathway",
  "gene",
  "criteria",
  "index",
  "inventory",
  "classification",
]);

export function isEponymObjectWord(word: string, followingWord?: string): boolean {
  const f = fold(word);
  if (f === "rating" && followingWord && fold(followingWord) === "scale") return true;
  return EPONYM_OBJECT_WORDS.has(f);
}

export function shouldAllowEponymPairBeforeObjectWord(
  first: string,
  second: string,
  trailingWord?: string,
  followingWord?: string,
): boolean {
  if (!trailingWord || !isEponymObjectWord(trailingWord, followingWord)) return false;
  const secondPossessive = /['’]s?$/iu.test(second);
  const baseSecond = second.replace(/['’]s?$/iu, "");
  const firstFolded = fold(first);
  const secondFolded = fold(baseSecond);
  if (secondPossessive && !isKnownPublicEponymPair(first, baseSecond)) return false;
  const eponymTrailing = followingWord ? ` ${trailingWord} ${followingWord}` : ` ${trailingWord}`;
  if (
    isKnownPublicEponymPair(first, baseSecond, eponymTrailing) ||
    EPONYM_SURNAMES.has(secondFolded) ||
    EPONYM_SURNAMES.has(firstFolded)
  ) {
    return true;
  }
  return !(
    isGivenNameOrCompound(first) ||
    (isListedPersonNameToken(first) &&
      (isListedPersonNameToken(baseSecond) || AMBIGUOUS_SURNAME_TOKENS.has(secondFolded))) ||
    (SURNAMES.has(secondFolded) && !EPONYM_SURNAMES.has(secondFolded))
  );
}

function hasBareName(text: string): boolean {
  let read = stripKnownPublicGeoAndPopulationPhrases(text).replace(PLACE_PREFIX, " ");
  for (const pair of KNOWN_PAIRS) read = read.replace(new RegExp(`\\b${pair.replace(" ", "\\s+")}\\b`, "giu"), " ");
  for (const [pair, contextRe] of Object.entries(CONTEXTUAL_EPONYM_PAIRS)) {
    read = read.replace(new RegExp(`\\b${pair.replace(" ", "\\s+")}(?=${contextRe.source.slice(1)})`, "giu"), " ");
  }
  for (const match of read.matchAll(COMMA_NAME_PAIR)) {
    if (readsAsCommaName(match[1]!, match[2]!)) return true;
  }
  for (const match of read.matchAll(PARTICLE_COMMA_NAME)) {
    const surname = match[1]!;
    const given = match[2]!;
    if (
      sameNameCase(surname, given) &&
      GIVEN_NAMES.has(fold(given)) &&
      couldBeNamePart(surname) &&
      !SENTENCE_WORDS.has(fold(given))
    ) {
      return true;
    }
  }
  for (const match of read.matchAll(WORD_PAIR)) {
    const first = match[1]!;
    const second = match[2]!;
    const trailingMatch = read
      .slice((match.index ?? 0) + match[0].length)
      .match(/^\s+\p{L}[\p{L}'’-]*\s+([A-Za-z][A-Za-z'’-]*)(?:\s+([A-Za-z][A-Za-z'’-]*))?/u);
    if (shouldAllowEponymPairBeforeObjectWord(first, second, trailingMatch?.[1], trailingMatch?.[2])) {
      continue;
    }
    if (readsAsName(first, second) || readsAsReversedName(first, second)) return true;
    const hyphenated = HYPHENATED_PARTICLE_RE.exec(second);
    if (hyphenated && readsWithParticle(first, hyphenated[1]!, hyphenated[2]!)) return true;
  }
  if (hasClinicalPrepositionNamePair(read)) return true;
  if (hasLowercasePatientContextNamePair(read)) return true;
  if (hasConcatenatedPersonNameToken(read)) return true;
  for (const match of read.matchAll(MIDDLE_INITIAL_NAME_PAIR)) {
    const first = match[1]!;
    const middle = match[2]!;
    const surname = match[3]!;
    const middleBare = middle.replace(/\.$/, "");
    if (
      sameNameCase(first, surname) &&
      (middle.endsWith(".") || caseOf(middleBare) !== "lower" || fold(middleBare) !== "a") &&
      (readsAsName(first, surname) || readsAsReversedName(first, surname))
    ) {
      return true;
    }
  }
  for (const match of read.matchAll(PARTICLE_NAME_PAIR)) {
    const first = match[1]!;
    const middle = match[2];
    const particleChunk = match[3]!;
    const surname = match[4]!;
    if (middle) {
      const middleBare = middle.replace(/\.$/, "");
      if (!(middle.endsWith(".") || caseOf(middleBare) !== "lower" || fold(middleBare) !== "a")) continue;
    }
    if (readsWithParticle(first, particleChunk, surname)) return true;
  }
  for (const match of read.matchAll(GIVEN_NAME_SHAPE)) {
    if (isGivenNameOrCompound(match[1]!)) return true;
  }
  for (const match of read.matchAll(SENIOR_TITLE)) {
    if (couldBeNamePart(match[1]!.replace(/['’]s$/u, ""))) return true;
  }
  return TITLE_AND_LETTER.test(read);
}

/** Amounts and times that come between a number and a capitalised word ("4 Hours", "300 Mg"); never a street name. */
const NOT_A_STREET_WORD = new Set([
  "mg",
  "mcg",
  "ml",
  "mmol",
  "units",
  "iu",
  "hours",
  "hour",
  "hourly",
  "hrs",
  "days",
  "day",
  "weeks",
  "week",
  "months",
  "month",
  "years",
  "year",
  "minutes",
  "minute",
  "mins",
  "seconds",
  "times",
  "steps",
  "step",
  "doses",
  "dose",
  "tablets",
  "tabs",
  "capsules",
  "sessions",
  "mm",
  "cm",
  "km",
  "mmhg",
  "kpa",
  "bpm",
  "kcal",
  "cal",
  "dl",
  "ul",
  "fl",
  "mosmol",
  "osmol",
  "m2",
  "fold",
  "degree",
  "degrees",
  "percent",
  "pct",
  "ms",
  "sec",
  "secs",
  "min",
  "yr",
  "yrs",
  "mo",
  "mos",
  "wk",
  "wks",
  "g",
  "kg",
  "l",
  "ng",
  "pg",
  "umol",
  "nmol",
  "pmol",
  "meq",
]);

export const CLINICAL_SAMPLE_OR_IMAGING_WORDS = new Set([
  "serum",
  "plasma",
  "urinary",
  "urine",
  "csf",
  "blood",
  "sweat",
  "chloride",
  "clearance",
  "crcl",
  "slice",
  "slices",
  "row",
  "rows",
  "detector",
  "detectors",
  "channel",
  "channels",
  "angiogram",
  "angiography",
  "venogram",
  "scan",
  "scans",
  "perfusion",
  "contrast",
  "phase",
]);

export const UNAMBIGUOUS_STREET_SUFFIXES = new Set([
  "highway",
  "hwy",
  "freeway",
  "fwy",
  "motorway",
  "mwy",
  "expressway",
  "expy",
  "boulevard",
  "blvd",
  "boulevarde",
  "avenue",
  "ave",
  "street",
  "road",
  "rd",
  "terrace",
  "tce",
  "crescent",
  "cres",
  "parade",
  "pde",
  "esplanade",
  "promenade",
  "gardens",
  "cul-de-sac",
  "culdesac",
]);

export const EXPLICIT_STREET_ADDRESS_LEAD_RE =
  /(?:^|[\s,;:])(?:address|addr|street\s+address|home\s+address|residential\s+address|lives?\s+at|residing\s+at|located\s+at|postal|mailing)(?:[ \t]+(?:is|was|at))?\s*[:\-]?\s*$/i;

const CT_IMAGING_NOT_STREET_WORDS = new Set([
  "head",
  "brain",
  "chest",
  "abdomen",
  "abdominal",
  "pelvis",
  "pelvic",
  "spine",
  "spinal",
  "neck",
  "sinus",
  "cardiac",
  "coronary",
  "thoracic",
  "lumbar",
  "cervical",
]);

const JUDICIAL_COURT_PHRASES = new Set([
  "supreme",
  "high",
  "federal",
  "federal circuit",
  "family",
  "family law",
  "district",
  "county",
  "magistrate",
  "magistrates",
  "children",
  "childrens",
  "children's",
  "youth",
  "drug",
  "mental health",
  "coroner",
  "coroners",
  "coroner's",
  "crown",
  "appeal",
  "appeals",
  "civil",
  "criminal",
  "industrial",
  "land",
  "law",
  "local",
  "state",
  "wa supreme",
  "wa district",
  "wa family",
  "wa magistrates",
  "wa children's",
]);

/**
 * A street number, one to three capitalised street-name words and a street type ("8 Smith St",
 * "12/4 Ocean View Drive", "12 The Avenue"). Common everyday types ("Way", "Close", "Place")
 * reject "... to" prose phrases (e.g. "way to", "close to"); "Court" excludes judicial names,
 * and "St John's wort" / ECG "ST elevation/wave" expressions are excluded.
 */
export const SHARED_CLINICAL_STREET_SUFFIXES =
  "(?:Way|Close|Place)(?!\\s+to\\b)|Court|Ct|Circuit|Cct|Circle|Cir|Street|Rd|Road|Ave|Avenue|Dr|Drive|Lane|Grove|Gardens|Gdns|Cres|Crescent|Tce|Terrace|Pde|Parade|Blvd|Boulevard|Hwy|Highway|Pl|Cl|Mews|Esplanade|Esp|Promenade|Prom|Sq|Square|Pkwy|Parkway|Hts|Heights|Walk|Rise|Quay|Row|Arcade|Alley|Loop|Bend|Trail|Pass|Glade|Vista|Outlook|Point|Ridge";

const MOTION_TIME_COLLIDING_STREET_SUFFIXES = new Set([
  "walk",
  "rise",
  "pass",
  "point",
  "loop",
  "bend",
  "trail",
  "quay",
  "row",
  "arcade",
  "alley",
  "glade",
  "vista",
  "outlook",
  "ridge",
]);

const STREET_CAPITALISED = new RegExp(
  "(?<![\\p{L}\\d.])\\d{1,5}[A-Za-z]?(?:\\/\\d{1,5}[A-Za-z]?)?,?\\s+((?:(?:\\d{1,3}(?:st|nd|rd|th)|\\p{Lu}[\\p{L}'’-]+)\\s+){1,3})" +
    `(?:St\\b\\.?(?!\\s+(?:John\\b|elevation\\b|depression\\b|segment\\b|changes?\\b|waves?\\b|t\\b))|(${SHARED_CLINICAL_STREET_SUFFIXES})\\b\\.?)`,
  "gu",
);

/** The same, typed in lower or mixed case, including abbreviated street types when preceded by a house number. */
const STREET_LOWER = new RegExp(
  "(?<![\\p{L}\\d.])\\d{1,5}[a-z]?(?:\\/\\d{1,5}[a-z]?)?,?\\s+((?:(?:\\d{1,3}(?:st|nd|rd|th)|[\\p{L}][\\p{L}'’-]+)\\s+){1,3})" +
    `(?:st\\b\\.?(?!\\s+(?:john\\b|elevation\\b|depression\\b|segment\\b|changes?\\b|waves?\\b|t\\b))|(${SHARED_CLINICAL_STREET_SUFFIXES.toLowerCase()})\\b\\.?)`,
  "giu",
);

const STREET_DISQUALIFYING_FUNCTION_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "with",
  "without",
  "on",
  "in",
  "at",
  "to",
  "of",
  "for",
  "from",
  "about",
  "after",
  "before",
  "who",
  "is",
  "was",
  "has",
  "had",
  "have",
  "taking",
  "having",
  "receiving",
  "presenting",
  "re",
  "please",
  "et",
  "that",
  "which",
  "whom",
  "whose",
  "what",
  "when",
  "where",
  "why",
  "how",
  "can",
  "could",
  "will",
  "would",
  "should",
  "shall",
  "may",
  "might",
  "must",
  "do",
  "does",
  "did",
  "are",
  "were",
  "be",
  "been",
  "being",
  "they",
  "them",
  "their",
  "we",
  "you",
  "it",
  "this",
  "these",
  "those",
  "also",
  "only",
  "still",
  "already",
  "just",
  "ever",
  "never",
  "always",
  "often",
  "usually",
  "sometimes",
  "really",
  "not",
  "no",
  "if",
  "while",
  "although",
  "though",
  "because",
  "since",
  "until",
  "unless",
  "then",
  "so",
  "than",
  "as",
]);

const AMBIGUOUS_CAPITALISED_STREET_WORDS = new Set(["may", "will"]);

/**
 * True when a word between a street number and a street type is a function word that no street
 * name holds ("3 factors that drive relapse", "after 2 seizures can they drive"). "May" and
 * "Will" are street names too, so they count as function words only when they or the street type
 * are lower case ("12 May Street" is still a street). A leading "the" ("12 The Avenue") is the
 * caller's to set aside first.
 */
export function isStreetDisqualifyingFunctionWord(word: string, rawSuffix: string): boolean {
  const foldedWord = fold(word);
  return (
    STREET_DISQUALIFYING_FUNCTION_WORDS.has(foldedWord) &&
    !(
      AMBIGUOUS_CAPITALISED_STREET_WORDS.has(foldedWord) &&
      word !== word.toLowerCase() &&
      rawSuffix !== rawSuffix.toLowerCase()
    )
  );
}

const SUBURB_NON_LOCALITY_WORDS = new Set([
  "what",
  "who",
  "which",
  "where",
  "when",
  "why",
  "how",
  "is",
  "are",
  "was",
  "were",
  "do",
  "does",
  "did",
  "can",
  "could",
  "will",
  "would",
  "should",
  "may",
  "might",
  "have",
  "has",
  "had",
  "in",
  "on",
  "at",
  "for",
  "to",
  "of",
  "by",
  "with",
  "from",
  "and",
  "or",
  "the",
  "a",
  "an",
  "guideline",
  "guidelines",
  "policy",
  "policies",
  "protocol",
  "protocols",
  "service",
  "services",
  "care",
  "review",
  "assessment",
  "test",
  "testing",
  "screening",
  "frailty",
  "gait",
  "speed",
  "near",
  "around",
  "before",
  "after",
  "during",
  "post",
  "pre",
  "via",
  "about",
  "regarding",
  "re",
  "vs",
  "versus",
  "without",
  "within",
  "clinic",
  "ward",
  "hospital",
  "unit",
  "team",
  "doctor",
  "gp",
  "nurse",
  "physio",
  "patient",
  "patients",
  "adult",
  "adults",
  "elderly",
  "older",
  "geriatric",
  "parkinson",
  "parkinsons",
  "stroke",
  "dementia",
  "mobility",
  "balance",
  "walking",
  "exercise",
  "rehab",
  "rehabilitation",
  "fall",
  "falls",
  "risk",
  "score",
  "scores",
  "norm",
  "norms",
  "normal",
  "range",
  "ranges",
  "reference",
  "threshold",
  "thresholds",
  "target",
  "targets",
  "result",
  "results",
  "outcome",
  "outcomes",
  "data",
  "study",
  "studies",
  "trial",
  "trials",
  "evidence",
  "chart",
  "charts",
  "form",
  "forms",
  "manual",
  "manuals",
  "handbook",
  "handbooks",
]);

export function isClinicalMotionDurationFalsePositive(
  text: string,
  matchStart: number,
  matchEnd: number,
  words: readonly string[],
  suffix: string,
): boolean {
  if (!MOTION_TIME_COLLIDING_STREET_SUFFIXES.has(suffix)) return false;
  const secondWord = words.find((word) => fold(word) === "second");
  if (!secondWord) return false;
  const prefix = text.slice(Math.max(0, matchStart - 24), matchStart);
  if (/\b(?:at|on|near|from|to|off|along|address(?:\s+is)?)\s*[:,-]?\s*$/i.test(prefix)) return false;
  const tail = text.slice(matchEnd);
  if (suffix === "walk" && /^\s+(?:test|trial|assessment|score|distance|time)\b/i.test(tail)) return true;
  if (secondWord !== secondWord.toLowerCase()) return false;
  const rawMatch = text.slice(matchStart, matchEnd);
  const trailingWord = rawMatch.trim().split(/\s+/).at(-1) ?? "";
  if (trailingWord !== trailingWord.toLowerCase()) return false;
  if (
    /^\s*,\s*(?:[A-Z]{2,3}\b|\d{4}\b|\p{Lu})/u.test(tail) ||
    /^\s*(?:,\s*)?(?:[\p{L}'’.-]+(?:\s*,\s*|\s+)){0,3}(?:wa|nsw|vic|qld|sa|tas|nt|act)\s*,?\s*\d{4}\b(?=$|[\s,.;:!?])/iu.test(
      tail,
    ) ||
    /^\s*(?:,\s*)?(?:[\p{L}'’.-]+\s+){1,3}(?:[013-9]\d{3}|2\d{3}(?!\s*(?:guideline|policy|protocol|review|audit|report|edition|version|update|release)))\b(?=$|[\s,.;:!?])/iu.test(
      tail,
    )
  ) {
    return false;
  }
  const stateTailMatch =
    /^\s*(?:,\s*)?([\p{L}'’.-]+(?:\s*,\s*|\s+)){0,2}([\p{L}'’.-]+)\s*(?:,\s*|\s+)(wa|nsw|vic|qld|sa|tas|nt|act)\b(?=$|[\s,.;:!?])/iu.exec(
      tail,
    );
  if (stateTailMatch) {
    const stateToken = stateTailMatch[3]!;
    const stateLower = stateToken.toLowerCase();
    const hasComma = tail.slice(0, stateTailMatch[0].length).includes(",");
    const isUppercaseState = stateToken === stateToken.toUpperCase();
    const afterState = tail.slice(stateTailMatch[0].length);
    const followedByClinicalTopic =
      /^\s+(?:guidelines?|policies|policy|protocols?|services?|health|care|hospitals?|clinics?|rules?|laws?|standards?|forms?|referrals?|teams?|manuals?|handbooks?|framework|mental|psychiatry|clinical)\b/i.test(
        afterState,
      );
    const suburbText = tail
      .slice(0, stateTailMatch[0].length - stateToken.length)
      .replace(/,/g, " ")
      .trim();
    const suburbWords = suburbText ? suburbText.split(/\s+/) : [];
    const allPlausibleLocalityWords =
      suburbWords.length > 0 && suburbWords.every((w) => !SUBURB_NON_LOCALITY_WORDS.has(w.toLowerCase()));
    const isSafeNonUpperState = !isUppercaseState && stateLower !== "act" && stateLower !== "sa";
    if (
      (hasComma || isUppercaseState || isSafeNonUpperState) &&
      allPlausibleLocalityWords &&
      !followedByClinicalTopic
    ) {
      return false;
    }
  }
  return true;
}

function hasStreetAddress(text: string): boolean {
  for (const pattern of [STREET_CAPITALISED, STREET_LOWER]) {
    for (const match of text.matchAll(pattern)) {
      const words = match[1]!.trim().split(/\s+/);
      const rawSuffix = match[2] ?? "";
      const suffix = fold(rawSuffix);
      const courtPhrase = words.map((word) => fold(word)).join(" ");
      if ((suffix === "court" || suffix === "circuit" || suffix === "ct") && JUDICIAL_COURT_PHRASES.has(courtPhrase)) {
        continue;
      }
      const matchStart = match.index ?? 0;
      const matchEnd = matchStart + match[0].length;
      const streetWords = fold(words[0]!) === "the" ? words.slice(1) : words;
      const hasExplicitAddressLead = EXPLICIT_STREET_ADDRESS_LEAD_RE.test(
        text.slice(Math.max(0, matchStart - 40), matchStart),
      );
      const allowCtImagingExemption = suffix === "ct" && !hasExplicitAddressLead;
      if (
        !streetWords.some((word) => {
          const foldedWord = fold(word);
          return (
            NOT_A_STREET_WORD.has(foldedWord) ||
            (allowCtImagingExemption &&
              (CT_IMAGING_NOT_STREET_WORDS.has(foldedWord) || CLINICAL_SAMPLE_OR_IMAGING_WORDS.has(foldedWord))) ||
            isStreetDisqualifyingFunctionWord(word, rawSuffix)
          );
        }) &&
        !isClinicalMotionDurationFalsePositive(text, matchStart, matchEnd, streetWords, suffix)
      ) {
        return true;
      }
    }
  }
  return false;
}

const BODY = "This can't hold patient details. This check catches some details, not all.";

const TELEMETRY_SHORT_SURNAMES: ReadonlySet<string> = new Set([
  "li",
  "ng",
  "yu",
  "xu",
  "he",
  "ho",
  "ko",
  "ma",
  "ye",
  "wu",
  "hu",
  "gu",
  "su",
  "lu",
  "fu",
  "du",
  "le",
  "ly",
  "do",
  "ha",
  "to",
]);

const TELEMETRY_AMBIGUOUS_GIVEN_NAMES: ReadonlySet<string> = new Set([
  "will",
  "may",
  "grace",
  "max",
  "mark",
  "iris",
  "christian",
]);

/**
 * Additional short-surname + given-name pair check for telemetry persistence (e.g. "lithium Li Wei",
 * "Ng Li"), where "Li" is intentionally omitted from clinical SURNAMES so "dose of Li in CKD stage 3"
 * stays allowed for clinical search.
 */
export function hasTelemetryShortSurnamePair(text: string): boolean {
  const read = text.replace(PLACE_PREFIX, " ");
  for (const match of read.matchAll(WORD_PAIR)) {
    const first = match[1]!;
    const second = match[2]!;
    const c1 = caseOf(first);
    const c2 = caseOf(second);
    if (c1 === "other" || c2 === "other") continue;
    const f = fold(first);
    const s = fold(second);
    if (
      c1 === "upper" &&
      c2 === "upper" &&
      TELEMETRY_SHORT_SURNAMES.has(f) &&
      second.length >= 2 &&
      !TELEMETRY_UPPER_NON_NAME_WORDS.has(s) &&
      !FUNCTION_WORDS.has(s) &&
      !SENTENCE_WORDS.has(s) &&
      couldBeNamePart(second)
    ) {
      return true;
    }
    if (
      (c1 === c2 || (c1 !== "lower" && c2 !== "lower")) &&
      ((TELEMETRY_SHORT_SURNAMES.has(f) && (GIVEN_NAMES.has(s) || TELEMETRY_SHORT_SURNAMES.has(s))) ||
        (GIVEN_NAMES.has(f) && TELEMETRY_SHORT_SURNAMES.has(s)))
    ) {
      return true;
    }
    if (
      TELEMETRY_AMBIGUOUS_GIVEN_NAMES.has(f) &&
      (SURNAMES.has(s) ||
        ((c1 !== "lower" || c2 !== "lower") &&
          TELEMETRY_SHORT_SURNAMES.has(s) &&
          !FUNCTION_WORDS.has(s) &&
          !SENTENCE_WORDS.has(s) &&
          s !== "he"))
    ) {
      return true;
    }
    if (
      (c1 !== "lower" || c2 !== "lower") &&
      ((GIVEN_NAMES.has(f) && (SURNAMES.has(s) || TELEMETRY_SHORT_SURNAMES.has(s))) ||
        ((SURNAMES.has(f) || TELEMETRY_SHORT_SURNAMES.has(f)) && GIVEN_NAMES.has(s)) ||
        (TELEMETRY_SHORT_SURNAMES.has(f) &&
          TELEMETRY_SHORT_SURNAMES.has(s) &&
          !FUNCTION_WORDS.has(f) &&
          !SENTENCE_WORDS.has(f) &&
          !FUNCTION_WORDS.has(s) &&
          !SENTENCE_WORDS.has(s)))
    ) {
      return true;
    }
  }
  return false;
}

/** A bare first and last name or a street address in the question; null when there is neither. */
export function bareNameOrAddressProblem(text: string): PatientDetailProblem | null {
  if (hasStreetAddress(text)) return { title: "This looks like an address", body: BODY, suggestion: null };
  if (hasBareName(text)) return { title: "This looks like a name", body: BODY, suggestion: null };
  return null;
}

const CLINICAL_COMMON_NON_NAME_WORDS: ReadonlySet<string> = new Set([
  "comt",
  "maoi",
  "maois",
  "ssri",
  "ssris",
  "snri",
  "snris",
  "ndri",
  "sari",
  "nassa",
  "tca",
  "tcas",
  "nmda",
  "gaba",
  "inhibitor",
  "inhibitors",
  "agonist",
  "agonists",
  "antagonist",
  "antagonists",
  "blocker",
  "blockers",
  "modulator",
  "modulators",
  "inducer",
  "inducers",
  "substrate",
  "substrates",
  "receptor",
  "receptors",
  "enzyme",
  "enzymes",
  "transporter",
  "transporters",
  "pathway",
  "pathways",
  "stabiliser",
  "stabilisers",
  "stabilizer",
  "stabilizers",
  "guidance",
  "prescribing",
  "older",
  "young",
  "younger",
  "adult",
  "adults",
  "elderly",
  "pregnant",
  "women",
  "men",
  "male",
  "female",
  "children",
  "child",
  "adolescent",
  "adolescents",
  "youth",
  "paediatric",
  "pediatric",
  "geriatric",
  "rural",
  "urban",
  "regional",
  "remote",
  "indigenous",
  "aboriginal",
  "inpatient",
  "outpatient",
  "community",
  "primary",
  "secondary",
  "tertiary",
  "care",
  "people",
  "person",
  "patients",
  "patient",
  "cases",
  "humans",
  "clinical",
  "general",
  "practice",
  "first",
  "second",
  "third",
  "acute",
  "chronic",
  "severe",
  "mild",
  "moderate",
  "early",
  "late",
  "renal",
  "hepatic",
  "cardiac",
  "impairment",
  "failure",
  "disease",
  "disorder",
  "syndrome",
  "episode",
  "agitation",
  "depression",
  "anxiety",
  "psychosis",
  "mania",
  "bipolar",
  "lithium",
  "clozapine",
  "pregnancy",
  "lactation",
  "breastfeeding",
  "borderline",
  "personality",
  "treatment",
  "resistance",
  "resistant",
  "developmental",
  "disability",
  "emergency",
  "seasonal",
  "affective",
  "depressive",
  "avoidant",
  "restrictive",
  "food",
  "intake",
  "obsessive",
  "compulsive",
  "generalised",
  "generalized",
  "premenstrual",
  "dysphoric",
  "schizoaffective",
  "delusional",
  "catatonic",
  "melancholic",
  "atypical",
  "recurrent",
  "persistent",
  "refractory",
  "somatic",
  "dissociative",
  "neurocognitive",
  "neurodevelopmental",
  "perinatal",
  "postpartum",
  "antenatal",
  "postnatal",
  "opioid",
  "stimulant",
  "cannabis",
  "alcohol",
  "nicotine",
  "behavioural",
  "behavioral",
  "disturbance",
  "hyperactivity",
  "deficit",
  "attention",
  "autism",
  "spectrum",
  "panic",
  "phobia",
  "traumatic",
  "stress",
  "neuroleptic",
  "malignant",
  "serotonin",
  "toxicity",
  "withdrawal",
  "delirium",
  "dementia",
  "insomnia",
  "sleep",
  "eating",
  "feeding",
  "elimination",
  "conversion",
  "factitious",
  "psychogenic",
  "vascular",
  "frontotemporal",
  "electroconvulsive",
  "cognitive",
  "dialectical",
  "interpersonal",
  "departments",
  "department",
  "side",
  "effects",
  "symptoms",
  "toxicity",
  "monitoring",
  "management",
  "therapy",
  "dosing",
  "high",
  "risk",
  "group",
  "groups",
  "nursing",
  "home",
  "homes",
  "stage",
  "grade",
  "phase",
  "class",
  "type",
  "tier",
  "step",
  "level",
  "ckd",
  "aki",
  "copd",
  "hiv",
  "hbv",
  "hcv",
  "ecg",
  "eeg",
  "mri",
  "fbc",
  "lft",
  "uet",
  "euc",
  "tft",
  "egfr",
  "qtc",
  "anc",
  "bmi",
  "adhd",
  "ptsd",
  "ocd",
  "gad",
  "mdd",
  "bpd",
  "ect",
  "tms",
  "ssri",
  "snri",
  "maoi",
  "tca",
  "mild",
  "moderate",
  "severe",
  "acute",
  "chronic",
  "clinical",
  "heavy",
  "smokers",
  "smoking",
  "sleep",
  "weight",
  "gain",
  "loss",
  "rapid",
  "cycling",
  "panic",
  "attacks",
  "liver",
  "kidney",
  "heart",
  "lung",
  "brain",
  "blood",
  "pain",
  "nausea",
  "fever",
  "rash",
  "cough",
  "stress",
  "trauma",
  "grief",
  "mood",
  "affect",
  "memory",
  "speech",
  "alcohol",
  "cannabis",
  "substance",
  "withdrawal",
  "intoxication",
  "dependence",
  "addiction",
  "relapse",
  "recovery",
  "remission",
  "hospital",
  "clinic",
  "ward",
  "triage",
  "carers",
  "family",
  "families",
  "staff",
  "clinicians",
  "doctors",
  "nurses",
  "medical",
  "surgical",
  "mental",
  "physical",
  "social",
  "public",
  "private",
  "local",
  "trimester",
  "postpartum",
  "antenatal",
  "postnatal",
  "perinatal",
  "neonatal",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "day",
  "days",
  "week",
  "weeks",
  "month",
  "months",
  "year",
  "years",
  "hour",
  "hours",
  "everyday",
  "daily",
  "weekly",
  "monthly",
  "yearly",
  "auditory",
  "hallucinations",
  "hallucination",
  "autism",
  "spectrum",
  "delusions",
  "delusion",
  "paranoia",
  "paranoid",
  "catatonia",
  "insomnia",
  "schizophrenia",
  "schizoaffective",
  "psychotic",
  "obsessive",
  "compulsive",
  "distressing",
  "intrusive",
  "neurocognitive",
  "neurodevelopmental",
  "asthma",
  "obesity",
  "morbid",
  "pancreatitis",
  "cirrhosis",
  "epilepsy",
  "frailty",
  "fatigue",
  "delirium",
  "dementia",
  "visual",
  "olfactory",
  "tactile",
  "negative",
  "positive",
  "cognitive",
  "behavioural",
  "behavioral",
  "emotional",
  "suicidal",
  "control",
  "along",
  "hard",
  "new",
  "old",
  "mother",
  "mothers",
  "father",
  "fathers",
  "infant",
  "infants",
  "common",
  "rare",
  "persistent",
  "recurrent",
  "excessive",
  "avoidance",
  "hyperarousal",
  "nightmares",
  "flashbacks",
  "obsessions",
  "rituals",
  "palpitations",
  "restlessness",
  "tension",
  "bonding",
  "binge",
  "eating",
  "skin",
  "picking",
  "hair",
  "pulling",
  "nail",
  "biting",
  "purging",
  "restricting",
  "hoarding",
  "gambling",
  "anorexia",
  "bulimia",
  "trichotillomania",
  "excoriation",
  "hypomania",
  "dysthymia",
  "cyclothymia",
  "agoraphobia",
  "bereavement",
  "burnout",
  "dissociation",
  "dysphoria",
  "enuresis",
  "encopresis",
  "stuttering",
  "mutism",
  "opioid",
  "tobacco",
  "nicotine",
  "caffeine",
  "hearing",
  "vision",
  "swallowing",
  "breathing",
  "mobility",
  "falls",
  "nutrition",
  "hydration",
  "menopause",
  "impulse",
  "thoughts",
  "dry",
  "mouth",
  "blurred",
  "morning",
  "night",
  "evening",
  "afternoon",
  "weight",
  "appetite",
  "libido",
  "erectile",
  "orthostatic",
  "extrapyramidal",
  "anticholinergic",
  "serotonergic",
  "dopaminergic",
  "metabolic",
  "endocrine",
  "cardiovascular",
  "gastrointestinal",
  "respiratory",
  "restless",
  "legs",
  "teeth",
  "grinding",
  "bruxism",
  "syndrome",
  "syndromes",
  "body",
  "dysmorphia",
  "jet",
  "lag",
  "domestic",
  "violence",
  "sensory",
  "overload",
  "long",
  "covid",
  "brain",
  "fog",
  "eyes",
  "chest",
  "back",
  "joint",
  "knee",
  "neck",
  "cold",
  "sores",
  "acid",
  "reflux",
  "hot",
  "flushes",
  "sweats",
  "ethnic",
  "minorities",
  "minority",
  "asylum",
  "seekers",
  "seeker",
  "migrant",
  "migrants",
  "refugee",
  "refugees",
  "shift",
  "workers",
  "worker",
  "communities",
  "marginalised",
  "marginalized",
  "disadvantaged",
  "vulnerable",
  "incarcerated",
  "veterans",
  "teenagers",
  "survivors",
  "caregivers",
  "prescribers",
  "psychiatrists",
  "psychologists",
  "pharmacists",
  "physicians",
  "specialists",
  "therapists",
  "counsellors",
  "counselors",
  "offenders",
  "prisoners",
  "inmates",
  "residents",
  "students",
  "drinkers",
  "users",
  "prison",
  "prisons",
  "populations",
  "population",
  "correctional",
  "custodial",
  "detention",
  "forensic",
  "settings",
  "facilities",
  "environments",
  "workplaces",
  "workplace",
  "households",
  "schools",
  "universities",
  "colleges",
  "temporal",
  "lobe",
  "iron",
  "deficiency",
  "deficiencies",
  "vitamin",
  "vitamins",
  "police",
  "officers",
  "officer",
  "celiac",
  "coeliac",
  "apnea",
  "apnoea",
  "stenosis",
  "fracture",
  "fractures",
  "deprivation",
  "transplant",
  "transplants",
  "hip",
  "cancer",
  "cancers",
  "catatonia",
  "cluster",
  "headache",
  "headaches",
  "migraine",
  "migraines",
  "myasthenia",
  "gravis",
  "palsy",
  "chorea",
  "ataxia",
  "asthma",
  "epilepsy",
  "stroke",
  "vertigo",
  "syncope",
  "delirium",
  "dementia",
  "tremor",
  "seizure",
  "seizures",
  "diabetes",
  "lupus",
  "atrial",
  "ventricular",
  "fibrillation",
  "neuralgia",
  "arthritis",
  "psychosis",
  "tardive",
  "dyskinesia",
  "akathisia",
  "dystonia",
  "malignant",
  "neuroleptic",
  "serotonergic",
  "cholinergic",
  "hyponatraemia",
  "hyponatremia",
  "ketoacidosis",
  "cardiomyopathy",
  "myocarditis",
  "agranulocytosis",
  "neutropenia",
  "hepatitis",
  "pancreatitis",
  "nephritis",
  "encephalopathy",
  "neuropathy",
  "myopathy",
  "glaucoma",
  "alopecia",
  "urticaria",
  "pruritus",
  "insomnia",
  "anorexia",
  "bulimia",
  "fatigue",
  "lethargy",
  "malaise",
  "agitation",
  "aggression",
  "mania",
  "hypomania",
  "depression",
  "anxiety",
  "panic",
  "phobia",
]);

const AMBIGUOUS_SURNAME_TOKENS: ReadonlySet<string> = new Set([
  "young",
  "day",
  "long",
  "ward",
  "bell",
  "park",
  "hill",
  "king",
  "rose",
  "may",
  "will",
  "mark",
  "grace",
  "rich",
  "lane",
  "stone",
  "wood",
  "cook",
  "baker",
  "page",
  "hall",
  "cole",
  "reed",
  "fox",
  "wolf",
  "hart",
  "ford",
  "west",
  "east",
  "north",
  "south",
  "white",
  "black",
  "green",
  "brown",
]);

const AMBIGUOUS_TITLE_SURNAMES: ReadonlySet<string> = new Set([
  ...AMBIGUOUS_SURNAME_TOKENS,
  "hard",
  "short",
  "high",
  "low",
  "new",
  "old",
  "early",
  "late",
  "major",
  "minor",
  "poor",
  "good",
  "best",
]);

const MEDICAL_CONDITION_SUFFIX_RE =
  /(?:asthenia|dyskinesia|akathisia|catatonia|mania|phobia|algia|ache|itis|osis|opathy|plegia|paresis|megaly|ectomy|otomy|plasty|scopy|gram|metry|emia|aemia|uria|fibrillation|prolongation|ketoacidosis|myeloma|lymphoma|carcinoma|sarcoma|melanoma|leuk(?:a)?emia)$/i;

const LOWERCASE_CLINICAL_PROSE_SUFFIX_RE =
  /(?:[a-z]{3}(?:ive|ous|ful|less|able|ible|tions?|sions?|ment|ments|ness|nesses|ship|ships|hood|hoods|logy|logies|graphy|graphies|pathy|pathies|itis|osis|oses|emia|aemia|uria|algia|phobia|phobias|ectomy|otomy|plasty|scopy|gram|metry|ency|ancy|ities|ologies|workers|seekers|makers|givers|keepers|holders|officers|ical|oral|tial|nial)|[a-z]{4}ed|[a-z]{3}(?:ally|tely|ntly|cally|sually|mally|vely|ously|fully|lessly|ably|ibly))$/i;

const CLINICAL_PREP_TITLE_PAIR_RE =
  /\b([Ii][Nn]|[Ff][Oo][Rr]|[Ww][Ii][Tt][Hh]|[Rr][Ee]|[Rr][Ee][Gg][Aa][Rr][Dd][Ii][Nn][Gg]|[Ff][Rr][Oo][Mm]|[Aa][Bb][Oo][Uu][Tt]|[Pp][Aa][Tt][Ii][Ee][Nn][Tt]|[Cc][Ll][Ii][Ee][Nn][Tt]|[Mm][Rr]|[Mm][Rr][Ss]|[Mm][Ss]|[Mm][Ii][Ss][Ss])\s+(\p{Lu}\p{Ll}{2,}(?:-\p{Lu}\p{Ll}{2,})?|[A-Z]{2,}-[A-Z]{2,}|[A-Z]{4,}|\p{Ll}{3,}(?:-\p{Ll}{3,})?)\s+(\p{Lu}(?:['’]?\p{Lu}|\p{Ll}){1,}(?:-\p{Lu}\p{Ll}{1,})?|\p{Ll}+(?:['’]\p{Ll}{2,})|\p{Ll}{2,}|[A-Z]{2,}(?:-[A-Z]{2,})?)(?!\p{L})/gu;

const LOWERCASE_DESCRIPTIVE_PREPS = new Set(["about"]);
const LOWERCASE_CLINICAL_FOR_LEAD_RE =
  /\b(?:treatment|therapy|medication|meds|drug|drugs|management|manage|option|options|guideline|guidelines|protocol|evidence|care|support|screening|testing|monitoring|dosage|dosing|dose|indications?|indicated|prescribed|approved|used|use|effective|efficacy|safety|first[\s-]line|second[\s-]line|help|helps|remedy|remedies|cure|work|works)\s+$/i;
const LOWERCASE_CLINICAL_WITH_LEAD_RE =
  /\b(?:helps?|struggl\w*|coping|dealing|living|patients?|people|persons?|adults?|children|associated|presenting|diagnosed|comorbid|combined|treated|managed)\s+$/i;

function isKnownClinicalOrNonPersonToken(word: string): boolean {
  const folded = fold(word);
  const isAllUpper = word === word.toUpperCase() && word !== word.toLowerCase();
  if (word.includes("-")) {
    const parts = word.split("-").filter((p) => p.length >= 2);
    return (
      NOT_A_SURNAME.has(folded) ||
      EPONYM_SURNAMES.has(folded) ||
      CLINICAL_COMMON_NON_NAME_WORDS.has(folded) ||
      KNOWN_MEDICINE_TOKEN_RE.test(word) ||
      (parts.length >= 2 && parts.every((part) => isKnownClinicalOrNonPersonToken(part)))
    );
  }
  return (
    NOT_A_SURNAME.has(folded) ||
    FUNCTION_WORDS.has(folded) ||
    SENTENCE_WORDS.has(folded) ||
    EPONYM_SURNAMES.has(folded) ||
    (isAllUpper && SHORT_NON_SURNAME_UPPER.has(folded)) ||
    ((isAllUpper || word.length > 2) && TELEMETRY_UPPER_NON_NAME_WORDS.has(folded)) ||
    CLINICAL_COMMON_NON_NAME_WORDS.has(folded) ||
    (!isListedPersonNameToken(word) && MEDICAL_CONDITION_SUFFIX_RE.test(folded)) ||
    KNOWN_MEDICINE_TOKEN_RE.test(word) ||
    clinicalVocabularyMatches(word, 1).length > 0
  );
}

const PATIENT_OR_TITLE_PREPS = new Set(["patient", "client", "mr", "mrs", "ms", "miss"]);

function isShortKnownSurname(word: string): boolean {
  const folded = fold(word);
  return folded === "li" || NON_PROSE_SHORT_SURNAMES.has(folded);
}

function isListedPersonNameToken(word: string): boolean {
  const folded = fold(word);
  return GIVEN_NAMES.has(folded) || SURNAMES.has(folded) || isGivenNameOrCompound(word);
}

const CLINICAL_TITLE_HEAD_WORD_RE =
  /^(?:disorders?|syndromes?|diseases?|illness(?:es)?|conditions?|episodes?|toxicit(?:y|ies)|withdrawals?|dependenc(?:y|ies)|delirium|dementia|depressions?|anxiet(?:y|ies)|psychos[ei]s|manias?|deficienc(?:y|ies)|disturbances?|dysfunctions?|impairments?|therap(?:y|ies)|treatments?|management|guidelines?|guidance|protocols?|criteria|scales?|inventor(?:y|ies)|questionnaires?|ind(?:ex|ices)|assessments?|screening)$/i;

export function hasClinicalTitleHeadTrailingSpan(
  trailingText: string,
  first: string,
  second: string,
  isPatientPrep: boolean,
): boolean {
  if (
    isPatientPrep ||
    isListedPersonNameToken(first) ||
    isListedPersonNameToken(second) ||
    isPatronymicSurname(second) ||
    isShortKnownSurname(second)
  ) {
    return false;
  }
  const trailingTokens =
    trailingText
      .match(/^(?:\s+[\p{L}'’-]+){1,6}/u)?.[0]
      ?.trim()
      .split(/\s+/) ?? [];
  for (const rawToken of trailingTokens) {
    const folded = fold(rawToken);
    if (CLINICAL_TITLE_HEAD_WORD_RE.test(folded)) return true;
    const isCapitalised = /^\p{Lu}/u.test(rawToken);
    if (!isCapitalised && !isKnownClinicalOrNonPersonToken(rawToken)) break;
  }
  return false;
}

const LOWERCASE_PATIENT_IDENTITY_PAIR_RE =
  /\b(?:(?:[Mm]y|[Oo]ur|[Tt]he|[Tt]his|[Tt]hat|[Aa])\s+)?(?:[Pp]atient|[Pp]t|[Cc]lient)(?:(?:\s*['’]s)?\s+(?:full\s+)?name(?:\s+(?:is|was))?|\s+(?:(?:is|was)\s+(?:named|called)|named|called|is|was))(?:\s*[:,-]\s*|\s+)([A-Za-z]{2,})\s+([A-Za-z]{2,})(?=\s|$|[.!?,;:])/g;
const LOWERCASE_APPOSITIVE_CLINICAL_NAME_PAIR_RE =
  /(?:^|[.!?;,]\s*)([a-z]{2,})\s+([a-z]{2,})\s*,\s*([A-Za-z0-9/+-]+)(?=\s|$|[.!?,;:])/g;
const SHORT_CLINICAL_OR_PROSE_ABBR = new Set([
  "be",
  "to",
  "of",
  "as",
  "or",
  "if",
  "it",
  "is",
  "ed",
  "gp",
  "dr",
  "pt",
  "hx",
  "rx",
  "dx",
  "tx",
  "bd",
  "od",
  "pr",
  "po",
  "iv",
  "im",
  "sc",
  "gi",
  "gu",
  "bp",
  "hr",
  "rr",
  "ct",
  "us",
  "mr",
  "ms",
  "vs",
  "re",
]);
const LOWERCASE_APPOSITIVE_CLINICAL_STATUS_RE =
  /^(?:hiv(?:[-+](?:positive|negative)?)?|hbv(?:[-+](?:positive|negative)?)?|hcv(?:[-+](?:positive|negative)?)?|ptsd|adhd|ocd|bpd|mdd|gad|covid(?:-?19)?|tb|sti|positive|negative|pregnant|pregnancy|\d{1,3}(?:yo|yrs?|years?)?|male|female|mrn|ur|umrn|dob|overdose\w*|suicid\w*|self|depression|psychosis|mania|delirium|dementia|schizophrenia|bipolar|epilepsy|diabetes|admitted|discharged|diagnosed|taking|on)$/i;
const LOWERCASE_SUBJECT_VERB_NAME_PAIR_RE =
  /(?:^|[.!?;,]\s*)([a-z]{3,})\s+([a-z]{3,})\s+(?:(?:is|was|were|has\s+been|had\s+been|will\s+be)\s+(?:taking|on|given|prescribed|started\s+on|using|admitted|hospitali[sz]ed|discharged|referred|assessed|reviewed|seen|evaluated|examined|diagnosed|treated|managed|started|switched|tapered|stopped|ceased|maintained|monitored|transferred|brought|found|reported|noted)|admitted|presented|needs|takes|took|has|had|requires|presents|reports|complains|feels|refused|stopped|ceased|missed|started|began)\b/g;
const LOWERCASE_NON_PERSON_EXTRA_WORDS = new Set([
  "newly",
  "acutely",
  "severely",
  "mildly",
  "moderately",
  "chronically",
  "poorly",
  "currently",
  "recently",
  "previously",
  "usually",
  "normally",
  "generally",
  "typically",
  "commonly",
  "frequently",
  "often",
  "rarely",
  "sometimes",
  "always",
  "never",
  "feeling",
  "doing",
  "getting",
  "having",
  "showing",
  "looking",
  "acting",
  "being",
  "becoming",
  "remaining",
  "staying",
  "living",
  "coming",
  "going",
  "trying",
  "asking",
  "waiting",
  "well",
  "unwell",
  "stable",
  "better",
  "worse",
  "agitated",
  "confused",
  "drowsy",
  "sedated",
  "unable",
  "ready",
  "due",
  "scheduled",
  "expected",
  "supposed",
  "likely",
  "unlikely",
  "able",
  "here",
  "home",
  "alone",
  "away",
  "back",
  "dead",
  "alive",
  "very",
  "really",
  "still",
  "quite",
  "already",
  "someone",
  "somebody",
  "anyone",
  "anybody",
  "everyone",
  "everybody",
  "nobody",
  "nothing",
  "something",
  "anything",
  "everything",
  "patient",
  "patients",
  "person",
  "people",
  "client",
  "clients",
  "adult",
  "adults",
  "child",
  "children",
  "adolescent",
  "adolescents",
  "youth",
  "elderly",
  "older",
  "young",
  "pregnant",
  "woman",
  "women",
  "man",
  "men",
  "boy",
  "girl",
  "baby",
  "toddler",
  "infant",
  "mother",
  "father",
  "parent",
  "parents",
  "partner",
  "spouse",
  "carer",
  "carers",
  "doctor",
  "nurse",
  "clinician",
  "friend",
  "brother",
  "sister",
  "son",
  "daughter",
  "good",
  "poor",
  "bad",
  "high",
  "low",
  "new",
  "old",
  "first",
  "second",
  "third",
  "other",
  "another",
  "same",
  "such",
  "more",
  "less",
  "most",
  "many",
  "some",
  "any",
  "all",
  "both",
  "each",
  "every",
  "this",
  "that",
  "these",
  "those",
  "drug",
  "medication",
  "medicine",
  "treatment",
  "therapy",
  "side",
  "effect",
  "effects",
  "symptom",
  "symptoms",
  "dose",
  "dosing",
  "dosage",
  "level",
  "levels",
  "risk",
  "safety",
  "care",
  "health",
  "mental",
  "physical",
  "weight",
  "sleep",
  "mood",
  "pain",
  "blood",
  "rapid",
  "cycling",
  "severe",
  "mild",
  "moderate",
  "acute",
  "chronic",
  "clinical",
  "bipolar",
  "major",
  "minor",
  "mixed",
  "panic",
  "early",
  "late",
  "postpartum",
  "antenatal",
  "postnatal",
  "borderline",
  "generalised",
  "generalized",
  "resistant",
  "resistance",
  "refractory",
  "recurrent",
  "persistent",
  "seasonal",
  "affective",
  "complex",
  "simple",
  "dual",
  "comorbid",
  "coexisting",
  "primary",
  "secondary",
  "tertiary",
  "initial",
  "long",
  "short",
  "term",
  "full",
  "half",
  "real",
  "true",
  "normal",
  "usual",
  "regular",
  "routine",
  "current",
  "recent",
  "past",
  "next",
  "last",
]);

function isPlausibleUnlistedLowercaseNameToken(word: string, allowShortName = false): boolean {
  const folded = fold(word);
  if (folded.length < (allowShortName ? 2 : 3)) return false;
  if (isListedPersonNameToken(word) || isShortKnownSurname(word)) return true;
  if (folded.length === 2 && SHORT_CLINICAL_OR_PROSE_ABBR.has(folded)) return false;
  return (
    !isKnownClinicalOrNonPersonToken(word) &&
    !LOWERCASE_CLINICAL_PROSE_SUFFIX_RE.test(folded) &&
    !LOWERCASE_NON_PERSON_EXTRA_WORDS.has(folded)
  );
}

function hasLowercasePatientContextNamePair(text: string): boolean {
  LOWERCASE_PATIENT_IDENTITY_PAIR_RE.lastIndex = 0;
  for (const match of text.matchAll(LOWERCASE_PATIENT_IDENTITY_PAIR_RE)) {
    const first = match[1]!;
    const second = match[2]!;
    if (isPlausibleUnlistedLowercaseNameToken(first, true) && isPlausibleUnlistedLowercaseNameToken(second, true)) {
      return true;
    }
  }
  LOWERCASE_SUBJECT_VERB_NAME_PAIR_RE.lastIndex = 0;
  for (const match of text.matchAll(LOWERCASE_SUBJECT_VERB_NAME_PAIR_RE)) {
    const first = match[1]!;
    const second = match[2]!;
    if (isPlausibleUnlistedLowercaseNameToken(first) && isPlausibleUnlistedLowercaseNameToken(second)) {
      return true;
    }
  }
  LOWERCASE_APPOSITIVE_CLINICAL_NAME_PAIR_RE.lastIndex = 0;
  for (const match of text.matchAll(LOWERCASE_APPOSITIVE_CLINICAL_NAME_PAIR_RE)) {
    const first = match[1]!;
    const second = match[2]!;
    const status = match[3]!;
    if (!LOWERCASE_APPOSITIVE_CLINICAL_STATUS_RE.test(status)) continue;
    if (isPlausibleUnlistedLowercaseNameToken(first, true) && isPlausibleUnlistedLowercaseNameToken(second, true)) {
      return true;
    }
  }
  return false;
}

function hasClinicalPrepositionNamePair(text: string): boolean {
  CLINICAL_PREP_TITLE_PAIR_RE.lastIndex = 0;
  for (const match of text.matchAll(CLINICAL_PREP_TITLE_PAIR_RE)) {
    const prep = match[1]!.toLowerCase();
    const first = match[2]!;
    const second = match[3]!;
    const secondFolded = fold(second);
    const firstLower = caseOf(first) === "lower";
    const secondLower = caseOf(second) === "lower";
    if (second.length === 2 && !isShortKnownSurname(second) && secondLower) continue;
    if (second.length === 2 && caseOf(second) === "upper" && SHORT_NON_SURNAME_UPPER.has(secondFolded)) continue;
    if (
      !PATIENT_OR_TITLE_PREPS.has(prep) &&
      /^[A-Z]{2,}$/.test(first) &&
      secondLower &&
      !isListedPersonNameToken(second) &&
      !isPatronymicSurname(second) &&
      !isShortKnownSurname(second)
    ) {
      continue;
    }
    if (isKnownPublicEponymPair(first, second, text.slice((match.index ?? 0) + match[0].length))) continue;
    if (firstLower && secondLower) {
      if (
        !PATIENT_OR_TITLE_PREPS.has(prep) &&
        !isListedPersonNameToken(first) &&
        !isListedPersonNameToken(second) &&
        !isPatronymicSurname(second) &&
        !isShortKnownSurname(second)
      ) {
        continue;
      }
      if (LOWERCASE_DESCRIPTIVE_PREPS.has(prep)) continue;
      if (prep === "with" && LOWERCASE_CLINICAL_WITH_LEAD_RE.test(text.slice(0, match.index ?? 0))) continue;
      if (prep === "for" && LOWERCASE_CLINICAL_FOR_LEAD_RE.test(text.slice(0, match.index ?? 0))) continue;
      if (
        (prep === "patient" || prep === "client") &&
        !isListedPersonNameToken(first) &&
        (LOWERCASE_NON_PERSON_EXTRA_WORDS.has(fold(first)) || /^[a-z]{3,}ing$/i.test(first))
      ) {
        continue;
      }
      if (
        (LOWERCASE_CLINICAL_PROSE_SUFFIX_RE.test(first) && !isListedPersonNameToken(first)) ||
        (LOWERCASE_CLINICAL_PROSE_SUFFIX_RE.test(second) && !isListedPersonNameToken(second))
      ) {
        continue;
      }
    }
    if (
      hasClinicalTitleHeadTrailingSpan(
        text.slice((match.index ?? 0) + match[0].length),
        first,
        second,
        PATIENT_OR_TITLE_PREPS.has(prep),
      )
    ) {
      continue;
    }
    const firstAmbiguousTitleGiven = !firstLower && TELEMETRY_AMBIGUOUS_GIVEN_NAMES.has(fold(first));
    const firstKnown = isKnownClinicalOrNonPersonToken(first) && !firstAmbiguousTitleGiven;
    const secondAmbiguousSurname =
      AMBIGUOUS_SURNAME_TOKENS.has(secondFolded) ||
      (!firstLower && !secondLower && AMBIGUOUS_TITLE_SURNAMES.has(secondFolded));
    const secondKnown =
      !isShortKnownSurname(second) &&
      isKnownClinicalOrNonPersonToken(second) &&
      !(!firstKnown && secondAmbiguousSurname);
    if (!firstKnown && !secondKnown) {
      return true;
    }
  }
  return false;
}

export function isAmbiguousTitleGivenName(word: string): boolean {
  return TELEMETRY_AMBIGUOUS_GIVEN_NAMES.has(fold(word));
}

export function isKnownShortSurnameToken(word: string): boolean {
  return isShortKnownSurname(word);
}

export function isListedNamePart(word: string): boolean {
  return isListedPersonNameToken(word);
}

export function isAmbiguousSurnameToken(word: string, bothTitleOrUpper: boolean): boolean {
  const folded = fold(word);
  return AMBIGUOUS_SURNAME_TOKENS.has(folded) || (bothTitleOrUpper && AMBIGUOUS_TITLE_SURNAMES.has(folded));
}

export function isAmbiguousTitleSurname(word: string): boolean {
  return AMBIGUOUS_TITLE_SURNAMES.has(fold(word));
}

const CONCATENATED_AFFIX_SKIP = new Set([
  "over",
  "under",
  "anti",
  "post",
  "meta",
  "para",
  "semi",
  "auto",
  "inter",
  "intra",
  "extra",
  "hyper",
  "hypo",
  "poly",
  "mono",
  "multi",
  "super",
  "sub",
  "pre",
  "pro",
  "non",
  "mis",
  "dis",
  "bio",
  "geo",
  "psycho",
  "neuro",
  "cardio",
  "hepato",
  "nephro",
  "pharmaco",
]);

export function hasConcatenatedPersonNameToken(text: string): boolean {
  for (const match of text.matchAll(/(?<![A-Za-z])([A-Za-z]{7,})(?![A-Za-z])/g)) {
    const token = fold(match[1]!);
    if (CLINICAL_COMMON_NON_NAME_WORDS.has(token) || NOT_A_SURNAME.has(token)) continue;
    for (let split = 3; split <= token.length - 3; split += 1) {
      const left = token.slice(0, split);
      const right = token.slice(split);
      if (CONCATENATED_AFFIX_SKIP.has(left) || CONCATENATED_AFFIX_SKIP.has(right)) continue;
      if (
        GIVEN_NAMES.has(left) &&
        !NOT_A_SURNAME.has(left) &&
        !TELEMETRY_AMBIGUOUS_GIVEN_NAMES.has(left) &&
        SURNAMES.has(right) &&
        !NOT_A_SURNAME.has(right)
      ) {
        return true;
      }
    }
  }
  return false;
}

export function isKnownNonPersonTelemetryWord(word: string): boolean {
  return isKnownClinicalOrNonPersonToken(word);
}

export function isKnownPublicEponymPair(first: string, second: string, trailing = ""): boolean {
  const pair = `${fold(first)} ${fold(second)}`;
  if (KNOWN_PAIRS.includes(pair)) return true;
  const contextRe = CONTEXTUAL_EPONYM_PAIRS[pair];
  return Boolean(contextRe && contextRe.test(trailing));
}
