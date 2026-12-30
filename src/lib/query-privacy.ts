import { isAnswerRequestContextQuery } from "@/lib/answer-request-context";
import { createHash, createHmac } from "node:crypto";
import {
  CLINICAL_SAMPLE_OR_IMAGING_WORDS,
  EXPLICIT_STREET_ADDRESS_LEAD_RE,
  hasClinicalTitleHeadTrailingSpan,
  hasConcatenatedPersonNameToken,
  hasTelemetryShortSurnamePair,
  isAmbiguousSurnameToken,
  isAmbiguousTitleGivenName,
  isAmbiguousTitleSurname,
  isClinicalMotionDurationFalsePositive,
  isKnownNonPersonTelemetryWord,
  isKnownPublicEponymPair,
  isKnownShortSurnameToken,
  isListedNamePart,
  isStreetDisqualifyingFunctionWord,
  SHARED_CLINICAL_STREET_SUFFIXES,
  shouldAllowEponymPairBeforeObjectWord,
  stripKnownPublicGeoAndPopulationPhrases,
} from "@/lib/clinical-question-bare-name";
import { clinicalQuestionPatientDetail } from "@/lib/clinical-question-patient-check";
import { clinicalVocabularyMatches } from "@/lib/clinical-vocabulary";
import { env } from "@/lib/env";
import { maskClinicalNumericRanges } from "@/lib/work-search/clinical-numeric-range-mask";

export function normalizeQueryText(query: string) {
  return query.toLowerCase().replace(/\s+/g, " ").trim();
}

// Audit M15: an unsalted SHA-256 of a short, low-entropy clinical query is
// dictionary-reversible (hash candidate patient/drug strings offline and
// match) and lets any reader of the log tables correlate the same query
// across rows — undermining the redaction it implements. When
// RAG_QUERY_HASH_SECRET is set, the stored hash is a keyed pseudonym
// (HMAC-SHA256): not offline-reversible and not correlatable outside this
// deployment. Without the secret, the legacy unsalted digest is kept so
// existing stored rows still join/dedup; set the secret in any environment
// where real clinical queries are logged.
const NON_PRODUCTION_QUERY_HASH_SALT = "psychsift-non-production-query-hash-salt";

export function hashQueryText(query: string) {
  const normalized = normalizeQueryText(query);
  const secret =
    env.RAG_QUERY_HASH_SECRET || (process.env.NODE_ENV !== "production" ? NON_PRODUCTION_QUERY_HASH_SALT : undefined);
  if (secret) {
    return createHmac("sha256", secret).update(normalized).digest("hex");
  }
  return createHash("sha256").update(normalized).digest("hex");
}

function queryHashStorageText(query: string) {
  return `redacted-query:${hashQueryText(query)}`;
}

const medicarePattern = /\b[2-6]\d{3}\s?\d{5}\s?\d\b/g;
const phonePattern = /(?<!\w)(?:\+?61[\s.-]?[2-478]|\(?0[2-478]\)?)(?:[\s.-]?\d){8}\b/g;
const mrnPattern =
  /\b(?:MRN|UR|UMRN)[:#\s]*(?:\d+(?:[ \t]+\d+)+\b|(?=[A-Z0-9-]{6,12}\b)(?=[A-Z0-9-]*\d)[A-Z0-9-]+\b)/gi;
const dobPattern = /\b(?:DOB|D\.O\.B\.|born)[:\s]*(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/gi;

/**
 * Best-effort scrubbing of supported identifier formats in query-text columns.
 * This does not guarantee complete de-identification.
 */
export function scrubPotentialPhi(text: string): string {
  if (!text) return "";
  const scrubbed = text
    .replace(medicarePattern, "[REDACTED_MEDICARE]")
    .replace(phonePattern, "[REDACTED_PHONE]")
    .replace(mrnPattern, "[REDACTED_MRN]")
    .replace(dobPattern, "[REDACTED_DOB]");
  telemetryStreetSuffixPattern.lastIndex = 0;
  return scrubbed.replace(
    telemetryStreetSuffixPattern,
    (fullMatch, wordsPart: string, suffixPart: string, _innerSuffix: string | undefined, offset: number) => {
      const words = wordsPart.trim().split(/\s+/);
      if (!words.length) return fullMatch;
      const suffix = suffixPart.trim().replace(/\.$/, "").toLowerCase();
      if (isTelemetryNonStreetMatch(scrubbed, offset, offset + fullMatch.length, words, suffix, suffixPart.trim())) {
        return fullMatch;
      }
      return "[REDACTED_ADDRESS]";
    },
  );
}

// Raw clinical search queries are potential PHI. Unless raw retention is
// explicitly enabled, persist only a deterministic hash placeholder (RET-H4).
// When raw retention is enabled, supported formats are scrubbed in these two text columns,
// and queries carrying patient-identifying names/dates across punctuation separators are
// replaced with the redacted hash placeholder before storage.
const telemetryBareIdentifierDigitsPattern =
  /(?<!\b(?:CG|MP|OD|SOP|POL|PROC|GUID|MHA|MHSP|NMHS|SMHS|EMHS|CAHS|WACHS|DOH|ISBN|ISSN|DOI|PMID|PMC)[._\s-]?)(?<!\d)(?:\d(?:[\s._-]\d){6,10}|\d{1,4}(?:[\s._-]\d{1,4}){1,4})(?!\d)/i;
const telemetryDoseRangeUnitPrefixPattern =
  /^\s*(?:mgs?|mcg|ug|µg|ng|nanograms?|pg|picograms?|milligrams?|micrograms?|g|grams?|kg|ml|mls?|dl|decilit(?:re|er)s?|ul|µl|μl|microlit(?:re|er)s?|fl|femtolit(?:re|er)s?|millilit(?:re|er)s?|litres?|liters?|mmol|umol|µmol|μmol|micromoles?|nmol|nanomoles?|pmol|picomoles?|mol|moles?|meq|iu|mi?u|units?|u|%|ms|msec|bpm|mmhg|kpa|kcal|cal|h|hrs?|hours?|mins?|minutes?|secs?|seconds?|days?|wks?|weeks?|mos?|months?|yrs?|years?|tabs?|tablets?|caps?|capsules?|puffs?|drops?|gtt|doses?)(?:\/(?:day|24\s*h(?:ours?)?|hr|h|kg|l|ml|dl|ul|µl|μl|m2|m²))?\b/i;
const telemetryHyphenatedDoseRangePattern =
  /(?<!\b(?:u\.?r\.?n?|u\/r|umrn|mrn|nhi|medicare|patient|pt|hospital|bed|room|dob|record|rec|chart|file|case)(?:[ \t]+(?:record|rec|chart|file|case))?(?:[ \t]+(?:id|no\.?|number))?[:# \t-]{0,3}(?:[a-z]{1,3}[:# \t-]{1,3})?)\b(\d{3,4})[ \t]*[-–][ \t]*(\d{3,4})(?=[ \t]*(?:mgs?|mcg|ug|µg|ng|nanograms?|pg|picograms?|milligrams?|micrograms?|g|grams?|kg|ml|mls?|dl|decilit(?:re|er)s?|ul|µl|μl|microlit(?:re|er)s?|fl|femtolit(?:re|er)s?|millilit(?:re|er)s?|litres?|liters?|mmol|umol|µmol|μmol|micromoles?|nmol|nanomoles?|pmol|picomoles?|mol|moles?|meq|iu|mi?u|units?|u|%|ms|msec|bpm|mmhg|kpa|kcal|cal|h|hrs?|hours?|mins?|minutes?|secs?|seconds?|days?|wks?|weeks?|mos?|months?|yrs?|years?|tabs?|tablets?|caps?|capsules?|puffs?|drops?|gtt|doses?)(?:\/(?:day|24[ \t]*h(?:ours?)?|hr|h|kg|l|ml|dl|ul|µl|μl|m2|m²))?\b)/gi;

function spaceNormalizePreservingDoseRanges(value: string, nonAlnumPattern: RegExp): string {
  return value
    .replace(telemetryHyphenatedDoseRangePattern, "$1\u0001$2")
    .replace(nonAlnumPattern, " ")
    .replace(/\u0001/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasTelemetryPatientDetail(text: string | null | undefined): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (!readsAsTelemetryPatientDetail(trimmed)) return false;
  // A lab or dose range ("ANC 500-1000", "lithium 400-800 mg") is clinical content, not a
  // record number. Work's own range masking (which keeps MRN, UR and phone leads) sets it aside,
  // and the text is read again; anything else in it is still caught.
  // A range as long as a record number stays held unless both ends are round ("ANC 1234-5678").
  const rangeMasked = maskClinicalNumericRanges(trimmed);
  if (rangeMasked === trimmed || hasRecordLengthUnroundRange(trimmed)) return true;
  return readsAsTelemetryPatientDetail(rangeMasked);
}

const telemetryRecordLengthRangePattern = /(?<!\d)(\d{3,4})[ \t]*[-–][ \t]*(\d{3,4})(?!\d)/g;

function hasRecordLengthUnroundRange(text: string): boolean {
  for (const match of text.matchAll(telemetryRecordLengthRangePattern)) {
    const left = match[1]!;
    const right = match[2]!;
    if (left.length + right.length < 7) continue;
    if (Number(left) % 10 !== 0 || Number(right) % 10 !== 0) return true;
  }
  return false;
}

function readsAsTelemetryPatientDetail(trimmed: string): boolean {
  if (telemetryEmailPattern.test(trimmed)) return true;
  if (telemetryDisallowedUnicodePattern.test(trimmed)) return true;
  const withoutExt = trimmed.replace(/\.(?:pdf|docx?|txt|html?)$/i, "");
  // Preserve multi-letter ALL-CAPS clinical document codes (e.g. "CG.MHSP.Clozapine...") from being misread as "C.G." initials.
  const withoutExtForDetail = withoutExt.replace(/\b([A-Z]{2,})\.(?=[A-Z0-9])/g, "$1 ");
  // Preserve clinical abbreviations/slash dates while splitting any non-alphanumeric separator between words (e.g. "Jane/Smith", "Jane | Smith", "Jane;Smith")
  // and separator-joined numeric identifiers (e.g. "0412/345/678", "123_456_7", "4678/677", "12|03|1982").
  const letterSepNormalized = withoutExtForDetail
    .replace(/([A-Za-z])(?:(?![’']s\b)[^\p{L}\p{N}])+(?=[A-Za-z])/gu, "$1 ")
    .replace(/\s+/g, " ")
    .trim();
  const numericCompactSepNormalized = letterSepNormalized
    .replace(/(?<!\d)\d+(?:[^\p{L}\p{N}\s]+\d+){2,}(?!\d)/gu, (m) =>
      /^\d{1,2}\/\d{1,2}\/20\d{2}$/.test(m) ? m : m.replace(/[^\p{L}\p{N}\s]+/gu, " "),
    )
    .replace(
      /(?<!\b(?:CG|MP|OD|SOP|POL|PROC|GUID|MHA|MHSP|NMHS|SMHS|EMHS|CAHS|WACHS|DOH|ISBN|ISSN|DOI|PMID|PMC)[._\s-]?)(?<!\b(?:u\.?r\.?n?|u\/r|umrn|mrn|nhi|medicare|patient|pt|hospital|bed|room|dob|record|rec|chart|file|case)(?:[ \t]+(?:record|rec|chart|file|case))?(?:[ \t]+(?:id|no\.?|number))?[:# \t-]{0,3}(?:[a-z]{1,3}[:# \t-]{1,3})?)(?<!\d)(\d{3,4})(\s*[-–]\s*|[^\p{L}\p{N}\s]+)(\d{3,4})(?!\d)/giu,
      (fullMatch, left: string, sep: string, right: string, offset: number, source: string) =>
        /^[-–]$/.test(sep.trim()) && telemetryDoseRangeUnitPrefixPattern.test(source.slice(offset + fullMatch.length))
          ? `${left}-${right}`
          : `${left} ${right}`,
    )
    .replace(/\s+/g, " ")
    .trim();
  const allSepSpaceNormalized = spaceNormalizePreservingDoseRanges(withoutExtForDetail, /[^\p{L}\p{N}+\u0001\s]+/gu);
  const camelSplit = numericCompactSepNormalized
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/(\d)([A-Za-z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  const dateNormalized = camelSplit
    .replace(/\b(\d{4})[^\p{L}\p{N}]+(\d{1,2})[^\p{L}\p{N}]+(\d{1,2})\b/gu, "$3/$2/$1")
    .replace(/\b(\d{1,2})[^\p{L}\p{N}]+(\d{1,2})[^\p{L}\p{N}]+(\d{2,4})\b/gu, "$1/$2/$3");
  const collapseInterveningTokens = (s: string) =>
    s
      .replace(/\b\d{1,3}\s*(?:yo|y\s*[/ ]\s*o|y\.o\.?|(?:yrs?|years?)(?:\s+old)?)\b/gi, " ")
      .replace(
        /\b(\p{L}{2,})(?:\s+(?:\p{L}\.?|\d{1,3}\p{L}{0,3}|yo|yrs?|old|male|female)){1,3}\s+(\p{L}{2,})\b/gu,
        "$1 $2",
      )
      .replace(/\s+/g, " ")
      .trim();
  const namePairNormalized = collapseInterveningTokens(
    allSepSpaceNormalized
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/(\d)([A-Za-z])/g, "$1 $2")
      .replace(/([A-Za-z])(\d)/g, "$1 $2"),
  );
  const namePairPostAgeNormalized = collapseInterveningTokens(namePairNormalized);
  const allCapsFolded = allSepSpaceNormalized.replace(
    /\b([A-Z])([A-Z]{2,})\b/g,
    (_m, first: string, rest: string) => `${first}${rest.toLowerCase()}`,
  );
  if (scrubPotentialPhi(allSepSpaceNormalized) !== allSepSpaceNormalized) return true;
  if (hasTelemetryStreetAddress(trimmed) || hasTelemetryStreetAddress(allSepSpaceNormalized)) return true;
  if (
    hasUnrecognizedTelemetryProperNamePair(trimmed) ||
    hasUnrecognizedTelemetryProperNamePair(withoutExtForDetail) ||
    hasUnrecognizedPrepositionPair(trimmed) ||
    hasUnrecognizedPrepositionPair(letterSepNormalized) ||
    hasConcatenatedPersonNameToken(letterSepNormalized) ||
    hasTelemetryAmbiguousLowerNameClause(trimmed) ||
    hasTelemetryAmbiguousLowerNameClause(letterSepNormalized)
  ) {
    return true;
  }
  if (!telemetryDocumentCodePattern.test(trimmed)) {
    const bareIdDigitsGlobal = new RegExp(telemetryBareIdentifierDigitsPattern.source, "gi");
    const withoutDoseRanges = numericCompactSepNormalized.replace(telemetryHyphenatedDoseRangePattern, " ");
    for (const match of withoutDoseRanges.matchAll(bareIdDigitsGlobal)) {
      const digitRun = match[0];
      const digitsOnly = digitRun.replace(/\D/g, "");
      const isModernDayMonthYear = /^(?:0?[1-9]|[12]\d|3[01])[\s._-](?:0?[1-9]|1[0-2])[\s._-]20\d{2}$/.test(digitRun);
      if (!isModernDayMonthYear && digitsOnly.length >= 7 && digitsOnly.length <= 11) return true;
    }
  }
  for (const candidate of new Set([
    withoutExtForDetail,
    letterSepNormalized,
    numericCompactSepNormalized,
    camelSplit,
    dateNormalized,
    namePairNormalized,
    namePairPostAgeNormalized,
    allCapsFolded,
  ])) {
    if (clinicalQuestionPatientDetail(candidate) !== null) return true;
    if (hasTelemetryShortSurnamePair(candidate)) return true;
    if (scrubPotentialPhi(candidate) !== candidate) return true;
  }
  return false;
}

function hasResidualTelemetryPatientDetail(query: string): boolean {
  if (hasTelemetryStreetAddress(query)) return true;
  const scrubbed = scrubPotentialPhi(query);
  const residual = scrubbed
    .replace(
      /(?:(?:medicare|dob|d\.o\.b\.|born|mrn|ur|umrn|phone)[:#\s]*)?\[REDACTED_(?:MEDICARE|PHONE|MRN|DOB|ADDRESS)\]/gi,
      " ",
    )
    .replace(/(?<![A-Za-z0-9])(?:MRN|UR|UMRN)\s+(?:pending|unknown|tbc|tbd|awaited|none|nil|n\/a)\b/gi, " ");
  return hasTelemetryPatientDetail(residual);
}

export function queryTextForStorage(query: string): string {
  return env.RAG_PERSIST_RAW_QUERY_TEXT &&
    !isAnswerRequestContextQuery(query) &&
    !hasResidualTelemetryPatientDetail(query)
    ? scrubPotentialPhi(query)
    : queryHashStorageText(query);
}

export function normalizedQueryTextForStorage(query: string): string {
  return env.RAG_PERSIST_RAW_QUERY_TEXT &&
    !isAnswerRequestContextQuery(query) &&
    !hasResidualTelemetryPatientDetail(query)
    ? normalizeQueryText(scrubPotentialPhi(query))
    : queryHashStorageText(query);
}

// PIA-3: the generated answer is stored verbatim in rag_queries.answer (and in
// promoted-eval-case metadata), so it can restate patient specifics echoed from
// the query. Unless answer retention is explicitly enabled, drop the answer text
// at rest and keep only the row's non-PHI telemetry (source chunk ids, model,
// hash metadata). The column is nullable, so null is the valid "not retained"
// marker. This is the single chokepoint governing answer-text persistence.
export function answerTextForStorage(answer: string | null | undefined): string | null {
  return env.RAG_PERSIST_ANSWER_TEXT ? (answer ?? null) : null;
}

// Privacy metadata to fold into a persisted row that carries an answer: records
// whether the generated answer text was retained, mirroring raw_query_retained.
export function answerPrivacyMetadata() {
  return { answer_retained: env.RAG_PERSIST_ANSWER_TEXT };
}

export function queryCacheKeyForStorage(cacheKey: string, originalQuery?: string): string {
  const effectiveQuery = originalQuery ?? cacheKey;
  return env.RAG_PERSIST_RAW_QUERY_TEXT &&
    !isAnswerRequestContextQuery(effectiveQuery) &&
    !hasTelemetryPatientDetail(effectiveQuery) &&
    !hasTelemetryPatientDetail(cacheKey) &&
    scrubPotentialPhi(effectiveQuery) === effectiveQuery &&
    scrubPotentialPhi(cacheKey) === cacheKey
    ? cacheKey
    : `redacted-cache:${hashQueryText(cacheKey)}`;
}

export function queryDerivedTokensForStorage(tokens: string[], originalQuery?: string): string[] {
  const effectiveQuery = originalQuery ?? "";
  return env.RAG_PERSIST_RAW_QUERY_TEXT &&
    !isAnswerRequestContextQuery(effectiveQuery) &&
    !hasTelemetryPatientDetail(effectiveQuery) &&
    scrubPotentialPhi(effectiveQuery) === effectiveQuery &&
    !tokens.some((token) => hasTelemetryPatientDetail(token) || scrubPotentialPhi(token) !== token)
    ? tokens
    : [];
}

// RET-H4-safe candidate aliases for the alias-promotion pipeline (rag-hybrid-findings
// item 17): every returned string is a canonical term from the curated clinical
// vocabulary that the query MATCHED — the output text comes from the fixed vocabulary
// table, never from the raw query — so patient-identifying text cannot leak even with
// raw retention off. This unblocks rag_query_misses.candidate_aliases, which was always
// empty under redaction and starved data-driven promotion into rag_aliases.
export function queryVocabularyAliasesForStorage(query: string, limit = 10): string[] {
  return Array.from(new Set(clinicalVocabularyMatches(query, limit).map((entry) => entry.canonical))).slice(0, limit);
}

// Privacy metadata to fold into a logged row's `metadata` jsonb: a stable hash
// for joins/dedup and a flag recording whether raw text was retained.
export function queryPrivacyMetadata(query: string, options?: { patientDetailDetected?: boolean }) {
  return {
    query_hash: hashQueryText(query),
    raw_query_retained:
      env.RAG_PERSIST_RAW_QUERY_TEXT &&
      !isAnswerRequestContextQuery(query) &&
      !hasResidualTelemetryPatientDetail(query) &&
      options?.patientDetailDetected !== true,
  };
}

export function safeTelemetryText(value: string | undefined): string | null {
  const cleaned = value
    ?.replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || null;
}

const telemetryEmailPattern = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const telemetryDisallowedUnicodePattern =
  /[^\x00-\x7F\u00B5\u00C0-\u00FF\u03BC\u2010-\u2015\u2212\u2018\u2019\u201C\u201D]/;
const telemetryQueryOrPersonalClausePattern =
  /\b(?:i|i['’]?m|i['’]?ve|my|me|mine|we|our|patient|mr|mrs|ms|miss|she|he|her|his|they|their|yo|year\s+old|level\s+is|how|what|when|where|why|who|which|should|could|would|can|does|do|did|is|are|was|were|have|has|had|feel|feeling|took|taken|drank|swallowed|injected)\b|[?？]/i;
const telemetryCorpusTermPattern =
  /\b(?:guideline|guidelines|protocol|protocols|policy|policies|procedure|procedures|manual|manuals|handbook|form|forms|pathway|pathways|checklist|monitoring|monitor|prescribing|pres|admin|safety|mental|health|psychiatry|psychiatric|service|services|hospital|care|triage|referral|assessment|consent|capacity|schedule|chart|summary|review|audit|management|treatment|therapy|dosing|dose|titration|toxicity|register|standard|standards|framework|factsheet|fact\s*sheet|information|guide|booklet|leaflet|overview|neuroleptic|psychotropic|antipsychotic|antidepressant|anxiolytic|side|effects|adverse|reactions?|crisis|camhs|mherl|lifeline|kids\s*helpline|differentials?|emergency|acute|community|inpatient|outpatient|adult|youth|child|adolescent|perinatal|public|corpus|published|statewide|regional|metro|local|general|wa|doh|mhsp|nmhs|smhs|emhs|cahs|wachs|ranzcp|tg|amh|pbs|mha|cto|mp|od|sop|pol|proc|guid|cg|akg|mims|graylands|bentley|fremantle|armadale|rockingham|joondalup|midland|kemh|pch|scgh|rph|fsh)\b/i;
const telemetryDocumentCodePattern =
  /^(?:CG|MP|OD|SOP|POL|PROC|GUID|MHA|MHSP|NMHS|SMHS|EMHS|CAHS|WACHS|DOH|[A-Z]{2,6})(?:[._-]\d{2,8})+(?:\.[a-z0-9]{2,5})?$/;
const telemetryStreetSuffixPattern = new RegExp(
  String.raw`(?<![A-Za-z\d.])\d{1,5}[A-Za-z]?(?:\/\d{1,5}[A-Za-z]?)?,?\s+((?:(?:\d{1,3}(?:st|nd|rd|th)|[A-Za-z][A-Za-z'’-]+)\s+){1,3})(st\b\.?(?!\s+(?:john\b|elevation\b|depression\b|segment\b|changes?\b|waves?\.?\b|t\b))|(${SHARED_CLINICAL_STREET_SUFFIXES.toLowerCase()})\b\.?)`,
  "gi",
);
const telemetryNotStreetWord = new Set([
  "mg",
  "mcg",
  "ml",
  "mmol",
  "units",
  "iu",
  "hours",
  "hour",
  "hrs",
  "days",
  "day",
  "weeks",
  "week",
  "months",
  "month",
  "years",
  "year",
  "hourly",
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
]);
const telemetryCtNotStreetWord = new Set([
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

function isTelemetryNonStreetMatch(
  text: string,
  matchStart: number,
  matchEnd: number,
  words: string[],
  suffix: string,
  rawSuffix: string,
): boolean {
  const hasExplicitAddressLead = EXPLICIT_STREET_ADDRESS_LEAD_RE.test(
    text.slice(Math.max(0, matchStart - 40), matchStart),
  );
  const allowCtImagingExemption = suffix === "ct" && !hasExplicitAddressLead;
  // A function word between the number and the street type marks prose, not a street name
  // ("3 factors that drive relapse", "after 2 seizures can they drive"). An explicit address
  // lead ("lives at ...") keeps the match redacted whatever the words are.
  const streetWords = words[0]?.toLowerCase() === "the" ? words.slice(1) : words;
  if (!hasExplicitAddressLead && streetWords.some((word) => isStreetDisqualifyingFunctionWord(word, rawSuffix))) {
    return true;
  }
  return (
    words.some(
      (word) =>
        telemetryNotStreetWord.has(word.toLowerCase()) ||
        (allowCtImagingExemption &&
          (telemetryCtNotStreetWord.has(word.toLowerCase()) ||
            CLINICAL_SAMPLE_OR_IMAGING_WORDS.has(word.toLowerCase()))),
    ) || isClinicalMotionDurationFalsePositive(text, matchStart, matchEnd, words, suffix)
  );
}

function hasTelemetryStreetAddress(value: string): boolean {
  telemetryStreetSuffixPattern.lastIndex = 0;
  for (const match of value.matchAll(telemetryStreetSuffixPattern)) {
    const words = (match[1] ?? "").trim().split(/\s+/);
    const suffix = (match[2] ?? "").trim().replace(/\.$/, "").toLowerCase();
    const matchStart = match.index ?? 0;
    const matchEnd = matchStart + match[0].length;
    if (
      words.length > 0 &&
      !isTelemetryNonStreetMatch(value, matchStart, matchEnd, words, suffix, (match[2] ?? "").trim())
    ) {
      return true;
    }
  }
  return false;
}

const telemetryPlacePrefixPattern =
  /^(?:st|saint|sir|dame|lady|king|queen|prince|princess|royal|mount|mt|port|lake|cape|fort)$/i;
const telemetryTitlePairPattern =
  /(?<![\p{L}'’-])(\p{Lu}\p{Ll}{1,})\s+(\p{Lu}(?:['’]?\p{Lu}|\p{Ll}){1,})(?![\p{L}'’])/gu;

const telemetryClinicalContextWordPattern =
  /^(?:clinical|primary|secondary|tertiary|care|pregnancy|lactation|breastfeeding|elderly|youth|adults?|children|adolescents?|hepatic|renal|cardiac|impairment|failure|disease|disorder|syndrome|effects|symptoms|toxicity|monitoring|management|treatment|therapy|dosing|prescribing|use|patients?|people|humans?|animals?|vitro|vivo|confirmed|suspected|acute|chronic|severe|mild|moderate|early|late|initial|maintenance|refusal|consent|capacity|assessment|triage|withdrawal|intoxication|overdose|relapse|remission|recovery|screening|prophylaxis|prevention|stage|grade|phase|class|type|tier|step|level|ckd|aki|copd|hiv|hbv|hcv|ecg|eeg|mri|fbc|lft|uet|euc|tft|egfr|qtc|anc|bmi|adhd|ptsd|ocd|gad|mdd|bpd|ect|tms|ssri|snri|maoi|tca|high|risk|groups?|nursing|homes?)$/i;

function isKnownTelemetryClinicalToken(word: string): boolean {
  return (
    telemetryCorpusTermPattern.test(word) ||
    telemetryClinicalContextWordPattern.test(word) ||
    isKnownNonPersonTelemetryWord(word) ||
    clinicalVocabularyMatches(word, 1).length > 0
  );
}

const telemetryPrepositionPairPattern =
  /\b(in|for|from|of|by|with|about|patient|client|mr|mrs|ms|miss|re|regarding)\s+([A-Za-z]{3,})\s+([A-Za-z]{1,2}['’][A-Za-z]{2,}|[A-Za-z]{2,})(?=\s|$|[,.;!?])/gi;
const telemetryAllCapsPairPattern = /\b([A-Z]{4,})\s+([A-Z]{4,})\b/g;
const telemetryLowercaseDescriptivePreps = new Set(["of", "by", "about"]);
const telemetryLowercaseClinicalForLeadPattern =
  /\b(?:treatment|therapy|medication|meds|drug|drugs|management|manage|option|options|guideline|guidelines|protocol|evidence|care|support|screening|testing|monitoring|dosage|dosing|dose|indications?|indicated|prescribed|approved|used|use|effective|efficacy|safety|first[\s-]line|second[\s-]line|help|helps|remedy|remedies|cure|work|works)\s+$/i;
const telemetryLowercaseClinicalWithLeadPattern =
  /\b(?:helps?|struggl\w*|coping|dealing|living|patients?|people|persons?|adults?|children|associated|presenting|diagnosed|comorbid|combined|treated|managed)\s+$/i;
const telemetryLowercaseProseSuffixPattern =
  /(?:[a-z]{3}(?:ive|ous|ful|less|able|ible|tions?|sions?|ment|ments|ness|nesses|ship|ships|hood|hoods|logy|logies|graphy|graphies|pathy|pathies|itis|osis|oses|emia|aemia|uria|algia|phobia|ectomy|otomy|plasty|scopy|gram|metry|ency|ancy|ities|ologies|workers|seekers|makers|givers|keepers|holders|officers|ical|oral|tial|nial)|[a-z]{4}ed|[a-z]{3}(?:ally|tely|ntly|cally|sually|mally|vely|ously|fully|lessly|ably|ibly))$/i;

function hasUnrecognizedPrepositionPair(value: string): boolean {
  const sanitized = stripKnownPublicGeoAndPopulationPhrases(value);
  telemetryPrepositionPairPattern.lastIndex = 0;
  for (const match of sanitized.matchAll(telemetryPrepositionPairPattern)) {
    const prep = match[1]!.toLowerCase();
    const first = match[2]!;
    const second = match[3]!;
    const firstLower = first === first.toLowerCase();
    const secondLower = second === second.toLowerCase();
    if (second.length === 2 && !isKnownShortSurnameToken(second) && secondLower) continue;
    if (first.length <= 5 && first === first.toUpperCase() && secondLower) continue;
    if (first.length <= 4 && first === first.toUpperCase() && second.length <= 4 && second === second.toUpperCase()) {
      continue;
    }
    if (firstLower && secondLower) {
      if (telemetryLowercaseDescriptivePreps.has(prep)) continue;
      if (prep === "with" && telemetryLowercaseClinicalWithLeadPattern.test(sanitized.slice(0, match.index ?? 0))) {
        continue;
      }
      if (prep === "for" && telemetryLowercaseClinicalForLeadPattern.test(sanitized.slice(0, match.index ?? 0))) {
        continue;
      }
      if ((prep === "patient" || prep === "client") && !isListedNamePart(first) && /^[a-z]{3,}ing$/i.test(first)) {
        continue;
      }
      if (
        (telemetryLowercaseProseSuffixPattern.test(first) && !isListedNamePart(first)) ||
        (telemetryLowercaseProseSuffixPattern.test(second) && !isListedNamePart(second))
      ) {
        continue;
      }
    }
    if (isKnownPublicEponymPair(first, second)) continue;
    const isPatientPrep = /^(?:patient|client|mr|mrs|ms|miss)$/i.test(prep);
    if (
      hasClinicalTitleHeadTrailingSpan(
        sanitized.slice((match.index ?? 0) + match[0].length),
        first,
        second,
        isPatientPrep,
      )
    ) {
      continue;
    }
    const firstAmbiguousTitleGiven = (isPatientPrep || !firstLower) && isAmbiguousTitleGivenName(first);
    const firstKnown = isKnownTelemetryClinicalToken(first) && !firstAmbiguousTitleGiven;
    const secondKnown =
      !isKnownShortSurnameToken(second) &&
      isKnownTelemetryClinicalToken(second) &&
      !(!firstKnown && isAmbiguousSurnameToken(second, !firstLower && !secondLower));
    if (!firstKnown && !secondKnown) {
      return true;
    }
  }
  telemetryAllCapsPairPattern.lastIndex = 0;
  for (const match of sanitized.matchAll(telemetryAllCapsPairPattern)) {
    const first = match[1]!;
    const second = match[2]!;
    if (isKnownPublicEponymPair(first, second)) continue;
    if (hasClinicalTitleHeadTrailingSpan(sanitized.slice((match.index ?? 0) + match[0].length), first, second, false)) {
      continue;
    }
    if (!isKnownTelemetryClinicalToken(first) && !isKnownTelemetryClinicalToken(second)) {
      return true;
    }
  }
  return false;
}

function hasTelemetryAmbiguousLowerNameClause(value: string): boolean {
  const tokenRe = /\p{L}+(?:['’]\p{L}+)?/gu;
  const tokens = Array.from(value.matchAll(tokenRe), (m) => ({
    word: m[0],
    end: (m.index ?? 0) + m[0].length,
  }));
  if (tokens.length < 2) return false;
  const personalVerbRe =
    /^(?:has|had|was|is|takes|took|presents?|complains?|reports?|needs?|requires?|lives|works|feels?|felt|got|became|died|began|started|stopped|ceased|missed|refused|tested|[a-z]{3,}ed)$/i;
  const clinicalStatusRe =
    /^(?:positive|negative|hiv|hbv|hcv|ptsd|adhd|ocd|bpd|mdd|gad|covid|tb|sti|overdose|overdosed|suicide|suicidal|self[\s-]?harm|depression|psychosis|mania|delirium|dementia|autism|schizophrenia|epilepsy|diabetes|pregnant|pregnancy)$/i;
  const interveningAdverbRe =
    /^(?:now|also|just|still|already|recently|currently|previously|newly|reportedly|allegedly|apparently|likely|probably|possibly|definitely|today|tonight|yesterday|here|[a-z]{3,}ly)$/i;
  const pluralPopulationRe =
    /^(?:patients?|people|persons?|adults?|children|adolescents?|women|men|teens?|teenagers?|users?|drinkers?|offenders?|groups?|populations?|individuals?|cases?|clients?)$/i;
  const clinicalPrepAfterNameRe = /^(?:with|on|for|taking|after|from|diagnosed)$/i;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const first = tokens[i]!;
    const second = tokens[i + 1]!;
    if (!/^\s+$/.test(value.slice(first.end, second.end - second.word.length))) continue;
    if (!isAmbiguousTitleGivenName(first.word) || !isAmbiguousSurnameToken(second.word, true)) continue;
    const after = value.slice(second.end);
    if (/^\s*[,;]\s+\p{L}{2,}/u.test(after)) return true;
    const restTokens = after.trimStart().match(/^\p{L}+(?:[\s-]\p{L}+)*(?:\s+\p{L}+(?:[\s-]\p{L}+)*){0,3}/u)?.[0];
    if (!restTokens) continue;
    const words = restTokens.split(/\s+/);
    // Do not flag prose phrases where the second word modifies a plural population group
    // (e.g. "Will young depressed patients benefit from CBT?").
    if (words.some((w, idx) => idx > 0 && idx <= 2 && pluralPopulationRe.test(w))) continue;
    if (
      words[0] &&
      clinicalPrepAfterNameRe.test(words[0]) &&
      words[1] &&
      (clinicalStatusRe.test(words[1]) || isKnownTelemetryClinicalToken(words[1]))
    ) {
      return true;
    }
    let idx = 0;
    while (idx < Math.min(2, words.length) && interveningAdverbRe.test(words[idx]!)) {
      idx += 1;
    }
    const candidate = words[idx];
    if (candidate && (personalVerbRe.test(candidate) || clinicalStatusRe.test(candidate))) return true;
  }
  return false;
}

function hasUnrecognizedTelemetryProperNamePair(value: string): boolean {
  const withoutPlacePrefixes = stripKnownPublicGeoAndPopulationPhrases(value).replace(
    /(?<![\p{L}\p{N}'’-])(?:St|Saint|Sir|Dame|Lady|King|Queen|Prince|Princess|Royal|Mount|Mt|Port|Lake|Cape|Fort)\.?\s+\p{L}+/giu,
    " ",
  );
  const telemetryAmbiguousProseFollowerRe =
    /^(?:patients?|people|persons?|adults?|children|adolescents?|women|men|teens?|teenagers?|users?|drinkers?|offenders?|groups?|populations?|individuals?|cases?|clients?|term|acting|standing|lasting|stay|qt|duration|range|time)$/i;
  for (const match of withoutPlacePrefixes.matchAll(telemetryTitlePairPattern)) {
    const first = match[1]!;
    const second = match[2]!;
    const trailingMatch = withoutPlacePrefixes
      .slice((match.index ?? 0) + match[0].length)
      .match(/^\s+([A-Za-z][A-Za-z'’-]*)(?:\s+([A-Za-z][A-Za-z'’-]*))?/);
    const trailingWord = trailingMatch?.[1];
    if (shouldAllowEponymPairBeforeObjectWord(first, second, trailingWord, trailingMatch?.[2])) continue;
    if (isAmbiguousTitleSurname(second) && trailingWord && telemetryAmbiguousProseFollowerRe.test(trailingWord)) {
      continue;
    }
    if (telemetryPlacePrefixPattern.test(first)) continue;
    if (isKnownPublicEponymPair(first, second)) continue;
    const firstKnown = isKnownTelemetryClinicalToken(first) && !isAmbiguousTitleGivenName(first);
    const secondKnown =
      !isKnownShortSurnameToken(second) &&
      isKnownTelemetryClinicalToken(second) &&
      !(!firstKnown && isAmbiguousTitleSurname(second));
    if (!firstKnown && !secondKnown) {
      return true;
    }
  }
  return false;
}

export function isSafeTelemetryFilterValue(value: string | undefined): boolean {
  const cleaned = safeTelemetryText(value);
  if (!cleaned) return false;
  if (telemetryDisallowedUnicodePattern.test(cleaned)) return false;
  if (telemetryEmailPattern.test(cleaned)) return false;
  if (telemetryQueryOrPersonalClausePattern.test(cleaned)) return false;
  if (hasTelemetryStreetAddress(cleaned)) return false;
  if (hasUnrecognizedTelemetryProperNamePair(cleaned)) return false;
  if (hasUnrecognizedPrepositionPair(cleaned)) return false;
  if (hasConcatenatedPersonNameToken(cleaned)) return false;
  const cleanedForDetail = cleaned.replace(/\b([A-Z]{2,})\.(?=[A-Z0-9])/g, "$1 ");
  const withoutExt = cleaned.replace(/\.(?:pdf|docx?|txt|html?)$/i, "");
  if (hasTelemetryPatientDetail(withoutExt) || hasTelemetryPatientDetail(cleanedForDetail)) return false;
  const spaceNormalized = spaceNormalizePreservingDoseRanges(withoutExt, /[^A-Za-z0-9\u0001\s]+/g);
  if (!spaceNormalized) return false;
  if (telemetryQueryOrPersonalClausePattern.test(spaceNormalized)) return false;
  if (hasTelemetryStreetAddress(spaceNormalized)) return false;
  const titleCaseNormalized = spaceNormalized.replace(
    /\b([A-Za-z])([A-Za-z]{2,})\b/g,
    (_m, first: string, rest: string) => `${first.toUpperCase()}${rest.toLowerCase()}`,
  );
  if (
    hasUnrecognizedTelemetryProperNamePair(titleCaseNormalized) ||
    hasTelemetryPatientDetail(spaceNormalized) ||
    clinicalQuestionPatientDetail(cleanedForDetail) !== null ||
    clinicalQuestionPatientDetail(spaceNormalized) !== null ||
    clinicalQuestionPatientDetail(titleCaseNormalized) !== null ||
    scrubPotentialPhi(cleaned) !== cleaned ||
    scrubPotentialPhi(spaceNormalized) !== spaceNormalized
  ) {
    return false;
  }
  return true;
}

export function isSafeTelemetryLabel(value: string | undefined): boolean {
  const cleaned = safeTelemetryText(value);
  if (!cleaned) return false;
  if (telemetryDisallowedUnicodePattern.test(cleaned)) return false;
  if (telemetryEmailPattern.test(cleaned)) return false;
  if (telemetryQueryOrPersonalClausePattern.test(cleaned)) return false;
  if (hasTelemetryStreetAddress(cleaned)) return false;
  // Preserve multi-letter ALL-CAPS clinical document codes (e.g. "CG.MHSP.Clozapine...") from being misread as "C.G." initials.
  const cleanedForDetail = cleaned.replace(/\b([A-Z]{2,})\.(?=[A-Z0-9])/g, "$1 ");
  const withoutExt = cleaned.replace(/\.(?:pdf|docx?|txt|html?)$/i, "");
  if (hasTelemetryPatientDetail(withoutExt) || hasTelemetryPatientDetail(cleanedForDetail)) return false;
  const spaceNormalized = spaceNormalizePreservingDoseRanges(withoutExt, /[^A-Za-z0-9\u0001\s]+/g);
  if (telemetryQueryOrPersonalClausePattern.test(spaceNormalized)) return false;
  if (hasTelemetryStreetAddress(spaceNormalized)) return false;
  const titleCaseNormalized = spaceNormalized.replace(
    /\b([A-Za-z])([A-Za-z]{2,})\b/g,
    (_m, first: string, rest: string) => `${first.toUpperCase()}${rest.toLowerCase()}`,
  );
  if (
    clinicalQuestionPatientDetail(cleanedForDetail) !== null ||
    clinicalQuestionPatientDetail(spaceNormalized) !== null ||
    clinicalQuestionPatientDetail(titleCaseNormalized) !== null ||
    scrubPotentialPhi(cleaned) !== cleaned ||
    scrubPotentialPhi(spaceNormalized) !== spaceNormalized
  ) {
    return false;
  }
  const camelSplit = spaceNormalized
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/(\d)([A-Za-z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, (full, letter: string, digit: string, offset: number, src: string) =>
      (letter === "v" || letter === "V") && (offset === 0 || src[offset - 1] === " ") ? full : `${letter} ${digit}`,
    )
    .replace(/\s+/g, " ")
    .trim();
  const camelTitleCase = camelSplit.replace(
    /\b([A-Za-z])([A-Za-z]{2,})\b/g,
    (_m, first: string, rest: string) => `${first.toUpperCase()}${rest.toLowerCase()}`,
  );
  const dateNormalized = camelSplit
    .replace(/\b(\d{4})[\s._\-\/]+(\d{1,2})[\s._\-\/]+(\d{1,2})\b/g, "$3/$2/$1")
    .replace(/\b(\d{1,2})[\s._\-\/]+(\d{1,2})[\s._\-\/]+(\d{2,4})\b/g, "$1/$2/$3");
  const dateTitleNormalized = dateNormalized.replace(
    /\b([A-Za-z])([A-Za-z]{2,})\b/g,
    (_m, first: string, rest: string) => `${first.toUpperCase()}${rest.toLowerCase()}`,
  );
  if (
    clinicalQuestionPatientDetail(camelSplit) !== null ||
    clinicalQuestionPatientDetail(camelTitleCase) !== null ||
    clinicalQuestionPatientDetail(dateNormalized) !== null ||
    clinicalQuestionPatientDetail(dateTitleNormalized) !== null ||
    scrubPotentialPhi(dateNormalized) !== dateNormalized
  ) {
    return false;
  }
  const isDocCode = telemetryDocumentCodePattern.test(cleaned);
  const hasClinicalOrCorpusMatch =
    isDocCode || clinicalVocabularyMatches(camelSplit, 1).length > 0 || telemetryCorpusTermPattern.test(camelSplit);
  if (!hasClinicalOrCorpusMatch) return false;
  if (hasUnrecognizedTelemetryProperNamePair(camelSplit) || hasUnrecognizedTelemetryProperNamePair(cleaned)) {
    return false;
  }
  const connectorWords = new Set(["of", "in", "and", "or", "for", "with", "on", "to", "the", "a", "an", "by"]);
  const vocabTokens = new Set(
    clinicalVocabularyMatches(camelSplit, 10)
      .flatMap((entry) => [entry.canonical, ...(entry.aliases ?? [])])
      .flatMap((term) => term.toLowerCase().split(/\s+/))
      .filter(Boolean),
  );
  const unknownWords = camelSplit
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9]/g, ""))
    .filter((word) => {
      if (!word || /^\d+$/.test(word)) return false;
      const lower = word.toLowerCase();
      return (
        !connectorWords.has(lower) &&
        !/^v\d+(?:\.\d+)*$/i.test(word) &&
        !telemetryCorpusTermPattern.test(word) &&
        !telemetryClinicalContextWordPattern.test(word) &&
        !vocabTokens.has(lower)
      );
    });
  if (unknownWords.length > 0) return false;
  return true;
}
