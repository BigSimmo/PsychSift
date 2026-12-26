// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OpenShiftsCalendar } from "@/components/open-shifts/open-shifts-calendar";

/*
 * The Browse calendar after its restyle (work-mode redesign, owner request
 * 6 Oct 2026): the meanings stay in each day's spoken label, days outside
 * the 14-day window can't be chosen, and the month arrows stop at the window.
 */

afterEach(cleanup);

function draw(onSelect = vi.fn(), selected = "2026-10-07") {
  render(
    <OpenShiftsCalendar
      today="2026-10-07"
      windowEnd="2026-10-20"
      selected={selected}
      onSelect={onSelect}
      perDay={new Map([["2026-10-09", 3]])}
      urgentDays={new Set(["2026-10-09"])}
      rosteredDays={new Set(["2026-10-12", "2026-10-01"])}
    />,
  );
  return onSelect;
}

describe("Open shifts Browse calendar", () => {
  it("says each day's count, urgency and rostering in words", () => {
    draw();
    expect(
      screen.getByRole("button", {
        name: "Friday 9, 3 shifts match, includes an urgent shift",
      }),
    ).toBeTruthy();
    // The urgent day carries the shared amber dot, never the overdue triangle.
    const urgentDay = screen.getByRole("button", { name: /^Friday 9, / });
    expect(urgentDay.querySelector('[data-mark="dot"]')).not.toBeNull();
    expect(urgentDay.querySelector("svg.lucide-triangle-alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Monday 12 October, you're rostered" })).toBeTruthy();
    // A past rostered day is not called rostered.
    expect(screen.getByRole("button", { name: "Thursday 1 October" })).toBeTruthy();
    const today = screen.getByRole("button", { name: "Wednesday 7 October, today" });
    expect(today.getAttribute("aria-current")).toBe("date");
    expect(today.getAttribute("aria-pressed")).toBe("true");
  });

  it("lets you choose a day in the window only", () => {
    const onSelect = draw();
    fireEvent.click(screen.getByRole("button", { name: /^Friday 9, / }));
    expect(onSelect).toHaveBeenCalledWith("2026-10-09");
    const afterWindow = screen.getByRole("button", { name: "Wednesday 21 October" });
    const beforeWindow = screen.getByRole("button", { name: "Tuesday 6 October" });
    expect(afterWindow.getAttribute("aria-disabled")).toBe("true");
    expect(beforeWindow.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(afterWindow);
    fireEvent.click(beforeWindow);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("stops the month arrows at the window", () => {
    draw();
    expect(screen.getByRole("button", { name: "Previous month" }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("button", { name: "Next month" }).getAttribute("aria-disabled")).toBe("true");
  });
});
