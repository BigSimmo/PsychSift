"use client";

import { Info, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { cn } from "@/components/ui-primitives";
import { announce } from "@/components/ui/live-announcer";
import { canRestoreFocusTo, isTopmostSheet, popSheet, pushSheet, updateSheetRoot } from "@/components/ui/sheet-focus";
import { MissingValue } from "@/components/ui/missing-value";
import { OverlayPortal } from "@/components/ui/overlay-root";
import { clinicalToolLocked, useClinicalToolAccess } from "@/components/mode-kit/use-clinical-tool-access";

import { domainLabels, type CalculatorFixture } from "./calculator-fixtures";
import {
  CalculatorItems,
  ScoreBandBar,
  SeverityPill,
  deriveCalculator,
  focusRing,
  progressLabel,
  type AnswerMap,
} from "./calculator-ui";
import { NextActionsPanel, ScorePanel } from "./search-detail";

/** How long answers must settle before the running score is announced. */
const SCORE_ANNOUNCEMENT_DELAY_MS = 700;

/**
 * Popup variant of the search flow: the individual calculator opens as a
 * modal dialog on desktop and a bottom sheet on phones, keeping the search
 * page in place underneath. Uses the app's modal layer (z-100) and the
 * sheet-up / dialog-rise motion tokens.
 */
export interface CalculatorSheetProps {
  calc: CalculatorFixture;
  answers: AnswerMap;
  onAnswersChange: (next: AnswerMap) => void;
  onClose: () => void;
  sheetId?: string;
  isOpen?: boolean;
}

export function CalculatorSheet({
  calc,
  answers,
  onAnswersChange,
  onClose,
  sheetId,
  isOpen = true,
}: CalculatorSheetProps) {
  // Signed out (or a session that just expired), no score from earlier answers may show, and the
  // answers are cleared so the next person at a shared workstation cannot see them.
  const access = useClinicalToolAccess();
  const scoringLocked = access !== "allowed";
  const accessDenied = clinicalToolLocked(access);
  const hasAnswers = Object.keys(answers).length > 0;
  useEffect(() => {
    // A pending verification hides the draft but must not erase it. Clear it only
    // when sign-in or the health professional declaration is actually denied.
    if (accessDenied && hasAnswers) onAnswersChange({});
  }, [accessDenied, hasAnswers, onAnswersChange]);
  const derived = deriveCalculator(calc, scoringLocked ? {} : answers);
  // The pinned strip below changes after every answer but is only visible. Say
  // the same score, band and progress through the shared announcer instead, once
  // a quick run of answers settles, so a screen-reader user need not leave the
  // item they are on to learn where the instrument stands.
  const scoreAnnouncement = derived.started
    ? `${calc.abbrev} score ${derived.score} of ${calc.maxScore}, ${derived.result.label}. ${progressLabel(derived)}.`
    : null;
  const lastScoreAnnouncement = useRef<{ calcId: string; text: string | null }>({
    calcId: calc.id,
    text: scoreAnnouncement,
  });
  useEffect(() => {
    const last = lastScoreAnnouncement.current;
    // Opening a scale, or switching to another in place, is not a change to announce.
    if (last.calcId !== calc.id || scoreAnnouncement === null) {
      lastScoreAnnouncement.current = { calcId: calc.id, text: scoreAnnouncement };
      return;
    }
    if (!isOpen || scoreAnnouncement === last.text) return;
    const timer = window.setTimeout(() => {
      lastScoreAnnouncement.current = { calcId: calc.id, text: scoreAnnouncement };
      announce(scoreAnnouncement);
    }, SCORE_ANNOUNCEMENT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [calc.id, isOpen, scoreAnnouncement]);
  const internalSheetId = useId();
  const effectiveSheetId = sheetId ?? internalSheetId;
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  // The portal host can arrive a render after the sheet opens (OverlayPortal's fallback
  // host), so the stack and focus effects wait for the panel itself.
  const [dialogNode, setDialogNode] = useState<HTMLDivElement | null>(null);
  const attachDialog = (node: HTMLDivElement | null) => {
    dialogRef.current = node;
    setDialogNode(node);
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  const answerScrollRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const Icon = calc.icon;

  // A backdrop click discards the whole assessment, and in the centred-dialog
  // layout the scroll body's bottom clip boundary IS the panel's bottom edge,
  // with the backdrop immediately beyond it (36px of it at 1440x900, 32px at
  // 1024x800). So a 48px option chip left half-clipped at that edge has its
  // centre as little as 2px inside the backdrop. Measured at 1440x900: a chip
  // showing 22 of its 48px answered a click at its own centre by discarding a
  // part-finished PHQ-9 — three entered answers gone, no confirmation, nothing
  // to undo (#EKB6XR). Phones are immune only because the sheet is `items-end`
  // and full-bleed, so there is no backdrop below the panel to miss onto.
  //
  // The geometry cannot be fixed by resizing: the chips are already at the
  // repo's 48px tap-target floor and must stay there. Guarding the consequence
  // is smaller than reserving space, costs no layout, and also covers a stray
  // backdrop click anywhere rather than only at that one edge.
  //
  // Keep the pointer shortcut while nothing has been entered — that is the case
  // it exists for — and stop it discarding work once there is any. The header
  // button and Escape remain the two deliberate exits, so focus moves to the
  // named close rather than leaving the click silently inert.
  const dismissFromBackdrop = () => {
    if (derived.started) {
      closeRef.current?.focus();
      return;
    }
    onClose();
  };

  useEffect(() => {
    if (!isOpen || !dialogNode) return;
    pushSheet(effectiveSheetId, dialogNode);
    updateSheetRoot(effectiveSheetId, dialogNode);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isTopmostSheet(effectiveSheetId)) {
        event.preventDefault();
        onCloseRef.current();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      updateSheetRoot(effectiveSheetId, null);
      popSheet(effectiveSheetId);
    };
  }, [effectiveSheetId, isOpen, dialogNode]);

  // Save the opener, move focus into the dialog, and restore on close.
  const dialogAttached = dialogNode !== null;
  useEffect(() => {
    if (!isOpen || !dialogAttached) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      const target = previousFocusRef.current;
      if (target && target.isConnected && typeof target.focus === "function" && canRestoreFocusTo(target)) {
        target.focus();
      }
      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => {
          if (target && target.isConnected && typeof target.focus === "function" && canRestoreFocusTo(target)) {
            target.focus();
          }
        });
      }
    };
  }, [isOpen, dialogAttached]);

  // Switching calculators in place keeps this sheet mounted, so reset its scroll
  // on calc change — otherwise the next one opens at the prior sheet's offset
  // (e.g. partway down the related-content rows) instead of its indication.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    answerScrollRef.current?.scrollTo({ top: 0 });
  }, [calc.id]);

  // Trap Tab / Shift+Tab within the dialog so focus can't reach the page behind.
  const trapTab = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const root = dialogRef.current;
    if (!root) return;
    const focusables = Array.from(
      root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(
      (element) =>
        element.tabIndex !== -1 &&
        (element.offsetParent !== null || element === document.activeElement) &&
        element.getAttribute("aria-hidden") !== "true" &&
        !element.closest('[aria-hidden="true"], [inert]'),
    );
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    const currentIndex = active ? focusables.indexOf(active) : -1;
    if (currentIndex === -1) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!isOpen) return null;

  return (
    // Portalled into the modal layer like every Sheet, so a sheet opened from inside
    // this one (the Terms prompt behind "Review the Terms", D26-07) paints above it.
    // In the page it shared the modal rung but painted over the overlay root.
    <OverlayPortal layer="modal" name={`${calc.abbrev} calculator`}>
      <div
        ref={attachDialog}
        role="dialog"
        aria-modal="true"
        aria-label={`${calc.abbrev} calculator`}
        onKeyDown={trapTab}
        className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-6 print:static print:inset-auto print:block print:p-0"
      >
        {/* The backdrop is a click-to-close LAYER, not a second control. It was a
            `<button aria-label="Close calculator">`, which put two elements
            answering to the name "Close" in one dialog — and because it is
            `absolute inset-0` it also spans BEHIND the panel, so which one a
            "Close" lookup or a stray click reached was decided by DOM order alone
            (#EKB6XR). Presentational and aria-hidden now: the header button is the
            dialog's one named close, Escape is the keyboard route, and this stays
            the pointer shortcut it always was — but only while the sheet is
            unstarted; see `dismissFromBackdrop` above for why.

            Both layers carry an explicit rung from the ladder rather than relying
            on paint order — `--z-overlay` (80) under `--z-modal` (100) — so the
            panel sits above the sheet of glass that covers the whole viewport. */}
        <div
          aria-hidden="true"
          data-testid="calculator-sheet-backdrop"
          onClick={dismissFromBackdrop}
          className="absolute inset-0 z-[80] animate-overlay-in bg-[color:var(--neutral-950)]/55 backdrop-blur-[2px] print:hidden"
        />
        <div className="relative z-[100] flex max-h-[calc(100dvh-max(0.75rem,var(--safe-area-top))-var(--keyboard-height,0px))] w-full animate-sheet-up flex-col overflow-hidden rounded-t-xl border border-[color:var(--border-strong)] bg-[color:var(--background)] pb-[env(safe-area-inset-bottom,0px)] shadow-[var(--shadow-lux)] sm:max-h-[92dvh] sm:max-w-3xl sm:animate-dialog-rise sm:rounded-xl sm:pb-0 print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:pb-0 print:shadow-none">
          <header className="modal-landscape-container grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-[color:var(--border)] bg-[color:var(--surface)] py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-md border border-[color:var(--clinical-accent-border)] bg-[color:var(--clinical-accent-soft)] text-[color:var(--clinical-accent)]">
              <Icon className="size-icon-md" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h2 className="text-base font-extrabold leading-6 text-[color:var(--text-heading)]">{calc.abbrev}</h2>
                <span className="hidden truncate text-2xs font-semibold text-[color:var(--text-muted)] sm:inline">
                  {calc.name}
                </span>
              </div>
              <p className="truncate text-2xs font-semibold text-[color:var(--text-muted)]">
                {domainLabels[calc.domain]} · {calc.items.length} items · {calc.timeEstimate}
              </p>
            </div>
            {derived.started ? (
              <span className="hidden items-center gap-2 sm:inline-flex [@media(max-height:30rem)]:hidden!">
                <span className="font-mono text-base font-extrabold tabular-nums text-[color:var(--text-heading)]">
                  {derived.score}
                </span>
                <SeverityPill tone={derived.result.tone} label={derived.result.label} />
              </span>
            ) : (
              <span aria-hidden="true" />
            )}
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={cn(
                "grid size-tap place-items-center rounded-lg border border-[color:var(--border)] bg-[color:var(--surface)] text-[color:var(--text-muted)] transition hover:border-[color:var(--border-strong)] hover:text-[color:var(--text)] print:hidden",
                focusRing,
              )}
            >
              <X className="size-icon-md" aria-hidden="true" />
            </button>
          </header>

          <div
            ref={scrollRef}
            data-testid="calculator-sheet-content"
            className="flex min-h-0 flex-1 flex-col overscroll-contain [@media(max-height:30rem)]:overflow-y-auto print:block print:overflow-visible"
          >
            {/* Keep the score and its caveat together. In short viewports the strip
              scrolls with the questions so enlarged text cannot consume the entire
              answer area; taller viewports retain the pinned running summary. */}
            <div className="modal-landscape-container grid shrink-0 gap-1.5 border-b border-[color:var(--border)] bg-[color:var(--surface-glass)] py-2.5 backdrop-blur-md">
              <div className="flex items-center justify-between gap-2">
                {/* Unstarted is not a missing score: no score exists yet, so the fraction has no numerator. The scale's own
                  endpoints stay visible in the ScoreBandBar directly below. */}
                {derived.started ? (
                  <span className="font-mono text-lg font-extrabold tabular-nums text-[color:var(--text-heading)]">
                    {derived.score}
                    <span className="text-sm-minus font-bold text-[color:var(--text-muted)]"> / {calc.maxScore}</span>
                  </span>
                ) : (
                  <MissingValue reason="not_yet_calculated" />
                )}
                <span className="flex items-center gap-2">
                  <span className="text-2xs font-semibold text-[color:var(--text-muted)]">
                    {progressLabel(derived)}
                  </span>
                  <SeverityPill
                    tone={derived.result.tone}
                    label={derived.started ? derived.result.label : "Not started"}
                  />
                </span>
              </div>
              <ScoreBandBar calc={calc} score={derived.score} started={derived.started} />
              {/* The scope line belongs with the score, rather than only in ScorePanel
                at the foot of the questions. `caution` is set on one of the five released instruments, and the
                catalogue's "Scores support clinical judgement" note is on the page
                behind this modal, so without this the number and its label are the
                only things in view at the moment they are read. */}
              <p className="text-2xs font-medium leading-4 text-[color:var(--text-muted)]">
                Clinical reference — not validated decision support. Confirm scoring and interpretation against the
                source instrument.
              </p>
            </div>

            <div
              ref={answerScrollRef}
              className="modal-landscape-container grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain py-4 [@media(max-height:30rem)]:flex-none [@media(max-height:30rem)]:overflow-visible print:block print:overflow-visible print:space-y-4"
            >
              <p className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 rounded-lg border border-[color:var(--info-border)] bg-[color:var(--info-soft)] p-2.5 text-sm-minus font-semibold leading-5 text-[color:var(--info)]">
                <Info className="mt-0.5 size-icon-md shrink-0" aria-hidden="true" />
                {calc.indication}
              </p>
              {calc.caution ? (
                <p className="text-2xs font-semibold leading-4 text-[color:var(--warning)]">{calc.caution}</p>
              ) : null}

              <CalculatorItems calc={calc} answers={answers} onAnswersChange={onAnswersChange} />

              <NextActionsPanel calc={calc} derived={derived} />

              <ScorePanel calc={calc} derived={derived} onReset={() => onAnswersChange({})} />
            </div>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
