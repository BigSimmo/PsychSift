import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const hook = resolve(".githooks/pre-commit");

describe.skipIf(process.platform === "win32")("pre-commit staged secret guard", () => {
  it.each([
    ["RSA PRIVATE KEY", true],
    ["EC PRIVATE KEY", true],
    ["DSA PRIVATE KEY", true],
    ["OPENSSH PRIVATE KEY", true],
    ["PRIVATE KEY", true],
    ["ENCRYPTED PRIVATE KEY", true],
    ["PGP PRIVATE KEY BLOCK", true],
    ["PUBLIC KEY", false],
  ])("checks a synthetic %s header", (kind, blocked) => {
    const root = mkdtempSync(join(tmpdir(), "psychsift-hook-"));
    try {
      execFileSync("git", ["init", "-q", root]);
      // Stage a header only. No key material is generated or retained.
      writeFileSync(join(root, "sample.txt"), ["-----", "BEGIN ", kind, "-----\n"].join(""));
      execFileSync("git", ["-C", root, "add", "sample.txt"]);
      const run = spawnSync("sh", [hook], { cwd: root, encoding: "utf8" });
      expect(run.status, run.stderr).toBe(blocked ? 1 : 0);
      if (blocked) expect(run.stderr).toContain("potential API token or private key");
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});
