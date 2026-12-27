"use client";

import { Maximize2, TriangleAlert } from "lucide-react";
import { type ReactNode, useCallback, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cn, textMuted } from "@/components/ui-primitives";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { MissingValue } from "@/components/ui/missing-value";
import { normalizeAccessibleTable, type NormalizedAccessibleTable } from "@/lib/accessible-table-normalization";
import { normalizeExtractedGlyphs } from "@/lib/source-text-sanitizer";

const tableExpandMediaQuery = "(max-width: 784px), ((max-width: 1023px) and (hover: none) and (pointer: coarse))";
const metadataHeaderPattern = /^(?:source|sources|support|pages?|chunk|file|document|citation|citations|provenance)$/i;
const metadataCellPattern =
  /\b(?:page|pages|p\.|chunk|source|citation|citations)\s*[:#-]?\s*(?:n\/a|\d+(?:\s*[-,]\s*\d+)*)\b/gi;
const fileNamePattern = /\b[\w .()[\]-]+\.(?:pdf|docx?|pptx?|xlsx?|png|jpe?g|tiff?)\b/gi;
// Audit L19: scrubbing "p. 14" out of "0.6 mmol/L (p. 14)" left "()" behind, so
// a clinical cell rendered bracket debris. A bracketed pointer is removed with
// its brackets, and any pair left empty by the scrubs above is swept after them.
const metadataPointerSource =
  "(?:see\\s+)?\\b(?:pages?|pp?\\.|chunk|sources?|citations?)\\s*[:#-]?\\s*(?:n/a|\\d+(?:\\s*[-,\u2013\u2014]\\s*\\d+)*)";
const bracketedMetadataPattern = new RegExp(
  `\\s*(?:\\(\\s*${metadataPointerSource}\\s*\\)|\\[\\s*${metadataPointerSource}\\s*\\])`,
  "gi",
);
const emptyBracketPattern = /\s*(?:\(\s*\)|\[\s*\])/g;

function parseMarkdownTable(markdown?: string | null) {
  if (!markdown) return null;
  const rows = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes("|") && !/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line))
    .map((line) =>
      line
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.replace(/\\\|/g, "|").trim()),
    )
    .filter((row) => row.some(Boolean));
  return rows.length ? rows : null;
}

function cleanClinicalTableText(value: string) {
  return normalizeExtractedGlyphs(value)
    .replace(bracketedMetadataPattern, "")
    .replace(metadataCellPattern, "")
    .replace(fileNamePattern, "")
    .replace(/\b(?:direct|partial|nearby|unsupported|source-linked)\s+support\b/gi, "")
    .replace(emptyBracketPattern, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();
}

function isMetadataHeader(value: string) {
  return metadataHeaderPattern.test(value.trim());
}

export type AccessibleTableColumnAlign = "start" | "end" | "auto";

export type AccessibleTableProps = {
  caption: string;
  markdown?: string | null;
  rows?: string[][] | null;
  columns?: string[] | null;
  normalizedTable?: NormalizedAccessibleTable | null;
  compact?: boolean;
  expandOnMobile?: boolean;
  previewRows?: number;
  hidePreviewCaption?: boolean;
  hidePreviewRowCount?: boolean;
  densePreview?: boolean;
  dialogTitle?: string | null;
  clinicalOnly?: boolean;
  rowActions?: Array<ReactNode | null>;
  actionsHeader?: string;
  // GEN-H3: when the normalizer can't confidently reconstruct a clinical table,
  // the padded raw grid is misleading (mostly empty "-" cells, clipped headers).
  // Callers that have the cropped source image (e.g. the visual-evidence cards)
  // can pass it here to show the real table screenshot instead of that grid.
  lowConfidenceFallback?: ReactNode;
  // Per-column horizontal alignment. Default is "auto": columns whose every
  // non-empty cell is numeric right-align so their digits stack, everything else
  // stays left. Pass "start"/"end" to pin a column, or `numericColumns` to state
  // the numeric indexes outright and skip detection entirely.
  columnAlign?: AccessibleTableColumnAlign[];
  numericColumns?: number[];
};

// Register #48: dose columns were left-aligned as text, so `tabular-nums` had
// nothing to stack against — "12.5 mg" and "5 mg" still started at different
// optical positions. A numeric column is one whose every non-empty cell starts
// with a number (optionally signed/decimal, optionally followed by a unit,
// range, or comparator). The test is deliberately strict: a single prose cell
// disqualifies the column, so a "Notes" column that happens to open with a
// figure is never flipped to the right.
const numericCellPattern = /^[<>~≤≥±+-]?\s*\d[\d\s,.'’/×x*-]*(?:\s*[^\s\d]{0,12})?$/u;

function isNumericCell(value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "-" || trimmed === "—") return false;
  return numericCellPattern.test(trimmed);
}

function detectNumericColumns(header: string[], body: string[][]): boolean[] {
  return header.map((_, index) => {
    const cells = body.map((row) => (row[index] ?? "").trim()).filter((cell) => cell && cell !== "-" && cell !== "—");
    // A single-cell column is not enough evidence to right-align a whole column.
    if (cells.length < 2) return false;
    return cells.every(isNumericCell);
  });
}

function resolveColumnAlign(
  header: string[],
  body: string[][],
  columnAlign: AccessibleTableColumnAlign[] | undefined,
  numericColumns: number[] | undefined,
): boolean[] {
  if (numericColumns) {
    const explicit = new Set(numericColumns);
    return header.map((_, index) => explicit.has(index));
  }
  const detected = detectNumericColumns(header, body);
  return header.map((_, index) => {
    const requested = columnAlign?.[index];
    if (requested === "end") return true;
    if (requested === "start") return false;
    return detected[index];
  });
}

function clinicalOnlyTable(table: NormalizedAccessibleTable) {
  const keptIndexes = table.header
    .map((header, index) => ({ header, index }))
    .filter(({ header }) => !isMetadataHeader(header))
    .map(({ index }) => index);

  const indexes = keptIndexes.length ? keptIndexes : table.header.map((_, index) => index);
  // Audit H3: cleaning can blank a header that survived the metadata-header
  // filter, because that filter only matches a bare word ("source") while the
  // cell cleaner also strips "Source: 3", "Page 2" and file names. Dropping the
  // blanked header on its own left body rows at their original width, and the
  // renderer reads each body cell by header position — so every later value
  // shifted one column left, printing a dose under the wrong heading and
  // discarding the last value. Drop the header and its body cells together.
  const cleanedHeader = indexes.map((index) => cleanClinicalTableText(table.header[index]));
  const renderedIndexes = indexes.filter((_, position) => Boolean(cleanedHeader[position]));
  const header = cleanedHeader.filter(Boolean);
  const body = table.body
    .map((row) => renderedIndexes.map((index) => cleanClinicalTableText(row[index] ?? "")))
    .filter((row) => row.some(Boolean));

  if (!header.length || !body.length) return null;
  // GEN-H3: carry the low-confidence flag through so an ambiguously-normalized
  // clinical table is rendered with a "verify against source" caveat.
  return { header, body, lowConfidence: table.lowConfidence, lowConfidenceReason: table.lowConfidenceReason };
}

function AccessibleTableMarkup({
  caption,
  header,
  body,
  compact,
  expanded = false,
  previewRows,
  hidePreviewCaption = false,
  hidePreviewRowCount = false,
  densePreview = false,
  rowActions,
  actionsHeader = "Actions",
  alignEnd,
}: {
  caption: string;
  header: string[];
  body: string[][];
  compact: boolean;
  expanded?: boolean;
  previewRows?: number;
  hidePreviewCaption?: boolean;
  hidePreviewRowCount?: boolean;
  densePreview?: boolean;
  rowActions?: Array<ReactNode | null>;
  actionsHeader?: string;
  alignEnd?: boolean[];
}) {
  const defaultPreviewRows = compact ? 6 : 20;
  const visibleBody = expanded ? body : body.slice(0, previewRows ?? defaultPreviewRows);
  const hasActions = Boolean(rowActions?.some(Boolean));
  const columnCount = Math.max(header.length + (hasActions ? 1 : 0), 1);
  const displayRows = visibleBody.map((row) => header.map((_, index) => row[index] ?? ""));
  const displayActions = visibleBody.map((_, index) => rowActions?.[index] ?? null);
  const renderDensePreview = densePreview && !expanded;

  return (
    <div
      className={cn(
        "@container overflow-hidden rounded-lg border border-[color:var(--border)] bg-[color:var(--surface)]",
        expanded && "max-h-[calc(100dvh-8.5rem)] flex flex-col rounded-none border-0 sm:rounded-lg sm:border",
      )}
    >
      {/* Visible chrome is source metadata only. When the caller hides it
          (untitled tables, or a surrounding card that already owns the title),
          keep the semantic <caption> below and invent nothing on screen —
          including inside the expanded fullscreen dialog. */}
      {!hidePreviewCaption ? (
        <div
          aria-hidden="true"
          className={cn(
            "border-b border-[color:var(--border)] px-3 py-2 text-left font-semibold",
            expanded ? "text-sm text-[color:var(--text-heading)]" : `text-xs ${textMuted}`,
          )}
        >
          {caption}
        </div>
      ) : null}
      <div
        role="region"
        aria-label={caption}
        tabIndex={0}
        className={cn(
          "overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--focus)]",
          expanded && "flex-1 min-h-0",
        )}
      >
        <table
          className={cn(
            // Non-dense tables use auto layout so columns size to their content
            // (min-content = longest word) and wrap at word boundaries; a table
            // too wide for its container scrolls via the overflow-x-auto wrapper
            // above rather than squeezing columns until words break mid-character.
            // The dense preview keeps a fixed layout (re-added below) for its
            // ellipsised single-line cells.
            "w-full border-separate border-spacing-0 text-left",
            renderDensePreview ? "min-w-full table-fixed text-2xs" : expanded ? "text-base-minus" : "text-sm",
          )}
        >
          <caption className="sr-only">{caption}</caption>
          <colgroup className="hidden md:table-column-group">
            {header.map((cell, index) => (
              <col key={`${cell}:col:${index}`} style={{ width: `${100 / columnCount}%` }} />
            ))}
            {hasActions ? <col style={{ width: `${100 / columnCount}%` }} /> : null}
          </colgroup>
          <thead className={renderDensePreview ? "table-header-group" : "sr-only md:not-sr-only md:table-header-group"}>
            <tr className="bg-[color:var(--surface-subtle)]">
              {header.map((cell, index) => (
                <th
                  key={`${cell}:${index}`}
                  scope="col"
                  // The dense preview ellipsises headers, and a column header is
                  // the only thing that says what its cells mean — "Recommended
                  // starting…" over a column of numbers is not a readable table.
                  // The full string stays reachable on hover and long-press; the
                  // expanded view (which wraps rather than clips) is the real fix
                  // and is one tap away.
                  title={renderDensePreview ? cell : undefined}
                  className={cn(
                    "nums border-b border-[color:var(--border)] align-top font-semibold leading-5 text-[color:var(--text)]",
                    // Sticky only in the expanded/full-screen view, where the table
                    // owns a scroll container tall enough to lose its header.
                    expanded && "sticky top-0 z-10 bg-[color:var(--surface-subtle)]",
                    renderDensePreview
                      ? "overflow-hidden text-ellipsis whitespace-nowrap"
                      : "whitespace-normal break-words",
                    index > 0 && "border-l border-[color:var(--border)]/70",
                    // A numeric column's header right-aligns with its values so the
                    // column reads as one block rather than a split label/value pair.
                    alignEnd?.[index] && "text-right",
                    renderDensePreview
                      ? "px-2 py-1.5 text-2xs uppercase tracking-label"
                      : expanded
                        ? "px-4 py-3 text-sm"
                        : "px-3 py-2 text-xs",
                  )}
                >
                  {cell}
                </th>
              ))}
              {hasActions ? (
                <th
                  scope="col"
                  title={renderDensePreview ? actionsHeader : undefined}
                  className={cn(
                    "nums border-b border-l border-[color:var(--border)]/70 align-top font-semibold leading-5 text-[color:var(--text)]",
                    expanded && "sticky top-0 z-10 bg-[color:var(--surface-subtle)]",
                    renderDensePreview
                      ? "overflow-hidden text-ellipsis whitespace-nowrap"
                      : "whitespace-normal break-words",
                    renderDensePreview
                      ? "px-2 py-1.5 text-2xs uppercase tracking-label"
                      : expanded
                        ? "px-4 py-3 text-sm"
                        : "px-3 py-2 text-xs",
                  )}
                >
                  {actionsHeader}
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody
            className={
              renderDensePreview ? "table-row-group" : "block space-y-2 p-2 md:table-row-group md:space-y-0 md:p-0"
            }
          >
            {displayRows.map((row, rowIndex) => {
              return (
                <tr
                  key={`${rowIndex}:${row.join("|")}`}
                  className={cn(
                    renderDensePreview
                      ? "table-row even:bg-[color:var(--surface-subtle)]/35"
                      : "block rounded-md border border-[color:var(--border)]/75 bg-[color:var(--surface-raised)] p-3 shadow-[var(--shadow-inset)]",
                    !renderDensePreview &&
                      "md:table-row md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none md:even:bg-[color:var(--surface-subtle)]/35",
                  )}
                >
                  {header.map((_, cellIndex) => {
                    const cell = row[cellIndex] ?? "";
                    return (
                      <td
                        key={`${rowIndex}:${cellIndex}`}
                        className={cn(
                          "nums align-top text-[color:var(--text)]",
                          renderDensePreview ? "table-cell" : "block md:table-cell",
                          renderDensePreview ? "overflow-hidden whitespace-nowrap" : "whitespace-pre-wrap break-words",
                          renderDensePreview
                            ? "border-t border-[color:var(--border)]/70 px-2 py-1.5 leading-4"
                            : "border-b border-[color:var(--border)]/60 pb-2 last:border-b-0 md:border-b-0 md:border-t md:border-[color:var(--border)]/70 md:last:border-b-0",
                          cellIndex > 0 &&
                            (renderDensePreview
                              ? "border-l border-[color:var(--border)]/60"
                              : "md:border-l md:border-[color:var(--border)]/60"),
                          // Stacked phone cards keep every value left-aligned under
                          // its own label; the right-align only applies once the
                          // cells actually form a column.
                          alignEnd?.[cellIndex] && (renderDensePreview ? "text-right" : "md:text-right"),
                          !renderDensePreview &&
                            (expanded ? "md:px-4 md:py-3 md:leading-6" : "md:px-3 md:py-2 md:leading-5"),
                          !renderDensePreview && cellIndex > 0 && "pt-2 md:pt-0",
                        )}
                      >
                        <span
                          aria-hidden={!renderDensePreview || undefined}
                          className={cn(
                            renderDensePreview
                              ? "sr-only"
                              : "mb-1 block text-2xs font-bold uppercase tracking-eyebrow md:hidden",
                            textMuted,
                          )}
                        >
                          {header[cellIndex] || `Column ${cellIndex + 1}`}
                        </span>
                        <span
                          className={cn(
                            "block min-w-0",
                            renderDensePreview
                              ? cell
                                ? "truncate text-2xs leading-4"
                                : "whitespace-normal break-words text-2xs leading-4"
                              : "text-sm leading-6 md:text-inherit md:leading-inherit",
                          )}
                        >
                          {cell || <MissingValue reason="not_recorded" density="cell" />}
                        </span>
                      </td>
                    );
                  })}
                  {hasActions ? (
                    <td
                      className={cn(
                        "align-top",
                        renderDensePreview
                          ? "table-cell border-l border-t border-[color:var(--border)]/60 px-2 py-1.5"
                          : "block pt-2 md:table-cell md:border-l md:border-t md:border-[color:var(--border)]/60",
                        !renderDensePreview && (expanded ? "md:px-4 md:py-3" : "md:px-3 md:py-2"),
                      )}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <span
                        aria-hidden={!renderDensePreview || undefined}
                        className={cn(
                          renderDensePreview
                            ? "sr-only"
                            : "mb-1 block text-2xs font-bold uppercase tracking-eyebrow md:hidden",
                          textMuted,
                        )}
                      >
                        {actionsHeader}
                      </span>
                      {displayActions[rowIndex] ||
                        (renderDensePreview ? (
                          <>
                            <span aria-hidden="true" className={textMuted}>
                              —
                            </span>
                            <span className="sr-only">No action available</span>
                          </>
                        ) : (
                          <span className={textMuted}>No action available</span>
                        ))}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {body.length > visibleBody.length && !(hidePreviewRowCount && !expanded) ? (
        <p className={cn("nums border-t border-[color:var(--border)] px-3 py-2 text-xs", textMuted)}>
          Showing {visibleBody.length} of {body.length} rows.
        </p>
      ) : null}
    </div>
  );
}

// An unverified extraction is a clinical-governance signal, not a caption: a
// muted grey line under a confident-looking grid reads as decoration. Give it the
// warning treatment the rest of the system uses for "do not trust this at face
// value" — warning rule, warning icon, and an explicit heading — so the caveat
// survives fast scanning. `role="status"` (not alert) because it is present from
// first paint rather than interrupting.
function UnverifiedExtractionNotice({ showingFallback }: { showingFallback: boolean }) {
  return (
    <div
      data-testid="table-low-confidence-note"
      role="status"
      className={cn(
        "mb-2 flex items-start gap-2 rounded-md border border-[color:var(--warning-border)] bg-[color:var(--warning-soft)]",
        "px-3 py-2 text-xs text-[color:var(--warning-text)] shadow-[var(--rule-warning)]",
      )}
    >
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>
        <strong className="font-semibold">Unverified extraction.</strong>{" "}
        {showingFallback
          ? "Table structure could not be confidently reconstructed — showing the source document image instead."
          : "Table structure could not be confidently reconstructed — verify values against the source document."}
      </span>
    </div>
  );
}

function useMobileTableExpansion(enabledByDefault: boolean) {
  const subscribe = useCallback(
    (callback: () => void) => {
      if (!enabledByDefault || typeof window === "undefined" || typeof window.matchMedia !== "function")
        return () => {};
      const media = window.matchMedia(tableExpandMediaQuery);
      media.addEventListener("change", callback);
      return () => media.removeEventListener("change", callback);
    },
    [enabledByDefault],
  );

  const getSnapshot = useCallback(() => {
    if (!enabledByDefault || typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(tableExpandMediaQuery).matches;
  }, [enabledByDefault]);

  const isMobile = useSyncExternalStore(subscribe, getSnapshot, () => false);
  return enabledByDefault && isMobile;
}

// Mirrors the component's `normalized` computation so callers can decide layout
// (e.g. whether to collapse a source image) using the exact same parse/normalize
// rules AccessibleTable renders with. Returns false when the table would render
// nothing — columns-only input, unparseable markdown, or an all-metadata grid.
export function hasRenderableAccessibleTable({
  markdown,
  rows,
  columns,
  clinicalOnly = false,
}: {
  markdown?: string | null;
  rows?: string[][] | null;
  columns?: string[] | null;
  clinicalOnly?: boolean;
}): boolean {
  const hasExplicitRows = Boolean(rows?.length);
  const parsed = hasExplicitRows ? rows : parseMarkdownTable(markdown);
  if (!parsed?.length) return false;
  const table = normalizeAccessibleTable(parsed, hasExplicitRows ? columns : null);
  if (!table) return false;
  return Boolean(clinicalOnly ? clinicalOnlyTable(table) : table);
}

export function AccessibleTable({
  caption,
  markdown,
  rows,
  columns,
  normalizedTable,
  compact = false,
  expandOnMobile = false,
  previewRows,
  hidePreviewCaption = false,
  hidePreviewRowCount = false,
  densePreview = false,
  dialogTitle,
  clinicalOnly = false,
  rowActions,
  actionsHeader,
  lowConfidenceFallback,
  columnAlign,
  numericColumns,
}: AccessibleTableProps) {
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const dialogId = useId();
  const [open, setOpen] = useState(false);
  const canExpand = useMobileTableExpansion(expandOnMobile);
  const hasExplicitRows = Boolean(rows?.length);
  const parsed = useMemo(() => {
    return hasExplicitRows ? rows : parseMarkdownTable(markdown);
  }, [hasExplicitRows, rows, markdown]);
  const normalized = useMemo(() => {
    if (normalizedTable) return normalizedTable;
    if (!parsed?.length) return null;
    // Audit M8/H4 parity (diff review): markdown-parsed rows include their
    // own header line as row 0 — passing explicit columns alongside them made
    // the markdown header render as the first DATA row on screen, and let the
    // on-screen and copied-ward-note normalizations disagree (different
    // headers, potentially different lowConfidence caveats). Columns are the
    // header only for explicit row arrays, matching clinicalTableToTextRows
    // in ward-output.ts.
    const table = normalizeAccessibleTable(parsed, hasExplicitRows ? columns : null);
    if (!table) return null;
    return clinicalOnly ? clinicalOnlyTable(table) : table;
  }, [clinicalOnly, columns, hasExplicitRows, normalizedTable, parsed]);

  const alignEnd = useMemo(() => {
    if (!normalized) return undefined;
    return resolveColumnAlign(normalized.header, normalized.body, columnAlign, numericColumns);
  }, [normalized, columnAlign, numericColumns]);

  const dialogOpen = open;

  if (!normalized) return null;

  const { header, body } = normalized;
  const displayCaption = (clinicalOnly ? cleanClinicalTableText(caption) : caption.trim()) || "Clinical table";
  const title = dialogTitle?.trim() || displayCaption;
  const lowConfidence = Boolean(normalized.lowConfidence);
  const showFallback = lowConfidence && Boolean(lowConfidenceFallback);
  const table = (
    <>
      {lowConfidence ? <UnverifiedExtractionNotice showingFallback={showFallback} /> : null}
      {showFallback ? (
        <div data-testid="table-source-image-fallback">{lowConfidenceFallback}</div>
      ) : (
        <AccessibleTableMarkup
          caption={displayCaption}
          header={header}
          body={body}
          compact={compact}
          previewRows={previewRows}
          hidePreviewCaption={hidePreviewCaption}
          hidePreviewRowCount={hidePreviewRowCount}
          densePreview={densePreview}
          rowActions={rowActions}
          actionsHeader={actionsHeader}
          alignEnd={alignEnd}
        />
      )}
    </>
  );

  function openDialog(trigger: HTMLElement) {
    if (!canExpand) return;
    trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
    restoreFocusRef.current = trigger;
    setOpen(true);
  }

  return (
    <>
      <div className="relative min-w-0">
        <div data-testid="accessible-table-surface" className="min-w-0">
          {table}
        </div>
        {canExpand ? (
          // The registered `Button`, not a fourteenth hand-rolled copy of one.
          // The class string this replaces had drifted off the system in three
          // ways at once: `focus-visible:ring-4 …/25` instead of the sanctioned
          // 2px `--focus` outline every other control uses, a raw `h-4 w-4`
          // glyph instead of the icon scale, and its own `min-h-tap`/border/
          // shadow recipe that would not have followed a change to `Button`.
          <Button
            variant="secondary"
            size="sm"
            block
            trailingIcon={Maximize2}
            testId="table-expand-button"
            aria-label={`Open ${title} full screen`}
            aria-haspopup="dialog"
            aria-expanded={dialogOpen}
            // `aria-expanded` alone says something opened but never what. Point at
            // the dialog it controls; the id is only advertised while the dialog is
            // actually in the DOM, since aria-controls must resolve to a real node.
            aria-controls={dialogOpen ? dialogId : undefined}
            onClick={(event) => {
              event.stopPropagation();
              openDialog(event.currentTarget);
            }}
            className="mt-2 flex scroll-mb-[calc(18rem+env(safe-area-inset-bottom))] min-[785px]:hidden [@media(max-width:1023px)_and_(hover:none)_and_(pointer:coarse)]:flex"
          >
            Expand table
          </Button>
        ) : null}
      </div>
      <Sheet
        id={dialogId}
        open={dialogOpen}
        onClose={() => setOpen(false)}
        title={title}
        description="Clinical table"
        closeLabel="Close full-screen table"
        returnFocusRef={restoreFocusRef}
        mobilePlacement="fullscreen"
        portal
        testId="table-fullscreen-dialog"
        contentClassName="sm:max-w-none"
        bodyClassName="py-3 pb-[max(1rem,env(safe-area-inset-bottom))] modal-landscape-container sm:p-3"
      >
        <div className="flex flex-col h-full">
          {lowConfidence ? <UnverifiedExtractionNotice showingFallback={showFallback} /> : null}
          {showFallback ? (
            <div data-testid="table-source-image-fallback">{lowConfidenceFallback}</div>
          ) : (
            <AccessibleTableMarkup
              caption={displayCaption}
              header={header}
              body={body}
              compact={false}
              expanded
              hidePreviewCaption={hidePreviewCaption}
              rowActions={rowActions}
              actionsHeader={actionsHeader}
              alignEnd={alignEnd}
            />
          )}
        </div>
      </Sheet>
    </>
  );
}
