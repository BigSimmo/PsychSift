import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { SUMMARY_SOURCES } from "../scripts/lib/daily-health-summary.mjs";

it("keeps the retired hosted staging check out of Actions and the daily summary", () => {
  expect(existsSync(new URL("../.github/workflows/staging-tenancy.yml", import.meta.url))).toBe(false);
  expect(SUMMARY_SOURCES.some(({ workflow }) => workflow === "staging-tenancy.yml")).toBe(false);
});
