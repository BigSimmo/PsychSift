import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";

import {
  agentEnvironmentMarkers,
  appendSignOffLog,
  assertNotAgentSession,
  logSavedSignOffs,
  SIGN_OFF_LOG_PATH,
  signOffLogEntry,
} from "../scripts/lib/sign-off-attestation.mjs";
import { conductClinicalReview, main as clinicalReview } from "../scripts/review-clinical-record.mjs";
import { main as therapyReview } from "../scripts/review-therapy.mjs";

const REVIEWER = "Dr Alex Example";
const terminal = () => {
  const stream = Object.assign(new PassThrough(), { isTTY: true, columns: 80 });
  stream.resume();
  return stream;
};

describe("sign-off attestation", () => {
  it("names the agent or CI markers it finds, and ignores ordinary or switched-off settings", () => {
    expect(agentEnvironmentMarkers({ CLAUDECODE: "1", CI: "true" })).toEqual(["CLAUDECODE", "CI"]);
    expect(agentEnvironmentMarkers({ CI: "false", CODEX_HOME: "/home/me/.codex", TERM_PROGRAM: "vscode" })).toEqual([]);
    expect(() => assertNotAgentSession({ CURSOR_AGENT: "1" })).toThrow(/CURSOR_AGENT is set/);
    expect(() => assertNotAgentSession({})).not.toThrow();
  });

  // A pseudo-terminal passes the TTY check, which is why the marker check exists.
  it.each([
    ["clinical:review", clinicalReview, ["--write", "--walk", "--kind", "form", "--reviewed-by", REVIEWER]],
    ["therapy:review", therapyReview, ["--write", "--walk", "--reviewed-by", REVIEWER]],
  ])("%s refuses to write from an agent's terminal, even an interactive one", async (_name, main, argv) => {
    await expect(
      main(argv, {
        input: terminal(),
        output: terminal(),
        errorOutput: terminal(),
        env: { CLAUDECODE: "1" },
      }),
    ).rejects.toThrow(/started by an AI agent/);
  });

  it("never prints the expected code in the confirmation prompt", async () => {
    const asked: string[] = [];
    await conductClinicalReview({
      kind: "section",
      record: { section: 26, title: "Synthetic", summary: "Synthetic summary.", status: "drafted" },
      context: {},
      reviewedBy: REVIEWER,
      ask: async (question: string) => {
        asked.push(question);
        return question.includes("yes, no") ? "yes" : "quit";
      },
      commit: async () => {},
      output: terminal(),
    });
    expect(asked.at(-1)).toMatch(/type the code of the record you just read/);
    expect(asked.at(-1)).not.toContain("26");
  });

  it("warns, and does not throw, when a saved sign-off cannot be logged", () => {
    const root = mkdtempSync(join(tmpdir(), "sign-off-log-"));
    mkdirSync(join(root, SIGN_OFF_LOG_PATH), { recursive: true });
    const warnings: string[] = [];
    const reviewed = {
      reviewedBy: REVIEWER,
      reviewedAt: "2026-12-01T00:00:00.000Z",
      reviewedContentSha256: "a".repeat(64),
    };
    logSavedSignOffs(root, [signOffLogEntry("therapy", "fixture", reviewed, "single")], (line) => warnings.push(line));
    expect(warnings).toEqual([expect.stringContaining("the sign-off was saved")]);
  });

  it("logs every way of saving a therapy or rule sign-off", () => {
    const therapy = readFileSync("scripts/review-therapy.mjs", "utf8");
    expect(
      therapy.match(/persistTherapyReviewTransaction\(\{[^;]*;\s*(const signedSlugs[^;]*;\s*)?logTherapySignOffs\(/g),
    ).toHaveLength(2);
    expect(readFileSync("scripts/sign-today-rules.ts", "utf8")).toMatch(/renameSync\([^;]*;\s*logSavedSignOffs\(/);
  });

  it("appends log lines without rewriting earlier ones, each stating that identity is not proven", () => {
    const root = mkdtempSync(join(tmpdir(), "sign-off-log-"));
    const reviewed = {
      reviewedBy: REVIEWER,
      reviewedAt: "2026-12-01T00:00:00.000Z",
      reviewedContentSha256: "a".repeat(64),
    };
    appendSignOffLog(root, [signOffLogEntry("form", "3C", reviewed, "single")]);
    const first = readFileSync(join(root, SIGN_OFF_LOG_PATH), "utf8");
    appendSignOffLog(root, [signOffLogEntry("form", "6C", reviewed, "batch")]);
    const all = readFileSync(join(root, SIGN_OFF_LOG_PATH), "utf8");
    expect(all.startsWith(first)).toBe(true);
    const rows = all
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({ identityProven: false, contentSha256: "a".repeat(64), typedName: REVIEWER });
      expect(row.identityNote).toMatch(/cannot verify who typed it/);
    }
  });

  it("does not hand the sign-off code to whoever runs --pack in a terminal", () => {
    const source = readFileSync("scripts/review-clinical-record.mjs", "utf8");
    expect(source).not.toMatch(/Sign-off code: \$\{/);
    const help = spawnSync(process.execPath, ["scripts/review-clinical-record.mjs", "--help"], { encoding: "utf8" });
    expect(help.status).toBe(0);
  });
});
