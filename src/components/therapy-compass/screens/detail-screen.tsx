"use client";

import { useMemo } from "react";

import { focusRing } from "@/components/card-recipes";
import { RecordReportProblem } from "@/components/clinical-dashboard/record-report-problem";
import { inPageAnchor } from "@/components/in-page-nav/in-page-nav-classes";
import { InformationPageFooter, InformationPageShell } from "@/components/information-page-shell";
import { RecordBody, RecordIntro } from "@/components/clinical-record-panels";
import { cn } from "@/components/ui-primitives";
import { DesktopSplitList, type DesktopSplitGroup } from "@/components/work-frame/desktop-split-list";
import { ClinicalSplit } from "@/components/work-frame/work-desktop-layout";
import { therapyRecordHref, therapyScreenHref } from "@/lib/therapy-compass-navigation";

import { useTcBindings } from "../bindings";
import { cardPreviewText, splitIndications } from "../data/select";
import { TherapyKeyFacts } from "../record/key-facts";
import { therapyKeyFactCards } from "../record/key-fact-cards";
import { RelatedTherapies } from "../record/related-therapies";
import { TherapyCompareAction } from "../record/compare-action";
import { TherapySaveNotice } from "../record/save-notice";
import { TherapyRecordSections, TherapySafetySection } from "../record/record-sections";
import { TherapySourceProvenance } from "../record/source-provenance";
import type { TherapySourceLink } from "@/lib/therapy-source-links";
import { TherapyRecordNavHeader } from "../therapy-record-nav-header";
import { LoadingState, StatusBadge, TagRow } from "../ui";
import { useTherapyFavourite } from "../use-therapy-favourite";

/**
 * One therapy record.
 *
 * The page is a single reading column at every width. It used to be a two-column
 * grid whose right rail carried "At a glance" and the provenance card: on a
 * phone that rail stacked underneath everything, so the highest-yield facts on
 * the record landed below the fold and below four buttons. Those facts are now
 * the strip directly under the title, the navigation is in the header, and what
 * is left in the column is the record itself, in reading order.
 *
 * From 1024px the list of therapies sits in a column beside that reading
 * column (`ClinicalSplit`); below 1024px it is not drawn at all.
 */
/**
 * `serverSourceLinks` are the owner-confirmed source links the route resolved on the
 * server for the slug in the address. They apply only while that therapy is the one on
 * screen, so moving to another record never shows the first record's links.
 */
export function DetailScreen({
  serverSourceLinks,
}: { serverSourceLinks?: { slug: string; links: readonly TherapySourceLink[] } } = {}) {
  const b = useTcBindings();
  const t = b.selectedTherapy;
  const favourite = useTherapyFavourite(t?.slug ?? null);
  const currentSlug = t?.slug ?? null;
  const { therapies, workspaceHref } = b;
  // The desktop list beside the record (from 1024px; not drawn below it): every
  // therapy by category, A to Z inside each. Links keep the workspace's
  // shareable state, the same way the record's own back link does.
  const splitGroups = useMemo<DesktopSplitGroup[]>(() => {
    const byCategory = new Map<string, typeof therapies>();
    for (const therapy of therapies) {
      const bucket = byCategory.get(therapy.category);
      if (bucket) bucket.push(therapy);
      else byCategory.set(therapy.category, [therapy]);
    }
    const byName = (left: string, right: string) => left.localeCompare(right, "en", { sensitivity: "base" });
    return [...byCategory.entries()]
      .sort(([left], [right]) => byName(left, right))
      .map(([category, items]) => ({
        key: category,
        label: category,
        items: [...items]
          .sort((left, right) => byName(left.name, right.name))
          .map((therapy) => ({
            key: therapy.slug,
            href: workspaceHref(therapyRecordHref(therapy.slug)),
            title: therapy.name,
            current: therapy.slug === currentSlug,
          })),
      }));
  }, [therapies, workspaceHref, currentSlug]);
  if (!t) return <LoadingState />;

  const { notice, saved, toggleFavourite } = favourite;
  const summary = cardPreviewText(t.clinicalSummary, { exclude: t.name, maxSentences: 3 }) || t.clinicalSummary;
  const glanced = new Set(
    therapyKeyFactCards(t)
      .filter((card) => card.id !== "cautions")
      .map((card) => card.body.trim()),
  );
  const notGlanced = (body: string | null | undefined) => {
    const text = body?.trim() ?? "";
    return Boolean(text && !glanced.has(text));
  };
  const jumpItems = [
    Boolean(t.contraindicationsOrCautions?.trim() || t.warnings.filter(Boolean).length)
      ? { id: "therapy-safety", label: "Safety & cautions" }
      : null,
    t.bestUsedFor?.trim() ? { id: "therapy-use", label: "Use when" } : null,
    t.targetSymptoms?.trim() ? { id: "therapy-targets", label: "What it targets" } : null,
    splitIndications(t)?.trim() ? { id: "therapy-goals", label: "Treatment goals" } : null,
    t.mechanism?.trim() ? { id: "therapy-mechanism", label: "How it works" } : null,
    t.deliverySteps?.trim() ? { id: "therapy-delivery", label: "How to deliver it" } : null,
    notGlanced(t.timeRequired) ? { id: "therapy-time", label: "Time and intensity" } : null,
    notGlanced(t.setting) ? { id: "therapy-setting", label: "Where it is delivered" } : null,
    notGlanced(t.patientPopulation) ? { id: "therapy-population", label: "Who it suits" } : null,
    t.commonPitfalls?.trim() ? { id: "therapy-pitfalls", label: "Common pitfalls" } : null,
    t.homework?.trim() ? { id: "therapy-stepping", label: "Stepping up or switching" } : null,
    b.relatedForSelected.length ? { id: "therapy-related", label: "Related therapies" } : null,
    { id: "therapy-sources", label: "Source & review" },
  ].filter((item): item is { id: string; label: string } => item !== null);

  return (
    <>
      <TherapyRecordNavHeader
        therapy={t}
        active="overview"
        backHref={b.workspaceHref(therapyScreenHref("search"))}
        backLabel="Therapy search"
        testIdPrefix="therapy-detail"
        saved={saved}
        onToggleSave={() => void toggleFavourite()}
      />
      <InformationPageShell testId="therapy-detail-page" gap={false}>
        <ClinicalSplit
          listLabel="Therapies"
          testId="therapy-detail-split"
          // The record's pinned header carries its tabs (about 8.25rem), so
          // the list sticks below that rather than at the default 5rem.
          className="[--clinical-split-top:9.25rem]"
          list={<DesktopSplitList heading="Therapies by category" groups={splitGroups} />}
          detail={
            <>
              <section data-screen-label="Detail">
                <RecordBody>
                  <TherapySaveNotice notice={notice} />
                  <RecordIntro
                    // The category always leads. It used to be replaced by "Also
                    // known as …" for any record carrying an alias, which quietly
                    // cost every one of those records the one line that says what
                    // family of therapy this is. The aliases keep their place, one
                    // line further down.
                    eyebrow={t.category}
                    title={t.name}
                    line={summary}
                    meta={
                      t.aliases.length ? (
                        <p className="m-0 text-xs text-[color:var(--text-muted)]">
                          Also known as {t.aliases.join(", ")}
                        </p>
                      ) : null
                    }
                    tags={
                      <>
                        <StatusBadge status={t.reviewStatus} />
                        <TagRow tags={t.tags.length ? t.tags : [t.category]} max={4} />
                      </>
                    }
                    actions={<TherapyCompareAction therapy={t} />}
                  />
                  <TherapyKeyFacts therapy={t} />
                  {jumpItems.length > 2 ? (
                    <nav
                      aria-label="Jump to section"
                      data-print-hide
                      data-testid="therapy-detail-jump-strip"
                      className="rounded-lg border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-2"
                    >
                      <details open>
                        <summary className="flex min-h-tap cursor-pointer list-none items-center text-2xs font-semibold uppercase tracking-label text-[color:var(--text-muted)]">
                          On this page
                        </summary>
                        <ul className="mt-1 flex flex-wrap gap-1.5">
                          {jumpItems.map((item) => (
                            <li key={item.id}>
                              <a
                                href={`#${item.id}`}
                                className={cn(
                                  "inline-flex min-h-tap items-center rounded-md border border-[color:var(--border)] bg-[color:var(--surface-subtle)] px-2.5 text-xs font-semibold text-[color:var(--clinical-accent)] hover:border-[color:var(--clinical-accent-border)]",
                                  focusRing,
                                )}
                              >
                                {item.label}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </details>
                    </nav>
                  ) : null}
                  <TherapySafetySection therapy={t} />
                  <TherapyRecordSections therapy={t} />
                  <div id="therapy-related" className={inPageAnchor}>
                    <RelatedTherapies related={b.relatedForSelected} onOpen={(slug) => b.open(slug)} />
                  </div>
                  <div id="therapy-sources" className={inPageAnchor}>
                    <TherapySourceProvenance
                      therapy={t}
                      sourceLinks={serverSourceLinks?.slug === t.slug ? serverSourceLinks.links : []}
                    />
                  </div>
                </RecordBody>
              </section>
              <RecordReportProblem recordType="therapy" recordId={t.slug} className="mt-4" />
              <InformationPageFooter className="mt-4">
                {/* Therapy records name their sources but do not link to them yet (ledger #05WXHX). */}
                Source-grounded therapy reference — verify the record against the sources named under Source &amp;
                review status before clinical use.
              </InformationPageFooter>
            </>
          }
        />
      </InformationPageShell>
    </>
  );
}
