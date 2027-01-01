"use client";

import Link from "next/link";

import { cleanDisplayTitle } from "@/components/clinical-dashboard/display-text";
import { sourceStatusShortLabel } from "@/components/clinical-dashboard/answer-source-rows";
import { sourceResultHref } from "@/components/clinical-dashboard/source-actions";
import { cn } from "@/components/ui-primitives";
import type { VerifiedEvidencePreviewUnit } from "@/lib/answer-stream-contract";
import { normalizeSourceMetadata } from "@/lib/source-metadata";

/** The render policy caps primary sources at six, so the rail is built for six
 *  rather than for the three a specimen usually draws.
 *
 *  Exported because the progress line prints this count as a number, and a unit may
 *  legitimately carry up to twelve sources. The line and the rail must read the same cap
 *  from one place or the line claims sources the reader cannot count. */
export const visiblePreviewSourceLimit = 6;

/**
 * The sources, arriving.
 *
 * This used to be a full panel — an icon tile, a heading reading "Selected
 * evidence — answer still being verified", a sentence of explanation, and a
 * three-column grid of cards with snippets — rendered *underneath* a filled
 * accent progress stepper. Two loud blocks stacked in the answer's own position,
 * both of which then disappeared when the answer arrived.
 *
 * It is now one horizontal rail of small cards that sits directly under the
 * progress line, and it is deliberately built to look like the source rail the
 * arrived answer renders, because that is what it becomes. Nothing is removed
 * when the answer lands; the cards stay where the reader's eye already settled.
 *
 * **The cards carry a dot, not a number.** The preview is the top slice of
 * retrieval in retrieval order, while the final list is rebuilt from what the
 * answer actually cites and re-capped by trust (`collectSourceCandidates` /
 * `dedupeSourceLinks`). Different sets in a different order, so a number
 * assigned here can end up pointing at a different document once the answer
 * lands — the precise failure the citation design exists to prevent. Numbering
 * is what arrival buys.
 *
 * Each card is a real link to the real page, so a reader who recognises a
 * document can open it without waiting for the answer at all.
 *
 * **The cards arrive one at a time, and that pacing is presentation.** Retrieval is a
 * single call, and the stream contract carries exactly one evidence preview per answer
 * (`sequence: 0`), so every source in this rail was found in the same instant. What the
 * pacing buys is a wait that accrues instead of a screen that sits still for several
 * seconds and then blinks. Nothing here claims live discovery: the status line reads
 * "N sources found", and N is always the number of cards standing beside it, which is the
 * one rule the wait's copy is held to.
 */
export function AnswerEvidencePreview({
  preview,
  revealedCount,
}: {
  preview: VerifiedEvidencePreviewUnit;
  /** How many of the capped sources are on screen right now. The rail does not own this
   *  number: `AnswerProgress` paces it so the status line and the cards can never disagree
   *  about how many sources have been found. Omitted, every capped source shows at once,
   *  which is what a caller with no pacing state (and every reduced-motion reader) gets. */
  revealedCount?: number;
}) {
  const cappedSources = preview.sources.slice(0, visiblePreviewSourceLimit);
  const visibleSources = cappedSources.slice(0, revealedCount ?? cappedSources.length);
  if (visibleSources.length === 0) return null;

  return (
    <div
      data-testid="answer-evidence-preview"
      role="group"
      aria-label={`Sources found so far, ${visibleSources.length}. Not yet numbered — the answer decides the final list.`}
      className="answer-sources-arriving flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {visibleSources.map((source) => {
        const title = cleanDisplayTitle(source.title);
        // Freshness, not the section heading. A section heading is orientation a
        // reader gets anyway once the card is opened; whether the document is
        // still current is the one thing that decides whether it should be
        // trusted at all, and this is a clinical reference tool. Read through the
        // same helper the arrived answer's rail uses, so the wait and the answer
        // never disagree about a document's status.
        const status = sourceStatusShortLabel(normalizeSourceMetadata(source.source_metadata));
        return (
          <Link
            key={`${source.document_id}:${source.id}`}
            href={sourceResultHref(source)}
            data-testid="answer-evidence-preview-source"
            aria-label={`Open source found so far: ${title}, page ${source.page_number ?? "unknown"}, ${status}`}
            // No `--stagger-index`: the cascade is carried by mount timing now, not by an
            // animation delay. Each card animates the moment it appears, so keeping an index
            // here would delay it a second time and the last card would arrive twice as late
            // as the pacing intends. The default `var(--stagger-index, 0)` is what we want.
            className={cn(
              "stagger-item inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl border border-[color:var(--border)]",
              "bg-[color:var(--surface-raised)] px-2.5 text-left transition",
              "hover:border-[color:var(--border-strong)] hover:shadow-[var(--e1)]",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--focus)]",
            )}
          >
            <span
              aria-hidden="true"
              className="grid h-5 min-w-5 place-items-center rounded-md border border-[color:var(--border)] bg-[color:var(--surface-subtle)] text-3xs font-bold text-[color:var(--text-muted)] forced-colors:border-[CanvasText]"
            >
              &bull;
            </span>
            <span className="min-w-0">
              <span className="block max-w-40 truncate text-2xs font-semibold leading-4 text-[color:var(--text-heading)]">
                {title}
              </span>
              <span className="block text-3xs leading-4 text-[color:var(--text-muted)]">
                <span className="nums">p.{source.page_number ?? "n/a"}</span>
                {` · ${status}`}
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}
