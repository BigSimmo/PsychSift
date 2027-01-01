import type { ExtractedImage, ImageEvidenceCategory } from "@/lib/types";

export const clinicalImagePolicyVersion = "clinical-image-use-v1" as const;

export type ClinicalImageUseClass =
  "clinical_evidence" | "administrative" | "reference" | "decorative_or_empty" | "ambiguous";

export type CheapImageFilterInput = {
  bytesLength: number;
  imageHash: string;
  seenHashes: Set<string>;
  image: Pick<ExtractedImage, "bbox" | "height" | "width" | "sourceKind"> & Partial<Pick<ExtractedImage, "pageNumber">>;
};

export type ClassifiedImage = {
  image_type: ImageEvidenceCategory;
  searchable: boolean;
  clinical_relevance_score: number;
  skip_reason: string | null;
  clinical_use_class?: ClinicalImageUseClass;
  clinical_use_reason?: string | null;
  clinical_signal_score?: number;
  admin_signal_score?: number;
};

export type ImageUseAssessmentInput = {
  imageType?: ImageEvidenceCategory | string | null;
  searchable?: boolean | null;
  clinicalRelevanceScore?: number | null;
  sourceKind?: string | null;
  tableRole?: string | null;
  tableText?: string | null;
  tableTitle?: string | null;
  tableLabel?: string | null;
  caption?: string | null;
  labels?: string[] | null;
  skipReason?: string | null;
  width?: number | null;
  height?: number | null;
};

export type ImageUseAssessment = {
  clinical_use_class: ClinicalImageUseClass;
  clinical_use_reason: string;
  clinical_signal_score: number;
  admin_signal_score: number;
  searchable: boolean;
  clinical_relevance_score: number;
};

const clinicalEvidencePatterns = [
  /\bpatient(?:'s|s)?\b/i,
  /\bconsumer(?:'s|s)?\b/i,
  /\bassessment\b/i,
  /\bmanagement\b/i,
  /\bmonitor(?:ing|ed)?\b/i,
  /\bobservation(?:s)?\b/i,
  /\bmedication(?:s)?\b/i,
  /\bdose\b|\bmg\b|\bmcg\b|\bim\b|\bpo\b/i,
  /\bthreshold\b|\bscore\b|\brating\b|\bscale\b|\brange\b/i,
  /\brisk\b|\bred flag\b|\bescalat\w*\b|\burgent\b|\bemergency\b/i,
  /\btreatment\b|\btherapy\b|\bprocedure\b|\bintervention\b/i,
  /\bcontraindicat\w*\b|\bside effect\b|\badverse\b|\btoxicity\b/i,
  /\bclozapine\b|\blithium\b|\bbenzodiazepine\b|\bantipsychotic\b|\bect\b/i,
  /\bworkflow\b|\bpathway\b|\bstep\s+\d+\b|\brefer(?:ral)?\b/i,
  /\bresponsib\w*\b(?=.*\b(?:patient|consumer|clinical|monitor|medication|dose|risk|escalat|assessment|treatment)\b)/i,
];

const adminPatterns = [
  /\bauthori[sz]ed by\b/i,
  /\bauthori[sz]ation date\b/i,
  /\bpublished date\b/i,
  /\bversion\b/i,
  /\beffective from\b/i,
  /\beffective to\b/i,
  /\bamendment(?:\(s\))?\b/i,
  /\bdocument owner\b/i,
  /\bapproval\b|\bapproved by\b|\bendorsed\b/i,
  /\breview date\b|\bnext review\b|\bsuperseded\b/i,
  /\bsite\b(?=.*\boperational area\b)(?=.*\bapplicable to\b)/i,
  /\boperational area\b/i,
  /\bapplicable to\b/i,
  /\bpolicy sponsor\b|\bcontact person\b/i,
];

const referencePatterns = [
  /\breferences\b/i,
  /\bbibliography\b/i,
  /\blegislation\b/i,
  /\brelevant standards\b/i,
  /\bassociated documents\b/i,
  /\bdocuments support\b/i,
];

const noisyTablePatterns = [
  /\b(?:page|version|review date|document owner|authori[sz]ed by|effective from|amendment|copyright)\b/i,
  /^[\W\d\s|:;.,/-]+$/,
];

function combinedText(input: ImageUseAssessmentInput) {
  return [input.tableRole, input.tableLabel, input.tableTitle, input.tableText, input.caption, ...(input.labels ?? [])]
    .filter(Boolean)
    .join("\n")
    .replace(/\s+/g, " ")
    .trim();
}

function countPatternHits(text: string, patterns: RegExp[]) {
  return patterns.reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0);
}

function clampedScore(value: unknown, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(Math.max(number, 0), 1) : fallback;
}

function normalizedTableTokens(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 2);
}

export function lowSignalImageTextSkipReason(input: {
  sourceKind?: string | null;
  tableText?: string | null;
  tableTitle?: string | null;
  tableLabel?: string | null;
  tableRole?: string | null;
  width?: number | null;
  height?: number | null;
}) {
  const text = [input.tableTitle, input.tableLabel, input.tableText].filter(Boolean).join(" ");
  const tokens = normalizedTableTokens(text);
  const uniqueRatio = tokens.length ? new Set(tokens).size / tokens.length : 0;
  const clinicalHits = countPatternHits(text, clinicalEvidencePatterns);
  const adminHits = countPatternHits(text, adminPatterns) + countPatternHits(text, referencePatterns);
  const shortestSide = input.width && input.height ? Math.min(input.width, input.height) : null;
  const sourceKind = input.sourceKind ?? "";
  const tableRole = String(input.tableRole ?? "").toLowerCase();

  if (sourceKind === "table_crop" && tableRole === "admin" && clinicalHits < 2) {
    return "administrative table without clinical facts";
  }
  if (sourceKind === "table_crop" && tokens.length < 8 && clinicalHits === 0) {
    return "low text table crop";
  }
  if (sourceKind === "table_crop" && tokens.length >= 12 && uniqueRatio < 0.34 && clinicalHits < 2) {
    return "repetitive noisy table OCR";
  }
  if (
    sourceKind === "table_crop" &&
    noisyTablePatterns.some((pattern) => pattern.test(text)) &&
    adminHits > clinicalHits
  ) {
    return "document-control table OCR";
  }
  if (sourceKind !== "table_crop" && shortestSide !== null && shortestSide < 96 && clinicalHits === 0) {
    return "small low-signal visual";
  }
  return null;
}

function reasonForClass(useClass: ClinicalImageUseClass, clinicalScore: number, adminScore: number) {
  if (useClass === "clinical_evidence")
    return `clinical signals=${clinicalScore}; admin/reference signals=${adminScore}`;
  if (useClass === "administrative") return `document-control/admin table signals=${adminScore}`;
  if (useClass === "reference") return "reference or bibliography material";
  if (useClass === "decorative_or_empty") return "decorative, empty, or explicitly non-searchable image";
  return `ambiguous image evidence; clinical signals=${clinicalScore}; admin/reference signals=${adminScore}`;
}

export function assessClinicalImageUse(input: ImageUseAssessmentInput): ImageUseAssessment {
  const text = combinedText(input);
  const tableRole = String(input.tableRole ?? "").toLowerCase();
  const imageType = String(input.imageType ?? "");
  const sourceKind = String(input.sourceKind ?? "");
  const clinicalScore = countPatternHits(text, clinicalEvidencePatterns);
  const adminScore = countPatternHits(text, adminPatterns);
  const referenceScore = countPatternHits(text, referencePatterns);
  const modelScore = clampedScore(input.clinicalRelevanceScore, 0.4);
  const modelSearchable = input.searchable !== false;
  const lowSignalSkip = lowSignalImageTextSkipReason({
    sourceKind,
    tableRole,
    tableText: input.tableText,
    tableTitle: input.tableTitle,
    tableLabel: input.tableLabel,
    width: input.width,
    height: input.height,
  });

  let useClass: ClinicalImageUseClass = "ambiguous";
  const clinicalDominates =
    clinicalScore >= 2 && (clinicalScore >= adminScore + referenceScore || (adminScore < 3 && referenceScore <= 1));
  if (lowSignalSkip && adminScore + referenceScore > clinicalScore) {
    useClass = "administrative";
  } else if (lowSignalSkip && clinicalScore < 2) {
    useClass = "decorative_or_empty";
  } else if (
    imageType === "logo_decorative" ||
    /logo|decorative|duplicate|tiny|header|footer|empty|small/i.test(input.skipReason ?? "")
  ) {
    useClass = "decorative_or_empty";
  } else if (clinicalDominates) {
    useClass = "clinical_evidence";
  } else if (tableRole === "reference" || (referenceScore > 0 && clinicalScore < 2)) {
    useClass = "reference";
  } else if (tableRole === "admin" || (adminScore >= 2 && clinicalScore < 2)) {
    useClass = "administrative";
  } else if (clinicalScore >= 2 && adminScore < 3) {
    useClass = "clinical_evidence";
  } else if (tableRole === "clinical" && clinicalScore >= 1) {
    useClass = "clinical_evidence";
  } else if (modelSearchable && modelScore >= 0.78 && adminScore === 0 && referenceScore === 0) {
    useClass = "clinical_evidence";
  } else if (sourceKind !== "table_crop" && modelSearchable && modelScore >= 0.72 && adminScore === 0) {
    useClass = "clinical_evidence";
  }

  const searchable = useClass === "clinical_evidence";
  return {
    clinical_use_class: useClass,
    clinical_use_reason: lowSignalSkip ?? reasonForClass(useClass, clinicalScore, adminScore + referenceScore),
    clinical_signal_score: clinicalScore,
    admin_signal_score: adminScore + referenceScore,
    searchable,
    clinical_relevance_score: searchable ? Math.max(modelScore, Math.min(0.95, 0.45 + clinicalScore * 0.1)) : 0,
  };
}

function safeMetadata(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function clinicalUseClassFromMetadata(metadata: unknown): ClinicalImageUseClass | null {
  const value = safeMetadata(metadata).clinical_use_class;
  return typeof value === "string" &&
    ["clinical_evidence", "administrative", "reference", "decorative_or_empty", "ambiguous"].includes(value)
    ? (value as ClinicalImageUseClass)
    : null;
}

export function isClinicalImageEvidence(image: {
  searchable?: boolean | null;
  image_type?: string | null;
  clinical_relevance_score?: number | null;
  clinicalRelevanceScore?: number | null;
  clinicalUseClass?: string | null;
  tableRole?: string | null;
  tableTitle?: string | null;
  tableLabel?: string | null;
  tableTextSnippet?: string | null;
  caption?: string | null;
  labels?: string[] | null;
  source_kind?: string | null;
  sourceKind?: string | null;
  width?: number | null;
  height?: number | null;
  metadata?: unknown;
}) {
  // Cover thumbnails are display-only and must never count as clinical evidence.
  if (image.sourceKind === "cover_page" || image.source_kind === "cover_page") return false;
  if (image.searchable === false || image.image_type === "logo_decorative") return false;
  if (image.clinicalUseClass && image.clinicalUseClass !== "ambiguous") {
    return image.clinicalUseClass === "clinical_evidence";
  }
  const metadata = safeMetadata(image.metadata);
  const useClass = clinicalUseClassFromMetadata(metadata);
  if (useClass && useClass !== "ambiguous") return useClass === "clinical_evidence";
  const relevanceScore = image.clinical_relevance_score ?? image.clinicalRelevanceScore;
  const assessment = assessClinicalImageUse({
    imageType: image.image_type,
    searchable: image.searchable,
    clinicalRelevanceScore: relevanceScore,
    sourceKind: image.sourceKind ?? image.source_kind,
    width: image.width,
    height: image.height,
    caption: image.caption ?? (typeof metadata.caption === "string" ? metadata.caption : null),
    labels: image.labels ?? (Array.isArray(metadata.labels) ? (metadata.labels as string[]) : null),
    tableRole: image.tableRole ?? (typeof metadata.table_role === "string" ? metadata.table_role : null),
    tableTitle: image.tableTitle ?? (typeof metadata.table_title === "string" ? metadata.table_title : null),
    tableLabel: image.tableLabel ?? (typeof metadata.table_label === "string" ? metadata.table_label : null),
    // Full table text first: a truncated snippet can hide administrative terms.
    tableText:
      typeof metadata.table_text === "string"
        ? metadata.table_text
        : (image.tableTextSnippet ??
          (typeof metadata.table_text_snippet === "string" ? metadata.table_text_snippet : null)),
  });
  if (assessment.clinical_use_class === "clinical_evidence") return true;
  if (
    assessment.clinical_use_class === "ambiguous" &&
    ["clinical_table", "flowchart_algorithm", "medication_chart", "risk_matrix"].includes(
      String(image.image_type ?? ""),
    ) &&
    assessment.admin_signal_score === 0 &&
    (assessment.clinical_signal_score >= 1 || clampedScore(relevanceScore, 0) >= 0.65)
  ) {
    return true;
  }
  return false;
}

export { isAuditTableImage, partitionViewerImages, type ViewerImagePartitionInput } from "@/lib/viewer-image-partition";

// Accept numbers and numeric strings, but not null/booleans/empty strings — bare
// Number(...) coercion would turn those into a plausible-looking 0 coordinate
// instead of rejecting the malformed row.
function bboxCoordinate(entry: unknown): number | null {
  if (typeof entry === "number") return Number.isFinite(entry) ? entry : null;
  if (typeof entry === "string" && entry.trim()) {
    const numeric = Number(entry);
    return Number.isFinite(numeric) ? numeric : null;
  }
  return null;
}

export function normalizeImageBbox(value: unknown): [number, number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const coords = value.map(bboxCoordinate);
  return coords.every((coord): coord is number => coord !== null) ? (coords as [number, number, number, number]) : null;
}

function stableBboxKey(bbox: unknown): string | null {
  const coords = normalizeImageBbox(bbox);
  // Missing/malformed bboxes must not share one sentinel (e.g. "bbox:null"): that would
  // falsely collapse distinct unknown placements on the same page into a single de-dupe key.
  // Only comparable coordinates participate in cheap placement de-dupe.
  return coords ? coords.map((coord) => Number(coord.toFixed(2))).join(",") : null;
}

// Exact byte hash alone is too broad for ingestion de-dupe: some PDF extractors can emit
// visually identical table/diagram crops from different page contexts, and dropping every
// later occurrence loses operator-visible clinical evidence. Limit cheap de-dupe to the
// same extracted placement; header/footer/logo filters still remove repeated decorative
// assets across pages. Returns null when bbox placement is not comparable so callers can
// skip de-dupe rather than collide unknown placements.
export function imagePlacementDedupeKey(input: {
  imageHash: string;
  image: Pick<ExtractedImage, "bbox" | "sourceKind"> & Partial<Pick<ExtractedImage, "pageNumber">>;
}): string | null {
  const bboxKey = stableBboxKey(input.image.bbox);
  if (bboxKey === null) return null;
  return [input.imageHash, input.image.sourceKind ?? "embedded", input.image.pageNumber ?? "page:null", bboxKey].join(
    "|",
  );
}

function bboxLooksLikeHeaderOrFooter(bbox: unknown) {
  const coords = normalizeImageBbox(bbox);
  if (!coords) return false;
  const [, y0, , y1] = coords;
  const height = Math.abs(y1 - y0);
  if (height > 110) return false;
  return y1 < 105 || y0 > 705;
}

export function cheapImageSkipReason(input: CheapImageFilterInput) {
  const { bytesLength, imageHash, image, seenHashes } = input;
  const sourceKind = image.sourceKind ?? "embedded";
  const width = image.width ?? null;
  const height = image.height ?? null;

  const placementKey = imagePlacementDedupeKey({ imageHash, image });
  // Only de-dupe when placement is comparable; unknown/malformed bboxes stay unique.
  if (placementKey !== null && seenHashes.has(placementKey)) return "duplicate image";
  if (sourceKind === "embedded" && bytesLength < 4096) return "small decorative image";
  if (width && height) {
    const shortestSide = Math.min(width, height);
    const longestSide = Math.max(width, height);
    const aspectRatio = longestSide / Math.max(shortestSide, 1);

    if (sourceKind === "embedded" && bboxLooksLikeHeaderOrFooter(image.bbox)) {
      return "logo/header/footer placement";
    }
    if (sourceKind === "embedded" && shortestSide < 72) return "tiny icon or marker";
    if (sourceKind === "embedded" && aspectRatio > 12) return "extreme aspect ratio decorative image";
  }

  return null;
}

export function classifiedImageSkipReason(classification: ClassifiedImage) {
  if (classification.clinical_use_class && classification.clinical_use_class !== "clinical_evidence") {
    return classification.skip_reason ?? classification.clinical_use_reason ?? "not clinically useful evidence";
  }
  if (classification.image_type === "logo_decorative") return classification.skip_reason ?? "logo or decorative mark";
  if (!classification.searchable) return classification.skip_reason ?? "not clinically searchable";
  if (classification.clinical_relevance_score < 0.18) return classification.skip_reason ?? "low clinical relevance";
  return null;
}

function bytesFromHashInput(input: string | Uint8Array | ArrayBuffer) {
  if (typeof input === "string") return new TextEncoder().encode(input);
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return input;
}

// Audit M12: the previous 16-bucket / 16-bit digest (65,536 possible values)
// realistically collided across distinct same-dimension clinical table crops,
// silently collapsing two DIFFERENT threshold tables into one searchable
// "visual family" (one of them was dropped from the index). The v2 digest
// uses 64 buckets with both a mean-threshold bit pattern (64 bits) and a
// 2-bit quantized level per bucket (128 bits), making accidental collisions
// across a document corpus negligible. The version prefix is bumped
// (ph1 -> ph2) so legacy stored hashes can never alias newly computed ones.
export function lightweightPerceptualHash(
  imageContent: string | Uint8Array | ArrayBuffer,
  width?: number | null,
  height?: number | null,
) {
  const bytes = bytesFromHashInput(imageContent);
  const sizeKey = `${width ?? "w"}x${height ?? "h"}`;
  if (bytes.length === 0) return `ph2:${sizeKey}:empty`;

  const bucketCount = 64;
  const buckets = new Array<number>(bucketCount).fill(0);
  const counts = new Array<number>(bucketCount).fill(0);
  const step = Math.max(1, Math.floor(bytes.length / 4096));
  let sampleIndex = 0;

  for (let index = 0; index < bytes.length; index += step) {
    const bucket = sampleIndex % bucketCount;
    buckets[bucket] += bytes[index];
    counts[bucket] += 1;
    sampleIndex += 1;
  }

  const averages = buckets.map((sum, index) => sum / Math.max(counts[index], 1));
  const mean = averages.reduce((sum, value) => sum + value, 0) / bucketCount;
  const maxAverage = Math.max(...averages, 1);
  const thresholdBits = averages.map((value) => (value >= mean ? "1" : "0")).join("");
  const levelBits = averages
    .map((value) => {
      const level = Math.min(3, Math.floor((value / maxAverage) * 4));
      return level.toString(2).padStart(2, "0");
    })
    .join("");
  const thresholdHex = BigInt(`0b${thresholdBits}`).toString(16).padStart(16, "0");
  const levelHex = BigInt(`0b${levelBits}`).toString(16).padStart(32, "0");
  return `ph2:${sizeKey}:${thresholdHex}${levelHex}`;
}

export function isPositiveDescriptiveTableCaption(descRaw: string, rawTableText = ""): boolean {
  const desc = descRaw.trim();
  if (!desc) return false;
  const hasStructuredCellsOrDose =
    /[|\t;]|\b(?:table text|visible table text):/i.test(desc) ||
    /(?:^|[\s(])[<>=≤≥]\s*\d|\b(?:below|above|under|over|less\s+than|greater\s+than|at\s+least|fewer\s+than|more\s+than)\s+\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:mg|mcg|ug|µg|g|ml|l|mmol|iu|units?|%)(?:\b|\/)/i.test(
      desc,
    ) ||
    desc.split(/\s+/).filter(Boolean).length > 14;
  if (hasStructuredCellsOrDose) return false;
  const tableNumbers = new Set((rawTableText.match(/\d+\.\d+|\d{2,}/g) ?? []).map((num) => num.toLowerCase()));
  const descNumbers = desc.match(/\d+\.\d+|\d{2,}/g) ?? [];
  if (descNumbers.some((num) => tableNumbers.has(num.toLowerCase()))) return false;
  const tableCells = rawTableText
    .split(/[|\r\n]+/)
    .map((cell) => cell.trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(
      (cell) => cell.length >= 3 && !/^(?:table|figure|chart|notes?|monitoring|clinical|summary|overview)$/i.test(cell),
    );
  const descLower = desc.toLowerCase();
  if (tableCells.some((cell) => cell.toLowerCase() === descLower)) return false;
  const matchedCells = tableCells.filter((cell) => descLower.includes(cell.toLowerCase()));
  if (matchedCells.some((cell) => /\s/.test(cell) && cell.length >= 6) || matchedCells.length >= 2) {
    return false;
  }
  const hasInstructionCue =
    /\b(?:do\s+not|don['’]t|never|must|should|always|immediately|urgently|if|when|unless|until|after|before|while|during|below|above|under|over|within|every|once|twice|daily|weekly|monthly)\b/i.test(
      desc,
    ) ||
    /\b(?:withhold|stop|cease|hold|discontinue|restart|recommence|rechallenge|re-?introduce|resume|continue|pause|delay|avoid|titrate|adjust|reduce|increase|escalate|repeat|recheck|check|refer|consult|contact|switch|taper|omit|skip|give|administer|take|start|begin|commence|initiate|seek|call)\b/i.test(
      desc,
    );
  if (hasInstructionCue) return false;
  const captionTopicWord = String.raw`(?:serum|plasma|blood|clinical|laboratory|lab|haematology|hematology|cardiac|renal|hepatic|metabolic|baseline|routine|initial|maintenance|dose|dosing|dosage|monitoring|safety|adverse|side|effect|effects|interaction|interactions|contraindication|contraindications|precaution|precautions|warning|warnings|parameter|parameters|threshold|thresholds|indication|indications|pharmacokinetic|pharmacokinetics|feature|features|therapeutic|drug|medication|medications|lithium|clozapine|valproate|quetiapine|olanzapine|risperidone|lamotrigine|antipsychotic|antipsychotics|antidepressant|antidepressants|mood|stabiliser|stabilizer|benzodiazepine|benzodiazepines|anc|fbc|ecg|qtc|egfr|lft|tft|visual|evidence|adult|paediatric|pediatric)`;
  const captionHeadNoun = String.raw`(?:table|figure|chart|diagram|overview|summary|thresholds|guide|matrix)`;
  const isShortTopicHeading = new RegExp(`^${captionTopicWord}(?:\\s+${captionTopicWord}){0,2}$`, "i").test(desc);
  const isDescriptiveTitle = new RegExp(
    `^(?:(?:figure|fig\\.?|table|chart)\\s+\\d*[:.\\-]?\\s*)?(?:${captionTopicWord}\\s+){0,5}${captionHeadNoun}(?:\\s+(?:for|of)\\s+${captionTopicWord}(?:\\s+${captionTopicWord}){0,2})?$`,
    "i",
  ).test(desc);
  return isShortTopicHeading || isDescriptiveTitle;
}

export function isTableDerivedImageRecord(image: Record<string, unknown>): boolean {
  const rawMeta =
    image.metadata && typeof image.metadata === "object" && !Array.isArray(image.metadata)
      ? (image.metadata as Record<string, unknown>)
      : undefined;
  return Boolean(
    image.source_kind === "table_crop" ||
    image.sourceKind === "table_crop" ||
    image.image_type === "table_crop" ||
    image.image_type === "clinical_table" ||
    image.imageType === "table_crop" ||
    image.imageType === "clinical_table" ||
    (Array.isArray(image.tableRows) && image.tableRows.length) ||
    image.accessibleTableMarkdown ||
    image.tableTextSnippet ||
    image.tableTitle ||
    image.tableLabel ||
    (rawMeta &&
      (rawMeta.source_kind === "table_crop" ||
        rawMeta.image_type === "table_crop" ||
        rawMeta.image_type === "clinical_table" ||
        rawMeta.table_title ||
        rawMeta.table_label ||
        rawMeta.table_rows ||
        rawMeta.accessible_table_markdown ||
        rawMeta.table_text ||
        rawMeta.table_text_snippet)),
  );
}

export function sanitizeTableLabelOrTitle(value: string | null | undefined, rawTableText = ""): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^(?:table|fig\.?|figure)\s+\d+(?:\.\d+)?$/i.test(trimmed)) return trimmed;
  return isPositiveDescriptiveTableCaption(trimmed, rawTableText) ? trimmed : null;
}

function isUnsafeTableBlockDescription(descRaw: string, rawTableText: string): boolean {
  return !isPositiveDescriptiveTableCaption(descRaw, rawTableText);
}

const MD_LINE_LEAD = String.raw`[ \t]*(?:>[ \t]*)*`;
const OUTER_PIPE_GRID_TEST_RE = new RegExp(
  String.raw`^${MD_LINE_LEAD}\|[^\r\n]+\|[ \t]*(?:\r?\n${MD_LINE_LEAD}\|[^\r\n]+\|[ \t]*)+`,
  "m",
);
const SEPARATOR_MARKDOWN_GRID_TEST_RE = new RegExp(
  String.raw`^${MD_LINE_LEAD}[^\r\n]*\|[^\r\n]*\r?\n${MD_LINE_LEAD}\|?(?:\s*:?-{1,}:?\s*\|)+\s*(?::?-{1,}:?\s*\|?)?[ \t]*(?:\r?\n|$)`,
  "m",
);
const FLATTENED_PIPE_GRID_RE =
  /(^|\s)(?:\|(?:[ \t]*[^\s|\r\n][^|\r\n]*\|)+|(?:(?<=^)|(?<=\n))\|(?:[^|\r\n]*\|)+)\s*\|(?:(?:\s*:?-{2,}:?\s*\|)+|(?:\s*:?-{1,}:?\s*\|){2,})(?:\s+\|(?:[^|\r\n]*\|){2,})*(?:\s+\|(?:[^|\r\n]*\|)+[ \t]*[^|\r\n.!?\n]+(?=$|\r?\n))?/g;
const FLATTENED_BARE_PIPE_GRID_RE =
  /(^|\r?\n|(?<=[.!?])[ \t]+)(?:(?:[^|\r\n.!?\n]+(?:(?:\.(?=[0-9a-z_]|[ \t]*\|)|(?<=\b(?:[a-zA-Z]\.[a-zA-Z]|approx|etc|vs|min|max|no|vol|dr|mr|mrs|ms|fig|ref|st))\.(?=(?:[ \t]+|[,;:)\]][ \t]*)\S))[^|\r\n.!?\n]*)*)[ \t]*\|[ \t]*)+[^|\r\n]+?[ \t]+:?-{1,}:?(?:[ \t]*\|[ \t]*:?-{1,}:?)+[ \t]+(?:[^|\r\n]+[ \t]*\|[ \t]*)+(?:[^|\r\n.!?]+(?:(?:\.(?=[0-9a-z_])|(?<=\b(?:[a-zA-Z]\.[a-zA-Z]|approx|etc|vs|min|max|no|vol|dr|mr|mrs|ms|fig|ref|st))\.(?=(?:[ \t]+|[,;:)\]][ \t]*)\S)|\.(?=[ \t]+(?:[^A-Z\r\n]|[A-Z]{2,}(?![a-z])|[A-Z]_)|$))[^|\r\n.!?]*)*\.?)/g;
const ORPHAN_OUTER_PIPE_ROW_RE = /(^|\s)\|(?:[^|\r\n]*\|){2,}/g;

export function isSpreadsheetDocumentNameOrType(fileName?: string | null, fileType?: string | null): boolean {
  const name = typeof fileName === "string" ? fileName.trim() : "";
  const type = typeof fileType === "string" ? fileType.trim() : "";
  return (
    /\.(?:xlsx?|ods|csv)$/i.test(name) || /(?:spreadsheetml|ms-excel|opendocument\.spreadsheet|text\/csv)/i.test(type)
  );
}

function stripSpreadsheetCsvBlocks(value: string): string {
  const hasSheet = /(?:^|\r?\n)[ \t]*Sheet:\s*\S/i.test(value);
  const compactCsvLineRe = /^[ \t]*(?!- |[ \t]*\* )[^,\r\n]{1,50},[^,\s\r\n][^\r\n]*(?:\r?$)/;
  const lines = value.split(/\r?\n/);
  const hasCompactCsvBlock = lines.some(
    (line, idx) => idx + 1 < lines.length && compactCsvLineRe.test(line) && compactCsvLineRe.test(lines[idx + 1]!),
  );
  if (!hasSheet && !hasCompactCsvBlock) return value;

  const kept: string[] = [];
  let inSheet = false;
  let sheetSawBody = false;
  let inQuotedCell = false;

  const countQuotes = (line: string) => {
    let count = 0;
    for (let i = 0; i < line.length; i += 1) {
      if (line[i] === '"') count += 1;
    }
    return count;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (!inSheet && /^[ \t]*Sheet:\s*\S/i.test(line)) {
      inSheet = true;
      sheetSawBody = false;
      inQuotedCell = countQuotes(line) % 2 === 1;
      continue;
    }
    if (inSheet) {
      if (inQuotedCell) {
        if (countQuotes(line) % 2 === 1) inQuotedCell = false;
        sheetSawBody = true;
        continue;
      }
      if (line.trim() === "") {
        if (sheetSawBody) {
          inSheet = false;
          kept.push(line);
        }
        continue;
      }
      if (/^[ \t]*(?:\[\[\s*IMAGE_DATA_START\s*\]\]|#|Sheet:\s*\S)/i.test(line)) {
        if (/^[ \t]*Sheet:\s*\S/i.test(line)) {
          sheetSawBody = false;
          inQuotedCell = countQuotes(line) % 2 === 1;
          continue;
        }
        inSheet = false;
        kept.push(line);
        continue;
      }
      sheetSawBody = true;
      if (countQuotes(line) % 2 === 1) inQuotedCell = true;
      continue;
    }
    if (compactCsvLineRe.test(line)) {
      let end = i;
      let quoted = countQuotes(line) % 2 === 1;
      while (end + 1 < lines.length) {
        const nextLine = lines[end + 1]!;
        if (quoted) {
          end += 1;
          if (countQuotes(nextLine) % 2 === 1) quoted = false;
          continue;
        }
        if (compactCsvLineRe.test(nextLine)) {
          end += 1;
          if (countQuotes(nextLine) % 2 === 1) quoted = true;
          continue;
        }
        break;
      }
      if (end > i) {
        i = end;
        continue;
      }
    }
    kept.push(line);
  }
  return kept
    .join("\n")
    .replace(/^(?:\n)+/, "")
    .replace(/(?:\n[ \t]*){3,}/g, "\n\n")
    .trim();
}

export function stripEmbeddedImageTableText(value: string): string {
  const hasOuterPipeGrid = OUTER_PIPE_GRID_TEST_RE.test(value);
  const hasSeparatorMarkdownGrid = SEPARATOR_MARKDOWN_GRID_TEST_RE.test(value);
  const hasFlattenedPipeGrid = FLATTENED_PIPE_GRID_RE.test(value);
  FLATTENED_PIPE_GRID_RE.lastIndex = 0;
  const hasFlattenedBarePipeGrid = FLATTENED_BARE_PIPE_GRID_RE.test(value);
  FLATTENED_BARE_PIPE_GRID_RE.lastIndex = 0;
  const hasOrphanOuterPipeRow = ORPHAN_OUTER_PIPE_ROW_RE.test(value);
  ORPHAN_OUTER_PIPE_ROW_RE.lastIndex = 0;
  const hasMarkdownGrid =
    hasOuterPipeGrid ||
    hasSeparatorMarkdownGrid ||
    hasFlattenedPipeGrid ||
    hasFlattenedBarePipeGrid ||
    hasOrphanOuterPipeRow;
  const afterSpreadsheetStrip = stripSpreadsheetCsvBlocks(value);
  const hasSpreadsheetStripped = afterSpreadsheetStrip !== value;
  if (
    !hasMarkdownGrid &&
    !hasSpreadsheetStripped &&
    !/(?:\[\[\s*IMAGE_DATA_START\s*\]\]|(?:Source kind|Image type):\s*(?:table_crop|clinical_table)\b|(?:Table\s+(?:text|title|label|role)|Visible table text):)/i.test(
      afterSpreadsheetStrip,
    )
  ) {
    return afterSpreadsheetStrip;
  }
  const blockTableTextRe =
    /(\[\[\s*IMAGE_DATA_START\s*\]\]\s*|;\s*|^)Table text:\s*[\s\S]*?(?=(?:;\s*Description:(?![\s\S]*;\s*Description:))|(?:\[\[\s*IMAGE_DATA_END\s*\]\](?![\s\S]*\[\[\s*IMAGE_DATA_END\s*\]\]))|\s*$)/gi;
  let result = afterSpreadsheetStrip;
  if (/\[\[\s*IMAGE_DATA_START\s*\]\]/i.test(result)) {
    result = result.replace(
      /\[\[\s*IMAGE_DATA_START\s*\]\](?:(?!\[\[\s*IMAGE_DATA_START\s*\]\])[\s\S])*/gi,
      (block) => {
        const endSplit = block.match(/^([\s\S]*\[\[\s*IMAGE_DATA_END\s*\]\])([\s\S]*)$/i);
        const headBlock = endSplit ? endSplit[1]! : block;
        const tailAfterEnd = endSplit ? endSplit[2]! : "";
        const tableTextMatch = headBlock.match(
          /(?:\[\[\s*IMAGE_DATA_START\s*\]\]\s*|;\s*|^)Table text:\s*([\s\S]*?)(?=(?:;\s*Description:(?![\s\S]*;\s*Description:))|(?:\[\[\s*IMAGE_DATA_END\s*\]\](?![\s\S]*\[\[\s*IMAGE_DATA_END\s*\]\]))|\s*$)/i,
        );
        const rawTableText = tableTextMatch?.[1]?.trim() ?? "";
        const isTableBlock =
          /(?:Source kind|Image type):\s*(?:table_crop|clinical_table)\b|Table\s+(?:text|title|label|role):/i.test(
            headBlock,
          );
        if (!isTableBlock && !/Table text:/i.test(headBlock)) {
          return block;
        }
        let cleaned = headBlock.replace(blockTableTextRe, (_full, lead: string) => (/^\[\[/.test(lead) ? lead : ""));
        if (isTableBlock) {
          cleaned = cleaned
            .replace(
              /(\[\[\s*IMAGE_DATA_START\s*\]\]\s*|;\s*|^)Table title:\s*([\s\S]*?)(?=(?:;\s*(?:Table role|Table text|Description):)|(?:\[\[\s*IMAGE_DATA_END\s*\]\])|$)/gi,
              (full, lead: string, titleRaw: string) =>
                sanitizeTableLabelOrTitle(titleRaw, rawTableText) ? full : /^\[\[/.test(lead) ? lead : "",
            )
            .replace(
              /(\[\[\s*IMAGE_DATA_START\s*\]\]\s*|;\s*|^)Table label:\s*([\s\S]*?)(?=(?:;\s*(?:Table title|Table role|Table text|Description):)|(?:\[\[\s*IMAGE_DATA_END\s*\]\])|$)/gi,
              (full, lead: string, labelRaw: string) =>
                sanitizeTableLabelOrTitle(labelRaw, rawTableText) ? full : /^\[\[/.test(lead) ? lead : "",
            )
            .replace(
              /(\[\[\s*IMAGE_DATA_START\s*\]\]\s*|;\s*|^)Description:\s*([\s\S]*?)(?=\s*\[\[\s*IMAGE_DATA_END\s*\]\]|$)/i,
              (full, lead: string, descRaw: string) =>
                isUnsafeTableBlockDescription(descRaw, rawTableText) ? (/^\[\[/.test(lead) ? lead : "") : full,
            );
        }
        return (
          cleaned
            .replace(/\[\[\s*IMAGE_DATA_START\s*\]\]\s*;\s*/gi, "[[IMAGE_DATA_START]] ")
            .replace(/;\s*(?=\[\[\s*IMAGE_DATA_END\s*\]\]|$)/g, "")
            .replace(/(\S)\[\[\s*IMAGE_DATA_END\s*\]\]/gi, "$1 [[IMAGE_DATA_END]]")
            .replace(/[ \t]{2,}/g, " ") + tailAfterEnd
        );
      },
    );
  }
  const blankLineTableRowStart = String.raw`(?:[^\r\n]*(?:\||\t|\S(?<![.!?])[ \t]{2,}\S)[^\r\n]*|\s*Key terms:|\s*(?:[<>=≤≥]\s*)?\d+(?:[.,]\d+)?\s*(?:[x×]\s*10(?:\^(?:-?\d+)|[⁰¹²³⁴⁵⁶⁷⁸⁹]+)(?:\s*\/\s*[A-Za-z]+)?|%|\b(?:mg|mcg|ug|µg|mmol|iu|units?|g\/l|u\/l)\b)[^\r\n.!?]*\.?[ \t]*(?=\r?\n|$))`;
  const tableRowContinuation = String.raw`(?:(?!\r?\n\s*\r?\n|\[\[\s*IMAGE_DATA_START\s*\]\])[\s\S])*?(?:\r?\n\s*\r?\n(?=${blankLineTableRowStart})[^\r\n]*(?:\r?\n(?![ \t]*\r?\n)[^\r\n]*)*)*(?=\r?\n\s*\r?\n|\[\[\s*IMAGE_DATA_START\s*\]\]|$(?![\s\S]))`;
  if (/Table text:/i.test(result)) {
    result = result
      .replace(
        new RegExp(
          String.raw`((?:Image ID|Source kind|Image type|Table role|Table title|Table label):[^\r\n]*?);\s*Table text:(${tableRowContinuation})(?:;\s*Description:\s*((?:(?!\r?\n\s*\r?\n|\[\[\s*IMAGE_DATA_START\s*\]\])[\s\S])*?))?(?=\r?\n\s*\r?\n|\[\[\s*IMAGE_DATA_START\s*\]\]|$(?![\s\S]))`,
          "gi",
        ),
        (_full, prefix: string, rawTableText: string, descRaw?: string) => {
          const safePrefix = prefix
            .replace(/(?:^|;\s*)Table title:\s*([^;\r\n]*)/gi, (field, titleRaw: string) =>
              sanitizeTableLabelOrTitle(titleRaw, rawTableText) ? field : "",
            )
            .replace(/(?:^|;\s*)Table label:\s*([^;\r\n]*)/gi, (field, labelRaw: string) =>
              sanitizeTableLabelOrTitle(labelRaw, rawTableText) ? field : "",
            )
            .replace(/^;\s*/, "");
          if (typeof descRaw === "string" && !isUnsafeTableBlockDescription(descRaw, rawTableText)) {
            return `${safePrefix ? `${safePrefix}; ` : ""}Description: ${descRaw.trim()}`;
          }
          return safePrefix;
        },
      )
      .replace(
        new RegExp(
          String.raw`(^|\r?\n)[ \t]*Table text:(${tableRowContinuation})(?:;\s*Description:\s*((?:(?!\r?\n\s*\r?\n|\[\[\s*IMAGE_DATA_START\s*\]\])[\s\S])*?))?(?=\r?\n\s*\r?\n|\[\[\s*IMAGE_DATA_START\s*\]\]|$(?![\s\S]))`,
          "gi",
        ),
        (full, lead: string, rawTableText: string, descRaw?: string) => {
          if (
            typeof descRaw !== "string" &&
            !/(?:\||\t|\S(?<![.!?])[ \t]{2,}\S)|(?:[<>=≤≥]\s*\d|\b(?:below|above|under|over|exceeds?|at\s+least|at\s+most)\s+\d|\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|ug|µg|mmol|iu|units?|g\/l|u\/l|%|x\s*10)\b)/i.test(
              rawTableText,
            )
          ) {
            return full;
          }
          if (typeof descRaw === "string" && !isUnsafeTableBlockDescription(descRaw, rawTableText)) {
            return `${lead}Description: ${descRaw.trim()}`;
          }
          return lead;
        },
      )
      .replace(
        /(?:^|;\s*)Table text:(?:(?!\r?\n\s*\r?\n|\[\[\s*IMAGE_DATA_START\s*\]\])[\s\S])*?(?=(?:;\s*Description:(?![\s\S]*;\s*Description:))|(?:\[\[\s*IMAGE_DATA_END\s*\]\](?![\s\S]*\[\[\s*IMAGE_DATA_END\s*\]\])))/gi,
        "",
      )
      .replace(/((?:Image ID|Source kind|Image type|Table role|Table title):[^\r\n]*?);\s*Table text:[^\r\n]*/gi, "$1")
      .replace(/^(?:\r?\n)+/, "");
  }
  if (/Visible table text:/i.test(result)) {
    result = result
      .replace(new RegExp(String.raw`(\.\s+)Visible table text:${tableRowContinuation}`, "gi"), ".")
      .replace(new RegExp(String.raw`(?:\s*\|\s*)Visible table text:${tableRowContinuation}`, "gi"), "")
      .replace(new RegExp(String.raw`(^|\r?\n)[ \t]*Visible table text:${tableRowContinuation}`, "gi"), "$1")
      .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
      .replace(/\s*\|\s*\|\s*/g, " | ")
      .replace(/(?:\r?\n[ \t]*){3,}/g, "\n\n")
      .trim();
  }
  if (/(?:Source kind|Image type):\s*(?:table_crop|clinical_table)\b|Table\s+(?:title|label|role):/i.test(result)) {
    result = result
      .replace(
        /(^|\r?\n)([ \t]*(?!\[\[\s*IMAGE_DATA_START\s*\]\])[^\r\n]*(?:(?:Source kind|Image type):\s*(?:table_crop|clinical_table)\b|Table\s+(?:title|label|role):)[^\r\n]*(?:\r?\n[ \t]*(?:Image ID|Source kind|Image type|Table\s+(?:role|title|label)|Description):[^\r\n]*)*(?:\r?\n(?![ \t]*(?:\r?\n|$)|[ \t]*\[\[\s*IMAGE_DATA_START\s*\]\])[^\r\n]*)*)/gi,
        (_full, lead: string, block: string) => {
          const cleanedBlock = block
            .replace(/(^|;\s*|\r?\n[ \t]*)Table title:\s*([^;\r\n]*)/gi, (field, _prefix: string, titleRaw: string) =>
              sanitizeTableLabelOrTitle(titleRaw, "") ? field : "",
            )
            .replace(/(^|;\s*|\r?\n[ \t]*)Table label:\s*([^;\r\n]*)/gi, (field, _prefix: string, labelRaw: string) =>
              sanitizeTableLabelOrTitle(labelRaw, "") ? field : "",
            )
            .replace(
              /(^|;\s*|\r?\n[ \t]*)Description:\s*([\s\S]*?)(?=;\s*(?:Image ID|Source kind|Image type|Table\s+(?:role|title|label|text)|Visible table text):|\r?\n|$)/gi,
              (field, _prefix: string, descRaw: string) => (isUnsafeTableBlockDescription(descRaw, "") ? "" : field),
            )
            .replace(
              /\r?\n[ \t]*(?!\s*(?:if|when|whenever|unless|because|although|since|note|please|for|the|a|an)\b)(?![^\r\n]*\b(?:is|are|was|were|may|can|should|must|will|remained|remains|stays?)\b[^\r\n]*\b(?:in|of|for|with|among|during|usual|normal|most|patients?|participants?|adults?|children)\b[^\r\n]*\.)(?:[^\r\n]*(?:\||\t|\S(?<![.!?])[ \t]{2,}\S)[^\r\n]*|(?![ \t]*(?![<>=≤≥])[A-Za-z][a-z]+(?:[ \t]+[A-Za-z'’-]+)+[^\r\n]*[<>=≤≥][ \t]*\d+(?:[.,]\d+)?[^\r\n]*[.!?][ \t]*(?=\r?\n|$))[^\r\n]*[<>=≤≥]\s*\d[^\r\n]*|\d+(?:[.,]\d+)?\s*(?:[x×]\s*10(?:\^(?:-?\d+)|[⁰¹²³⁴⁵⁶⁷⁸⁹]+)(?:\s*\/\s*[A-Za-z]+)?|%|\b(?:mg|mcg|ug|µg|mmol|iu|units?|g\/l|u\/l)\b)[^\r\n.!?]*\.?[ \t]*)(?=\r?\n|$)/gi,
              "",
            )
            .replace(/;\s*(?=\r?\n|$)/g, "")
            .replace(/^(?:\s*[;\r\n]\s*)+|(?:\s*[;\r\n]\s*)+$/g, "")
            .replace(/;\s*;\s*/g, "; ")
            .trim();
          return cleanedBlock ? `${lead}${cleanedBlock}` : "";
        },
      )
      .replace(/^(?:\r?\n)+/, "");
  }
  if (
    hasMarkdownGrid ||
    OUTER_PIPE_GRID_TEST_RE.test(result) ||
    SEPARATOR_MARKDOWN_GRID_TEST_RE.test(result) ||
    FLATTENED_PIPE_GRID_RE.test(result) ||
    FLATTENED_BARE_PIPE_GRID_RE.test(result) ||
    ORPHAN_OUTER_PIPE_ROW_RE.test(result)
  ) {
    FLATTENED_PIPE_GRID_RE.lastIndex = 0;
    FLATTENED_BARE_PIPE_GRID_RE.lastIndex = 0;
    ORPHAN_OUTER_PIPE_ROW_RE.lastIndex = 0;
    result = result
      .replace(
        new RegExp(
          String.raw`(^|\r?\n)${MD_LINE_LEAD}[^\r\n]*\|[^\r\n]*\r?\n${MD_LINE_LEAD}\|?(?:\s*:?-{1,}:?\s*\|)+\s*(?::?-{1,}:?\s*\|?)?[ \t]*(?:\r?\n${MD_LINE_LEAD}[^\r\n]*\|[^\r\n]*)*(?=\r?\n|$)`,
          "g",
        ),
        "$1",
      )
      .replace(
        new RegExp(String.raw`(^|\r?\n)(?:${MD_LINE_LEAD}\|[^\r\n|]+\|[^\r\n]*\|[ \t]*(?:\r?\n|$)){2,}`, "g"),
        "$1",
      )
      .replace(FLATTENED_PIPE_GRID_RE, "$1")
      .replace(FLATTENED_BARE_PIPE_GRID_RE, "$1")
      .replace(ORPHAN_OUTER_PIPE_ROW_RE, "$1")
      .replace(/(?:\r?\n[ \t]*){3,}/g, "\n\n")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s+\|\s*$/g, "")
      .trim();
  }
  return result;
}

export function collectSummarySourceImageIds(summary: Record<string, unknown> | null | undefined): string[] {
  if (!summary) return [];
  const ids = new Set<string>();
  const addId = (val: unknown) => {
    if (typeof val === "string" && val.trim()) ids.add(val.trim());
  };
  const addIdArray = (val: unknown) => {
    if (!Array.isArray(val)) return;
    for (const id of val) addId(id);
  };
  addId(summary.source_image_id);
  addIdArray(summary.source_image_ids);
  if (summary.metadata && typeof summary.metadata === "object" && !Array.isArray(summary.metadata)) {
    const meta = summary.metadata as Record<string, unknown>;
    addId(meta.source_image_id);
    addIdArray(meta.source_image_ids);
  }
  const specifics = summary.clinical_specifics;
  if (!specifics || typeof specifics !== "object" || Array.isArray(specifics)) return Array.from(ids);
  const specificsObj = specifics as Record<string, unknown>;
  addId(specificsObj.source_image_id);
  addIdArray(specificsObj.source_image_ids);
  const collectFromList = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      addId((entry as { source_image_id?: unknown }).source_image_id);
      addIdArray((entry as { source_image_ids?: unknown }).source_image_ids);
    }
  };
  const profile = specificsObj.profile;
  if (profile && typeof profile === "object" && !Array.isArray(profile)) {
    const profileRecord = profile as Record<string, unknown>;
    addId(profileRecord.source_image_id);
    addIdArray(profileRecord.source_image_ids);
    for (const value of Object.values(profileRecord)) {
      collectFromList(value);
    }
  }
  for (const key of [
    "actions",
    "thresholds_timing",
    "medication_monitoring",
    "risk_escalation",
    "documentation_forms",
    "exceptions_gaps",
  ]) {
    collectFromList(specificsObj[key]);
  }
  return Array.from(ids);
}

export function redactSummaryTableContent<T extends Record<string, unknown>>(
  summary: T | null,
  includeTableContent: boolean,
  options?: { tableImageIds?: ReadonlySet<string> },
): T | null {
  if (!summary || includeTableContent) return summary;
  const specifics = summary.clinical_specifics;
  const specificsObj =
    specifics && typeof specifics === "object" && !Array.isArray(specifics)
      ? (specifics as Record<string, unknown>)
      : null;
  const profile = specificsObj?.profile;
  const profileObj =
    profile && typeof profile === "object" && !Array.isArray(profile) ? (profile as Record<string, unknown>) : null;
  let changed = false;
  const nextProfile: Record<string, unknown> | null = profileObj ? { ...profileObj } : null;
  const removedTexts = new Set<string>();
  const retainedTexts: string[] = [];
  const allUnredactedClaimTexts: string[] = [];
  const retainedClaimTexts: string[] = [];
  const canonicalText = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();
  const profileProjectionOrder = [
    "applies_to",
    "key_clinical_actions",
    "medication_dose_monitoring",
    "thresholds_timing",
    "escalation_risk_warnings",
    "required_forms_documentation",
    "important_tables_images",
  ];
  const orderedProfileKeys = profileObj
    ? [
        ...profileProjectionOrder.filter((key) => Array.isArray(profileObj[key])),
        ...Object.keys(profileObj).filter(
          (key) => !profileProjectionOrder.includes(key) && Array.isArray(profileObj[key]),
        ),
      ]
    : [];
  const nonClaimKeys = new Set(["not_covered", "best_questions", "source_quality_notes"]);
  const summaryMetaObj =
    summary.metadata && typeof summary.metadata === "object" && !Array.isArray(summary.metadata)
      ? (summary.metadata as Record<string, unknown>)
      : null;
  const checkEvidenceTable = (ev: unknown) => typeof ev === "string" && ev.toLowerCase() === "table";
  const explicitTableEvidence =
    checkEvidenceTable(summary.evidence_type) ||
    Boolean(summaryMetaObj && checkEvidenceTable(summaryMetaObj.evidence_type)) ||
    Boolean(specificsObj && checkEvidenceTable(specificsObj.evidence_type)) ||
    Boolean(profileObj && checkEvidenceTable(profileObj.evidence_type));

  if (profileObj && nextProfile) {
    for (const key of orderedProfileKeys) {
      const value = profileObj[key];
      if (!Array.isArray(value)) continue;
      const isClaimSection = !nonClaimKeys.has(key);
      let sectionChanged = false;
      const filtered: unknown[] = [];
      for (const entry of value) {
        if (!entry || typeof entry !== "object") {
          filtered.push(entry);
          continue;
        }
        const obj = entry as {
          evidence_type?: unknown;
          text?: unknown;
          support?: unknown;
          source_chunk_ids?: unknown;
          source_image_id?: unknown;
          source_image_ids?: unknown;
        };
        const evidenceType = obj.evidence_type;
        const sourceImageIds = [
          ...(typeof obj.source_image_id === "string" ? [obj.source_image_id] : []),
          ...(Array.isArray(obj.source_image_ids)
            ? obj.source_image_ids.filter((id): id is string => typeof id === "string")
            : []),
        ];
        const citesTableImage = Boolean(
          options?.tableImageIds && sourceImageIds.some((id) => options.tableImageIds!.has(id)),
        );
        const isTableEntry =
          explicitTableEvidence ||
          (typeof evidenceType === "string" && evidenceType.toLowerCase() === "table") ||
          citesTableImage;
        const text = typeof obj.text === "string" ? obj.text.replace(/\s+/g, " ").trim() : "";
        const rawText = typeof obj.text === "string" ? obj.text : "";
        const strippedText = rawText ? stripEmbeddedImageTableText(rawText) : "";
        const effectiveText = strippedText.replace(/\s+/g, " ").trim();
        const hasAnchorField = "source_chunk_ids" in obj || "source_image_ids" in obj || "source_image_id" in obj;
        const anchorCount =
          (Array.isArray(obj.source_chunk_ids) ? obj.source_chunk_ids.length : 0) + sourceImageIds.length;
        const isProjectedClaim =
          isClaimSection && Boolean(text) && obj.support !== "not_found" && (!hasAnchorField || anchorCount > 0);
        if (isProjectedClaim) allUnredactedClaimTexts.push(text);
        if (isTableEntry || (rawText !== "" && effectiveText === "")) {
          if (text) removedTexts.add(canonicalText(text));
          sectionChanged = true;
          continue;
        }
        if (rawText !== "" && strippedText !== rawText) {
          sectionChanged = true;
          if (effectiveText) {
            retainedTexts.push(effectiveText);
            if (isProjectedClaim) retainedClaimTexts.push(effectiveText);
          }
          filtered.push({ ...obj, text: strippedText });
          continue;
        }
        if (text) {
          retainedTexts.push(text);
          if (isProjectedClaim) retainedClaimTexts.push(text);
        }
        filtered.push(entry);
      }
      if (sectionChanged || filtered.length !== value.length) {
        nextProfile[key] = filtered;
        changed = true;
      }
    }
  }

  let specificsStructuredClaimsTotal = 0;
  let specificsStructuredClaimsRetained = 0;
  if (specificsObj) {
    for (const key of [
      "actions",
      "thresholds_timing",
      "medication_monitoring",
      "risk_escalation",
      "documentation_forms",
      "exceptions_gaps",
    ]) {
      const value = specificsObj[key];
      if (!Array.isArray(value)) continue;
      for (const entry of value) {
        if (!entry || typeof entry !== "object") continue;
        const obj = entry as {
          evidence_type?: unknown;
          text?: unknown;
          source_image_id?: unknown;
          source_image_ids?: unknown;
          support?: unknown;
        };
        const entryImageIds = [
          ...(typeof obj.source_image_id === "string" ? [obj.source_image_id] : []),
          ...(Array.isArray(obj.source_image_ids)
            ? obj.source_image_ids.filter((id): id is string => typeof id === "string")
            : []),
        ];
        const entryCitesTableImage = Boolean(
          options?.tableImageIds && entryImageIds.some((id) => options.tableImageIds!.has(id)),
        );
        const normObjText = typeof obj.text === "string" ? obj.text.replace(/\s+/g, " ").trim() : "";
        const isTableObj =
          explicitTableEvidence ||
          (typeof obj.evidence_type === "string" && obj.evidence_type.toLowerCase() === "table") ||
          entryCitesTableImage;
        if (isTableObj) {
          if (normObjText) {
            removedTexts.add(canonicalText(normObjText));
            specificsStructuredClaimsTotal += 1;
          }
          continue;
        }
        if (typeof obj.text === "string" && normObjText) {
          specificsStructuredClaimsTotal += 1;
          const cleaned = stripEmbeddedImageTableText(obj.text)
            .replace(/[ \t]+/g, " ")
            .trim();
          if (cleaned && !removedTexts.has(canonicalText(obj.text))) {
            retainedTexts.push(cleaned);
            if (obj.support !== "not_found") specificsStructuredClaimsRetained += 1;
          } else {
            removedTexts.add(canonicalText(normObjText));
          }
        }
      }
    }
  }

  const hasAnyStructuredClaims = allUnredactedClaimTexts.length > 0 || specificsStructuredClaimsTotal > 0;
  const hasAnyRetainedClaims = retainedClaimTexts.length > 0 || specificsStructuredClaimsRetained > 0;
  const summaryLevelTableDerived = (() => {
    if (explicitTableEvidence) return true;
    const checkIds = (ids: unknown, single: unknown) => {
      if (!options?.tableImageIds) return false;
      if (typeof single === "string" && options.tableImageIds.has(single.trim())) return true;
      return Array.isArray(ids) && ids.some((id) => typeof id === "string" && options.tableImageIds!.has(id.trim()));
    };
    const citesTopLevelTableImage =
      checkIds(summary.source_image_ids, summary.source_image_id) ||
      Boolean(summaryMetaObj && checkIds(summaryMetaObj.source_image_ids, summaryMetaObj.source_image_id)) ||
      Boolean(specificsObj && checkIds(specificsObj.source_image_ids, specificsObj.source_image_id)) ||
      Boolean(profileObj && checkIds(profileObj.source_image_ids, profileObj.source_image_id));
    return citesTopLevelTableImage && !hasAnyStructuredClaims && retainedTexts.length === 0;
  })();

  const formatBulletProjection = (items: readonly string[]) =>
    items
      .slice(0, 8)
      .map((item) => `- ${item}`)
      .join(" ");
  const unredactedCanonical = canonicalText(formatBulletProjection(allUnredactedClaimTexts));
  const rebuiltCanonical = formatBulletProjection(retainedClaimTexts);

  const summaryConceptSet = (text: string): { concepts: Set<string>; numbers: Set<string> } => {
    const concepts = new Set<string>();
    const numbers = new Set<string>();
    const stop = new Set([
      "the",
      "and",
      "for",
      "with",
      "from",
      "that",
      "this",
      "when",
      "where",
      "then",
      "than",
      "fall",
      "falls",
      "drop",
      "drops",
      "level",
      "levels",
      "dose",
      "doses",
    ]);
    for (const num of text.match(/\d+(?:\.\d+)?/g) ?? []) {
      numbers.add(num);
    }
    for (const rawWord of text.toLowerCase().match(/[a-z]{3,}/g) ?? []) {
      if (stop.has(rawWord)) continue;
      if (/^(?:stop|withhold|cease|hold|discontinue|omit|suspend|interrupt|pause|halt)$/.test(rawWord)) {
        concepts.add("directive:hold");
      } else if (/^(?:restart|reintroduce|recommence|resume)$/.test(rawWord)) {
        concepts.add("directive:restart");
      } else if (/^(?:anc|neutrophil|neutrophils|wbc|leukocyte|leucocyte)$/.test(rawWord)) {
        concepts.add("marker:neutrophil");
      } else if (/^(?:below|under|less)$/.test(rawWord)) {
        concepts.add("cmp:below");
      } else if (/^(?:above|over|greater|exceed)$/.test(rawWord)) {
        concepts.add("cmp:above");
      } else {
        concepts.add(rawWord);
      }
    }
    return { concepts, numbers };
  };

  const removedClaimProfiles = Array.from(removedTexts).map((text) => summaryConceptSet(text));
  const retainedNormalized = retainedTexts.map((text) => canonicalText(text));
  const stripRetainedFromText = (text: string): string => {
    let residual = canonicalText(text);
    for (const ret of retainedNormalized) {
      if (!ret) continue;
      residual = residual.split(ret).join(" ");
    }
    return residual.replace(/\s+/g, " ").trim();
  };
  const bulletMatchesRemovedParaphrase = (bulletBody: string): boolean => {
    const norm = canonicalText(bulletBody);
    if (!norm || removedClaimProfiles.length === 0) return false;
    if (retainedNormalized.some((ret) => ret && ret.includes(norm))) return false;
    const residual = stripRetainedFromText(bulletBody);
    if (!residual) return false;
    const bulletProfile = summaryConceptSet(residual);
    return removedClaimProfiles.some((rem) => {
      let sharedConcepts = 0;
      for (const c of bulletProfile.concepts) {
        if (rem.concepts.has(c)) sharedConcepts += 1;
      }
      let sharedNumbers = 0;
      for (const n of bulletProfile.numbers) {
        if (rem.numbers.has(n)) sharedNumbers += 1;
      }
      return (sharedNumbers >= 1 && sharedConcepts >= 1) || sharedConcepts >= 3;
    });
  };
  const stripParaphrasedTableClauses = (segment: string): string => {
    if (!bulletMatchesRemovedParaphrase(segment)) return segment;
    const hasContainedRetained = retainedNormalized.some((ret) => ret && canonicalText(segment).includes(ret));
    if (!hasContainedRetained) return "";
    const clauses = segment.split(/\s*(?=;\s+|\s+(?:and|but|while|whereas)\s+)/i);
    const kept: string[] = [];
    let removedPrevious = false;
    for (const clause of clauses) {
      const hasRetained = retainedNormalized.some((ret) => ret && canonicalText(clause).includes(ret));
      if (bulletMatchesRemovedParaphrase(clause)) {
        removedPrevious = true;
        continue;
      }
      if (removedPrevious && !hasRetained && /^\s*(?:and|then|until|unless|while|when|before|after)\b/i.test(clause)) {
        continue;
      }
      removedPrevious = false;
      kept.push(clause);
    }
    if (kept.length === 0) return "";
    const joined = kept
      .join(" ")
      .replace(/^\s*(?:and|but|while|whereas)\s+/i, "")
      .replace(/\s*[,;]+\s*$/g, "")
      .trim();
    if (!joined) return "";
    return /[.!?]$/.test(segment.trim()) && !/[.!?]$/.test(joined) ? `${joined}.` : joined;
  };

  const stripRemovedTextsFromString = (rawText: string): string => {
    if (summaryLevelTableDerived) {
      return rebuiltCanonical;
    }
    if (allUnredactedClaimTexts.length > 0 && canonicalText(rawText) === unredactedCanonical) {
      return rebuiltCanonical;
    }
    if (removedTexts.size > 0 && !hasAnyRetainedClaims && hasAnyStructuredClaims && retainedTexts.length === 0) {
      return "";
    }
    type ClaimOp = { canonical: string; raw: string; isRemoved: boolean };
    const claimOps: ClaimOp[] = [
      ...Array.from(removedTexts).map((canonical) => ({ canonical, raw: canonical, isRemoved: true })),
      ...Array.from(new Set(retainedTexts)).map((raw) => ({ canonical: canonicalText(raw), raw, isRemoved: false })),
    ].sort((a, b) => b.canonical.length - a.canonical.length || Number(b.isRemoved) - Number(a.isRemoved));

    const placeholders: Array<{ token: string; value: string }> = [];
    let nextText = rawText;
    const startsAsBulletList = /^\s*-\s+/.test(rawText);
    const citationAtom = String.raw`(?:\[[^\]\r\n]{1,40}\]|\([^)\r\n]{1,40}\))`;
    const superDigits = String.raw`[\u00B2\u00B3\u00B9\u2070\u2074-\u2079\u207B\u207A]`;
    const footnoteSymbols = String.raw`[*†‡§¶#]`;
    const superOrFootnote = String.raw`(?:${superDigits}|${footnoteSymbols})`;
    const refNoun = String.raw`(?:tables?|tbls?|fig(?:ure)?s?|charts?|box(?:es)?|panels?|sections?|appendi(?:x|ces)|pages?|pp?\.?)`;
    const refId = String.raw`#?[a-z0-9]+(?:[.\-][a-z0-9]+)*`;
    const refIdList = String.raw`${refId}(?:[ \t]*(?:,|&|and|or|to|[-–—/])[ \t]*${refId})*`;
    const proseRefClause = String.raw`(?:[ \t]*(?:[.,;:–—-]|[ \t])[ \t]*(?:(?:see|refer[ \t]+to|per|from)[ \t]+)?${refNoun}[ \t]*${refIdList}(?:[ \t]+(?:on|in|at|of|from)[ \t]+${refNoun}[ \t]*${refIdList})*(?:[ \t]+for[ \t]+[a-z0-9-]+(?:[ \t]+[a-z0-9-]+){0,4})?)`;
    const citationOrPunctTail = String.raw`(?:[ \t]*[.,;:]|[ \t]*${superOrFootnote}+(?:[ \t]*[,;:/–—+-][ \t]*${superOrFootnote}+)*|[ \t]*(?:(?:and\/or|and|or|&)[ \t]+|[-–—/+][ \t]*)?${citationAtom}|${proseRefClause})*`;

    const REMOVED_CLAIM_TOKEN = "\u0001REMOVED_CLAIM\u0002";
    for (const op of claimOps) {
      if (!op.canonical) continue;
      const escaped = op.canonical.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
      if (op.isRemoved) {
        const beforeBulletStrip = nextText;
        nextText = nextText.replace(
          new RegExp(String.raw`(?:^|\s)-\s+${escaped}${citationOrPunctTail}(?=\s*(?:$|\r?\n|\s+-\s+))`, "gi"),
          "",
        );
        if (!startsAsBulletList || nextText === beforeBulletStrip) {
          nextText = nextText
            .replace(
              new RegExp(String.raw`(?<![\p{L}\p{N}])${escaped}${citationOrPunctTail}(?![\p{L}\p{N}])`, "giu"),
              ` ${REMOVED_CLAIM_TOKEN} `,
            )
            .replace(/(^|\s)-\s*[.,;:]+\s+/g, "$1- ")
            .replace(/(^|\s)-\s*(?=$|\r?\n|\s+-\s+)/g, "");
        }
      } else {
        const token = `\u0001RETAIN_${placeholders.length}\u0002`;
        nextText = nextText.replace(
          new RegExp(String.raw`(?<![\p{L}\p{N}])${escaped}(?![\p{L}\p{N}])`, "giu"),
          (matched) => {
            if (!placeholders.some((p) => p.token === token)) {
              placeholders.push({ token, value: matched });
            }
            return token;
          },
        );
      }
    }
    for (const { token, value } of placeholders) {
      nextText = nextText.split(token).join(value);
    }
    if (nextText.includes(REMOVED_CLAIM_TOKEN)) {
      const tokEsc = REMOVED_CLAIM_TOKEN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      nextText = nextText
        // Detached continuation after a removed leading/semicolon-delimited claim ("...; [removed] and resume at 2.5 mg daily.")
        .replace(
          new RegExp(
            String.raw`(^|\r?\n|[.;!?]\s*|(?:^|\s)-\s+)${tokEsc}(?:\s*,\s*|\s+)(?:and|or|but|however|then|until|unless|while|when|before|after|so|followed\s+by|prior\s+to|rather\s+than|instead\s+of)\b(?:[^\r\n.;!?]|(?<=\d)\.(?=\d))*[.;]?`,
            "gi",
          ),
          (_m, lead: string) => (/^[;.]/.test(lead.trim()) ? "" : lead),
        )
        // Comma-delimited middle claim followed by a coordinated/temporal/conditional continuation (", [removed], and/but/followed by resume at 2.5 mg daily.")
        .replace(
          new RegExp(
            String.raw`(?:,\s*|\s+)${tokEsc}(?:\s*,\s*|\s+)(?:and|or|but|however|then|until|unless|while|when|before|after|so|followed\s+by|prior\s+to|rather\s+than|instead\s+of)\b(?:[^\r\n.;!?]|(?<=\d)\.(?=\d))*([.;!?])?`,
            "gi",
          ),
          (_m, endPunct?: string) => (endPunct === "." ? "." : ""),
        )
        // Dangling coordinator left immediately before a removed tail ("... and [removed].")
        .replace(
          new RegExp(
            String.raw`(?:\s*,\s*|\s+)\b(?:and|or|then|plus|as\s+well\s+as)\s+${tokEsc}(?=\s*(?:$|\r?\n|[.;!?]))`,
            "gi",
          ),
          "",
        )
        // Middle/standalone removed claim cleanup
        .replace(new RegExp(String.raw`,\s*${tokEsc}\s*,`, "g"), ",")
        .replace(new RegExp(String.raw`\s*${tokEsc}\s*`, "g"), " ")
        .replace(/\s*;\s*(?=$|\r?\n)/g, "")
        .replace(/(^|\s)-\s*(?=$|\r?\n|\s+-\s+)/g, "");
    }
    if (removedClaimProfiles.length > 0) {
      if (/^\s*-\s+/.test(nextText)) {
        nextText = nextText.replace(/(?:^|\s)-\s+((?:(?!\s+-\s+|\r?\n)[\s\S])+)/g, (full, body: string) => {
          const stripped = stripParaphrasedTableClauses(body);
          if (!stripped) return "";
          return stripped === body ? full : full.replace(body, stripped);
        });
      } else {
        nextText = nextText
          .split(/(?<=[.!?])\s+|\r?\n+/)
          .map((sentence) => stripParaphrasedTableClauses(sentence))
          .filter(Boolean)
          .join(" ");
      }
    }
    return nextText.replace(/[ \t]+/g, " ").trim();
  };

  const cleanStringForSummary = (value: string): string => {
    const preStripped = stripEmbeddedImageTableText(value);
    if (!preStripped) return "";
    const afterClaimStrip =
      removedTexts.size > 0 || summaryLevelTableDerived ? stripRemovedTextsFromString(preStripped) : preStripped;
    return stripEmbeddedImageTableText(afterClaimStrip)
      .replace(/[ \t]+/g, " ")
      .trim();
  };

  if (nextProfile && typeof nextProfile.overview === "string") {
    const cleaned = cleanStringForSummary(nextProfile.overview);
    if (cleaned !== nextProfile.overview) {
      nextProfile.overview = cleaned;
      changed = true;
    }
  }

  const nextSpecifics: Record<string, unknown> | null = specificsObj
    ? {
        ...specificsObj,
        ...(nextProfile ? { profile: nextProfile } : {}),
      }
    : null;
  if (nextSpecifics && typeof nextSpecifics.overview === "string") {
    const cleaned = cleanStringForSummary(nextSpecifics.overview);
    if (cleaned !== nextSpecifics.overview) {
      nextSpecifics.overview = cleaned;
      changed = true;
    }
  }
  if (nextSpecifics && specificsObj) {
    for (const key of [
      "actions",
      "thresholds_timing",
      "medication_monitoring",
      "risk_escalation",
      "documentation_forms",
      "exceptions_gaps",
    ]) {
      const value = specificsObj[key];
      if (!Array.isArray(value)) continue;
      let arrayChanged = false;
      const mapped = value
        .map((entry) => {
          if (typeof entry === "string") {
            if (removedTexts.has(canonicalText(entry))) {
              arrayChanged = true;
              return null;
            }
            const cleaned = cleanStringForSummary(entry);
            if (cleaned !== entry) arrayChanged = true;
            return cleaned === "" ? null : cleaned;
          }
          if (entry && typeof entry === "object") {
            const obj = entry as {
              evidence_type?: unknown;
              text?: unknown;
              value?: unknown;
              source_image_id?: unknown;
              source_image_ids?: unknown;
            };
            const entryImageIds = [
              ...(typeof obj.source_image_id === "string" ? [obj.source_image_id] : []),
              ...(Array.isArray(obj.source_image_ids)
                ? obj.source_image_ids.filter((id): id is string => typeof id === "string")
                : []),
            ];
            const entryCitesTableImage = Boolean(
              options?.tableImageIds && entryImageIds.some((id) => options.tableImageIds!.has(id)),
            );
            if (
              (typeof obj.evidence_type === "string" && obj.evidence_type.toLowerCase() === "table") ||
              entryCitesTableImage
            ) {
              arrayChanged = true;
              return null;
            }
            if (typeof obj.text === "string") {
              if (removedTexts.has(canonicalText(obj.text))) {
                arrayChanged = true;
                return null;
              }
              const cleanedText = cleanStringForSummary(obj.text);
              if (cleanedText !== obj.text) arrayChanged = true;
              return cleanedText === "" ? null : { ...obj, text: cleanedText };
            }
          }
          return entry;
        })
        .filter((entry) => entry !== null);
      if (arrayChanged || mapped.length !== value.length) {
        nextSpecifics[key] = mapped;
        changed = true;
      }
    }
  }

  const nextSummaryText =
    typeof summary.summary === "string" ? cleanStringForSummary(summary.summary) : summary.summary;
  if (nextSummaryText !== summary.summary) changed = true;

  if (!changed) return summary;

  return {
    ...summary,
    summary: nextSummaryText,
    ...(nextSpecifics ? { clinical_specifics: nextSpecifics } : {}),
  };
}
