#!/usr/bin/env node
/**
 * clinical-safety-diff — renders a 5-line plain-English summary of whether a PR
 * touches clinician-facing data, MHA sections, guideline change events, RAG ranking,
 * or database migrations so clinical sign-off takes seconds instead of raw diff reading.
 */
import { appendFileSync } from "node:fs";
import { isDirectEntrypoint } from "./lib/is-entrypoint.mjs";
import { safetyPathLists } from "./pr-policy.mjs";

const BUCKETS = [
  { key: "medications", label: "Medications data", test: (f) => /(?:^|\/)medications/i.test(f) },
  { key: "mha", label: "MHA forms/sections", test: (f) => /(?:^|\/)mha/i.test(f) },
  {
    key: "sourceEvents",
    label: "Guideline change register",
    test: (f) => f === "src/data/source-change-events.json" || f === "src/data/source-acquisitions.json",
  },
  {
    key: "rag",
    label: "RAG retrieval/ranking",
    test: (f) => safetyPathLists.ragRanking.some((pattern) => pattern.test(f)),
  },
  { key: "migrations", label: "DB schema migrations", test: (f) => /^supabase\/migrations\//.test(f) },
];

export function summarizeClinicalSafetyDiff(files) {
  const clean = (files ?? []).map((f) => String(f).replace(/\\/g, "/").trim()).filter(Boolean);
  const counts = { medications: 0, mha: 0, sourceEvents: 0, rag: 0, migrations: 0 };
  for (const bucket of BUCKETS) {
    counts[bucket.key] = clean.filter(bucket.test).length;
  }
  const touched = BUCKETS.filter((b) => counts[b.key] > 0).map((b) => `${b.label} (${counts[b.key]})`);
  return { counts, touched, totalFiles: clean.length };
}

export function renderClinicalSafetyDiff(files) {
  const { counts, touched, totalFiles } = summarizeClinicalSafetyDiff(files);
  const verdict =
    touched.length === 0
      ? "Status: No direct medication, MHA, source-register, RAG, or migration files changed."
      : `Status: Clinical sign-off review needed — ${touched.join(", ")}.`;
  return [
    verdict,
    `- Medications files: ${counts.medications} | MHA files: ${counts.mha}`,
    `- Guideline source register updates: ${counts.sourceEvents}`,
    `- RAG retrieval/ranking files: ${counts.rag} (live canary required if behaviour changes)`,
    `- DB schema migrations: ${counts.migrations} of ${totalFiles} changed file(s) (owner merge-only if >0)`,
  ];
}

function main(argv = process.argv.slice(2)) {
  const out = renderClinicalSafetyDiff(argv).join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Clinical Safety Diff\n\n${out}\n`);
  }
  console.log(out);
}

if (isDirectEntrypoint(import.meta.url)) main();
