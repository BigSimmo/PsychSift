/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { SourcesCurrencyContent } from "@/components/sources/sources-currency-page";
import { CURRENCY_CHECK_MONTHS, deriveSourceCurrencyCheck } from "@/lib/sources/currency-check";

afterEach(cleanup);

describe("SourcesCurrencyContent UpcomingTimeline", () => {
  it("stacks the 6-month timeline 3-across on narrow screens and 6-across from sm up", () => {
    const check = deriveSourceCurrencyCheck([], "2026-10-05");
    render(<SourcesCurrencyContent check={check} hostedDocuments="available" />);

    const timeline = screen.getByRole("list", { name: `Next ${CURRENCY_CHECK_MONTHS} months` });
    expect(timeline.className).toContain("grid-cols-3");
    expect(timeline.className).toContain("gap-2");
    expect(timeline.className).toContain("sm:grid-cols-6");
    expect(timeline.className).toContain("sm:gap-1");
  });
});
