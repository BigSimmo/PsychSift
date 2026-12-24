import { describe, expect, it } from "vitest";

import { rowGovernance as differentialGovernance } from "@/lib/differential-records";
import { evaluateSourceStatus } from "@/lib/medication-records";
import { perthDayStart } from "@/lib/perth-time";
import { activeReviewedGuidanceDifferences } from "@/lib/rag/guidance-difference-note";
import { deriveRegistrySourceFreshness } from "@/lib/registry-records";

// 1 am on 23 December in Perth is still 22 December in UTC.
const ONE_AM_PERTH = new Date("2026-12-22T17:00:00Z");

describe("today is Perth's date, not UTC's", () => {
  it("starts a date-only value at Perth midnight and leaves instants alone", () => {
    expect(perthDayStart("2026-12-23")?.toISOString()).toBe("2026-12-22T16:00:00.000Z");
    expect(perthDayStart("2026-12-23T00:00:00.000Z")?.toISOString()).toBe("2026-12-23T00:00:00.000Z");
    expect(perthDayStart("not a date")).toBeNull();
  });

  it("drops a guidance note whose review-by date was yesterday in Perth", () => {
    const entry = (id: string, reviewBy: string) => ({
      id,
      topic: "Invented topic",
      waDocumentId: "doc-wa",
      waChunkIds: ["chunk-wa-1"],
      national: {
        documentId: "doc-national",
        chunkId: "chunk-national-4",
        title: "Example National Guideline",
        publisher: "Example national body",
        year: 2023,
        page: 11,
      },
      signedOffBy: "owner",
      signedOffAt: "2026-10-21",
      reviewBy,
    });
    const active = activeReviewedGuidanceDifferences(
      [entry("expired", "2026-12-22"), entry("current", "2026-12-23")],
      ONE_AM_PERTH,
    );
    expect(active.map((item) => item.id)).toEqual(["current"]);
  });

  it("marks a service record due from Perth midnight on its review date", () => {
    const row = { last_reviewed_at: "2026-06-01T00:00:00Z", review_due_at: "2026-12-23", verification: {} };
    expect(deriveRegistrySourceFreshness(row as never, ONE_AM_PERTH)).toBe("review_due");
  });

  it("marks a re-checked differential due from Perth midnight on its review date", () => {
    const row = {
      source_status: "outdated",
      validation_status: "unverified",
      last_reviewed_at: "2026-06-01T00:00:00Z",
      review_due_at: "2026-12-23",
      source: {},
    };
    expect(differentialGovernance(row as never, ONE_AM_PERTH).sourceStatus).toBe("review_due");
  });

  it("ages a medicine source check by Perth's calendar", () => {
    const checked = new Date("2026-06-26T00:00:00Z"); // 180 days before 23 December
    expect(evaluateSourceStatus(checked, ONE_AM_PERTH, 180)).toBe("review_due");
  });
});
