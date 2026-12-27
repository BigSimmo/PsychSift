// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OpenShiftsCalendar } from "@/components/open-shifts/open-shifts-calendar";

/*
 * The Browse calendar after its restyle (work-mode redesign, owner request
 * 6 Oct 2026): the meanings stay in each day's spoken label, days outside
 * the 14-day window can't be chosen, and the month arrows stop at the window.
 */

afterEach(cleanup);

function draw(onSelect = vi.fn(), selected = "2026-10-07", today = "2026-10-07", windowEnd = "2026-10-20") {
  render(
    <OpenShiftsCalendar
      today={today}
      windowEnd={windowEnd}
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

  it("uses roving keyboard navigation across enabled days and skips out-of-range days", () => {
    draw();
    const grid = screen.getByRole("grid", { name: "October 2026" });
    expect(within(grid).getAllByRole("columnheader")).toHaveLength(7);
    expect(grid.querySelectorAll('button[tabindex="0"]')).toHaveLength(1);
    const oct7 = grid.querySelector<HTMLButtonElement>('[data-date="2026-10-07"]')!;
    // Does not steal focus on initial mount.
    expect(document.activeElement).not.toBe(oct7);
    expect(oct7.tabIndex).toBe(0);

    oct7.focus();
    // Out-of-range before today: stays on Oct 7.
    fireEvent.keyDown(oct7, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(oct7);
    // Modified combo is ignored.
    fireEvent.keyDown(oct7, { key: "ArrowRight", altKey: true });
    expect(document.activeElement).toBe(oct7);

    // ArrowRight / ArrowDown / ArrowUp / ArrowLeft move focus and roving tabIndex.
    fireEvent.keyDown(oct7, { key: "ArrowRight" });
    const oct8 = grid.querySelector<HTMLButtonElement>('[data-date="2026-10-08"]')!;
    expect(document.activeElement).toBe(oct8);
    expect(oct8.tabIndex).toBe(0);
    expect(oct7.tabIndex).toBe(-1);

    fireEvent.keyDown(oct8, { key: "ArrowDown" });
    const oct15 = grid.querySelector<HTMLButtonElement>('[data-date="2026-10-15"]')!;
    expect(document.activeElement).toBe(oct15);

    // Home / End move to start / end of the week.
    fireEvent.keyDown(oct15, { key: "Home" });
    const oct12 = grid.querySelector<HTMLButtonElement>('[data-date="2026-10-12"]')!;
    expect(document.activeElement).toBe(oct12);

    fireEvent.keyDown(oct12, { key: "End" });
    const oct18 = grid.querySelector<HTMLButtonElement>('[data-date="2026-10-18"]')!;
    expect(document.activeElement).toBe(oct18);

    fireEvent.keyDown(oct18, { key: "ArrowUp" });
    const oct11 = grid.querySelector<HTMLButtonElement>('[data-date="2026-10-11"]')!;
    expect(document.activeElement).toBe(oct11);

    // Home on the partial first week skips disabled Mon 5 & Tue 6 and lands on Wed 7.
    fireEvent.keyDown(oct11, { key: "Home" });
    expect(document.activeElement).toBe(oct7);

    // End on the partial last week skips disabled Wed 21..Sun 25 and lands on Tue 20.
    const oct19 = grid.querySelector<HTMLButtonElement>('[data-date="2026-10-19"]')!;
    oct19.focus();
    fireEvent.keyDown(oct19, { key: "End" });
    const oct20 = grid.querySelector<HTMLButtonElement>('[data-date="2026-10-20"]')!;
    expect(document.activeElement).toBe(oct20);

    // Out-of-range after windowEnd: stays on Oct 20.
    fireEvent.keyDown(oct20, { key: "ArrowRight" });
    expect(document.activeElement).toBe(oct20);
  });

  it("moves between months inside the window with PageDown and PageUp and keeps focus", () => {
    draw(vi.fn(), "2026-10-25", "2026-10-25", "2026-11-07");
    const octGrid = screen.getByRole("grid", { name: "October 2026" });
    const oct25 = octGrid.querySelector<HTMLButtonElement>('[data-date="2026-10-25"]')!;
    oct25.focus();

    // At firstMonth, PageUp stays put.
    fireEvent.keyDown(oct25, { key: "PageUp" });
    expect(screen.getByRole("grid", { name: "October 2026" })).toBeTruthy();
    expect(document.activeElement).toBe(oct25);

    // PageDown moves to November and clamps focus to windowEnd (2026-11-07).
    fireEvent.keyDown(oct25, { key: "PageDown" });
    const novGrid = screen.getByRole("grid", { name: "November 2026" });
    const nov7 = novGrid.querySelector<HTMLButtonElement>('[data-date="2026-11-07"]')!;
    expect(document.activeElement).toBe(nov7);
    expect(nov7.tabIndex).toBe(0);

    // At lastMonth, PageDown stays put.
    fireEvent.keyDown(nov7, { key: "PageDown" });
    expect(screen.getByRole("grid", { name: "November 2026" })).toBeTruthy();
    expect(document.activeElement).toBe(nov7);

    // PageUp returns to October and clamps focus to today (2026-10-25).
    fireEvent.keyDown(nov7, { key: "PageUp" });
    const backOctGrid = screen.getByRole("grid", { name: "October 2026" });
    const backOct25 = backOctGrid.querySelector<HTMLButtonElement>('[data-date="2026-10-25"]')!;
    expect(document.activeElement).toBe(backOct25);
  });

  it("clamps PageDown and PageUp focus inside the destination month from out-of-month cells in a 3-month window", () => {
    draw(vi.fn(), "2026-08-15", "2026-08-15", "2026-10-20");
    const augGrid = screen.getByRole("grid", { name: "August 2026" });
    const trailingSep1 = augGrid.querySelector<HTMLButtonElement>('[data-date="2026-09-01"]')!;
    trailingSep1.focus();

    // Trailing cell 2026-09-01 + 1 month would be 2026-10-01, which is outside September 2026.
    fireEvent.keyDown(trailingSep1, { key: "PageDown" });
    const sepGrid = screen.getByRole("grid", { name: "September 2026" });
    const focusedAfterDown = document.activeElement as HTMLButtonElement | null;
    expect(sepGrid.contains(focusedAfterDown)).toBe(true);
    expect(focusedAfterDown?.dataset.date).toBe("2026-09-30");
    expect(focusedAfterDown?.tabIndex).toBe(0);

    // Move to October, focus leading cell 2026-09-28, and press PageUp.
    fireEvent.keyDown(focusedAfterDown!, { key: "PageDown" });
    const octGrid = screen.getByRole("grid", { name: "October 2026" });
    const leadingSep28 = octGrid.querySelector<HTMLButtonElement>('[data-date="2026-09-28"]')!;
    leadingSep28.focus();

    // Leading cell 2026-09-28 - 1 month would be 2026-08-28, which is outside September 2026.
    fireEvent.keyDown(leadingSep28, { key: "PageUp" });
    const backSepGrid = screen.getByRole("grid", { name: "September 2026" });
    const focusedAfterUp = document.activeElement as HTMLButtonElement | null;
    expect(backSepGrid.contains(focusedAfterUp)).toBe(true);
    expect(focusedAfterUp?.dataset.date).toBe("2026-09-01");
    expect(focusedAfterUp?.tabIndex).toBe(0);
  });
});
