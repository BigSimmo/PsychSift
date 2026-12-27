"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { UrgentDot } from "./urgent-dot";
import { cn, ignoreUnavailableActivation } from "@/components/ui-primitives";
import { addMonthsClamped } from "@/lib/calendar/calendar-event";
import { addDaysToDate } from "@/lib/roster/shifts/perth-time";

/**
 * The month on Browse. Each date in the 14-day window carries the number of
 * shifts that match the filters (the same rows as the list below it); a date
 * with an urgent one carries a small amber dot, and a ring on the date
 * means the reader is rostered that day. Past dates and dates outside the
 * window carry no number.
 *
 * Drawn like the Roster month (mockup `.rost-mc rost-oc`, work-mode redesign
 * 6 Oct 2026): a filled tile for the chosen day, a count pill per day (with an
 * amber dot, the shared "needs attention" shape, when it includes an urgent shift) and a ring on the
 * date when you're rostered. The meanings never rest on colour alone: the
 * mark, the number and each day's spoken label carry them too.
 */

const monthTitle = new Intl.DateTimeFormat("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
const DOW = ["M", "T", "W", "T", "F", "S", "S"];
const DOW_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function monthOf(date: string): string {
  return date.slice(0, 7);
}

function shiftMonth(month: string, by: number): string {
  const [year, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year!, m! - 1 + by, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Monday-first grid of dates covering the month. */
function gridFor(month: string): string[] {
  const first = `${month}-01`;
  const weekday = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const [year, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year!, m!, 0)).getUTCDate();
  const total = Math.ceil((weekday + daysInMonth) / 7) * 7;
  const start = addDaysToDate(first, -weekday);
  return Array.from({ length: total }, (_, index) => addDaysToDate(start, index));
}

export function OpenShiftsCalendar({
  today,
  windowEnd,
  selected,
  onSelect,
  perDay,
  urgentDays,
  rosteredDays,
}: {
  today: string;
  windowEnd: string;
  selected: string;
  onSelect: (date: string) => void;
  perDay: ReadonlyMap<string, number>;
  urgentDays: ReadonlySet<string>;
  rosteredDays: ReadonlySet<string>;
}) {
  const [month, setMonth] = useState(() => monthOf(selected));
  // Follow the chosen day when it moves to another month ("Go to …" can jump past the month shown).
  const [shownFor, setShownFor] = useState(selected);
  const [rovingDate, setRovingDate] = useState<string | null>(null);
  if (shownFor !== selected) {
    setShownFor(selected);
    setRovingDate(null);
    if (monthOf(selected) !== monthOf(shownFor)) setMonth(monthOf(selected));
  }
  const gridRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<string | null>(null);
  const firstMonth = monthOf(today);
  const lastMonth = monthOf(windowEnd);
  const cells = gridFor(month);
  const visibleCells = new Set(cells);
  const isInRange = (date: string) => date >= today && date <= windowEnd;
  const title = monthTitle.format(new Date(`${month}-01T00:00:00Z`));
  // One Tab stop for the visible month: roving focus, else selected, else today, else the first enabled day.
  const tabDate =
    rovingDate && visibleCells.has(rovingDate) && isInRange(rovingDate)
      ? rovingDate
      : visibleCells.has(selected) && isInRange(selected)
        ? selected
        : visibleCells.has(today) && isInRange(today)
          ? today
          : (cells.find((date) => monthOf(date) === month && isInRange(date)) ??
            cells.find(isInRange) ??
            selected);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending || monthOf(pending) !== month) return;
    const target = gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${pending}"]`);
    if (target) {
      pendingFocusRef.current = null;
      target.focus();
    }
  }, [month]);

  function findEnabledInGrid(from: string, delta: number): string | null {
    const minDate = cells[0]!;
    const maxDate = cells[cells.length - 1]!;
    let candidate = addDaysToDate(from, delta);
    while (candidate >= minDate && candidate <= maxDate) {
      if (visibleCells.has(candidate) && isInRange(candidate)) return candidate;
      candidate = addDaysToDate(candidate, delta);
    }
    return null;
  }

  function findEnabledInWeek(from: string, boundary: "start" | "end"): string | null {
    const weekday = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
    const weekStart = addDaysToDate(from, -weekday);
    const weekEnd = addDaysToDate(weekStart, 6);
    if (boundary === "start") {
      for (let candidate = weekStart; candidate <= from; candidate = addDaysToDate(candidate, 1)) {
        if (visibleCells.has(candidate) && isInRange(candidate)) return candidate;
      }
      return null;
    }
    for (let candidate = weekEnd; candidate >= from; candidate = addDaysToDate(candidate, -1)) {
      if (visibleCells.has(candidate) && isInRange(candidate)) return candidate;
    }
    return null;
  }

  function onGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const from = (event.target as HTMLElement).closest<HTMLElement>("[data-date]")?.dataset.date;
    if (!from) return;
    if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      const direction = event.key === "PageUp" ? -1 : 1;
      if (direction === -1 ? month <= firstMonth : month >= lastMonth) return;
      const nextMonth = shiftMonth(month, direction);
      const shifted = addMonthsClamped(from, direction);
      let targetDate = shifted < today ? today : shifted > windowEnd ? windowEnd : shifted;
      if (monthOf(targetDate) !== nextMonth) {
        const [year, m] = nextMonth.split("-").map(Number);
        const firstOfNextMonth = `${nextMonth}-01`;
        const lastDay = new Date(Date.UTC(year!, m!, 0)).getUTCDate();
        const lastOfNextMonth = `${nextMonth}-${String(lastDay).padStart(2, "0")}`;
        targetDate =
          targetDate < firstOfNextMonth
            ? firstOfNextMonth < today
              ? today
              : firstOfNextMonth
            : lastOfNextMonth > windowEnd
              ? windowEnd
              : lastOfNextMonth;
      }
      pendingFocusRef.current = targetDate;
      setRovingDate(targetDate);
      setMonth(nextMonth);
      return;
    }
    const next =
      event.key === "ArrowLeft"
        ? findEnabledInGrid(from, -1)
        : event.key === "ArrowRight"
          ? findEnabledInGrid(from, 1)
          : event.key === "ArrowUp"
            ? findEnabledInGrid(from, -7)
            : event.key === "ArrowDown"
              ? findEnabledInGrid(from, 7)
              : event.key === "Home"
                ? findEnabledInWeek(from, "start")
                : event.key === "End"
                  ? findEnabledInWeek(from, "end")
                  : undefined;
    if (next === undefined) return;
    event.preventDefault();
    if (!next) return;
    const target = event.currentTarget.querySelector<HTMLButtonElement>(`[data-date="${next}"]`);
    if (!target) return;
    setRovingDate(next);
    target.focus();
  }

  return (
    <section aria-label={`${title} calendar`} className="px-3 pt-2" data-no-tab-swipe>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 className="nums text-base-minus font-bold text-[color:var(--text-heading)]">{title}</h2>
        <span className="sr-only" aria-live="polite">
          {title}
        </span>
        <div className="-mr-2 flex">
          <button
            type="button"
            aria-label="Previous month"
            aria-disabled={month <= firstMonth || undefined}
            onClick={(event) => {
              if (month <= firstMonth) {
                ignoreUnavailableActivation(event);
                return;
              }
              setMonth((value) => shiftMonth(value, -1));
            }}
            className="grid size-12 place-items-center rounded-full text-[color:var(--mode-identity)] focus-visible:outline-2 focus-visible:outline-[color:var(--mode-identity)] aria-disabled:text-[color:var(--disabled)]"
          >
            <ChevronLeft aria-hidden="true" strokeWidth={2.2} className="size-icon-md" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            aria-disabled={month >= lastMonth || undefined}
            onClick={(event) => {
              if (month >= lastMonth) {
                ignoreUnavailableActivation(event);
                return;
              }
              setMonth((value) => shiftMonth(value, 1));
            }}
            className="grid size-12 place-items-center rounded-full text-[color:var(--mode-identity)] focus-visible:outline-2 focus-visible:outline-[color:var(--mode-identity)] aria-disabled:text-[color:var(--disabled)]"
          >
            <ChevronRight aria-hidden="true" strokeWidth={2.2} className="size-icon-md" />
          </button>
        </div>
      </div>
      <div
        ref={gridRef}
        role="grid"
        aria-label={title}
        onKeyDown={onGridKeyDown}
        className="grid gap-y-0.5 text-center"
      >
        <div role="row" className="grid grid-cols-7">
          {DOW.map((letter, index) => (
            <span
              key={DOW_FULL[index]}
              role="columnheader"
              aria-label={DOW_FULL[index]}
              className="pb-1 text-3xs font-bold tracking-label text-[color:var(--text-muted)]"
            >
              {letter}
            </span>
          ))}
        </div>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <div role="row" className="grid grid-cols-7" key={cells[week * 7]}>
            {cells.slice(week * 7, week * 7 + 7).map((date) => {
              const inMonth = monthOf(date) === month;
              const past = date < today;
              const inRange = isInRange(date);
              const count = inRange ? (perDay.get(date) ?? 0) : 0;
              const urgent = inRange && urgentDays.has(date);
              const rostered = rosteredDays.has(date) && !past;
              const isSelected = date === selected;
              const isToday = date === today;
              // A day with matches is named "Friday 9, 3 shifts match", keeping the day
              // number and count the cell shows together so voice control can say them
              // (WCAG 2.5.3, A11Y-02). The month is then in the calendar heading.
              const label = [
                new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", {
                  weekday: "long",
                  day: "numeric",
                  month: count ? undefined : "long",
                  timeZone: "UTC",
                }),
                count ? `${count} ${count === 1 ? "shift matches" : "shifts match"}` : null,
                // A day from the next or last month says its month after the count.
                count && !inMonth
                  ? new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", timeZone: "UTC" })
                  : null,
                urgent ? "includes an urgent shift" : null,
                rostered ? "you're rostered" : null,
                isToday ? "today" : null,
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <div role="gridcell" key={date}>
                  <button
                    type="button"
                    data-date={date}
                    tabIndex={date === tabDate ? 0 : -1}
                    aria-label={label}
                    aria-current={isToday ? "date" : undefined}
                    aria-pressed={isSelected}
                    aria-disabled={!inRange || undefined}
                    onFocus={() => {
                      if (inRange) setRovingDate(date);
                    }}
                    onClick={(event) => {
                      if (!inRange) {
                        ignoreUnavailableActivation(event);
                        return;
                      }
                      setRovingDate(date);
                      onSelect(date);
                    }}
                    className={cn(
                      "mx-auto grid min-h-12 w-full max-w-12 content-start justify-items-center gap-0.75 rounded-md pb-1.25 pt-0.75 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--mode-identity)] aria-disabled:cursor-not-allowed aria-disabled:text-[color:var(--disabled)] motion-safe:transition-colors",
                      isSelected &&
                        "bg-[color:var(--mode-identity-soft)] shadow-[var(--work-edge-inset)_var(--mode-identity)] forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-[Highlight]",
                    )}
                  >
                    <b
                      aria-hidden="true"
                      className={cn(
                        "nums grid size-[1.5625rem] place-items-center rounded-full text-xs",
                        isToday
                          ? "bg-[color:var(--mode-identity)] font-bold text-[color:var(--mode-identity-contrast)] forced-colors:border"
                          : inMonth && !past
                            ? "font-semibold text-[color:var(--text-heading)]"
                            : "font-normal text-[color:var(--text-muted)]",
                        rostered &&
                          !isToday &&
                          "shadow-[var(--work-edge-inset-strong)_var(--mode-identity)] forced-colors:border forced-colors:border-[CanvasText]",
                      )}
                    >
                      {Number(date.slice(8))}
                    </b>{" "}
                    {count || urgent ? (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "nums inline-flex h-[0.9375rem] min-w-[1.375rem] items-center justify-center gap-0.5 rounded-full bg-[color:var(--mode-identity-soft)] px-1 text-3xs font-extrabold leading-none text-[color:var(--mode-identity)]",
                        )}
                      >
                        {urgent ? <UrgentDot>{count || null}</UrgentDot> : count || null}
                      </span>
                    ) : (
                      <i aria-hidden="true" className="block h-[0.9375rem]" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
