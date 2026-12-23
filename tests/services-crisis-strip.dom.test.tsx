import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ServicesCrisisStrip } from "@/components/services/services-crisis-strip";

describe("ServicesCrisisStrip", () => {
  it("shows 000, MHERL and Lifeline as call links, in that order", () => {
    render(<ServicesCrisisStrip />);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "tel:000",
      "tel:1300555788",
      "tel:131114",
    ]);
    for (const number of ["000", "1300 555 788", "13 11 14"]) expect(screen.getByText(number)).toBeTruthy();
  });
});
