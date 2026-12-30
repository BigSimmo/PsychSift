export const CLINICAL_RANGE_UNITS = String.raw`mgs?|mcg|ug|µg|ng|nanograms?|pg|picograms?|milligrams?|micrograms?|g|grams?|kg|ml|mls?|dl|decilit(?:re|er)s?|ul|µl|μl|microlit(?:re|er)s?|fl|femtolit(?:re|er)s?|millilit(?:re|er)s?|litres?|liters?|mmol|umol|µmol|μmol|micromoles?|nmol|nanomoles?|pmol|picomoles?|mol|moles?|meq|iu|mi?u|units?|u|%|ms|msec|bpm|mmhg|kpa|kcal|cal|h|hrs?(?![ \t]*[:=]?[ \t]*\d)|hours?|mins?|minutes?|secs?|seconds?|days?|wks?|weeks?|mos?|months?|yrs?|years?|tabs?|tablets?|caps?|capsules?|puffs?|drops?|gtt`;
export const CLINICAL_RANGE_UNIT_TAIL = String.raw`(?:\/(?:day|24[ \t]*h(?:ours?)?|hr|h|kg|l|ml|dl|ul|µl|μl|m2|m²))?\b`;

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
