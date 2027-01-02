import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compactString,
  stringArrayFrom,
  textItemsFrom,
  wholeLinesWithFigures,
  wholeSentences,
} from "../supabase/functions/indexing-v3-agent/utils";

// Every medicine name and dose here is invented example text.
const agentSource = readFileSync("supabase/functions/indexing-v3-agent/index.ts", "utf8");
const FIGURE = new RegExp(agentSource.match(/const VISUAL_THRESHOLD_PATTERN =\s*\/(.+)\/gi;/)![1], "gi");
const lines = (text: string) => wholeLinesWithFigures(text, FIGURE);

describe("indexing agent never cuts a dose short", () => {
  it("does not change a figure wherever the length limit falls", () => {
    const sentence = "Increase clozapine slowly to a maximum of 900 mg daily";
    for (let pad = 0; pad < 220; pad += 1) {
      const text = `${"word ".repeat(40).slice(0, pad)} ${sentence} with weekly review of the blood count and the clinic plan.`;
      for (const kept of [compactString(text), wholeSentences(text.trim(), 180)]) {
        for (const figure of kept.match(/\d+(?:\s?mg)?/g) ?? []) expect(figure).toBe("900 mg");
      }
    }
  });

  it("keeps the plain lead-in and leaves out a dose whose maximum would be lost", () => {
    const long = `Starting treatment in adults. Give haloperidol 5 mg orally. ${"Review the plan with the team. ".repeat(8)}Do not exceed 20 mg.`;
    expect(compactString(long)).toBe("Starting treatment in adults.");
    expect(compactString("plain words only ".repeat(20))).toMatch(/words|plain|only$/);
  });

  it.each([
    "Do not exceed 20 mg in 24 hours.",
    "The maximum is twenty milligrams daily.",
    "Avoid in severe renal impairment.",
    "Repeat 5 mg after an hour.",
  ])("does not keep a dose in a section summary when a later sentence is left out: %j", (later) => {
    const filler = "Discuss the plan with the team. ".repeat(50);
    const text = `Adults on the ward. Start Examplemed 5 mg orally. ${filler}${later} ${filler}`.trim();
    expect(wholeSentences(text, 1400)).toBe("Adults on the ward.");
    // The limit may also sit in the sentence that crosses the cut.
    const crossing = `Adults on the ward. Start Examplemed 5 mg orally. ${"Discuss the plan. ".repeat(74)}${later}`;
    expect(crossing.length).toBeGreaterThan(1400);
    expect(wholeSentences(crossing, 1400)).toBe("Adults on the ward.");
  });

  it("still keeps a dose when nothing left out bears on it", () => {
    const text = `Start Examplemed 5 mg orally. ${"Discuss the plan with the team. ".repeat(60)}`.trim();
    expect(wholeSentences(text, 1400)).toMatch(/^Start Examplemed 5 mg orally\..*team\.$/);
  });

  it("keeps listed thresholds whole instead of at 180 characters", () => {
    const item = `${"Adults on the ward with normal renal function ".repeat(5)}may have up to 900 mg daily`;
    expect(stringArrayFrom([item])).toEqual([item]);
    expect(textItemsFrom([item, { threshold: item }])[1]).toBe(item);
  });

  it("keeps each table row whole, with its header, whatever the table's length", () => {
    const rows = Array.from({ length: 12 }, (_, i) => `| Drug${String.fromCharCode(65 + i)} | ${i + 1}5 mg | 900 mg |`);
    const found = lines(
      ["| Medicine | Starting dose | Maximum daily dose |", "| --- | --- | --- |", ...rows].join("\n"),
    );
    expect(found).toHaveLength(12);
    expect(found[0]).toBe("Medicine | Starting dose | Maximum daily dose: DrugA | 15 mg | 900 mg");
    expect(found.every((row) => row.endsWith("900 mg"))).toBe(true);
  });

  it("keeps a dose and its maximum on one line together", () => {
    const line = "Haloperidol: start 5 mg; do not exceed 20 mg in 24 hours.";
    expect(lines(line)).toEqual([line]);
  });

  it("leaves out figures that name nothing and lines too long to keep whole", () => {
    expect(lines("maximum 900 mg\n5 mg")).toEqual([]);
    expect(lines(`Clozapine ${"with slow increases ".repeat(40)} to 900 mg`)).toEqual([]);
  });
});
