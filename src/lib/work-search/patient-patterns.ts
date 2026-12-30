import { currentWorkYear } from "@/lib/work-time/current-zone";

/**
 * The record-number, bed, date-of-birth, age and name patterns a work search reads as patient
 * details. On their own they are only the raw patterns: the search's gate
 * (`looksLikePatientDetails` in signals.ts) reads them together with the shared
 * patient-detail check in src/lib/work-text/patient-detail-check.ts, which reads them too, so
 * the two can never disagree about what these patterns find. Kept in their own file so the
 * shared check and the search gate can both use them without importing each other.
 */

const CLINICAL_RANGE_UNITS = String.raw`mgs?|mcg|ug|µg|ng|nanograms?|pg|picograms?|milligrams?|micrograms?|g|grams?|kg|ml|mls?|dl|decilit(?:re|er)s?|ul|µl|μl|microlit(?:re|er)s?|fl|femtolit(?:re|er)s?|millilit(?:re|er)s?|litres?|liters?|mmol|umol|µmol|μmol|micromoles?|nmol|nanomoles?|pmol|picomoles?|mol|moles?|meq|iu|mi?u|units?|u|%|ms|msec|bpm|mmhg|kpa|kcal|cal|h|hrs?(?![ \t]*[:=]?[ \t]*\d)|hours?|mins?|minutes?|secs?|seconds?|days?|wks?|weeks?|mos?|months?|yrs?|years?|tabs?|tablets?|caps?|capsules?|puffs?|drops?|gtt`;
const CLINICAL_RANGE_UNIT_TAIL = String.raw`(?:\/(?:day|24[ \t]*h(?:ours?)?|hr|h|kg|l|ml|dl|ul|µl|μl|m2|m²))?\b`;
const DOSE_RANGE_UNIT_GUARD = String.raw`(?![ \t]*(?:${CLINICAL_RANGE_UNITS})${CLINICAL_RANGE_UNIT_TAIL})`;
const CLINICAL_NUMERIC_RANGE_WITH_UNIT = new RegExp(
  String.raw`(?<!(?:\+\d{1,3}|0[2-9]\d{1,2}|\(\d{2,4}\))(?:[ \t().-]+\d{1,4}){0,2}[ \t().-]+)(?<!\b(?:u\.?r\.?n?|u\/r|umrn|mrn|nhi|medicare|patient|pt|hospital|bed|room|dob|record|rec|chart|file|case)(?:[ \t]+(?:record|rec|chart|file|case))?(?:[ \t]+(?:id|no\.?|number))?[:# \t-]{0,3}(?:[a-z]{1,3}[:# \t-]{1,3})?)(?<!(?<!\b(?:vitamin|vit)[ \t]+)\b[b-z][ \t-]+)(?<![A-Za-z\d-])\d{1,4}(?:\.\d+)?[ \t]*[-–][ \t]*\d{1,4}(?:\.\d+)?(?=[ \t]*(?:${CLINICAL_RANGE_UNITS})${CLINICAL_RANGE_UNIT_TAIL})`,
  "gi",
);

const PHONE_CONTINUATION_LEAD_RE =
  /(?:(?:\b(?:phone|tel(?:ephone)?|mob(?:ile)?|fax|ph|call)[:# \t-]{0,3}(?:\+?[ \t]*\d{1,4}[ \t().-]+){0,3})|(?:\+\d{1,3}|\b0[2-9]\d{1,2}|\(\d{2,4}\)|\b61\b)(?:[ \t().-]+\d{1,4}){0,3}|(?:\b\d{2,4}[ \t().-]+\d{2,4}))[ \t().-]*$/i;

const CLINICAL_LAB_RANGE_WITH_PREFIX =
  /\b(?:anc|wcc|wbc|rbc|hb|plt|platelets?|neutrophils?|lymphocytes?|monocytes?|cd4|e?gfr|crcl|qtc?|ck|cpk|ast|alt|alp|ggt|ldh|tsh|psa|crp|esr|inr|aptt|ferritin|prolactin|cortisol|folate|hba1c|dose|dosage|range|target|threshold|levels?|counts?)\b(?:[ \t]*(?:is|are|of|at|from|between|:|=|-))?[ \t]+(\d{1,4}(?:\.\d+)?)[ \t]*[-–][ \t]*(\d{1,4}(?:\.\d+)?)\b/gi;

export function maskClinicalNumericRanges(text: string): string {
  const maskedUnits = text.replace(CLINICAL_NUMERIC_RANGE_WITH_UNIT, (fullMatch, offset: number, source: string) => {
    const lineStart = Math.max(0, source.lastIndexOf("\n", offset - 1) + 1);
    const before = source.slice(Math.max(lineStart, offset - 40), offset);
    const leadMatch = PHONE_CONTINUATION_LEAD_RE.exec(before);
    if (leadMatch) {
      const leadDigits = leadMatch[0].replace(/\D/g, "");
      const rangeDigits = fullMatch.replace(/\D/g, "");
      const hasExplicitPhoneKeyword = /\b(?:phone|tel(?:ephone)?|mob(?:ile)?|fax|ph|call)\b/i.test(leadMatch[0]);
      if ((leadDigits.length > 0 && leadDigits.length + rangeDigits.length >= 8) || hasExplicitPhoneKeyword) {
        return fullMatch;
      }
    }
    return "range";
  });
  return maskedUnits.replace(
    CLINICAL_LAB_RANGE_WITH_PREFIX,
    (fullMatch, left: string, right: string, offset: number, source: string) => {
      if (Number(left) >= Number(right)) return fullMatch;
      const lineStart = Math.max(0, source.lastIndexOf("\n", offset - 1) + 1);
      const before = source.slice(Math.max(lineStart, offset - 40), offset);
      if (/\b(?:mrn|ur|umrn|nhi|phone|tel(?:ephone)?|mob(?:ile)?|fax|ph|call)\b/i.test(before)) {
        return fullMatch;
      }
      return "clinical range";
    },
  );
}

// A WA UMRN: one letter then six to eight digits ("A1234567", "d 4678 677", "d467 8677"), sparing hyphenated dose ranges like "a 500-1000 mg".
const WA_UMRN_PATTERN = new RegExp(
  String.raw`(?:\ba(?!(?:\s+\d{3,4}-\d{3,4}${DOSE_RANGE_UNIT_GUARD.replace("(?!", "(?=")}))|\b(?<=\b(?:vitamin|vit)\s+)[b-z](?!(?:\s+\d{3,4}-\d{3,4}${DOSE_RANGE_UNIT_GUARD.replace("(?!", "(?=")}))|\b(?<!\b(?:vitamin|vit)\s+)[b-z])[\s-]?(?:\d{6,8}|\d{3}[\s-]\d{3,4}|\d{4}[\s-]\d{3,4}|\d{3}[\s-]\d{2}[\s-]\d{2}|\d{2}[\s-]\d{2}[\s-]\d{3})\b`,
  "i",
);

// A bare seven-digit hospital number, contiguous or grouped ("4678677", "4678 677", "467 8677"),
// excluding guideline-code + year pairs like "CG178 2014" and hyphenated clinical dose ranges like "500-1000 mg".
const BARE_SEVEN_DIGIT_PATTERN = new RegExp(
  String.raw`(?:^|[^\d\s-])\s*\b(?<![A-Za-z])(?!0|1[38])(?!\d{3}[\s-](?:19|20)\d{2}\b)(?:\d{7}|\d{3}\s\d{4}|\d{4}\s\d{3}|\d{3}\s\d{2}\s\d{2}|\d{2}\s\d{2}\s\d{3}|(?:\d{3}-\d{4}|\d{4}-\d{3}|\d{3}-\d{2}-\d{2}|\d{2}-\d{2}-\d{3})(?![\d\s-]*\d)${DOSE_RANGE_UNIT_GUARD})\b(?![\d\s-]*\d)`,
  "i",
);

const PATIENT_PATTERNS: readonly RegExp[] = [
  // A labelled hospital or Medicare number, however it is spaced (including 3-letter NHI prefixes).
  /\b(?:u\.?r\.?n?|u\/r|umrn|mrn|nhi|medicare|hospital\s+(?:no|number)|h\/?n)\b\.?\s*(?:no\.?\s*)?[:#-]?\s*(?:[a-z]{1,3}[\s-]?)?\d(?:[\s-]?\d){2,}/i,
  // The same label typed straight onto the number: "UR4471823", "umrn12345".
  /\b(?:ur|urn|umrn|mrn)\d{3,}/i,
  WA_UMRN_PATTERN,
  /\bbed\s*\d{1,3}[a-z]?\b/i,
  /\b(?:dob|d\.o\.b\.?|d\/o\/b|date of birth|born)\b/i,
  // An age, the way notes write one: "45M", "72 F", "80 yo", "aged 64", "3 year old".
  // The letter is a capital: "45m" and "mtg 30m" are minutes.
  /\b(?:1[2-9]|[2-9]\d|1[01]\d)\s?[MF]\b/,
  /\b\d{1,3}\s?(?:yo|y\.o\.?|y\/o|yrs?\s+old|years?[\s-]+old|year-old)(?![a-z])/i,
  /\bage[ds]?\s+\d{1,3}\b/i,
  // A Medicare-shaped number: starts 2 to 6, ten digits, often typed 4-5-1.
  /\b[2-6]\d{3}\s?\d{5}\s?\d(?:\s?[/-]?\s?\d)?\b/,
  // An Individual Healthcare Identifier: sixteen digits starting 800360.
  /\b8003\s?6\d{3}\s?\d{4}\s?\d{4}\b/,
  BARE_SEVEN_DIGIT_PATTERN,
  // "pt", "patient", or "record" / "rec" with a number, and "pt" with a name.
  /\b(?:(?:patient|pt)\.?\s*(?:(?:record|rec|chart|file|case|id)\s+)?(?:no\.?|number|id)?|(?:record|rec)\b\.?\s*(?:(?:no\.?|number|id)\s*[:#-]?\s*|(?=[a-z]{1,3}[:# \t-]+\d{3,}|[:#-])))\s*[:#-]?\s*(?:[a-z]{1,3}[\s-]+)?\d{3,}/i,
  // "PT" in capitals is physiotherapy ("OT and PT workshop"), so only "pt" or "Pt" counts here.
  /\b[Pp]t\.?\s+(?!(?:[Tt]ime|[Hh]ours?|[Rr]oster|[Ss]hifts?|[Ll]eave|[Dd]ays?|FTE|[Ff]te|[Cc]ontract|[Pp]osition|[Rr]ole|[Ww]ork)\b)[A-Za-z][A-Za-z'-]{2,}/,
  // A name written the way a patient list writes it: "Smith, John" or "SMITH, John".
  // Not a greeting or an ask after the comma ("URGENT, Please call"), and not a
  // job title before a place ("Consultant, Royal Perth", "Registrar, Ward 4").
  /\b(?!(?:Consultant|Registrar|Resident|Intern|Fellow|Director|Professor|Lecturer|Head|Lead|Manager|Supervisor|Psychiatrist|Physician|Surgeon|Psychologist|Nurse|Coordinator|Clinician)\b)[A-Z][A-Za-z'-]+,\s*(?!(?:Please|Thanks|Thank|Call|Can|Could|See|Note|Hi|Hello|Dear|Ward|Clinic|Unit|Team|Department|Dept|Hospital|Service|Level|Building|Room|Floor)\b)[A-Z][a-z'-]+\b/,
  // A title and a name. Kept last: "Ms Teams" and the like skip it.
  /\b(?:mr|mrs|miss|ms|mx|master|mstr)\.?\s+[a-z][a-z'-]{1,}/i,
];

/** "Ms Teams", "MS Word": software, not a person, so the title rule stands down for them. */
const MS_SOFTWARE = /\bms\s+(?:teams|word|excel|forms|outlook|office|365|access|powerpoint|onenote|edge)\b/i;

const MONTH_WORDS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";

/** A two-digit year read the way a form would: "81" is 1981, "24" is 2024. */
function fullYear(raw: string, thisYear: number): number {
  const value = Number(raw);
  if (raw.length !== 2) return value;
  return value > thisYear % 100 ? 1900 + value : 2000 + value;
}

/** A date whose year is long enough ago to be a date of birth rather than a roster date. */
function hasBirthDate(text: string, thisYear: number): boolean {
  const years: number[] = [];
  for (const match of text.matchAll(/\b\d{1,2}[/.-]\d{1,2}[/.-](\d{2}|\d{4})\b/g)) {
    years.push(fullYear(match[1]!, thisYear));
  }
  for (const match of text.matchAll(/\b((?:19|20)\d{2})[/.-]\d{1,2}[/.-]\d{1,2}\b/g)) years.push(Number(match[1]));
  // "12 March 1980", "3 Apr 81", "3rd of April, 1981".
  for (const match of text.matchAll(
    new RegExp(
      `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH_WORDS})[a-z]*,?\\s+'?((?:19|20)\\d{2}|\\d{2})\\b(?![:.]\\d)`,
      "gi",
    ),
  )) {
    years.push(fullYear(match[1]!, thisYear));
  }
  // "March 12, 1980", "Apr 3 1981".
  for (const match of text.matchAll(
    new RegExp(`\\b(?:${MONTH_WORDS})[a-z]*\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+((?:19|20)\\d{2})\\b`, "gi"),
  )) {
    years.push(Number(match[1]));
  }
  // Roster, renewal and CPD dates sit within a few years of now; birth dates do not.
  return years.some((year) => year <= thisYear - 5);
}

/**
 * True when one of the raw patterns matches. Not a gate on its own: the shared check
 * (`checkPatientDetail`) reads these after folding look-alike and hidden characters, and the work
 * search's gate (`looksLikePatientDetails` in signals.ts) goes through that shared check.
 */
export function matchesPatientPatterns(query: string, thisYear = currentWorkYear()): boolean {
  const text = query.trim();
  if (text.length < 3) return false;
  const maskedForBareIds = maskClinicalNumericRanges(text);
  const patterns = MS_SOFTWARE.test(text) ? PATIENT_PATTERNS.slice(0, -1) : PATIENT_PATTERNS;
  return (
    patterns.some((pattern) =>
      pattern.test(pattern === WA_UMRN_PATTERN || pattern === BARE_SEVEN_DIGIT_PATTERN ? maskedForBareIds : text),
    ) || hasBirthDate(text, thisYear)
  );
}
