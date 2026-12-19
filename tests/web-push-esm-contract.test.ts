import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// web-push 4 ships as pure ESM with named exports only. A default import built
// cleanly and passed the mocked tests, then crashed the production worker on
// start (17 Dec 2026, PRs 4012, 4005, 4009). Check the real package, unmocked.
describe("web-push ESM contract", () => {
  it("provides the named exports the roster alerts use", async () => {
    const mod: Record<string, unknown> = await import("web-push");
    expect(typeof mod.sendNotification).toBe("function");
    expect(typeof mod.setVapidDetails).toBe("function");
  });

  it("keeps roster alerts on named imports, not a default import", () => {
    const source = readFileSync("src/lib/roster/alerts/send.ts", "utf8");
    expect(source).not.toMatch(/import\s+\w+\s+from\s+["']web-push["']/);
    expect(source).toMatch(/import\s*\{[^}]*\bsendNotification\b[^}]*\}\s*from\s*["']web-push["']/);
  });
});
