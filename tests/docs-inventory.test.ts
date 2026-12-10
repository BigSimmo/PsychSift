import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  DECISIONS_BLOCK,
  INVENTORY_TOLERANCE,
  UNCATALOGUED_BLOCK,
  countTrackedScriptFiles,
  documentTitle,
  isInventoryWithinTolerance,
  linkedPaths,
  planCatalogue,
  replaceBlock,
  stripBlock,
  parseScriptsInventoryCounts,
  renderScriptsInventorySummary,
  updateScriptsInventoryText,
} from "../scripts/update-docs-inventory.mjs";

describe("scripts documentation inventory", () => {
  it("renders exact repository counts", () => {
    expect(renderScriptsInventorySummary(181, 195)).toBe(
      "Curated map of `scripts/` (181 files) and the `package.json` script surface (195 entries),",
    );
  });

  it("refreshes legacy approximate counts without changing curated prose", () => {
    const source = [
      "# Scripts index",
      "",
      "Curated map of `scripts/` (~135 files) and the `package.json` script surface (~166 entries),",
      "grouped by purpose.",
    ].join("\n");

    expect(updateScriptsInventoryText(source, 181, 195)).toBe(
      [
        "# Scripts index",
        "",
        "Curated map of `scripts/` (181 files) and the `package.json` script surface (195 entries),",
        "grouped by purpose.",
      ].join("\n"),
    );
  });

  it("fails closed when the generated summary marker is removed", () => {
    expect(() => updateScriptsInventoryText("# Scripts index\n", 181, 195)).toThrow(
      "missing its generated repository inventory summary",
    );
  });

  it("counts only null-delimited Git-tracked script paths", () => {
    expect(countTrackedScriptFiles("scripts/a.mjs\0scripts/nested/b.ts\0docs/scripts-index.md\0")).toBe(2);
  });

  it("wires safe automatic updates without auto-staging", () => {
    const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
    const hook = readFileSync(".githooks/pre-commit", "utf8");
    const installer = readFileSync("scripts/install-git-hooks.mjs", "utf8");

    expect(packageJson.scripts["docs:update"]).toContain("sitemap:update");
    expect(packageJson.scripts["docs:check-inventory"]).toContain("--check");
    expect(hook).toContain("npm run sitemap:update");
    expect(hook).toContain("node scripts/update-docs-inventory.mjs");
    expect(hook).toContain('git cat-file -e "HEAD:scripts/update-docs-inventory.mjs"');
    expect(hook).toContain("was removed or renamed by the pending commit; refusing to skip");
    expect(hook).toContain("npm run docs:check-index");
    expect(hook).toContain("npm run design-system:adoption:update");
    expect(hook).toContain("sync_design_system_adoption=0");
    expect(hook).toContain("docs/design-system/adoption-manifest.json");
    expect(hook).toContain("sync_sitemap=0");
    expect(hook).toContain("--diff-filter=ACMRD");
    expect(hook).toContain("git ls-files --others --exclude-standard");
    expect(hook).toContain("Documentation inputs have unstaged or untracked changes");
    expect(hook).toContain("Generated documentation has unstaged changes");
    expect(hook.indexOf("dirty_generated_docs=")).toBeLessThan(hook.indexOf("npm run sitemap:update"));
    expect(hook).not.toMatch(/\bgit\s+add\b/);
    expect(installer).toContain('["pre-commit", "pre-push"]');
  });

  it("parses inventory counts and checks tolerance window (#2MTYDV)", () => {
    const text = "Curated map of `scripts/` (306 files) and the `package.json` script surface (299 entries),";
    const parsed = parseScriptsInventoryCounts(text);
    expect(parsed).toEqual({ scriptFileCount: 306, npmScriptCount: 299 });

    expect(isInventoryWithinTolerance(parsed, { scriptFileCount: 308, npmScriptCount: 298 })).toBe(true);
    expect(
      isInventoryWithinTolerance(parsed, { scriptFileCount: 306 + INVENTORY_TOLERANCE, npmScriptCount: 299 }),
    ).toBe(true);
    expect(
      isInventoryWithinTolerance(parsed, { scriptFileCount: 306 + INVENTORY_TOLERANCE + 1, npmScriptCount: 299 }),
    ).toBe(false);
  });
});

describe("documentation catalogue", () => {
  it("takes the first heading as a list-safe title and falls back to the file name", () => {
    expect(documentTitle("---\nkey: v\n---\n# A *bold* [linked](x.md) title | pipe\n", "fallback")).toBe(
      "A bold linked title pipe",
    );
    expect(documentTitle("no heading here", "fallback")).toBe("fallback");
    expect(documentTitle(`# ${"word ".repeat(40)}`, "fallback").length).toBeLessThanOrEqual(110);
  });

  it("reads link targets and backticked paths relative to the linking file", () => {
    const found = linkedPaths("[a](../audit/x.md#top) `docs/y.md` [web](https://example.com/z.md)", "docs/agents/a.md");
    expect(found.has("docs/audit/x.md")).toBe(true);
    expect(found.has("docs/y.md")).toBe(true);
    expect([...found].some((entry) => entry.includes("example.com"))).toBe(false);
  });

  it("replaces only the text between the markers and fails closed without them", () => {
    const source = `top\n${UNCATALOGUED_BLOCK.begin}\nold\n${UNCATALOGUED_BLOCK.end}\nbottom`;
    const next = replaceBlock(source, UNCATALOGUED_BLOCK, ["- new"], "x.md");
    expect(next).toContain("top\n");
    expect(next).toContain("- new");
    expect(next).not.toContain("old");
    expect(next.endsWith("bottom")).toBe(true);
    expect(stripBlock(next, UNCATALOGUED_BLOCK)).toBe("top\n\nbottom");
    expect(() => replaceBlock("no markers", DECISIONS_BLOCK, [], "x.md")).toThrow(
      "missing its generated block markers",
    );
  });

  it("lists decisions, and lists only documents that no entry point links", () => {
    const files: Record<string, string> = {
      "docs/README.md": "# Index\n[linked](linked.md)\n",
      "README.md": "# Readme\n",
      "AGENTS.md": "# Agents\n",
      "CLAUDE.md": "@AGENTS.md\n",
      "docs/linked.md": "# Linked doc\n",
      "docs/loose.md": "# Loose doc\n",
      "docs/archive/old.md": "# Archived\n",
      "docs/decisions/README.md": "# Decisions\n",
      "docs/decisions/2026-01-01-first.md": "# Decision: first\n",
      ".gitar/config/merge.md": "# Merge rules\n",
    };
    const plan = planCatalogue(Object.keys(files), (rel: string) => files[rel]);
    expect(plan.decisions.map((entry) => entry.path)).toEqual(["docs/decisions/2026-01-01-first.md"]);
    expect(plan.uncatalogued.map((entry) => entry.path)).toEqual([".gitar/config/merge.md", "docs/loose.md"]);
    expect(plan.uncatalogued[1].rel).toBe("loose.md");
  });
});
