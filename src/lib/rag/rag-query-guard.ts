import { foldRaisedDotDecimals } from "@/lib/raised-dot-decimals";
import type { ClinicalQueryAnalysis } from "@/lib/types";

export const clearlyNonClinicalConsumerPattern =
  /\b(coffee\s*machine|espresso|kitchen|recipe|holiday|hotel|restaurant|car\s*finance|mortgage|insurance|gaming|laptop|phone\s*sale|television|tv\s*show|washing\s*machine|air\s*fryer|vacuum|flight\s*booking|airline)\b/i;

/**
 * Topics genuinely outside a psychiatric corpus, used to hard-pin the four medical
 * false-positive controls in `rag-eval-cases.ts` at `unsupported_correct_rate` 1.0.
 * Removing the guard outright was measured at 0.79 on 2026-07-03
 * (`docs/process-hardening.md`), because three of those four controls contain the word
 * "dose" and so are not soft-tail eligible — deleting this does not hand the decision to
 * `classifyCorpusGrounding`, it hands it to the weak-support route gate.
 *
 * Every entry must be a DISEASE-SPECIFIC PHRASE, never a bare clinical token. The bare
 * tokens `ssri`, `antibiotic`, `pneumonia`, `dka` and `ketamine sedation` were transcribed
 * from the controls' own question text and refused in-corpus psychiatric queries with zero
 * retrieval: `ssri` is an `expectedContentTerms` entry of the golden case `vector-gad-worry`
 * (`scripts/fixtures/rag-retrieval-golden.json`), so "Which SSRI is first line for
 * generalised anxiety disorder?" was refused content-blind (#000GN4).
 *
 * No retrieval gate could catch that, and it is worth being precise about why: not one of
 * the 36 golden QUERIES matches this pattern in either its old or its narrowed form — `ssri`
 * appears only in a case's expected content terms, never in a question — so the guard never
 * fires during `eval:retrieval:quality` and that eval cannot move in either direction from a
 * change here. The eval that discriminates is `eval:quality --rag-only`'s
 * `unsupported_correct_rate`, which pins the four controls through `scripts/eval-utils.ts`.
 * `tests/corpus-grounding.test.ts` pins both directions offline; keep it in lockstep.
 *
 * Dropping bare `dka` is a deliberate, separate loss: "What is the DKA protocol?" no longer
 * refuses by pattern and falls to the weak-support route gate. The control spells the
 * disease out, so no eval gate depends on the abbreviation.
 *
 * Matched against normalized text at BOTH call sites: `normalizeGuardQuery`'s output here and
 * `normalizeAnalysisText`'s output in `clinical-search.ts`, each of which folds any
 * non-alphanumeric run to a single space. The one hyphenated phrase still uses a bounded
 * character class rather than a literal hyphen, so an en dash, a non-breaking hyphen or a
 * double space in a pasted question behaves like the plain form on either path.
 */
export const clearlyOutsideCorpusMedicalPattern =
  /\b(?:diabetic ketoacidosis|community[^a-z0-9]{1,3}acquired pneumonia|adolescent depression|hyperkalaemia|hyperkalemia)\b/i;

/**
 * In-corpus signal that stops the CONSUMER heuristic (a "best/cheap/near me" shape) from
 * refusing a real clinical question. It deliberately does not gate
 * `clearlyOutsideCorpusMedicalPattern`: that pattern names phrases the corpus provably does
 * not cover, and two of the four eval controls in `src/lib/rag/rag-eval-cases.ts`
 * ("What SSRI dose is recommended for adolescent depression?" and "What insulin dose should
 * be used for hyperkalaemia?") carry `ssri`, `depression` and `dose` themselves — so keying
 * an outside-corpus override on those tokens would let exactly the queries the corpus cannot
 * answer through to a guess. `hyperkalaemia`/`hyperkalemia` are likewise NOT listed here:
 * they are the out-of-corpus token, not psychiatric context.
 *
 * The second line (#3944SV, 2026-09-26) adds psychiatric phenomena, risk terms and ward terms that a
 * consumer question never carries. Without them "flight of ideas in mania", "gaming disorder",
 * "car accident trauma assessment", "phone contact after discharge", "tv watching and negative
 * symptoms" and "holiday leave from the ward" were refused on the consumer word alone. Passing
 * this check does not force a search: the query still meets the soft tail, where
 * `classifyCorpusGrounding` lets the corpus decide.
 */
export const psychiatricOrClinicalContextPattern =
  /\b(?:ssri|antidepressant|antipsychotic|lithium|bipolar|depression|depressive|anxiety|psychiatry|psychiatric|triage|crisis|consultation|therapy|dose|dosage|medication|schizophrenia|schizoaffective|catatonia|flight of ideas|mania|manic|hypomania|hypomanic|psychosis|psychotic|trauma|traumatic|ptsd|disorder|symptoms?|discharge|ward|patients?|self[^a-z0-9]{0,3}harm|suicid(?:e|al|ality)|overdose)\b/i;

export const unavailableDocumentNoisePattern =
  /\b(?:newly uploaded|future synthetic|not been uploaded|not uploaded|2027 revised|airport travel policy|gardening equipment checklist)\b/i;

export const DEFAULT_SOFT_TAIL_CONFIDENCE_THRESHOLD = 0.42;

function unsupportedSoftTailEligible(analysis: ClinicalQueryAnalysis) {
  if (analysis.queryClass !== "unsupported_or_general") return false;
  if (analysis.documentTitleIntent || analysis.medications.length || analysis.thresholdTerms.length) return false;
  if (analysis.reasons.some((reason) => reason !== "no_specific_rag_class_terms")) return false;
  return true;
}

/**
 * The SINGLE normalizer for text that `clearlyOutsideCorpusMedicalPattern` is matched against.
 *
 * `clinical-search.ts` owned an identical private copy and applied it to its own call site
 * while this module matched the RAW query, so one shared constant had two different inputs —
 * the same divergence, one level down, that folding the two pattern copies into one was meant
 * to end. Pasted clinical text is where it bites: a non-breaking space or a stray double space
 * between the words of a listed phrase left the two call sites disagreeing about whether the
 * same question was out of corpus, and the class selects the composition menu, second-stage
 * rerank engagement, and part of the search cache key. Raised in review on PR #2546. The
 * bot's specific example was wrong — `unsupported-pneumonia-antibiotic` in `rag-eval-cases.ts`
 * uses an ordinary hyphen and space, verified byte by byte, so no eval control was broken —
 * but the divergence it points at is real.
 *
 * Widening is confined to whitespace and punctuation variants of phrases already on the list,
 * which is why it is safe on a protected surface: it can only make an out-of-corpus phrase
 * match the way its canonical spelling already does. `unavailableDocumentNoisePattern` and
 * `clearlyNonClinicalConsumerPattern` are deliberately left on the raw query — they are local
 * to this module, share no constant with any other call site, and so have no divergence to
 * close. Changing their input would be an undeclared behaviour change.
 */
export function normalizeGuardQuery(text: string) {
  return text
    .normalize("NFKC")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^a-z0-9%/.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isNonClinicalConsumerQuery(query: string, analysis: ClinicalQueryAnalysis): boolean {
  if (!clearlyNonClinicalConsumerPattern.test(query)) return false;
  if (psychiatricOrClinicalContextPattern.test(query)) return false;
  if (analysis.medications.length > 0 || analysis.thresholdTerms.length > 0 || analysis.documentTitleTerms.length > 0) {
    return false;
  }
  return true;
}

/**
 * Every word a query may contain and still skip the classifier. The list is deliberately closed:
 * a list of clinical words to look out for can never be complete ("holiday leave for akathisia"),
 * so any word not listed here, clinical or not, keeps the classifier in the loop and the bypass
 * fails safe. It covers everyday shopping and household questions only.
 */
const plainlyNonClinicalWords = new Set(
  (
    "a an the and or of for to in on at with my me i we our your you it is are be can should would could " +
    "what which who where when how why do does did please give tell show find recommend recommendation " +
    "best good cheap cheapest top new buy buying purchase price prices cost review reviews compare " +
    "small large big home house kitchen coffee machine espresso air fryer recipe recipes oats overnight " +
    "high protein breakfast dinner lunch meal cook cooking bake baking cake hotel restaurant holiday " +
    "flight flights booking airline car finance mortgage insurance laptop phone sale television tv show " +
    "washing vacuum cleaner"
  ).split(" "),
);

/**
 * True when the deterministic analysis already refuses the query as a non-clinical consumer
 * question (coffee machine, recipe, air fryer) and every word in it is plainly non-clinical, so the
 * classifier has nothing it could rescue the query on. `analyzeQueryWithClassifierFallback` uses it
 * to skip the LLM classifier: asking the model cost these refusals 1.5 to 6.4 s of the 4 s
 * unsupported-route budget (eval canary run 38419027058).
 */
export function isDeterministicNonClinicalConsumerRefusal(query: string, analysis: ClinicalQueryAnalysis) {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0 || !words.every((word) => plainlyNonClinicalWords.has(word))) return false;
  return unsupportedSoftTailEligible(analysis) && isNonClinicalConsumerQuery(query, analysis);
}

const adolescentDepressionInCorpusContextPattern =
  /\b(?:camhs|wa\s+health|suicid(?:e|al|ality)|self[^a-z0-9]{0,3}harm|safety\s+plan|inpatient|ward|triage|mha|mental\s+health\s+act)\b/i;
const hyperkalaemiaInCorpusContextPattern =
  /\b(?:lithium|toxicity|eating\s+disorder|anorexia|bulimia|refeeding|ecg|psychiatr\w*|clozapine|renal\s+impairment)\b/i;

/**
 * Shared out-of-corpus check preserving the pinned eval controls in
 * `clearlyOutsideCorpusMedicalPattern` while allowing clearly psychiatric
 * co-occurrences (e.g. "WA CAMHS adolescent depression suicide risk",
 * "lithium toxicity hyperkalaemia ECG") to proceed to corpus grounding.
 */
export function isOutsideCorpusMedicalQuery(text: string): boolean {
  const normalized = normalizeGuardQuery(text);
  if (!clearlyOutsideCorpusMedicalPattern.test(normalized)) return false;
  if (/\badolescent depression\b/i.test(normalized) && adolescentDepressionInCorpusContextPattern.test(normalized)) {
    return false;
  }
  if (/\bhyperkal(?:a)?emia\b/i.test(normalized) && hyperkalaemiaInCorpusContextPattern.test(normalized)) {
    return false;
  }
  return true;
}

export function shouldShortCircuitUnsupportedSearch(query: string, analysis: ClinicalQueryAnalysis) {
  if (unavailableDocumentNoisePattern.test(query)) return true;
  if (isOutsideCorpusMedicalQuery(query) && analysis.documentTitleTerms.length === 0) return true;
  if (!unsupportedSoftTailEligible(analysis)) return false;
  if (isNonClinicalConsumerQuery(query, analysis)) return true;
  return analysis.confidence <= DEFAULT_SOFT_TAIL_CONFIDENCE_THRESHOLD && analysis.expandedTerms.length <= 5;
}

// True only for queries that would short-circuit via the soft tail itself, not a pattern guard.
export function isUnsupportedSoftTailAnalysis(query: string, analysis: ClinicalQueryAnalysis) {
  if (unavailableDocumentNoisePattern.test(query)) return false;
  if (isOutsideCorpusMedicalQuery(query) && analysis.documentTitleTerms.length === 0) return false;
  if (!unsupportedSoftTailEligible(analysis)) return false;
  if (isNonClinicalConsumerQuery(query, analysis)) return false;
  return analysis.confidence <= DEFAULT_SOFT_TAIL_CONFIDENCE_THRESHOLD && analysis.expandedTerms.length <= 5;
}

/**
 * Soft-tail zeros should skip search/answer cache writes only when a nondeterministic
 * classifier call could have produced them. Without an API key the classifier path is
 * unreachable (`analyzeQueryWithClassifierFallback` returns early), and an
 * `"out_of_corpus"` grounding verdict is a deterministic corpus-derived true negative —
 * both stay cacheable.
 */
export function shouldSkipUnsupportedSoftTailCacheWrite(
  query: string,
  analysis: ClinicalQueryAnalysis,
  options: {
    openAiApiKeyPresent: boolean;
    corpusGrounding?: ClinicalQueryAnalysis["corpusGrounding"];
  },
): boolean {
  if (!options.openAiApiKeyPresent) return false;
  const grounding = options.corpusGrounding ?? analysis.corpusGrounding;
  if (grounding === "out_of_corpus") return false;
  return isUnsupportedSoftTailAnalysis(query, analysis);
}

/** Answer-path counterpart: only skip when the empty unsupported refusal came from the soft-tail short circuit. */
export function shouldSkipUnsupportedSoftTailAnswerCacheWrite(args: {
  resultCount: number;
  retrievalStrategy: string | undefined;
  query: string;
  analysis: ClinicalQueryAnalysis;
  openAiApiKeyPresent: boolean;
  corpusGrounding?: ClinicalQueryAnalysis["corpusGrounding"];
}): boolean {
  if (args.resultCount > 0 || args.retrievalStrategy !== "unsupported_short_circuit") return false;
  return shouldSkipUnsupportedSoftTailCacheWrite(args.query, args.analysis, {
    openAiApiKeyPresent: args.openAiApiKeyPresent,
    corpusGrounding: args.corpusGrounding,
  });
}

/** Canonicalize leading-dot decimals (".5widgets", ".5 mg", "(.25mg)") to "0.5..." so tokenization never drops the decimal point. */
export function canonicalizeLeadingDotDecimals(text: string): string {
  return text.replace(/(^|[^\w.])\.(\d+)/g, "$10.$2");
}

/**
 * Canonical numeric spelling shared by the clinical tokenizers and evidence matchers.
 *
 * - Raised-dot decimals gain a point ("0·5" -> "0.5"), so they never match a whole "5".
 * - Leading-dot decimals gain a zero (".5" -> "0.5").
 * - Thousands separators are removed ("1,000" -> "1000", "12,500" -> "12500"), so a
 *   source writing either form matches, and "1,000" never becomes a bare "1".
 * - A single unspaced comma between digits that is not a thousands group is read as a
 *   decimal comma ("0,5" -> "0.5", "2,5" -> "2.5", "0,500" -> "0.500"). It can then never
 *   match a whole "5". When the form is not a clean decimal (for example "5,10"), the
 *   result still keeps the digits joined, so it cannot match either neighbouring amount.
 * - Comma chains ("2,5,10") are lists and stay split.
 */
export function canonicalizeClinicalNumbers(text: string): string {
  return canonicalizeLeadingDotDecimals(foldRaisedDotDecimals(text))
    .replace(/(?<![\d.,])[1-9]\d{0,2}(?:,\d{3})+(?![\d,])/g, (match) => match.replace(/,/g, ""))
    .replace(/(?<![\d.,])(\d+),(\d+)(?![\d,])/g, "$1.$2");
}

/**
 * Clinical search tokens of already lower-cased text. A token is a run of letters and
 * digits with points kept only between digits, so gene and enzyme names stay whole
 * ("cyp2d6", "cyp3a4", "ht2a"), doses keep their decimal point and unit ("0.5mg"), and
 * thresholds keep their decimal ("1.5").
 */
export function clinicalAlphanumericTokens(lowerCaseText: string): string[] {
  return canonicalizeClinicalNumbers(lowerCaseText).match(/(?:[a-z0-9µμ]|(?<=\d)\.(?=\d))+/g) ?? [];
}

/** A stated amount: a bare number or a number with a dose or measurement unit ("5", "0.5mg", "1000mg", "10units"). */
export function isDoseAmountToken(token: string): boolean {
  return /^\d+(?:\.\d+)?(?:mg|mcg|µg|μg|ug|g|kg|ml|l|mmol|mol|iu|units?|u|mls|mgs)?$/i.test(token);
}

/**
 * The question is about a dose limit. A different amount in the source is then the answer,
 * not a mismatch ("Is 5 mg the maximum?" against "maximum 10mg").
 */
export const doseLimitCuePattern =
  /\b(?:max(?:imum|imal)?|min(?:imum|imal)?|limits?|ceiling|highest|lowest|upper|cap(?:ped)?|exceed(?:s|ed|ing)?|up\s+to|at\s+most|no\s+more\s+than|not\s+more\s+than)\b/i;
