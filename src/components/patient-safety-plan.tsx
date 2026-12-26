"use client";

import {
  Activity,
  Anchor,
  Check,
  CheckCheck,
  ChevronRight,
  ClipboardCopy,
  Heart,
  Users,
  HandHelping,
  Phone,
  PhoneCall,
  Plus,
  Printer,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { canNavigateBack } from "@/components/contextual-back-link";
import { NavigationBackButton } from "@/components/navigation-back-button";
import { announce } from "@/components/ui/live-announcer";
import { appModeHomeHref } from "@/lib/app-modes";
import { WA_CRISIS_CONTACTS } from "@/lib/crisis-contacts";
import { registerNavigationGuard } from "@/lib/navigation-guards";
import {
  cn,
  clinicalDivider,
  eyebrowText,
  fieldLabel,
  fieldControlPlain,
  ignoreUnavailableActivation,
  panelSubtle,
  primaryControl,
  toneNeutral,
  toneSuccess,
} from "@/components/ui-primitives";

/*
 * Patient Safety Plan generator — Tools-page clinical tool.
 *
 * A clinician builds an evidence-based safety plan *with* the patient (the
 * Stanley-Brown Safety Planning Intervention, six prioritised steps), and a
 * live patient-facing preview updates as they type — ready to print, save as
 * PDF, or hand over. Working content stays in this mounted browser component;
 * the app neither stores it nor sends it to a server. Copy and print are
 * explicit user-directed exports. Plans start blank; "Load example" can demo
 * the layout with sample content that stays non-shareable until edited.
 * Australian English + AU crisis resources throughout, per the PsychSift
 * (en-AU) voice. All chrome is token-driven so light/dark, reduced-motion and
 * forced-colors follow the shared design system.
 */

// Every crisis number here is read from the one shared module (@/lib/crisis-contacts)
// rather than retyped, so a number can never drift between this tool, the Care Plan
// mockups, and any other surface that prints it. Looked up by id, not array index, so
// a later reorder of WA_CRISIS_CONTACTS cannot silently swap which number prints where.
function crisisContact(id: (typeof WA_CRISIS_CONTACTS)[number]["id"]) {
  const contact = WA_CRISIS_CONTACTS.find((candidate) => candidate.id === id);
  if (!contact) throw new Error(`missing crisis contact ${id}`);
  return contact;
}
const LEAVE_PLAN_PROMPT = "Leave this safety plan? Your entries are only in this browser tab and will be lost.";

/** Marks the extra history entry that holds Back on this page while the plan has entries. */
const PLAN_SENTINEL_KEY = "__psychsiftSafetyPlanGuard";
// A sentinel is valid only within the document that created it. This prevents a
// browser reload or restored tab from treating a leftover marker as a Back traversal.
const PLAN_DOCUMENT_ID = Math.random().toString(36).slice(2);

function hasPlanSentinel(): boolean {
  const state: unknown = window.history.state;
  return typeof state === "object" && state !== null && PLAN_SENTINEL_KEY in state;
}

function onPlanSentinel(): boolean {
  if (!hasPlanSentinel()) return false;
  const marker: unknown = (window.history.state as Record<string, unknown>)[PLAN_SENTINEL_KEY];
  return (
    typeof marker === "object" && marker !== null && "documentId" in marker && marker.documentId === PLAN_DOCUMENT_ID
  );
}

/**
 * Push the sentinel with the current entry's state, so Next's App Router keeps its own
 * history state (`__NA` and the tree) and, with no URL given, never navigates.
 */
function pushPlanSentinel(hadHistoryBefore: boolean) {
  const state: unknown = window.history.state;
  const base = typeof state === "object" && state !== null ? state : {};
  window.history.pushState({ ...base, [PLAN_SENTINEL_KEY]: { documentId: PLAN_DOCUMENT_ID, hadHistoryBefore } }, "");
}

/**
 * Whether there was a page before the plan's own entry, as recorded when the sentinel was
 * pushed. Checking history again from the sentinel would always say yes, because the plan's
 * own entry sits behind it. Null when this is not a sentinel.
 */
function sentinelHadHistoryBefore(): boolean | null {
  if (!hasPlanSentinel()) return null;
  const marker: unknown = (window.history.state as Record<string, unknown>)[PLAN_SENTINEL_KEY];
  return typeof marker === "object" && marker !== null && "hadHistoryBefore" in marker
    ? marker.hadHistoryBefore === true
    : true;
}

/**
 * Step back off a leftover sentinel, once, so the next Back reaches the page before this one
 * instead of re-showing this page. The marker is taken off first, so a second call before the
 * traversal lands (React's development double effects) does nothing.
 */
function dropPlanSentinel() {
  if (!onPlanSentinel()) return;
  const rest = { ...(window.history.state as Record<string, unknown>) };
  delete rest[PLAN_SENTINEL_KEY];
  window.history.replaceState(rest, "");
  window.history.back();
}

const EMERGENCY_CONTACT = crisisContact("SYN-CRISIS-CONTACT-001");
const MHERL_METRO_CONTACT = crisisContact("SYN-CRISIS-CONTACT-002");
const MHERL_PEEL_CONTACT = crisisContact("SYN-CRISIS-CONTACT-003");
const RURALLINK_CONTACT = crisisContact("SYN-CRISIS-CONTACT-004");
const LIFELINE_CONTACT = crisisContact("SYN-CRISIS-CONTACT-005");
const SCBS_CONTACT = crisisContact("SYN-CRISIS-CONTACT-006");
const THIRTEEN_YARN_CONTACT = crisisContact("SYN-CRISIS-CONTACT-007");
const WA_REGIONAL_CRISIS_CONTACTS = [MHERL_METRO_CONTACT, MHERL_PEEL_CONTACT, RURALLINK_CONTACT];

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--focus)]";

/** How long Undo stays after Clear the plan (design audit D26-24). */
export const SAFETY_PLAN_UNDO_MS = 10_000;

const softButton = cn(
  "inline-flex min-h-tap items-center justify-center gap-2 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-raised)] px-3 text-sm-minus font-bold text-[color:var(--text-muted)] shadow-[var(--shadow-inset)] transition hover:border-[color:var(--border-strong)] hover:text-[color:var(--text)]",
  focusRing,
);

type StepKind = "list" | "contact";
type StepKey = "warning" | "coping" | "people" | "support" | "professional" | "environment";

type Entry = { id: string; primary: string; secondary?: string };

interface StepDef {
  key: StepKey;
  step: number;
  icon: LucideIcon;
  /** Clinician-facing card title in the builder. */
  builderTitle: string;
  /** Patient-facing, first-person title in the plan. */
  patientTitle: string;
  /** Short guidance for the clinician. */
  helper: string;
  kind: StepKind;
  primaryPlaceholder: string;
  secondaryPlaceholder?: string;
  emptyHint: string;
}

const STEPS: StepDef[] = [
  {
    key: "warning",
    step: 1,
    icon: Activity,
    builderTitle: "Warning signs",
    patientTitle: "Signs a tough time might be building",
    helper: "Thoughts, feelings, images or situations that come up before a crisis.",
    kind: "list",
    primaryPlaceholder: "e.g. Not sleeping for a couple of nights",
    emptyHint: "We’ll list these together.",
  },
  {
    key: "coping",
    step: 2,
    icon: Anchor,
    builderTitle: "Things I can do on my own",
    patientTitle: "Things I can do on my own to settle",
    helper: "Internal coping strategies — no one else needed. Grounding, movement, distraction.",
    kind: "list",
    primaryPlaceholder: "e.g. Slow breathing — 4 in, 6 out",
    emptyHint: "Add a few calming strategies.",
  },
  {
    key: "people",
    step: 3,
    icon: Users,
    builderTitle: "People & places that help me feel calm",
    patientTitle: "People and places that take my mind off things",
    helper: "Social settings and company that distract — not for asking for help yet.",
    kind: "list",
    primaryPlaceholder: "e.g. Sit in the local library",
    emptyHint: "Add people or places that help.",
  },
  {
    key: "support",
    step: 4,
    icon: HandHelping,
    builderTitle: "People I can ask for help",
    patientTitle: "People I can reach out to for support",
    helper: "Trusted people the patient would talk to when struggling. Add how to reach them.",
    kind: "contact",
    primaryPlaceholder: "Name & relationship",
    secondaryPlaceholder: "Phone or how to reach them",
    emptyHint: "Add at least one trusted person.",
  },
  {
    key: "professional",
    step: 5,
    icon: Stethoscope,
    builderTitle: "Professionals & crisis lines",
    patientTitle: "Professionals and services I can call",
    helper: "Clinician, crisis team and 24/7 lines. Confirm the numbers for your service.",
    kind: "contact",
    primaryPlaceholder: "Service or clinician",
    secondaryPlaceholder: "Phone / hours",
    emptyHint: "Add clinical contacts and a 24/7 line.",
  },
  {
    key: "environment",
    step: 6,
    icon: ShieldCheck,
    builderTitle: "Making my space safer",
    patientTitle: "Making my space safer",
    helper: "Means-safety steps — put time and distance between the patient and anything harmful.",
    kind: "list",
    primaryPlaceholder: "e.g. A friend holds my medication",
    emptyHint: "Agree practical means-safety steps.",
  },
];

/**
 * A step counts as complete when it has entries — and for the two contact steps,
 * only when every listed contact also has a reach method (the secondary field).
 * This stops a plan being finalised or shared with support/crisis contacts that
 * have a name but no phone or way to reach them in a crisis.
 */
function isStepComplete(step: StepDef, rows: Entry[]): boolean {
  if (rows.length === 0) return false;
  if (step.kind === "contact") return rows.every((row) => (row.secondary ?? "").trim() !== "");
  return true;
}

const SEED: Record<StepKey, Entry[]> = {
  warning: [
    { id: "w1", primary: "Not sleeping for a couple of nights" },
    { id: "w2", primary: "Withdrawing from friends and letting messages pile up" },
    { id: "w3", primary: "Thoughts that people would be better off without me" },
    { id: "w4", primary: "Drinking more than usual" },
  ],
  coping: [
    { id: "c1", primary: "Walk around the block with music on" },
    { id: "c2", primary: "Cold water on my face, then slow breathing (4 in, 6 out)" },
    { id: "c3", primary: "Make a cup of tea and step out into the garden" },
  ],
  people: [
    { id: "p1", primary: "Text my sister and sit with her" },
    { id: "p2", primary: "Take Biscuit to the dog park" },
    { id: "p3", primary: "Work in the local library where it’s quiet" },
  ],
  support: [
    { id: "s1", primary: "Priya — my sister", secondary: "0400 000 000" },
    { id: "s2", primary: "Jordan — close friend", secondary: "0400 111 222" },
  ],
  professional: [
    { id: "pr1", primary: "Dr Nguyen — GP", secondary: "Rosewood Clinic · (02) 0000 0000" },
    { id: "pr2", primary: "Community mental health crisis team", secondary: "1800 000 000 · 24/7" },
    { id: "pr3", primary: "Lifeline", secondary: "13 11 14 · 24/7" },
  ],
  environment: [
    { id: "e1", primary: "Priya keeps my medication and hands it out weekly" },
    { id: "e2", primary: "Leave anything I could misuse with a mate for now" },
    { id: "e3", primary: "Skip alcohol on the days I’m feeling low" },
  ],
};

const SEED_REASONS: Entry[] = [
  { id: "r1", primary: "My dog, Biscuit" },
  { id: "r2", primary: "Finishing my apprenticeship" },
  { id: "r3", primary: "The camping trip with mates in spring" },
  { id: "r4", primary: "Being there for my niece" },
];

// Production default: a fresh plan starts blank so no sample/placeholder content
// (including the non-working example crisis numbers) can reach a printed handover.
// "Load example" restores SEED for demos/training but keeps the plan non-shareable
// (example watermark, Finalise disabled) until every seeded row is removed/replaced.
const EMPTY_ENTRIES: Record<StepKey, Entry[]> = {
  warning: [],
  coping: [],
  people: [],
  support: [],
  professional: [],
  environment: [],
};

const SEED_ENTRY_IDS = new Set([
  ...Object.values(SEED).flatMap((rows) => rows.map((entry) => entry.id)),
  ...SEED_REASONS.map((entry) => entry.id),
]);

function planContainsSeedEntries(entries: Record<StepKey, Entry[]>, reasons: Entry[]): boolean {
  for (const rows of Object.values(entries)) {
    for (const entry of rows) {
      if (SEED_ENTRY_IDS.has(entry.id)) return true;
    }
  }
  return reasons.some((entry) => SEED_ENTRY_IDS.has(entry.id));
}

/* ---------- small building blocks ---------- */

function AddRow({
  kind,
  label,
  namePrefix,
  primaryPlaceholder,
  secondaryPlaceholder,
  onAdd,
  onDraftDirtyChange,
}: {
  kind: StepKind;
  /** The step's own name. The example placeholders are hints, never the field's name. */
  label: string;
  namePrefix?: string;
  primaryPlaceholder: string;
  secondaryPlaceholder?: string;
  onAdd: (primary: string, secondary?: string) => void;
  onDraftDirtyChange?: (dirty: boolean) => void;
}) {
  const autoId = useId();
  const primaryId = namePrefix ? `spg-${namePrefix}-primary` : `spg-primary-${autoId}`;
  const secondaryId = namePrefix ? `spg-${namePrefix}-secondary` : `spg-secondary-${autoId}`;
  const [primary, setPrimary] = useState("");
  const [secondary, setSecondary] = useState("");
  const draftIsDirty = useCallback(
    (nextPrimary: string, nextSecondary: string) => nextPrimary.trim() !== "" || nextSecondary.trim() !== "",
    [],
  );

  const submit = () => {
    const trimmed = primary.trim();
    if (!trimmed) return;
    onAdd(trimmed, secondary.trim() || undefined);
    setPrimary("");
    setSecondary("");
    onDraftDirtyChange?.(false);
  };

  return (
    <div className={cn("grid gap-2", kind === "contact" && "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]")}>
      <input
        id={primaryId}
        name={primaryId}
        value={primary}
        onChange={(event) => {
          const nextPrimary = event.target.value;
          setPrimary(nextPrimary);
          onDraftDirtyChange?.(draftIsDirty(nextPrimary, secondary));
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={primaryPlaceholder}
        aria-label={kind === "contact" ? `${label}: ${primaryPlaceholder}` : `${label}: new entry`}
        // Kept from autofill, spelling and grammar extensions, like the other note fields (privacy audit CA-08).
        autoComplete="off"
        spellCheck={false}
        data-gramm="false"
        data-enable-grammarly="false"
        className={cn(fieldControlPlain, "min-h-tap")}
      />
      {kind === "contact" ? (
        <input
          id={secondaryId}
          name={secondaryId}
          value={secondary}
          onChange={(event) => {
            const nextSecondary = event.target.value;
            setSecondary(nextSecondary);
            onDraftDirtyChange?.(draftIsDirty(primary, nextSecondary));
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={secondaryPlaceholder}
          aria-label={`${label}: ${secondaryPlaceholder}`}
          autoComplete="off"
          spellCheck={false}
          data-gramm="false"
          data-enable-grammarly="false"
          className={cn(fieldControlPlain, "min-h-tap")}
        />
      ) : null}
      <button
        type="button"
        onClick={submit}
        aria-label={`Add to ${label}`}
        className={cn(
          "inline-flex min-h-tap items-center justify-center gap-1.5 rounded-lg border border-dashed border-[color:var(--border-strong)] bg-[color:var(--surface-subtle)] px-3 text-sm-minus font-bold text-[color:var(--text-muted)] transition hover:border-[color:var(--clinical-accent-border)] hover:text-[color:var(--clinical-accent)]",
          kind === "list" && "justify-self-start",
          focusRing,
        )}
      >
        <Plus className="size-icon-sm" aria-hidden="true" />
        Add
      </button>
    </div>
  );
}

/**
 * How many entries a step holds. Drawn as a quiet tinted number, not a bordered
 * box, so it reads as a count rather than a field to type into (design
 * follow-up 15 Oct 2026). The number alone is hidden from screen readers; they
 * hear it with its noun ("0 entries").
 */
function StepCount({ count, noun }: { count: number; noun: readonly [string, string] }) {
  return (
    <span
      data-testid="safety-plan-step-count"
      className="inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[color:var(--surface-inset)] px-2 text-xs font-bold tabular-nums text-[color:var(--text-muted)]"
    >
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{`${count} ${count === 1 ? noun[0] : noun[1]}`}</span>
    </span>
  );
}

function EntryChip({ entry, kind, onRemove }: { entry: Entry; kind: StepKind; onRemove: () => void }) {
  return (
    <li
      className={cn(
        "group grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-2 shadow-[var(--shadow-inset)]",
      )}
    >
      <div className="min-w-0">
        <p className="text-sm-minus font-semibold leading-5 text-[color:var(--text-heading)]">{entry.primary}</p>
        {kind === "contact" && entry.secondary ? (
          <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-2xs font-bold tabular-nums text-[color:var(--clinical-accent)]">
            <Phone className="size-icon-xs" aria-hidden="true" />
            {entry.secondary}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove “${entry.primary}”`}
        data-safety-plan-remove
        className={cn(
          "relative grid size-7 place-items-center rounded-md text-[color:var(--decoration-soft)] transition hover:bg-[color:var(--danger-soft)] hover:text-[color:var(--danger)] before:absolute before:-inset-2.5 before:content-['']",
          focusRing,
        )}
      >
        <X className="size-icon-sm" aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * The remove button a reader pressed unmounts with its entry, so focus would
 * fall to the top of the page. Land it on the entry that took its place, else
 * the one before, else the step's add field, and say the entry went.
 */
function useRemovalFocus(count: number, fallbackId: string) {
  const listRef = useRef<HTMLUListElement>(null);
  const pendingIndex = useRef<number | null>(null);
  useEffect(() => {
    const index = pendingIndex.current;
    if (index === null) return;
    pendingIndex.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>("[data-safety-plan-remove]");
    const target = buttons?.[Math.min(index, buttons.length - 1)] ?? document.getElementById(fallbackId);
    target?.focus();
  }, [count, fallbackId]);
  const removing = useCallback((index: number) => {
    pendingIndex.current = index;
    // The entry's own words are not read back: the shared live region outlives the plan.
    announce("Entry removed.");
  }, []);
  return { listRef, removing };
}

function StepBuilderCard({
  def,
  entries,
  onAdd,
  onRemove,
  onDraftDirtyChange,
}: {
  def: StepDef;
  entries: Entry[];
  onAdd: (primary: string, secondary?: string) => void;
  onRemove: (id: string) => void;
  onDraftDirtyChange: (dirty: boolean) => void;
}) {
  const Icon = def.icon;
  const filled = isStepComplete(def, entries);
  const { listRef, removing } = useRemovalFocus(entries.length, `spg-${def.key}-primary`);

  return (
    <section
      className={cn(panelSubtle, "grid content-start gap-3 p-4")}
      aria-label={`Step ${def.step}: ${def.builderTitle}`}
    >
      <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-[color:var(--clinical-accent-border)] bg-[color:var(--clinical-accent-soft)] text-[color:var(--clinical-accent)]">
          <Icon className="size-icon-md" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-2xs font-bold tabular-nums text-[color:var(--text-muted)]">
              Step {def.step}
            </span>
            {filled ? (
              <span
                className={cn(
                  "inline-flex size-4 place-items-center items-center justify-center rounded-full text-[color:var(--success)]",
                )}
                aria-hidden="true"
              >
                <CheckCheck className="size-icon-xs" aria-hidden="true" />
              </span>
            ) : null}
          </div>
          <h3 className="text-sm font-extrabold leading-5 text-[color:var(--text-heading)]">{def.builderTitle}</h3>
          <p className="mt-0.5 text-2xs font-medium leading-4 text-[color:var(--text-muted)]">{def.helper}</p>
        </div>
        <StepCount count={entries.length} noun={["entry", "entries"]} />
      </header>

      {entries.length ? (
        <ul ref={listRef} className="grid gap-1.5">
          {entries.map((entry, index) => (
            <EntryChip
              key={entry.id}
              entry={entry}
              kind={def.kind}
              onRemove={() => {
                removing(index);
                onRemove(entry.id);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-[color:var(--border-strong)] bg-[color:var(--surface-inset)] px-3 py-2 text-2xs font-semibold text-[color:var(--text-muted)]">
          {def.emptyHint}
        </p>
      )}

      <AddRow
        kind={def.kind}
        label={def.builderTitle}
        namePrefix={def.key}
        primaryPlaceholder={def.primaryPlaceholder}
        secondaryPlaceholder={def.secondaryPlaceholder}
        onAdd={onAdd}
        onDraftDirtyChange={onDraftDirtyChange}
      />
    </section>
  );
}

/* ---------- patient-facing preview ---------- */

function PreviewStep({ def, entries }: { def: StepDef; entries: Entry[] }) {
  const Icon = def.icon;
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-[color:var(--clinical-accent-border)] bg-[color:var(--clinical-accent-soft)] font-mono text-sm font-extrabold tabular-nums text-[color:var(--clinical-accent)]">
        {def.step}
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <Icon className="size-icon-sm text-[color:var(--clinical-accent)]" aria-hidden="true" />
          <h3 className="text-sm-minus font-extrabold leading-5 text-[color:var(--text-heading)]">
            {def.patientTitle}
          </h3>
        </div>
        {entries.length ? (
          <ul className="mt-1.5 grid gap-1">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 text-sm-minus leading-5 text-[color:var(--text)]"
              >
                <span
                  aria-hidden="true"
                  className="mt-2 inline-block size-1.5 shrink-0 rounded-full bg-[color:var(--clinical-accent)]"
                />
                <span className="min-w-0 font-medium">
                  {entry.primary}
                  {def.kind === "contact" && entry.secondary ? (
                    <span className="ml-1.5 font-mono text-2xs font-bold tabular-nums text-[color:var(--clinical-accent)]">
                      {entry.secondary}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-2xs font-semibold italic leading-4 text-[color:var(--text-muted)]">
            To be completed together.
          </p>
        )}
      </div>
    </li>
  );
}

/* ---------- root ---------- */

export function PatientSafetyPlan() {
  const router = useRouter();
  const [entries, setEntries] = useState<Record<StepKey, Entry[]>>(EMPTY_ENTRIES);
  const [reasons, setReasons] = useState<Entry[]>([]);
  const { listRef: reasonListRef, removing: removingReason } = useRemovalFocus(reasons.length, "spg-reasons-primary");
  const [planDate, setPlanDate] = useState("");
  const [mobileTab, setMobileTab] = useState<"build" | "preview">("build");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [finalised, setFinalised] = useState(false);
  // The plan as it was before Clear the plan, held in memory for Undo only (D26-24). Like the plan
  // itself it is never stored, and it goes when the Undo window closes or the page unmounts.
  const [clearedPlan, setClearedPlan] = useState<{
    entries: Record<StepKey, Entry[]>;
    reasons: Entry[];
    planDate: string;
    finalised: boolean;
  } | null>(null);
  const finaliseUnavailableId = useId();
  const [draftDirtyByRow, setDraftDirtyByRow] = useState<Record<string, boolean>>({});
  // Per-instance id counter — avoids a module-level mutable that would persist
  // across remounts; ids only need to be unique within this mounted plan.
  const uidRef = useRef(0);
  const copiedResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const uid = useCallback((prefix: string) => `${prefix}-live-${uidRef.current++}`, []);

  // Clear the copy-feedback timer on unmount so jsdom teardown / remount cannot
  // fire setState after the environment tears down (`window is not defined`).
  // Also flip mountedRef so a late clipboard await cannot schedule feedback.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copiedResetRef.current != null) {
        clearTimeout(copiedResetRef.current);
        copiedResetRef.current = null;
      }
    };
  }, []);

  const addEntry = useCallback(
    (key: StepKey, primary: string, secondary?: string) => {
      setEntries((prev) => ({ ...prev, [key]: [...prev[key], { id: uid(key), primary, secondary }] }));
      setFinalised(false);
    },
    [uid],
  );

  const removeEntry = useCallback((key: StepKey, id: string) => {
    setEntries((prev) => ({ ...prev, [key]: prev[key].filter((entry) => entry.id !== id) }));
    setFinalised(false);
  }, []);

  const setDraftDirty = useCallback((key: string, dirty: boolean) => {
    setDraftDirtyByRow((prev) => {
      if (prev[key] === dirty) return prev;
      return { ...prev, [key]: dirty };
    });
  }, []);

  const filledSteps = useMemo(() => STEPS.filter((step) => isStepComplete(step, entries[step.key])).length, [entries]);
  // SEED includes non-working crisis numbers. Stay in example mode while any
  // seeded row remains so a date-only edit cannot make fake contacts printable.
  const exampleActive = planContainsSeedEntries(entries, reasons);
  const stepsComplete = filledSteps === STEPS.length;
  const ready = stepsComplete && !exampleActive;
  // Name the real blocker: the example text fills all six steps, so a step
  // count alone would read "6 of 6 complete" beside a button that is still off.
  const finaliseUnavailableReason = exampleActive
    ? "Replace the example text with the real plan to finalise it."
    : `Complete all ${STEPS.length} steps to finalise plan (${filledSteps} of ${STEPS.length} complete).`;
  // Working plan content is browser-tab only and never persisted. Treat any
  // entered step/reason/date as dirty so the header back control cannot discard
  // an in-progress plan without an explicit confirmation.
  const isDirty = useMemo(
    () =>
      Object.values(entries).some((rows) => rows.length > 0) ||
      reasons.length > 0 ||
      planDate.trim() !== "" ||
      Object.values(draftDirtyByRow).some(Boolean),
    [draftDirtyByRow, entries, planDate, reasons],
  );

  // The back control asks before discarding, but closing the tab, refreshing or
  // a swipe-back did not (ledger #846DP9). Ask the browser to confirm too. The
  // plan is still never written anywhere: this only prompts before it is lost.
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  // Record this before the dirty-plan guard can add a sentinel. history.length also counts
  // forward entries, so it cannot reliably answer this question later.
  const hadHistoryBeforeRef = useRef<boolean | null>(null);
  useEffect(() => {
    hadHistoryBeforeRef.current = sentinelHadHistoryBefore() ?? canNavigateBack();
  }, []);

  // The header back control's own leave step while the plan is dirty; set by the guard below.
  const leaveByBackRef = useRef<(() => "stay" | "handled" | "fallback") | null>(null);

  // Arriving on a sentinel left behind when an in-app link or shell control left a dirty
  // plan: skip both the sentinel and the original plan entry, so Back reaches the page before.
  // This runs before the dirty guard below, so a newly pushed sentinel is not mistaken for a
  // returning one on the initial mount.
  useEffect(() => {
    // A marker survives a reload or a restored tab, but the reloaded plan starts empty and
    // has nothing to guard. Step back off it to the plan's own entry, so the next Back
    // reaches the page before; typing again pushes a fresh sentinel from there.
    if (!hasPlanSentinel()) return;
    if (!onPlanSentinel()) {
      const rest = { ...(window.history.state as Record<string, unknown>) };
      delete rest[PLAN_SENTINEL_KEY];
      window.history.replaceState(rest, "");
      window.history.back();
      return;
    }
    const rest = { ...(window.history.state as Record<string, unknown>) };
    delete rest[PLAN_SENTINEL_KEY];
    window.history.replaceState(rest, "");
    if (hadHistoryBeforeRef.current) {
      window.history.go(-2);
    } else {
      router.replace(appModeHomeHref("psychiatry"));
    }
  }, [router]);

  // Inside the app shell, the header, side menu and mode links are client-side
  // navigations, which never fire beforeunload, and Back / back-swipe is a client-side
  // history traversal. Ask before any of them leaves this page with entries on it, with
  // the same words as the back control. One action asks once: an in-app link that also
  // calls a shell navigation (the mode menu) is approved by the first prompt.
  useEffect(() => {
    if (!isDirty) return;
    let approvedThisTick = false;
    let detached = false;
    const confirmLeave = () => {
      if (approvedThisTick) return true;
      if (!window.confirm(LEAVE_PLAN_PROMPT)) return false;
      approvedThisTick = true;
      window.setTimeout(() => {
        approvedThisTick = false;
      }, 0);
      return true;
    };
    const unregister = registerNavigationGuard(confirmLeave);

    const guardLinks = (event: globalThis.MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      if (destination.pathname === window.location.pathname) return;
      if (confirmLeave()) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("click", guardLinks, true);

    // popstate cannot be cancelled, so Back first lands on a sentinel copy of this entry:
    // same URL, and Next's own router state copied across, so the router re-shows this
    // page and nothing visibly moves. Declining pushes the sentinel back; confirming
    // steps back once more, past the real entry, to the page before.
    const planHref = window.location.href;
    const hadHistoryBefore = hadHistoryBeforeRef.current ?? canNavigateBack();
    if (!onPlanSentinel()) pushPlanSentinel(hadHistoryBefore);
    const detach = () => {
      detached = true;
      window.removeEventListener("popstate", guardHistory);
    };
    function guardHistory() {
      // Moving forward onto the sentinel, or Back already jumped past this page: nothing to guard.
      if (onPlanSentinel() || detached) return;
      if (window.location.href !== planHref) {
        detach();
        return;
      }
      if (confirmLeave()) {
        detach();
        window.history.back();
        return;
      }
      pushPlanSentinel(hadHistoryBefore);
    }
    window.addEventListener("popstate", guardHistory);

    leaveByBackRef.current = () => {
      if (!confirmLeave()) return "stay";
      detach();
      if (!onPlanSentinel()) return "fallback";
      if (hadHistoryBefore) {
        // Skip the sentinel and this page's own entry together.
        window.history.go(-2);
        return "handled";
      }
      return "fallback";
    };

    return () => {
      unregister();
      leaveByBackRef.current = null;
      document.removeEventListener("click", guardLinks, true);
      if (!detached) detach();
      // Still on this page (the plan was cleared): drop the sentinel, so Back never does
      // nothing. When the page is being left, the new page's entry is already current.
      dropPlanSentinel();
    };
  }, [isDirty]);

  const planText = useMemo(() => {
    const guardLines = exampleActive
      ? ["*** EXAMPLE — SAMPLE SAFETY PLAN WITH NON-WORKING NUMBERS, NOT FOR PATIENT HANDOVER ***", ""]
      : ready
        ? []
        : ["*** DRAFT — INCOMPLETE SAFETY PLAN, NOT FOR PATIENT HANDOVER ***", ""];
    const lines: string[] = [
      ...guardLines,
      "MY SAFETY PLAN",
      "Name (add after export): ____________________",
      planDate ? `Date: ${planDate}` : "",
      "",
    ];
    for (const step of STEPS) {
      lines.push(`${step.step}. ${step.patientTitle}`);
      const rows = entries[step.key];
      if (rows.length) {
        for (const row of rows) lines.push(`   • ${row.primary}${row.secondary ? ` — ${row.secondary}` : ""}`);
      } else {
        lines.push("   • (to be completed)");
      }
      lines.push("");
    }
    if (reasons.length) {
      lines.push("MY REASONS FOR LIVING");
      for (const reason of reasons) lines.push(`   • ${reason.primary}`);
      lines.push("");
    }
    lines.push(
      `In an emergency: call ${EMERGENCY_CONTACT.telephoneDisplay} or go to your nearest Emergency Department.`,
    );
    lines.push(
      `24/7 support: ${LIFELINE_CONTACT.name} ${LIFELINE_CONTACT.telephoneDisplay} · ${SCBS_CONTACT.name} ${SCBS_CONTACT.telephoneDisplay} · ${THIRTEEN_YARN_CONTACT.name} ${THIRTEEN_YARN_CONTACT.telephoneDisplay}.`,
    );
    lines.push("Western Australia crisis lines:");
    for (const contact of WA_REGIONAL_CRISIS_CONTACTS) {
      lines.push(`   • ${contact.name} — ${contact.telephoneDisplay} (${contact.availability})`);
      // A crisis number and its stated limitation (e.g. "not an emergency service") must
      // never be separated — see care-plan.module.css's .crisisEntry print-break comment.
      if (contact.caveat !== null) lines.push(`     ${contact.caveat}`);
    }
    return lines.filter((line, index, all) => !(line === "" && all[index - 1] === "")).join("\n");
  }, [entries, exampleActive, planDate, ready, reasons]);

  const showCopyStatus = (status: "copied" | "failed", ms: number) => {
    setCopyStatus(status);
    if (copiedResetRef.current != null) clearTimeout(copiedResetRef.current);
    copiedResetRef.current = setTimeout(() => {
      copiedResetRef.current = null;
      if (!mountedRef.current) return;
      setCopyStatus("idle");
    }, ms);
  };

  const copyPlan = async () => {
    try {
      await navigator.clipboard.writeText(planText);
      if (!mountedRef.current) return;
      showCopyStatus("copied", 1600);
    } catch {
      // Clipboard is unavailable in some embeds and browsers. Say so, so nobody
      // pastes an older plan believing this one was copied.
      if (!mountedRef.current) return;
      showCopyStatus("failed", 4000);
    }
  };

  const printPlan = () => {
    if (typeof window !== "undefined") window.print();
  };

  const loadExample = () => {
    const hasContent =
      Object.values(entries).some((rows) => rows.length > 0) || reasons.length > 0 || planDate.trim() !== "";
    if (hasContent && !window.confirm("Replace the current plan with the example content?")) return;
    setEntries(SEED);
    setReasons(SEED_REASONS);
    // Clear the plan date so example content cannot look like a current handover.
    setPlanDate("");
    setFinalised(false);
  };

  useEffect(() => {
    if (!clearedPlan) return;
    const timer = window.setTimeout(() => setClearedPlan(null), SAFETY_PLAN_UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [clearedPlan]);

  // Undo puts back the plan that was cleared, so once new work starts on the empty plan the
  // snapshot goes. Otherwise Undo would quietly replace that new work with the old plan.
  // Adjusted during render rather than in an effect, so Undo is gone before the new work paints.
  if (
    clearedPlan &&
    (Object.values(entries).some((rows) => rows.length > 0) || reasons.length > 0 || planDate.trim() !== "")
  ) {
    setClearedPlan(null);
  }

  const clearAll = () => {
    // Nothing to lose when the plan is empty or is the untouched example. Anything else is a
    // clinician's work with a patient that is never stored, so it clears at once with Undo for
    // ten seconds, rather than a browser "are you sure" box that is easy to tap through (D26-24).
    const untouchedExample = entries === SEED && reasons === SEED_REASONS && planDate.trim() === "";
    const hasContent =
      Object.values(entries).some((rows) => rows.length > 0) || reasons.length > 0 || planDate.trim() !== "";
    if (hasContent && !untouchedExample) {
      setClearedPlan({ entries, reasons, planDate, finalised });
      announce("Plan cleared. Undo is available for 10 seconds.");
    }
    setEntries(EMPTY_ENTRIES);
    setReasons([]);
    setPlanDate("");
    setFinalised(false);
  };

  const undoClear = () => {
    if (!clearedPlan) return;
    setEntries(clearedPlan.entries);
    setReasons(clearedPlan.reasons);
    setPlanDate(clearedPlan.planDate);
    setFinalised(clearedPlan.finalised);
    setClearedPlan(null);
    announce("Plan restored.");
  };

  return (
    <main
      data-testid="safety-plan-tool"
      className="safety-plan-tool min-w-0 bg-[color:var(--background)] text-[color:var(--text)]"
    >
      {/*
        Safety plan renders inside the shared search shell, which owns the app
        header, the OS top inset and the #main-content skip target, so this page
        header only pads its own content.
      */}
      <header
        data-testid="safety-plan-tool-header"
        className="border-b border-[color:var(--border)] bg-[color:var(--surface)] pt-3 sm:pt-5"
      >
        <div className="mx-auto grid max-w-7xl gap-4 px-4 pb-4 pt-3 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:px-8">
          {/*
            Phone: back on its own min-h-tap row, then shield + title.
            lg+: lg:contents folds back/shield/title into one three-column row.
          */}
          <div className="grid gap-3 lg:grid-cols-[auto_auto_minmax(0,1fr)] lg:items-start lg:gap-3">
            <div className="flex min-h-tap items-center lg:contents">
              <NavigationBackButton
                className="size-tap"
                fallbackHref={appModeHomeHref("psychiatry")}
                onBeforeNavigate={() => {
                  const leaveByBack = leaveByBackRef.current;
                  if (!isDirty || !leaveByBack) return true;
                  const outcome = leaveByBack();
                  if (outcome === "fallback") {
                    // No page before this one in the tab: replace the sentinel with the fallback.
                    router.replace(appModeHomeHref("psychiatry"));
                  }
                  return false;
                }}
              />
            </div>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 lg:contents">
              <span className="grid size-tap shrink-0 place-items-center rounded-2xl border border-[color:var(--clinical-accent-border)] bg-[color:var(--clinical-accent-soft)] text-[color:var(--clinical-accent)] shadow-[var(--shadow-inset)]">
                <ShieldCheck className="size-icon-lg" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className={eyebrowText}>PsychSift · Clinical tool</p>
                <h1 className="mt-0.5 text-2xl-minus font-extrabold leading-tight text-[color:var(--text-heading)]">
                  Safety plan generator
                </h1>
                <p className="mt-1 max-w-xl text-sm-minus font-medium leading-5 text-[color:var(--text-muted)]">
                  Build an identifier-free safety plan <em>with</em> your patient — the six prioritised steps — then
                  export it through your approved clinical workflow.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 lg:justify-end">
            <div className="grid gap-1">
              <span className={cn(eyebrowText, "leading-none")}>Plan progress</span>
              <div className="flex items-center gap-2">
                <div className="flex gap-1" role="img" aria-label={`${filledSteps} of ${STEPS.length} steps complete`}>
                  {STEPS.map((step) => (
                    <span
                      key={step.key}
                      className={cn(
                        "h-1.5 w-6 rounded-full transition-colors",
                        isStepComplete(step, entries[step.key])
                          ? "bg-[color:var(--clinical-accent)]"
                          : "bg-[color:var(--surface-inset)] ring-1 ring-inset ring-[color:var(--border)]",
                      )}
                    />
                  ))}
                </div>
                <span
                  className={cn(
                    "inline-flex min-h-6 items-center gap-1 rounded-md border px-2 text-2xs font-bold",
                    ready ? toneSuccess : toneNeutral,
                  )}
                >
                  {ready
                    ? "Ready to share"
                    : exampleActive
                      ? "Example — not for handover"
                      : `${filledSteps}/${STEPS.length} steps`}
                </span>
              </div>
            </div>

            {/* aria-disabled, not disabled: a native disabled button leaves the tab order, so keyboard and
                screen-reader users would never reach the reason it is unavailable. */}
            <button
              type="button"
              onClick={ready ? () => setFinalised(true) : ignoreUnavailableActivation}
              aria-disabled={!ready ? true : undefined}
              aria-describedby={!ready ? finaliseUnavailableId : undefined}
              title={!ready ? finaliseUnavailableReason : undefined}
              className={cn(primaryControl, "min-h-tap")}
            >
              {finalised ? (
                <Check className="size-icon-md" aria-hidden="true" />
              ) : (
                <Sparkles className="size-icon-md" aria-hidden="true" />
              )}
              {finalised ? "Plan finalised" : "Finalise plan"}
            </button>
            {!ready ? (
              <span id={finaliseUnavailableId} className="sr-only">
                {finaliseUnavailableReason}
              </span>
            ) : null}
          </div>
        </div>
      </header>

      {/* Mobile pane switch */}
      <div data-print-hide className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 lg:hidden">
        <div
          role="tablist"
          aria-label="Safety plan view"
          className="grid grid-cols-2 gap-1 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-subtle)] p-1"
        >
          {(["build", "preview"] as const).map((tab) => (
            <button
              key={tab}
              role="tab"
              type="button"
              id={`spg-tab-${tab}`}
              aria-selected={mobileTab === tab}
              aria-controls={`spg-panel-${tab}`}
              tabIndex={mobileTab === tab ? 0 : -1}
              onClick={() => setMobileTab(tab)}
              onKeyDown={(event) => {
                // The tab pattern: arrows, Home and End move between the two tabs (design audit D-16).
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? "build"
                    : event.key === "End"
                      ? "preview"
                      : tab === "build"
                        ? "preview"
                        : "build";
                setMobileTab(next);
                document.getElementById(`spg-tab-${next}`)?.focus();
              }}
              className={cn(
                "min-h-tap rounded-md px-3 text-sm-minus font-bold transition",
                mobileTab === tab
                  ? "bg-[color:var(--surface)] text-[color:var(--text-heading)] shadow-[var(--e1)]"
                  : "text-[color:var(--text-muted)] hover:text-[color:var(--text)]",
                focusRing,
              )}
            >
              {tab === "build" ? "Build" : "Plan preview"}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-5 sm:px-6 lg:grid-cols-2 lg:items-start lg:px-8">
        {/* ---------- Builder ---------- */}
        <div
          id="spg-panel-build"
          data-print-hide
          role="tabpanel"
          aria-labelledby="spg-tab-build"
          className={cn("min-w-0 grid content-start gap-4", mobileTab === "build" ? "grid" : "hidden", "lg:grid")}
        >
          {/* At 390px the heading and both buttons each wrapped onto two lines;
              let the row wrap as whole items and keep every label on one line. */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="whitespace-nowrap text-sm font-extrabold uppercase tracking-label text-[color:var(--text-muted)]">
              Build the plan
            </h2>
            <div className="flex flex-wrap items-center gap-2 whitespace-nowrap">
              <button type="button" onClick={loadExample} className={softButton}>
                <Sparkles className="size-icon-sm" aria-hidden="true" />
                Load example
              </button>
            </div>
          </div>

          {/* Local-only working boundary */}
          <section className={cn(panelSubtle, "grid gap-3 p-4")} aria-label="Safety plan privacy">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
              <ShieldCheck className="mt-0.5 size-icon-md text-[color:var(--clinical-accent)]" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold text-[color:var(--text-heading)]">
                  Keep this plan identifier-free
                </h2>
                <p className="mt-1 text-2xs font-medium leading-5 text-[color:var(--text-muted)]">
                  Do not enter the patient&apos;s name, date of birth, or record number. Enter only the minimum plan
                  details and support contacts needed. Working content is kept only in this browser tab; PsychSift does
                  not save it or send it to a server.
                </p>
              </div>
            </div>
            <div>
              <label htmlFor="spg-date" className={fieldLabel}>
                Plan date (optional)
              </label>
              <input
                id="spg-date"
                name="planDate"
                value={planDate}
                onChange={(event) => {
                  setPlanDate(event.target.value);
                  setFinalised(false);
                }}
                placeholder="e.g. 12 Aug 2026"
                autoComplete="off"
                className={fieldControlPlain}
              />
            </div>
          </section>

          {STEPS.map((def) => (
            <StepBuilderCard
              key={def.key}
              def={def}
              entries={entries[def.key]}
              onAdd={(primary, secondary) => addEntry(def.key, primary, secondary)}
              onRemove={(id) => removeEntry(def.key, id)}
              onDraftDirtyChange={(dirty) => setDraftDirty(def.key, dirty)}
            />
          ))}

          {/* Reasons for living */}
          <section
            className="grid content-start gap-3 rounded-lg border border-[color:var(--clinical-chat-sand-border)] bg-[color:var(--clinical-chat-sand)] p-4"
            aria-label="Reasons for living"
          >
            <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-[color:var(--clinical-chat-sand-border-strong)] bg-[color:var(--surface)] text-[color:var(--warning)]">
                <Heart className="size-icon-md" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold leading-5 text-[color:var(--text-heading)]">
                  Reasons for living
                </h3>
                <p className="mt-0.5 text-2xs font-medium leading-4 text-[color:var(--text-muted)]">
                  The people, plans and things that matter — worth coming back to.
                </p>
              </div>
              <StepCount count={reasons.length} noun={["reason", "reasons"]} />
            </header>
            {reasons.length ? (
              <ul ref={reasonListRef} className="flex flex-wrap gap-x-2.5 gap-y-2">
                {reasons.map((reason, index) => (
                  <li
                    key={reason.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--clinical-chat-sand-border-strong)] bg-[color:var(--surface)] py-1 pl-3 pr-1.5 text-sm-minus font-semibold text-[color:var(--text-heading)]"
                  >
                    {reason.primary}
                    <button
                      type="button"
                      onClick={() => {
                        removingReason(index);
                        setReasons((prev) => prev.filter((item) => item.id !== reason.id));
                        setFinalised(false);
                      }}
                      aria-label={`Remove “${reason.primary}”`}
                      data-safety-plan-remove
                      className={cn(
                        "relative grid size-5 place-items-center rounded-full text-[color:var(--decoration-soft)] transition hover:bg-[color:var(--danger-soft)] hover:text-[color:var(--danger)] before:absolute before:-inset-y-3.5 before:-inset-x-3 before:content-['']",
                        focusRing,
                      )}
                    >
                      <X className="size-icon-xs" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <AddRow
              kind="list"
              label="Reasons for living"
              namePrefix="reasons"
              primaryPlaceholder="e.g. Finishing my apprenticeship"
              onDraftDirtyChange={(dirty) => setDraftDirty("reason", dirty)}
              onAdd={(primary) => {
                setReasons((prev) => [...prev, { id: uid("reason"), primary }]);
                setDraftDirty("reason", false);
                setFinalised(false);
              }}
            />
          </section>

          {/* Clear sits at the foot of the builder, away from Load example (D26-24). */}
          <div className="grid justify-items-end gap-2" data-testid="safety-plan-clear-row">
            {clearedPlan ? (
              <div
                role="status"
                data-testid="safety-plan-undo"
                className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--border-strong)] bg-[color:var(--surface-raised)] px-3 py-1 text-sm-minus font-semibold"
              >
                Plan cleared
                <button type="button" onClick={undoClear} className={softButton}>
                  <Undo2 className="size-icon-sm" aria-hidden="true" />
                  Undo
                </button>
              </div>
            ) : null}
            <button
              type="button"
              onClick={clearAll}
              className={cn(
                softButton,
                "border-[color:var(--danger-border)] text-[color:var(--danger-text)] hover:text-[color:var(--danger-text)]",
              )}
            >
              <Trash2 className="size-icon-sm" aria-hidden="true" />
              Clear the plan
            </button>
          </div>
        </div>

        {/* ---------- Preview ---------- */}
        <div
          id="spg-panel-preview"
          data-safety-plan-copy
          // Print isolation: inside the search shell, the shared print-output rule
          // hides the app chrome so only the patient copy reaches the page.
          data-print-output
          role="tabpanel"
          aria-labelledby="spg-tab-preview"
          className={cn(
            "min-w-0",
            mobileTab === "preview" ? "block" : "hidden",
            "lg:block lg:sticky lg:top-6 lg:max-h-[calc(100dvh-5rem)] lg:overflow-y-auto lg:overscroll-contain lg:pr-1",
          )}
        >
          {/* Preview toolbar */}
          <div data-print-hide className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold uppercase tracking-label text-[color:var(--text-muted)]">
              Patient copy
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={copyPlan} className={softButton}>
                {copyStatus === "copied" ? (
                  <CheckCheck className="size-icon-sm text-[color:var(--success)]" aria-hidden="true" />
                ) : (
                  <ClipboardCopy className="size-icon-sm" aria-hidden="true" />
                )}
                {copyStatus === "copied" ? "Copied" : copyStatus === "failed" ? "Copy failed" : "Copy"}
              </button>
              <span className="sr-only" role="status" aria-live="polite">
                {copyStatus === "copied"
                  ? "Plan copied."
                  : copyStatus === "failed"
                    ? "Copy didn’t work. Use Print / PDF instead."
                    : ""}
              </span>
              <button type="button" onClick={printPlan} className={softButton}>
                <Printer className="size-icon-sm" aria-hidden="true" />
                Print / PDF
              </button>
            </div>
          </div>

          <p
            data-print-hide
            className="mb-3 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-subtle)] px-3 py-2 text-2xs font-semibold leading-5 text-[color:var(--text-muted)]"
          >
            Copying, printing, or saving a PDF moves the plan outside PsychSift. Add any patient identifier only after
            export, using your organisation&apos;s approved clinical record and handling process.
          </p>

          {finalised ? (
            <div
              role="status"
              data-print-hide
              className={cn(
                "mb-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm-minus font-bold",
                toneSuccess,
              )}
            >
              <Check className="size-icon-md shrink-0" aria-hidden="true" />
              Plan finalised — print it or hand a copy to your patient before they leave.
            </div>
          ) : null}

          {/* The plan document */}
          <article className="grid content-start gap-5 rounded-xl border border-[color:var(--border-lux)] bg-[color:var(--surface-lux)] p-5 shadow-[var(--e4)] sm:p-6">
            {exampleActive ? (
              <p
                role="note"
                className="rounded-lg border border-[color:var(--warning-border)] bg-[color:var(--warning-soft)] px-3 py-2 text-sm-minus font-bold leading-5 text-[color:var(--warning)]"
              >
                Example only — this sample plan uses non-working contact numbers. Replace every entry with the
                patient&apos;s real details before sharing or printing.
              </p>
            ) : ready ? null : (
              <p
                role="note"
                className="rounded-lg border border-[color:var(--warning-border)] bg-[color:var(--warning-soft)] px-3 py-2 text-sm-minus font-bold leading-5 text-[color:var(--warning)]"
              >
                Draft — this plan is incomplete. Finish every step, and give each contact a way to reach them, before
                giving it to a patient.
              </p>
            )}
            <header className="grid gap-2 border-b border-[color:var(--border)] pb-4">
              <div className="flex items-center gap-2 text-[color:var(--clinical-accent)]">
                <Heart className="size-icon-md" aria-hidden="true" />
                <span className={cn(eyebrowText, "text-[color:var(--clinical-accent)]")}>My safety plan</span>
              </div>
              <h2 className="text-2xl-minus font-extrabold leading-tight text-[color:var(--text-heading)]">
                Keeping myself safe
              </h2>
              <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-2xs font-semibold tabular-nums text-[color:var(--text-muted)]">
                <span>Name (add after printing): ________________</span>
                <span>{planDate ? planDate : "Date: ____________"}</span>
              </div>
              <p className="mt-1 text-sm-minus font-medium leading-5 text-[color:var(--text-muted)]">
                When things get hard or I’m having thoughts of suicide, I’ll work through these steps in order. I can
                start anywhere — even one step can help.
              </p>
            </header>

            <ol className="grid gap-4">
              {STEPS.map((def) => (
                <PreviewStep key={def.key} def={def} entries={entries[def.key]} />
              ))}
            </ol>

            {reasons.length ? (
              <div className="grid gap-2 rounded-lg border border-[color:var(--clinical-chat-sand-border)] bg-[color:var(--clinical-chat-sand)] p-4">
                <div className="flex items-center gap-1.5 text-[color:var(--warning)]">
                  <Heart className="size-icon-sm" aria-hidden="true" />
                  <span className={cn(eyebrowText, "text-[color:var(--warning)]")}>My reasons for living</span>
                </div>
                <p className="text-sm-minus font-semibold leading-5 text-[color:var(--text-heading)]">
                  {reasons.map((reason) => reason.primary).join(" · ")}
                </p>
              </div>
            ) : null}

            {/* Emergency escalation. Kept on one printed page so the heading never
                separates from the numbers. */}
            <div className="grid gap-3 rounded-lg border print:break-inside-avoid border-[color:var(--clinical-accent-border)] bg-[color:var(--clinical-accent-soft)] p-4">
              <div className="flex items-center gap-1.5 text-[color:var(--clinical-accent-hover)]">
                <PhoneCall className="size-icon-sm" aria-hidden="true" />
                <span className={cn(eyebrowText, "text-[color:var(--clinical-accent-hover)]")}>
                  If I’m not safe right now
                </span>
              </div>
              <a
                href={`tel:${EMERGENCY_CONTACT.telephoneUri}`}
                data-safety-plan-call-000
                className={cn(
                  "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg bg-[color:var(--clinical-accent)] px-4 py-3 text-[color:var(--clinical-accent-contrast)] shadow-[var(--e1)] transition hover:bg-[color:var(--clinical-accent-hover)] print:border-2 print:shadow-none print:no-underline",
                  focusRing,
                )}
              >
                <Phone className="size-icon-lg" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-lg-minus font-extrabold leading-tight">
                    Call {EMERGENCY_CONTACT.telephoneDisplay}
                  </span>
                  <span className="block text-2xs font-semibold opacity-90">
                    or go to my nearest Emergency Department
                  </span>
                </span>
              </a>
              <p className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-sm-minus font-semibold text-[color:var(--text-heading)]">
                <PhoneCall className="size-icon-sm text-[color:var(--clinical-accent)]" aria-hidden="true" />
                <span>
                  24/7 support —{" "}
                  <span className="font-extrabold">
                    {LIFELINE_CONTACT.name}{" "}
                    <a
                      href={`tel:${LIFELINE_CONTACT.telephoneUri}`}
                      className={cn("underline underline-offset-2 print:no-underline", focusRing)}
                    >
                      {LIFELINE_CONTACT.telephoneDisplay}
                    </a>
                  </span>{" "}
                  · {SCBS_CONTACT.name}{" "}
                  <a
                    href={`tel:${SCBS_CONTACT.telephoneUri}`}
                    className={cn("underline underline-offset-2 print:no-underline", focusRing)}
                  >
                    {SCBS_CONTACT.telephoneDisplay}
                  </a>{" "}
                  · {THIRTEEN_YARN_CONTACT.name}{" "}
                  <a
                    href={`tel:${THIRTEEN_YARN_CONTACT.telephoneUri}`}
                    className={cn("underline underline-offset-2 print:no-underline", focusRing)}
                  >
                    {THIRTEEN_YARN_CONTACT.telephoneDisplay}
                  </a>
                </span>
              </p>
              <ul className="grid gap-1 pl-6 text-2xs font-medium leading-4 text-[color:var(--text-muted)]">
                {WA_REGIONAL_CRISIS_CONTACTS.map((contact) => (
                  <li key={contact.id}>
                    <span>
                      {contact.name} —{" "}
                      <a
                        href={`tel:${contact.telephoneUri}`}
                        className={cn("underline underline-offset-2 print:no-underline", focusRing)}
                      >
                        {contact.telephoneDisplay}
                      </a>{" "}
                      ({contact.availability})
                    </span>
                    {/* A crisis number and its stated limitation must never be separated —
                        see care-plan.module.css's .crisisEntry print-break comment. */}
                    {contact.caveat === null ? null : <span className="block">{contact.caveat}</span>}
                  </li>
                ))}
              </ul>
            </div>

            <footer className={cn("grid gap-1 pt-1", clinicalDivider, "border-t pt-3")}>
              <p className="font-mono text-3xs font-semibold leading-4 text-[color:var(--text-muted)]">
                Based on the Stanley–Brown Safety Planning Intervention (Stanley &amp; Brown, 2012).
              </p>
              <p className="text-3xs font-medium leading-4 text-[color:var(--text-muted)]">
                A supportive plan built collaboratively — not a substitute for clinical risk assessment. Confirm crisis
                numbers for your local service.
              </p>
            </footer>
          </article>

          <p
            data-print-hide
            className="mt-3 flex items-center gap-1.5 px-1 text-2xs font-semibold text-[color:var(--text-muted)]"
          >
            <ChevronRight className="size-icon-xs text-[color:var(--clinical-accent)]" aria-hidden="true" />
            Confirm every contact and crisis number before export, then handle the copy under your approved clinical
            record process.
          </p>
        </div>
      </div>
    </main>
  );
}
