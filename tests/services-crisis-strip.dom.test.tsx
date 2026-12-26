import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ServicesCrisisStrip } from "@/components/services/services-crisis-strip";

describe("ServicesCrisisStrip", () => {
  it("shows 000, MHERL and Lifeline as call links, in that order", () => {
    render(<ServicesCrisisStrip />);
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "tel:000",
      "tel:1300555788",
      "tel:131114",
    ]);
    for (const number of ["000", "1300 555 788", "13 11 14"]) expect(screen.getByText(number)).toBeTruthy();

    // WCAG 2.5.3 Label in Name: exact approved visible label + number must be a contiguous
    // substring of each link's accessible name, AND DOM textContent must include a space
    // between label and number so axe-core does not concatenate them ("Emergency000").
    const expectedVisible = ["Emergency 000", "MHERL Perth 1300 555 788", "Lifeline 13 11 14"];
    links.forEach((link, index) => {
      const normalizedText = (link.textContent ?? "").replace(/\s+/g, " ").trim();
      expect(normalizedText).toBe(expectedVisible[index]);
      const ariaLabel = link.getAttribute("aria-label") ?? "";
      expect(ariaLabel).toContain(expectedVisible[index]);
    });

    // Must allow wrapping at 360px / enlarged text instead of locking rigid grid-cols-3.
    const strip = screen.getByTestId("services-crisis-strip");
    expect(strip.className).not.toContain("grid-cols-3");
    expect(strip.className).toContain("flex-wrap");
  });
});
