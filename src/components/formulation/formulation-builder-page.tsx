"use client";

import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clipboard,
  FileCheck2,
  Network,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Waypoints,
} from "lucide-react";
import { useMemo, useState, useDeferredValue, useEffect, useId, type MouseEvent } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { announce } from "@/components/ui/live-announcer";
import { useDirtyStateGuard } from "@/components/ui/use-dirty-state-guard";
import { subscribeAccountTransition } from "@/lib/account-scoped-browser-state";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";

import {
  FormulationPageShell,
  FormulationSafetyNote,
  MechanismDomainChips,
  SessionPrivacyNote,
  formulationCard,
} from "@/components/formulation/formulation-ui";
import { CatalogueToolbar } from "@/components/ui/catalogue-toolbar";
import { InformationPageHeader } from "@/components/information-page-shell";
import {
  cn,
  controlDisabled,
  eyebrowText,
  fieldControlPlain,
  ignoreUnavailableActivation,
  primaryControl,
} from "@/components/ui-primitives";

import {
  findFormulationMechanismSummary,
  formulationDomains,
  formulationDraftFor,
  formulationQualityPrompts,
  formulationSectionsForTemplate,
  formulationTemplates,
  normalizeMechanismSelection,
  searchFormulationMechanismIndex,
  suggestionsForFormulationSection,
  type FormulationMechanismSummary,
} from "@/lib/formulation-mechanism-index";

const STORAGE_KEY = "psychsift_formulation_draft";

type SavedBuilderDraft = {
  selectedIds?: string[];
  templateId?: string;
  sectionNotes?: Record<string, string>;
  qualityNotes?: Record<string, string>;
  editedDraft?: string | null;
};

function readSavedBuilderDraft(): SavedBuilderDraft | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedBuilderDraft) : null;
  } catch {
    return null;
  }
}

const builderSteps = [
  { id: "select", label: "Select", description: "Mechanisms" },
  { id: "structure", label: "Structure", description: "Framework" },
  { id: "review", label: "Review", description: "Quality" },
  { id: "draft", label: "Draft", description: "Formulation" },
] as const;

type BuilderStepId = (typeof builderSteps)[number]["id"];

function StepProgress({ active, onChange }: { active: BuilderStepId; onChange: (step: BuilderStepId) => void }) {
  const activeIndex = builderSteps.findIndex((step) => step.id === active);
  return (
    <ol
      aria-label="Formulation builder steps"
      className="flex snap-x snap-mandatory gap-1 overflow-x-auto rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-raised)] p-1.5 shadow-[var(--shadow-inset)] sm:grid sm:grid-cols-4 sm:overflow-visible"
    >
      {builderSteps.map((step, index) => {
        const isActive = step.id === active;
        const isComplete = index < activeIndex;
        return (
          <li key={step.id} className="min-w-[5.25rem] shrink-0 snap-start sm:min-w-0 sm:shrink">
            <button
              type="button"
              onClick={() => onChange(step.id)}
              aria-current={isActive ? "step" : undefined}
              className={cn(
                "grid min-h-[3.25rem] w-full place-items-center rounded-lg px-2 py-1.5 text-center transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--focus)] sm:grid-cols-[1.75rem_auto] sm:justify-center sm:gap-2 sm:px-1",
                isActive
                  ? "border border-[color:var(--clinical-accent)] bg-[color:var(--clinical-accent-soft)] text-[color:var(--clinical-accent)] shadow-[var(--e0)]"
                  : "border border-transparent bg-[color:var(--surface)] text-[color:var(--text-muted)] hover:border-[color:var(--border)]",
              )}
            >
              <span
                className={cn(
                  "nums grid h-6 w-6 place-items-center rounded-full border text-2xs font-extrabold",
                  isActive || isComplete
                    ? "border-[color:var(--clinical-accent)] bg-[color:var(--clinical-accent)] text-[color:var(--clinical-accent-contrast)]"
                    : "border-[color:var(--border-strong)] text-[color:var(--text-muted)]",
                )}
              >
                {isComplete ? <Check className="h-3.5 w-3.5" aria-hidden /> : index + 1}
              </span>
              <span>
                <span className="block text-xs font-extrabold sm:text-sm">{step.label}</span>
                <span
                  className={cn(
                    "hidden text-2xs font-semibold lg:block",
                    isActive ? "text-[color:var(--text)]" : "text-[color:var(--text-muted)]",
                  )}
                >
                  {step.description}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function BuilderThread({
  mechanisms,
  templateId,
  completedQuality,
}: {
  mechanisms: FormulationMechanismSummary[];
  templateId: string;
  completedQuality: number;
}) {
  return (
    <aside aria-label="Live formulation thread" className="grid content-start gap-4 xl:sticky xl:top-20">
      <section className="overflow-hidden rounded-xl border border-[color:var(--clinical-accent-border)] bg-[color:var(--surface)] shadow-[var(--e2)]">
        <div className="flex items-center gap-3 border-b border-[color:var(--clinical-accent-border)] bg-[color:var(--clinical-accent-soft)] px-4 py-3.5">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-[color:var(--clinical-accent)] text-[color:var(--clinical-accent-contrast)]">
            <Waypoints className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <p className={cn(eyebrowText, "!text-[color:var(--clinical-accent)]")}>Live formulation thread</p>
            <h2 className="text-base font-extrabold text-[color:var(--text-heading)]">From pattern to leverage</h2>
          </div>
        </div>
        <div className="grid gap-4 p-4">
          <div>
            <p className={eyebrowText}>Mechanism hypotheses</p>
            {mechanisms.length ? (
              <ol className="relative mt-3 grid gap-3 before:absolute before:bottom-3 before:left-[0.7rem] before:top-3 before:w-px before:bg-[color:var(--clinical-accent-border)]">
                {mechanisms.map((mechanism) => (
                  <li key={mechanism.id} className="relative grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2.5">
                    <span className="z-10 mt-0.5 grid h-6 w-6 place-items-center rounded-full border border-[color:var(--clinical-accent)] bg-[color:var(--surface)] text-[color:var(--clinical-accent)]">
                      <Network className="h-3 w-3" aria-hidden />
                    </span>
                    <span>
                      <span className="block text-sm font-extrabold text-[color:var(--text-heading)]">
                        {mechanism.name}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-xs font-medium leading-4 text-[color:var(--text-muted)]">
                        {mechanism.formulationUse}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-sm font-medium leading-5 text-[color:var(--text-muted)]">
                Select one or more mechanisms to start the thread.
              </p>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-2 border-t border-[color:var(--border)] pt-3">
            <div className="rounded-lg bg-[color:var(--surface-subtle)] p-3">
              <dt className="text-2xs font-bold uppercase tracking-wide text-[color:var(--text-muted)]">Framework</dt>
              <dd className="mt-1 text-sm font-extrabold text-[color:var(--text-heading)]">{templateId}</dd>
            </div>
            <div className="rounded-lg bg-[color:var(--surface-subtle)] p-3">
              <dt className="text-2xs font-bold uppercase tracking-wide text-[color:var(--text-muted)]">Review</dt>
              <dd className="nums mt-1 text-sm font-extrabold text-[color:var(--text-heading)]">
                {completedQuality}/{formulationQualityPrompts.length}
              </dd>
            </div>
          </dl>

          {mechanisms.length ? (
            <div className="border-t border-[color:var(--border)] pt-3">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-[color:var(--clinical-accent)]" aria-hidden />
                <p className={eyebrowText}>Treatment leverage</p>
              </div>
              <p className="mt-2 text-xs font-semibold leading-5 text-[color:var(--text-heading)]">
                {mechanisms[0].treatmentLeverage}
              </p>
            </div>
          ) : null}
        </div>
      </section>
      <section className={cn(formulationCard, "p-4")}>
        <SessionPrivacyNote />
      </section>
    </aside>
  );
}

function StepHeading({ eyebrow, title, body }: { eyebrow: string; title: string; body: string }) {
  return (
    <div className="border-b border-[color:var(--border)] px-4 py-4 sm:px-5">
      <p className={cn(eyebrowText, "!text-[color:var(--clinical-accent)]")}>{eyebrow}</p>
      <h2 className="mt-1 text-xl font-extrabold text-[color:var(--text-heading)]">{title}</h2>
      <p className="mt-1 text-sm font-medium leading-6 text-[color:var(--text-muted)]">{body}</p>
    </div>
  );
}

export function FormulationBuilderPage({
  initialMechanisms = [],
  initialTemplate,
}: {
  initialMechanisms?: string[];
  initialTemplate?: string;
}) {
  const validInitialTemplate = formulationTemplates.some((template) => template.id === initialTemplate)
    ? initialTemplate!
    : formulationTemplates[0].id;
  const [activeStep, setActiveStep] = useState<BuilderStepId>("select");
  const [selectedIds, setSelectedIds] = useState<string[]>(() => normalizeMechanismSelection(initialMechanisms));
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [domain, setDomain] = useState("all");
  const [templateId, setTemplateId] = useState<string>(validInitialTemplate);
  const [sectionNotes, setSectionNotes] = useState<Record<string, string>>({});
  const [qualityNotes, setQualityNotes] = useState<Record<string, string>>({});
  const [editedDraft, setEditedDraft] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmRegenerateOpen, setConfirmRegenerateOpen] = useState(false);
  const prevUnavailableId = useId();
  const nextUnavailableId = useId();
  // Saving waits until the saved draft has been read back, so the first save cannot overwrite it.
  const [draftRestored, setDraftRestored] = useState(false);

  // Read the saved draft only after mount, so the server render and the first client render match.
  // Mechanisms named in the address ("Use in formulation") are added to the saved selection, not dropped.
  useEffect(() => {
    const saved = readSavedBuilderDraft();
    if (saved) {
      const savedIds = normalizeMechanismSelection(saved.selectedIds ?? []);
      const mergedIds = normalizeMechanismSelection([...savedIds, ...initialMechanisms]);
      const savedTemplateId = saved.templateId ?? validInitialTemplate;
      const savedSectionNotes = saved.sectionNotes ?? {};
      const savedQualityNotes = saved.qualityNotes ?? {};
      const savedEditedDraft = saved.editedDraft ?? null;
      // A saved draft that was never hand-edited is rebuilt so it includes the added mechanisms.
      const savedDraftUnedited =
        savedEditedDraft ===
        formulationDraftFor({
          mechanisms: savedIds
            .map((id) => findFormulationMechanismSummary(id))
            .filter((mechanism): mechanism is FormulationMechanismSummary => Boolean(mechanism)),
          templateId: savedTemplateId,
          notes: savedSectionNotes,
          qualityNotes: savedQualityNotes,
        });
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedIds(mergedIds);
      setTemplateId(savedTemplateId);
      setSectionNotes(savedSectionNotes);
      setQualityNotes(savedQualityNotes);
      setEditedDraft(mergedIds.length !== savedIds.length && savedDraftUnedited ? null : savedEditedDraft);
    }
    setDraftRestored(true);
    // Mount-only: the address and the saved draft are read once, when the builder opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedMechanisms = useMemo(
    () =>
      selectedIds
        .map((id) => findFormulationMechanismSummary(id))
        .filter((mechanism): mechanism is FormulationMechanismSummary => Boolean(mechanism)),
    [selectedIds],
  );
  const visibleMechanisms = useMemo(() => {
    // Cleared live query should restore the full browse catalogue immediately.
    if (!query.trim()) {
      return searchFormulationMechanismIndex("", { domain }).map((result) => result.mechanism);
    }
    // Empty deferred while live query has text would score every mechanism.
    if (!deferredQuery.trim()) return [];
    return searchFormulationMechanismIndex(deferredQuery, { domain, interpretNaturalLanguage: true }).map(
      (result) => result.mechanism,
    );
  }, [domain, deferredQuery, query]);
  const activeSections = formulationSectionsForTemplate(templateId);
  const generatedDraft = formulationDraftFor({
    mechanisms: selectedMechanisms,
    templateId,
    notes: sectionNotes,
    qualityNotes,
  });
  const draft = editedDraft ?? generatedDraft;
  const completedQuality = formulationQualityPrompts.filter((prompt) => qualityNotes[prompt.id]?.trim()).length;
  const activeIndex = builderSteps.findIndex((step) => step.id === activeStep);

  const isDirty =
    Object.values(sectionNotes).some((n) => n.trim().length > 0) ||
    Object.values(qualityNotes).some((n) => n.trim().length > 0) ||
    editedDraft !== null;
  useDirtyStateGuard(isDirty);

  useEffect(() => {
    if (!draftRestored) return;
    try {
      if (isDirty || selectedIds.length > 0) {
        sessionStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ sectionNotes, qualityNotes, selectedIds, templateId, editedDraft }),
        );
      } else {
        sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [draftRestored, isDirty, sectionNotes, qualityNotes, selectedIds, templateId, editedDraft]);

  useEffect(() => {
    return subscribeAccountTransition(() => {
      setSelectedIds([]);
      setTemplateId(validInitialTemplate);
      setSectionNotes({});
      setQualityNotes({});
      setEditedDraft(null);
      setActiveStep("select");
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    });
  }, [validInitialTemplate]);

  // Earlier-step changes rebuild the draft only while it still matches the generated text;
  // hand edits are kept until the clinician presses Regenerate.
  function discardUneditedDraft() {
    setEditedDraft((current) => (current === null || current === generatedDraft ? null : current));
  }

  function toggleMechanism(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : normalizeMechanismSelection([...current, id]),
    );
    discardUneditedDraft();
  }

  function clearMechanisms() {
    setSelectedIds([]);
    setSectionNotes({});
    setQualityNotes({});
    setEditedDraft(null);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  function updateSection(id: string, value: string) {
    setSectionNotes((current) => ({ ...current, [id]: value }));
    discardUneditedDraft();
  }

  function applySuggestions(id: string) {
    const suggestions = suggestionsForFormulationSection(selectedMechanisms, id);
    if (!suggestions.length) return;
    updateSection(id, suggestions.map((item) => `- ${item}`).join("\n"));
  }

  function move(direction: -1 | 1) {
    const next = builderSteps[activeIndex + direction];
    if (!next) return;
    if (next.id === "draft" && editedDraft === null) setEditedDraft(generatedDraft);
    setActiveStep(next.id);
  }

  async function copyDraft() {
    try {
      await copyTextToClipboard(draft);
    } catch {
      setCopyState("failed");
      announce("Draft not copied. Select the draft text and copy it by hand.");
      return;
    }
    setCopyState("copied");
    window.setTimeout(() => setCopyState((current) => (current === "copied" ? "idle" : current)), 1800);
  }

  return (
    <FormulationPageShell>
      <InformationPageHeader
        className="border-b border-[color:var(--border)] pb-5"
        title="Build a formulation that can be tested"
        subtitle="Select candidate mechanisms, structure them with a clinical framework, challenge the hypothesis, then edit a de-identified draft."
      />

      <StepProgress active={activeStep} onChange={setActiveStep} />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          {activeStep === "select" ? (
            <section className={cn(formulationCard, "overflow-hidden")} data-testid="formulation-builder-select">
              <StepHeading
                eyebrow="1 · Select"
                title="Mechanism hypotheses"
                body="Search and add mechanisms that may explain the pattern. Selection is provisional: evidence and alternatives come next."
              />

              <div className="grid gap-4 p-4 sm:p-5">
                {selectedMechanisms.length ? (
                  <div className="rounded-lg bg-[color:var(--clinical-accent-soft)] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className={eyebrowText}>Selected hypotheses</p>
                        <p className="mt-1 text-sm font-bold text-[color:var(--text-heading)]">
                          {selectedMechanisms.length} {selectedMechanisms.length === 1 ? "mechanism" : "mechanisms"} in
                          the thread
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => (isDirty ? setConfirmClearOpen(true) : clearMechanisms())}
                        className="inline-flex min-h-tap items-center gap-2 rounded-lg px-3 text-xs font-semibold text-[color:var(--text-muted)] hover:bg-[color:var(--surface)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                        Clear
                      </button>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {selectedMechanisms.map((mechanism) => (
                        <button
                          key={mechanism.id}
                          type="button"
                          onClick={() => toggleMechanism(mechanism.id)}
                          aria-label={`Remove ${mechanism.name}`}
                          className="inline-flex min-h-tap items-center gap-2 rounded-lg border border-[color:var(--clinical-accent-border)] bg-[color:var(--surface)] px-3 text-xs font-semibold text-[color:var(--text-heading)]"
                        >
                          <Check className="h-3.5 w-3.5 text-[color:var(--clinical-accent)]" aria-hidden />
                          {mechanism.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="grid min-h-36 place-items-center rounded-xl border border-dashed border-[color:var(--border-strong)] bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] bg-[size:32px_32px] p-5 text-center">
                    <div className="px-6 py-4">
                      <Network className="mx-auto h-6 w-6 text-[color:var(--clinical-accent)]" aria-hidden />
                      <h3 className="mt-2 text-base font-extrabold text-[color:var(--text-heading)]">
                        No mechanisms selected
                      </h3>
                      <p className="mt-1 max-w-sm text-sm font-medium leading-5 text-[color:var(--text-muted)]">
                        Search by mechanism, clinical clue, patient phrase, symptom, or domain.
                      </p>
                    </div>
                  </div>
                )}

                <CatalogueToolbar
                  search={{
                    query,
                    onQueryChange: setQuery,
                    placeholder: "Search mechanisms or patient language…",
                    label: "Search formulation mechanisms",
                  }}
                  sort={{
                    value: domain,
                    onChange: setDomain,
                    label: "Filter mechanisms by domain",
                    options: [
                      { value: "all", label: "All domains" },
                      ...formulationDomains.map((item) => ({ value: item, label: item })),
                    ],
                  }}
                  appliedFilters={
                    domain !== "all"
                      ? [{ id: "domain", groupLabel: "Domain", valueLabel: domain, onRemove: () => setDomain("all") }]
                      : []
                  }
                  onClearFilters={domain !== "all" ? () => setDomain("all") : undefined}
                  matchCount={visibleMechanisms.length}
                  noun="mechanism"
                />

                {/* Divided rows bleeding to the step card's edges, not a grid of
                    small cards inside it: the step card is the one box. */}
                <div
                  className="-mx-4 grid divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] sm:-mx-5"
                  aria-label="Available mechanisms"
                >
                  {visibleMechanisms.map((mechanism) => {
                    const checked = selectedIds.includes(mechanism.id);
                    return (
                      <label
                        key={mechanism.id}
                        className={cn(
                          "group grid min-h-12 cursor-pointer grid-cols-[2rem_minmax(0,1fr)] gap-3 px-4 py-3.5 transition-colors sm:px-5",
                          checked
                            ? "bg-[color:var(--clinical-accent-soft)]"
                            : "bg-[color:var(--surface)] hover:bg-[color:var(--surface-subtle)]",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMechanism(mechanism.id)}
                          className="peer sr-only"
                        />
                        <span
                          className={cn(
                            "mt-0.5 grid h-7 w-7 place-items-center rounded-md border text-transparent transition peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[color:var(--focus)]",
                            checked
                              ? "border-[color:var(--clinical-accent)] bg-[color:var(--clinical-accent)] text-[color:var(--clinical-accent-contrast)]"
                              : "border-[color:var(--border-strong)] bg-[color:var(--surface)]",
                          )}
                        >
                          <Check className="h-4 w-4" aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-extrabold text-[color:var(--text-heading)]">
                            {mechanism.name}
                          </span>
                          <span className="mt-1 line-clamp-2 block text-xs font-medium leading-5 text-[color:var(--text-muted)]">
                            {mechanism.formulationUse}
                          </span>
                          <span className="mt-2 block">
                            <MechanismDomainChips values={mechanism.domains} limit={2} />
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div className="rounded-lg bg-[color:var(--surface-subtle)] p-4">
                  <p className={eyebrowText}>Formulation language</p>
                  <p className="mt-2 text-sm font-semibold leading-6 text-[color:var(--text-heading)]">
                    {selectedMechanisms.length
                      ? selectedMechanisms.map((mechanism) => mechanism.exampleSentence).join(" ")
                      : "Select mechanisms to develop formulation language and treatment targets."}
                  </p>
                </div>
              </div>
            </section>
          ) : null}

          {activeStep === "structure" ? (
            <section className={cn(formulationCard, "overflow-hidden")} data-testid="formulation-builder-structure">
              <StepHeading
                eyebrow="2 · Structure"
                title="Choose a formulation framework"
                body="Use the framework that best serves the clinical task. Mechanism-derived suggestions remain editable and should be checked against the case."
              />
              <div className="grid gap-5 p-4 sm:p-5">
                <div
                  className="-mx-4 grid divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] sm:-mx-5"
                  role="radiogroup"
                  aria-label="Formulation framework"
                >
                  {formulationTemplates.map((template) => {
                    const active = template.id === templateId;
                    const selectTemplate = () => {
                      if (template.id === templateId) return;
                      setTemplateId(template.id);
                      setEditedDraft(null);
                    };
                    return (
                      <label
                        key={template.id}
                        className={cn(
                          "grid min-h-12 cursor-pointer grid-cols-[2rem_minmax(0,1fr)] items-center gap-3 px-4 py-3 sm:px-5",
                          active
                            ? "bg-[color:var(--clinical-accent-soft)]"
                            : "bg-[color:var(--surface)] hover:bg-[color:var(--surface-subtle)]",
                        )}
                        // Controlled `sr-only` radios can miss native label activation after
                        // large scroll-into-view (Production UI shard flake on PR #1788). Drive
                        // selection from the label click as well as input onChange.
                        onClick={selectTemplate}
                      >
                        <input
                          type="radio"
                          name="formulation-template"
                          value={template.id}
                          checked={active}
                          onChange={selectTemplate}
                          className="peer sr-only"
                        />
                        <span
                          className={cn(
                            "grid h-7 w-7 place-items-center rounded-full border peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[color:var(--focus)]",
                            active
                              ? "border-[color:var(--clinical-accent)] bg-[color:var(--clinical-accent)] text-[color:var(--clinical-accent-contrast)]"
                              : "border-[color:var(--border-strong)] text-transparent",
                          )}
                        >
                          <Check className="h-4 w-4" aria-hidden />
                        </span>
                        <span>
                          <span className="block text-sm font-extrabold text-[color:var(--text-heading)]">
                            {template.label}
                          </span>
                          <span className="mt-1 block text-xs font-medium text-[color:var(--text-muted)]">
                            {formulationSectionsForTemplate(template.id).length} structured sections
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                {/* Each framework section is a divided block of the step card,
                    not a card nested inside it. */}
                <div className="-mx-4 -mt-5 grid divide-y divide-[color:var(--border)] border-b border-[color:var(--border)] sm:-mx-5">
                  {activeSections.map((section) => {
                    const suggestions = suggestionsForFormulationSection(selectedMechanisms, section.id);
                    return (
                      <article key={section.id} className="px-4 py-4 sm:px-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-extrabold text-[color:var(--text-heading)]">{section.label}</h3>
                            <p className="mt-1 text-xs font-medium leading-5 text-[color:var(--text-muted)]">
                              {section.prompt}
                            </p>
                          </div>
                          {suggestions.length ? (
                            <button
                              type="button"
                              onClick={() => applySuggestions(section.id)}
                              className="inline-flex min-h-tap items-center gap-1.5 rounded-md border border-[color:var(--clinical-accent-border)] bg-[color:var(--clinical-accent-soft)] px-2.5 text-xs font-semibold text-[color:var(--clinical-accent)]"
                            >
                              <Sparkles className="h-3.5 w-3.5" aria-hidden />
                              Use suggestions
                            </button>
                          ) : null}
                        </div>
                        <textarea
                          value={sectionNotes[section.id] ?? ""}
                          onChange={(event) => updateSection(section.id, event.target.value)}
                          rows={3}
                          aria-label={section.label}
                          placeholder="Add de-identified case evidence…"
                          autoComplete="off"
                          spellCheck={false}
                          data-gramm="false"
                          data-enable-grammarly="false"
                          className={cn(fieldControlPlain, "mt-3 h-auto min-h-24 resize-y p-3 font-medium leading-6")}
                        />
                        {suggestions.length ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {suggestions.map((suggestion) => (
                              <span
                                key={suggestion}
                                className="rounded-md bg-[color:var(--surface-subtle)] px-2 py-1 text-2xs font-semibold leading-4 text-[color:var(--text-muted)]"
                              >
                                {suggestion}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </div>
            </section>
          ) : null}

          {activeStep === "review" ? (
            <section className={cn(formulationCard, "overflow-hidden")} data-testid="formulation-builder-review">
              <StepHeading
                eyebrow="3 · Review"
                title="Challenge the working hypothesis"
                body="A useful formulation remains provisional. Record what supports it, what competes with it, and what would change your mind."
              />
              {/* Divided blocks of the step card, not cards inside it. */}
              <div className="grid divide-y divide-[color:var(--border)]">
                {formulationQualityPrompts.map((prompt, index) => {
                  const starter =
                    prompt.id === "quality-evidence"
                      ? selectedMechanisms.flatMap((mechanism) => mechanism.fitIndicators).slice(0, 2)
                      : prompt.id === "quality-intervention"
                        ? selectedMechanisms.map((mechanism) => mechanism.treatmentLeverage).slice(0, 2)
                        : selectedMechanisms.flatMap((mechanism) => mechanism.poorFitIndicators).slice(0, 2);
                  return (
                    <article key={prompt.id} className="px-4 py-4 sm:px-5">
                      <div className="flex items-start gap-3">
                        <span className="nums grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[color:var(--clinical-accent-soft)] text-xs font-extrabold text-[color:var(--clinical-accent)]">
                          {index + 1}
                        </span>
                        <div>
                          <h3 className="text-sm font-extrabold text-[color:var(--text-heading)]">{prompt.label}</h3>
                          <p className="mt-1 text-xs font-medium leading-5 text-[color:var(--text-muted)]">
                            {prompt.prompt}
                          </p>
                        </div>
                      </div>
                      <textarea
                        value={qualityNotes[prompt.id] ?? ""}
                        onChange={(event) => {
                          setQualityNotes((current) => ({ ...current, [prompt.id]: event.target.value }));
                          discardUneditedDraft();
                        }}
                        rows={4}
                        aria-label={prompt.label}
                        placeholder="Record a concise review note…"
                        autoComplete="off"
                        spellCheck={false}
                        data-gramm="false"
                        data-enable-grammarly="false"
                        className={cn(fieldControlPlain, "mt-3 h-auto min-h-28 resize-y p-3 font-medium leading-6")}
                      />
                      {starter.length ? (
                        <div className="mt-2 rounded-lg bg-[color:var(--surface-subtle)] p-2.5">
                          <p className={eyebrowText}>Consider</p>
                          <p className="mt-1 text-2xs font-medium leading-4 text-[color:var(--text-muted)]">
                            {starter.join(" · ")}
                          </p>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
              <div className="border-t border-[color:var(--border)] bg-[color:var(--surface-subtle)] px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[color:var(--text-muted)]">
                  <ShieldCheck className="h-4 w-4 text-[color:var(--clinical-accent)]" aria-hidden />
                  <span className="nums">
                    {completedQuality}/{formulationQualityPrompts.length}
                  </span>{" "}
                  quality prompts completed
                </div>
              </div>
            </section>
          ) : null}

          {activeStep === "draft" ? (
            <section className={cn(formulationCard, "overflow-hidden")} data-testid="formulation-builder-draft">
              <StepHeading
                eyebrow="4 · Draft"
                title="Edit the formulation"
                body="The generated text combines your selected mechanisms, framework notes, and quality review. Edit it until every statement is supported by the case."
              />
              <div className="grid gap-4 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 text-[color:var(--clinical-accent)]" aria-hidden />
                    <p className={eyebrowText}>Working draft</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        editedDraft !== null && editedDraft !== generatedDraft
                          ? setConfirmRegenerateOpen(true)
                          : setEditedDraft(generatedDraft)
                      }
                      className="inline-flex min-h-tap items-center gap-1.5 rounded-md border border-[color:var(--border-strong)] bg-[color:var(--surface)] px-3 text-xs font-semibold text-[color:var(--text-muted)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                      Regenerate
                    </button>
                    <button
                      type="button"
                      onClick={copyDraft}
                      className={cn(primaryControl, "gap-1.5 rounded-md px-3 text-xs")}
                    >
                      <Clipboard className="h-3.5 w-3.5" aria-hidden />
                      {copyState === "copied" ? "Copied" : copyState === "failed" ? "Not copied" : "Copy draft"}
                    </button>
                  </div>
                </div>
                {copyState === "failed" ? (
                  <p role="status" className="text-sm font-semibold text-[color:var(--text-heading)]">
                    Couldn&apos;t copy. Select the draft text and copy it yourself.
                  </p>
                ) : null}
                {editedDraft !== null && editedDraft !== generatedDraft ? (
                  <p className="text-xs font-medium leading-5 text-[color:var(--text-muted)]">
                    Your edits are kept. Regenerate rebuilds the draft from the earlier steps and replaces them.
                  </p>
                ) : null}
                <textarea
                  value={draft}
                  onChange={(event) => setEditedDraft(event.target.value)}
                  rows={22}
                  aria-label="Formulation draft"
                  autoComplete="off"
                  spellCheck={false}
                  data-gramm="false"
                  data-enable-grammarly="false"
                  className={cn(fieldControlPlain, "h-auto min-h-[32rem] resize-y rounded-xl p-4 font-mono leading-6")}
                />
                <div className="rounded-xl border border-[color:var(--warning-border)] bg-[color:var(--warning-soft)] p-4 text-sm font-medium leading-6 text-[color:var(--text-muted)]">
                  <p className="font-extrabold text-[color:var(--text-heading)]">Review before clinical use</p>
                  <p className="mt-1">
                    Confirm chronology, risk, strengths, cultural context, alternative explanations, and the patient’s
                    own account. Remove any unsupported mechanism language.
                  </p>
                </div>
              </div>
            </section>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] p-3 shadow-[var(--shadow-inset)]">
            <button
              type="button"
              onClick={(event: MouseEvent<HTMLButtonElement>) => {
                if (activeIndex === 0) {
                  ignoreUnavailableActivation(event);
                  return;
                }
                move(-1);
              }}
              aria-disabled={activeIndex === 0 ? true : undefined}
              aria-describedby={activeIndex === 0 ? prevUnavailableId : undefined}
              className={cn(
                "inline-flex min-h-tap items-center gap-2 rounded-lg border border-[color:var(--border-strong)] bg-[color:var(--surface)] px-4 text-sm font-semibold text-[color:var(--text-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--focus)]",
                // Remove the disabled recipe when the pager becomes available:
                // WebKit can retain its pseudo-state paint after re-enabling.
                activeIndex === 0 && controlDisabled,
              )}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              Previous
            </button>
            {activeIndex === 0 ? (
              <span id={prevUnavailableId} className="sr-only">
                You are on the first step.
              </span>
            ) : null}
            {activeIndex < builderSteps.length - 1 ? (
              <>
                <button
                  type="button"
                  onClick={(event: MouseEvent<HTMLButtonElement>) => {
                    if (activeStep === "select" && selectedMechanisms.length === 0) {
                      ignoreUnavailableActivation(event);
                      return;
                    }
                    move(1);
                  }}
                  aria-disabled={activeStep === "select" && selectedMechanisms.length === 0 ? true : undefined}
                  aria-describedby={
                    activeStep === "select" && selectedMechanisms.length === 0 ? nextUnavailableId : undefined
                  }
                  className={cn(
                    primaryControl,
                    "px-4 shadow-[var(--e0)]",
                    activeStep === "select" && selectedMechanisms.length === 0 && controlDisabled,
                  )}
                >
                  {activeStep === "select"
                    ? "Continue to framework"
                    : activeStep === "structure"
                      ? "Review quality"
                      : "Create draft"}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
                {activeStep === "select" && selectedMechanisms.length === 0 ? (
                  <span id={nextUnavailableId} className="sr-only">
                    Select at least one mechanism to continue.
                  </span>
                ) : null}
              </>
            ) : (
              <Link
                href="/formulation"
                className="inline-flex min-h-tap items-center gap-2 rounded-lg border border-[color:var(--border-strong)] bg-[color:var(--surface)] px-4 text-sm font-semibold text-[color:var(--text)]"
              >
                Search another mechanism
                <Search className="h-4 w-4" aria-hidden />
              </Link>
            )}
          </div>
        </div>

        <BuilderThread mechanisms={selectedMechanisms} templateId={templateId} completedQuality={completedQuality} />
      </div>

      <FormulationSafetyNote />

      <ConfirmDialog
        open={confirmClearOpen}
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setConfirmClearOpen(false);
          clearMechanisms();
        }}
        title="Clear formulation?"
        description="This clears your selected mechanisms, framework notes, review notes, and draft edits."
        confirmLabel="Clear all"
        tone="danger"
      />

      <ConfirmDialog
        open={confirmRegenerateOpen}
        onCancel={() => setConfirmRegenerateOpen(false)}
        onConfirm={() => {
          setConfirmRegenerateOpen(false);
          setEditedDraft(generatedDraft);
        }}
        title="Regenerate draft?"
        description="This replaces your hand edits with a new draft generated from the earlier steps."
        confirmLabel="Regenerate draft"
        tone="danger"
      />
    </FormulationPageShell>
  );
}
