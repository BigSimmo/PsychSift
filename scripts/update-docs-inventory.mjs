#!/usr/bin/env node
/**
 * Keep the exact repository inventory in docs/scripts-index.md synchronized.
 *
 * The scripts index is intentionally curated rather than exhaustive, but its
 * headline counts are generated facts. Write mode refreshes those counts;
 * --check fails when they drift so verify:cheap and CI catch missed updates.
 *
 * The same script also generates two catalogue blocks so no tracked document is unreachable from an
 * entry point (documentation audit, 5 Dec 2026): the owner decisions in docs/decisions/README.md, and
 * the documents that docs/README.md does not otherwise link, in docs/README.md. Both sit between
 * BEGIN/END markers; text outside the markers stays hand-written. Write mode refreshes them and
 * --check fails when they drift.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isDirectEntrypoint } from "./lib/is-entrypoint.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptsIndexPath = path.join(repoRoot, "docs", "scripts-index.md");
const packageJsonPath = path.join(repoRoot, "package.json");

const inventoryPattern =
  /Curated map of `scripts\/` \((?:~)?\d+ files\) and the `package\.json` script surface \((?:~)?\d+ entries\),/;
const inventoryMatchPattern =
  /Curated map of `scripts\/` \((?:~)?(\d+) files\) and the `package\.json` script surface \((?:~)?(\d+) entries\),/;

export const INVENTORY_TOLERANCE = 5;

export function parseScriptsInventoryCounts(markdown) {
  const match = inventoryMatchPattern.exec(markdown);
  if (!match) return null;
  return {
    scriptFileCount: parseInt(match[1], 10),
    npmScriptCount: parseInt(match[2], 10),
  };
}

export function isInventoryWithinTolerance(currentCounts, expectedCounts, tolerance = INVENTORY_TOLERANCE) {
  if (!currentCounts || !expectedCounts) return false;
  const fileDiff = Math.abs(currentCounts.scriptFileCount - expectedCounts.scriptFileCount);
  const scriptDiff = Math.abs(currentCounts.npmScriptCount - expectedCounts.npmScriptCount);
  return fileDiff <= tolerance && scriptDiff <= tolerance;
}

export function renderScriptsInventorySummary(scriptFileCount, npmScriptCount) {
  return `Curated map of \`scripts/\` (${scriptFileCount} files) and the \`package.json\` script surface (${npmScriptCount} entries),`;
}

export function updateScriptsInventoryText(markdown, scriptFileCount, npmScriptCount) {
  if (!inventoryPattern.test(markdown)) {
    throw new Error("docs/scripts-index.md is missing its generated repository inventory summary");
  }
  return markdown.replace(inventoryPattern, renderScriptsInventorySummary(scriptFileCount, npmScriptCount));
}

export function countTrackedScriptFiles(nullDelimitedPaths) {
  return nullDelimitedPaths.split("\0").filter((filePath) => filePath.startsWith("scripts/")).length;
}

export function collectRepositoryInventory() {
  const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));
  const trackedScripts = execFileSync("git", ["ls-files", "-z", "--", "scripts"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  return {
    scriptFileCount: countTrackedScriptFiles(trackedScripts),
    npmScriptCount: Object.keys(packageJson.scripts ?? {}).length,
  };
}

const docsReadmePath = path.join(repoRoot, "docs", "README.md");
const decisionsReadmePath = path.join(repoRoot, "docs", "decisions", "README.md");

export const DECISIONS_BLOCK = {
  begin: "<!-- BEGIN:generated-decision-entries -->",
  end: "<!-- END:generated-decision-entries -->",
};
export const UNCATALOGUED_BLOCK = {
  begin: "<!-- BEGIN:generated-uncatalogued -->",
  end: "<!-- END:generated-uncatalogued -->",
};

/** Folders whose own generators or archive rules already index them, so the catalogue skips them. */
const CATALOGUE_SKIP_PREFIXES = [
  "docs/archive/",
  "docs/outstanding-issues-inbox/",
  "docs/superpowers/",
  "docs/decisions/",
];
/** Markdown outside docs/ that is a guide rather than a vendored or tool-owned file. */
const OUTSIDE_DOCS_PREFIXES = [".design-sync/", ".gitar/", ".superpowers/"];

/** First `# ` heading of a Markdown file, made safe to put inside a list item; the file name if none. */
export function documentTitle(markdown, fallback) {
  const body = markdown.replace(/^---\n[\s\S]*?\n---\n/u, "");
  const heading = /^#\s+(.+?)\s*#*\s*$/mu.exec(body);
  const raw = heading ? heading[1] : fallback;
  const plain = raw
    .replace(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/[`*_<>|\\[\]]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  const title = plain.length > 110 ? `${plain.slice(0, 107).trimEnd()}...` : plain;
  return title || fallback;
}

/** Repository-relative paths that a Markdown file links to, by link target or by backticked path. */
export function linkedPaths(markdown, fromFile) {
  const found = new Set();
  const base = path.posix.dirname(fromFile);
  for (const match of markdown.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/gu)) {
    const target = match[1];
    if (/^[a-z][a-z0-9+.-]*:/iu.test(target)) continue;
    let resolved;
    try {
      resolved = path.posix.normalize(path.posix.join(base, decodeURI(target)));
    } catch {
      continue;
    }
    found.add(resolved);
  }
  for (const match of markdown.matchAll(/`([A-Za-z0-9_./-]+\.md)`/gu)) found.add(path.posix.normalize(match[1]));
  return found;
}

export function replaceBlock(markdown, block, lines, fileLabel) {
  const start = markdown.indexOf(block.begin);
  const end = markdown.indexOf(block.end);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`${fileLabel} is missing its generated block markers (${block.begin})`);
  }
  const before = markdown.slice(0, start + block.begin.length);
  const after = markdown.slice(end);
  return `${before}\n\n${lines.join("\n")}\n\n${after}`;
}

export function stripBlock(markdown, block) {
  const start = markdown.indexOf(block.begin);
  const end = markdown.indexOf(block.end);
  if (start === -1 || end === -1 || end < start) return markdown;
  return markdown.slice(0, start) + markdown.slice(end + block.end.length);
}

function listLines(entries) {
  return entries.map(({ rel, title }) => `- [${title}](${encodeURI(rel)})`);
}

/**
 * Pure planner for both catalogue blocks. `files` are tracked Markdown paths, `read(path)` returns
 * their text. Returns the entries to list in docs/decisions/README.md and in docs/README.md.
 */
export function planCatalogue(files, read) {
  const sorted = [...files].sort();
  const byTitle = (rel, from) => ({
    rel: path.posix.relative(path.posix.dirname(from), rel),
    title: documentTitle(read(rel), path.posix.basename(rel, ".md")),
    path: rel,
  });

  const decisions = sorted
    .filter((f) => f.startsWith("docs/decisions/") && f !== "docs/decisions/README.md" && f.endsWith(".md"))
    .map((f) => byTitle(f, "docs/decisions/README.md"));

  const docsReadme = stripBlock(read("docs/README.md"), UNCATALOGUED_BLOCK);
  const entryTexts = [
    ["docs/README.md", docsReadme],
    ["README.md", read("README.md")],
    ["AGENTS.md", read("AGENTS.md")],
    ["CLAUDE.md", read("CLAUDE.md")],
  ];
  const linked = new Set();
  for (const [from, text] of entryTexts) for (const p of linkedPaths(text, from)) linked.add(p);

  const candidates = sorted.filter((f) => {
    if (!f.endsWith(".md") || f === "docs/README.md") return false;
    if (f.startsWith("docs/")) return !CATALOGUE_SKIP_PREFIXES.some((prefix) => f.startsWith(prefix));
    return OUTSIDE_DOCS_PREFIXES.some((prefix) => f.startsWith(prefix));
  });
  const uncatalogued = candidates.filter((f) => !linked.has(f)).map((f) => byTitle(f, "docs/README.md"));
  return { decisions, uncatalogued };
}

export function renderDecisionsBlock(entries) {
  return [
    `_Generated by \`npm run docs:update\`: ${entries.length} entries, newest first. Do not edit between the markers._`,
    "",
    ...listLines([...entries].reverse()),
  ];
}

export function renderUncataloguedBlock(entries) {
  return [
    `_Generated by \`npm run docs:update\`: ${entries.length} documents that nothing above links, so every live document is reachable from this page. Do not edit between the markers; link a document from the lists above and it drops out of this one._`,
    "",
    ...listLines(entries),
  ];
}

function collectCatalogue() {
  const tracked = execFileSync("git", ["ls-files", "-z", "--", "*.md"], { cwd: repoRoot, encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .filter((f) => existsSync(path.join(repoRoot, f)));
  const read = (rel) => readFileSync(path.join(repoRoot, rel), "utf8");
  const plan = planCatalogue(tracked, read);
  const docsReadme = replaceBlock(
    read("docs/README.md"),
    UNCATALOGUED_BLOCK,
    renderUncataloguedBlock(plan.uncatalogued),
    "docs/README.md",
  );
  const decisionsReadme = replaceBlock(
    read("docs/decisions/README.md"),
    DECISIONS_BLOCK,
    renderDecisionsBlock(plan.decisions),
    "docs/decisions/README.md",
  );
  return {
    docsReadme,
    decisionsReadme,
    counts: { decisions: plan.decisions.length, uncatalogued: plan.uncatalogued.length },
  };
}

/** Returns true when the catalogue blocks are current (or were just rewritten). */
function syncCatalogue({ check }) {
  const next = collectCatalogue();
  const targets = [
    [docsReadmePath, "docs/README.md", next.docsReadme],
    [decisionsReadmePath, "docs/decisions/README.md", next.decisionsReadme],
  ];
  let current = true;
  for (const [file, , expected] of targets) {
    if (readFileSync(file, "utf8") === expected) continue;
    current = false;
    if (!check) writeFileSync(file, expected, "utf8");
  }
  const summary = `${next.counts.decisions} decision entries, ${next.counts.uncatalogued} uncatalogued documents`;
  if (current) console.log(`Docs catalogue current: ${summary}.`);
  else if (check) {
    console.error(
      `docs/README.md or docs/decisions/README.md catalogue is stale (${summary}). Run \`npm run docs:update\` and commit the result.`,
    );
    process.exitCode = 1;
  } else console.log(`Updated docs catalogue: ${summary}.`);
  return current;
}

function main() {
  syncCatalogue({ check: process.argv.includes("--check") });
  const current = readFileSync(scriptsIndexPath, "utf8");
  const { scriptFileCount, npmScriptCount } = collectRepositoryInventory();
  const currentCounts = parseScriptsInventoryCounts(current);
  const check = process.argv.includes("--check");
  const force = process.argv.includes("--force");
  const withinTolerance = isInventoryWithinTolerance(currentCounts, { scriptFileCount, npmScriptCount });

  if (
    currentCounts &&
    currentCounts.scriptFileCount === scriptFileCount &&
    currentCounts.npmScriptCount === npmScriptCount
  ) {
    console.log(`Docs inventory current: ${scriptFileCount} script files, ${npmScriptCount} npm scripts.`);
    return;
  }

  if (withinTolerance && !force) {
    if (check) {
      console.log(
        `Docs inventory within tolerance (current: ${currentCounts.scriptFileCount} files, ${currentCounts.npmScriptCount} scripts; expected: ${scriptFileCount} files, ${npmScriptCount} scripts).`,
      );
      return;
    }
    console.log(
      `Docs inventory preserved within tolerance (current: ${currentCounts.scriptFileCount} files, ${currentCounts.npmScriptCount} scripts; expected: ${scriptFileCount} files, ${npmScriptCount} scripts; pass --force to rewrite).`,
    );
    return;
  }

  if (check) {
    console.error(
      `docs/scripts-index.md inventory is stale. Run \`npm run docs:update\` ` +
        `(expected ${scriptFileCount} script files and ${npmScriptCount} npm scripts, current: ${currentCounts?.scriptFileCount ?? "unknown"} and ${currentCounts?.npmScriptCount ?? "unknown"}).`,
    );
    process.exitCode = 1;
    return;
  }

  const expected = updateScriptsInventoryText(current, scriptFileCount, npmScriptCount);
  writeFileSync(scriptsIndexPath, expected, "utf8");
  console.log(
    `Updated docs/scripts-index.md inventory: ${scriptFileCount} script files, ${npmScriptCount} npm scripts.`,
  );
}

const invokedDirectly = isDirectEntrypoint(import.meta.url);
if (invokedDirectly) main();
