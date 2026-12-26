// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Roster's Month tab (work-mode redesign, owner request 6 Oct 2026; mockup
 * `rost_month`, `rost_day`, `rost_empty`, `rost_error`, `rost_loading`).
 * Drives the behaviours, not just the look: tap a day, keyboard, month
 * arrows, the hand-offs, and the honest states. Every roster is invented.
 */

const ME = "5e000000-0000-4000-8000-000000000001";
const SAM = "5e000000-0000-4000-8000-000000000002";
const TEAM = "5e000000-0000-4000-8000-000000000003";

const state = vi.hoisted(() => ({
  shifts: {} as Record<string, unknown>,
  teams: {} as Record<string, unknown>,
  reads: {} as Record<string, unknown>,
  readCalls: [] as [string | null, string][],
  entries: [] as unknown[],
  sources: {} as Record<string, { status: string; entries: unknown[] }>,
  retryCalendar: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/roster",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/roster/use-roster-shifts", () => ({ useRosterShifts: () => state.shifts }));
vi.mock("@/components/roster/use-roster-team", () => ({
  useRosterTeams: () => state.teams,
  useRosterTeamRules: () => new Map(),
  useRosterRead: (serviceId: string | null, what: string) => {
    state.readCalls.push([serviceId, what]);
    return serviceId && state.reads[what]
      ? { status: "ready", data: state.reads[what], message: null, reload: vi.fn(), readAt: new Date() }
      : { status: serviceId ? "loading" : "idle", data: null, message: null, reload: vi.fn(), readAt: null };
  },
}));
// The Open shifts row reads every team's list; its own tests cover it.
vi.mock("@/components/open-shifts/open-shifts-fit-line", () => ({ OpenShiftsFitLine: () => null }));
vi.mock("@/components/work-calendar/use-work-calendar-entries", () => ({
  useWorkCalendarEntries: () => ({ entries: state.entries, sources: state.sources, retry: state.retryCalendar }),
}));
vi.mock("@/components/roster/use-roster-links", () => ({ useRosterLinks: () => ({ links: [], add: vi.fn() }) }));
vi.mock("@/components/roster/use-roster-settings", () => ({ useRosterSettings: () => ({}) }));
vi.mock("@/components/clinical-dashboard/account-setup-dialog", () => ({
  AccountSetupDialog: () => <div role="dialog" aria-label="Continue to your workspace" />,
}));

import { RosterMonthPage } from "@/components/roster/roster-month-page";

const NOW = new Date("2026-10-06T07:42:00+08:00");

function shift(id: string, date: string, kind: string, start = "08:00", end = "16:30", endDate = date, extra = {}) {
  return {
    id,
    startsAt: `${date}T${start}:00+08:00`,
    endsAt: `${endDate}T${end}:00+08:00`,
    title: kind === "leave" ? "Annual leave" : "Shift",
    location: null,
    sourceUid: null,
    kind,
    source: "import",
    seriesId: null,
    workplace: "Example Hospital",
    ...extra,
  };
}

const teamDay = shift("t8", "2026-10-08", "day", "08:00", "16:30", "2026-10-08", {
  source: "team",
  assignmentId: "5e000000-0000-4000-8000-000000000010",
  serviceId: TEAM,
});

function ready(shifts: unknown[], extra: Record<string, unknown> = {}) {
  state.shifts = {
    status: "ready",
    shifts,
    demoMode: false,
    sample: false,
    teamMessage: null,
    teamLoading: false,
    reload: vi.fn(),
    addManual: vi.fn(),
    ...extra,
  };
}

beforeEach(() => {
  state.entries = [];
  state.sources = {};
  state.retryCalendar.mockClear();
  state.readCalls = [];
  state.reads = {};
  state.teams = {
    status: "ready",
    data: {
      actorId: ME,
      teams: [{ serviceId: TEAM, name: "Example team", enabled: true, role: "member", grade: "registrar" }],
    },
  };
  ready([
    shift("oc6", "2026-10-06", "on_call", "21:00", "08:00", "2026-10-07"),
    teamDay,
    shift("n16", "2026-10-16", "night", "21:00", "08:30", "2026-10-17"),
    shift("n17", "2026-10-17", "night", "21:00", "08:30", "2026-10-18"),
    shift("al", "2026-10-21", "leave", "00:00", "00:00", "2026-10-23"),
    shift("ph", "2026-12-25", "day"),
  ]);
});
afterEach(cleanup);

describe("Roster Month tab", () => {
  it.each([
    ["rotations", "Rotations"],
    ["bookings", "Course bookings"],
  ])("names failed %s, keeps shifts visible and retries only that source", (id, label) => {
    state.sources = { [id]: { status: "error", entries: [] } };
    state.entries = [
      { id: "successful", kind: "course", title: "Loaded course", start: "2026-10-07", end: "2026-10-07" },
    ];
    const { rerender } = render(<RosterMonthPage now={NOW} />);
    const warning = screen.getByTestId(`roster-month-source-${id}`);
    expect(warning).toHaveTextContent(`${label} could not be loaded`);
    expect(screen.getByTestId("roster-month-lead")).toHaveTextContent("On call tonight");
    expect(screen.getByTestId("roster-month-coming")).toHaveTextContent("Loaded course");
    fireEvent.click(within(warning).getByRole("button", { name: `Retry ${label.toLowerCase()}` }));
    expect(state.retryCalendar).toHaveBeenCalledWith(id);
    state.sources = { [id]: { status: "ready", entries: [] } };
    state.entries = [
      ...state.entries,
      { id: "recovered", kind: "rotation", title: "Recovered rotation", start: "2026-10-09", end: "2026-10-10" },
    ];
    rerender(<RosterMonthPage now={NOW} />);
    expect(screen.queryByTestId(`roster-month-source-${id}`)).toBeNull();
    expect(screen.getByRole("button", { name: /^Fri 9\b.*Recovered rotation/ })).toBeInTheDocument();
  });

  it("draws the month with a spoken shift code on every day and marks today", () => {
    render(<RosterMonthPage now={NOW} />);
    const grid = screen.getByRole("grid", { name: "Your shifts, October 2026" });
    expect(within(grid).getByRole("button", { name: "Thu 8 D: Day" })).toBeInTheDocument();
    expect(within(grid).getByRole("button", { name: "Sun 11: Off" })).toBeInTheDocument();
    const today = within(grid).getByRole("button", { name: /Tue 6 OC: On call, today/ });
    expect(today).toHaveAttribute("aria-current", "date");
    // One Tab stop for the month: today.
    expect(today).toHaveAttribute("tabindex", "0");
    expect(within(grid).getByRole("button", { name: "Thu 8 D: Day" })).toHaveAttribute("tabindex", "-1");
  });

  it("leads with the next shift and lists only the next three shifts", () => {
    render(<RosterMonthPage now={NOW} />);
    expect(screen.getByTestId("roster-month-lead")).toHaveTextContent("On call tonight");
    // The title wraps rather than cutting off at "On call tonig…" (design audit D23).
    expect(screen.getByText("On call tonight").className).not.toContain("truncate");
    // Team stays one tap away from Month (Open shifts fold moved Team out of the tabs).
    expect(screen.getByTestId("roster-month-who")).toHaveAttribute("href", "/roster/team");
    // The lead is the page's summary hero (Work standard, owner 15 Oct 2026): a filled card, the
    // shift's words as its headline, how soon it starts, and Who's on as the white pill.
    const lead = screen.getByTestId("roster-month-lead");
    expect(lead).toHaveClass("work-hero");
    expect(lead).toHaveAccessibleName("Next shift");
    expect(lead).toHaveTextContent("Next shift · Tue 6 Oct");
    expect(lead).toHaveTextContent("21:00 to 08:00 · in 13 h 18 min");
    expect(within(lead).getByRole("link", { name: "Who's on" })).toHaveClass("work-hero__action");
    const coming = screen.getByTestId("roster-month-coming");
    // Days and nights alike, in date order, each with its date and time; the lead shift is not repeated.
    const rows = within(coming).getAllByTestId("roster-month-coming-shift");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("Thu 8 · 08:00 to 16:30"),
      expect.stringContaining("Fri 16 · 21:00 to 08:30"),
      expect.stringContaining("Sat 17 · 21:00 to 08:30"),
    ]);
    expect(rows[0]).toHaveTextContent("Day");
    expect(rows[1]).toHaveTextContent("Night");
    expect(coming).not.toHaveTextContent("On call");
    // The nights are already listed, so no separate run row.
    expect(coming).not.toHaveTextContent("in a row");
    // Work mode simplify plan, 12 Oct 2026: three rows only; the calendar above shows the leave.
    expect(within(coming).getAllByRole("listitem")).toHaveLength(3);
    expect(coming).not.toHaveTextContent("Annual leave");
  });

  it("stops at three rows, leaving a later run of nights to the calendar", () => {
    ready([
      shift("d7", "2026-10-07", "day"),
      shift("d8", "2026-10-08", "day"),
      shift("d9", "2026-10-09", "day"),
      shift("d12", "2026-10-12", "day"),
      shift("n16", "2026-10-16", "night", "21:00", "08:30", "2026-10-17"),
      shift("n17", "2026-10-17", "night", "21:00", "08:30", "2026-10-18"),
    ]);
    render(<RosterMonthPage now={NOW} />);
    const coming = screen.getByTestId("roster-month-coming");
    expect(within(coming).getAllByTestId("roster-month-coming-shift")).toHaveLength(3);
    expect(coming).not.toHaveTextContent("Nights · 2 in a row");
  });

  it("counts a rotation start among the three rows, in date order", () => {
    ready([
      shift("d8", "2026-10-08", "day"),
      shift("d9", "2026-10-09", "day"),
      shift("d12", "2026-10-12", "day"),
      shift("d13", "2026-10-13", "day"),
    ]);
    state.entries = [
      {
        id: "rotation:r1",
        kind: "rotation",
        title: "Consultation liaison",
        start: "2026-10-10",
        end: "2026-12-31",
        allDay: true,
      },
    ];
    render(<RosterMonthPage now={NOW} />);
    const items = within(screen.getByTestId("roster-month-coming")).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[1]).toHaveTextContent("Consultation liaison starts");
  });

  it("leads with the time left while on call now, then the shift times and the next shift", async () => {
    ready([shift("oc5", "2026-10-05", "on_call", "17:00", "08:00", "2026-10-06"), shift("d8", "2026-10-08", "day")]);
    render(<RosterMonthPage now={NOW} />);
    const lead = screen.getByTestId("roster-month-lead");
    expect(lead).toHaveAccessibleName("On call now");
    expect(lead).toHaveTextContent("On call now · Mon 5 Oct");
    expect(lead).toHaveTextContent("18 min left");
    expect(lead).toHaveTextContent("17:00 to 08:00 · Next: Day Thu 8 08:00");
    expect(within(lead).getByRole("link", { name: "Who's on" })).toHaveAttribute("href", "/roster/team");
    // The day's sheet stays one tap away, as the slim line it replaced offered.
    await userEvent.click(within(lead).getByRole("button", { name: "Open day" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("still names the next shift when other shifts overlapping the lead fill the Coming up rows", () => {
    ready([
      shift("oc5", "2026-10-05", "on_call", "17:00", "08:00", "2026-10-06"),
      shift("x1", "2026-10-05", "day", "09:00", "17:00", "2026-10-06"),
      shift("x2", "2026-10-05", "day", "09:30", "17:00", "2026-10-06"),
      shift("x3", "2026-10-05", "day", "10:00", "17:00", "2026-10-06"),
      shift("d8", "2026-10-08", "day"),
    ]);
    render(<RosterMonthPage now={NOW} />);
    expect(screen.getByTestId("roster-month-lead")).toHaveTextContent("Next: Day Thu 8 08:00");
  });

  it("names the day when the next shift is later than tomorrow", () => {
    ready([shift("n9", "2026-10-09", "night", "21:00", "08:30", "2026-10-10")]);
    render(<RosterMonthPage now={NOW} />);
    expect(screen.getByTestId("roster-month-lead")).toHaveTextContent("Night Fri 9");
  });

  it("keeps a run of nights' length when it starts among the next three shifts but runs past them", () => {
    ready([
      shift("d8", "2026-10-08", "day"),
      shift("d9", "2026-10-09", "day"),
      shift("n16", "2026-10-16", "night", "21:00", "08:30", "2026-10-17"),
      shift("n17", "2026-10-17", "night", "21:00", "08:30", "2026-10-18"),
      shift("n18", "2026-10-18", "night", "21:00", "08:30", "2026-10-19"),
    ]);
    render(<RosterMonthPage now={NOW} />);
    const rows = within(screen.getByTestId("roster-month-coming")).getAllByTestId("roster-month-coming-shift");
    // The lead card shows Thu 8, so the run starts on the second row; its later nights are not listed again.
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent("Nights · 3 in a row");
    expect(rows.filter((row) => /\bNight\b/.test(row.textContent ?? ""))).toHaveLength(0);
  });

  it("lists leave in date order with the shifts", () => {
    ready([
      shift("al", "2026-10-07", "leave", "00:00", "00:00", "2026-10-09"),
      shift("d12", "2026-10-12", "day"),
      shift("d13", "2026-10-13", "day"),
      shift("d14", "2026-10-14", "day"),
    ]);
    render(<RosterMonthPage now={NOW} />);
    const items = within(screen.getByTestId("roster-month-coming")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Annual leave");
    // Mon 12 leads the page, so the listed shifts start on Tue 13.
    expect(items[1]).toHaveTextContent("Tue 13");
  });

  it("counts the month, with days off and public holidays worked", () => {
    render(<RosterMonthPage now={NOW} />);
    // Work mode simplify plan, 12 Oct 2026: one line, kinds with none left out, opening Hours and rest.
    const totals = screen.getByTestId("roster-month-totals");
    expect(totals).toHaveTextContent("October: 1 day, 2 night, 1 on call, 25 off");
    expect(within(totals).getByRole("link")).toHaveAttribute("href", "/roster?view=hours");
    // 31 days, 4 working, 2 on leave.
    expect(screen.getByTestId("roster-month-off")).toHaveTextContent("25");
    expect(screen.queryByTestId("roster-month-holidays")).toBeNull();
  });

  it("opens a team shift's day sheet with the swap, give-away and can't-make hand-offs", async () => {
    const user = userEvent.setup();
    render(<RosterMonthPage now={NOW} />);
    const day = screen.getByRole("button", { name: "Thu 8 D: Day" });
    await user.click(day);
    expect(day).toHaveAttribute("aria-pressed", "true");
    const sheet = await screen.findByTestId("roster-day-sheet");
    expect(within(sheet).getByText("Thursday 8 October")).toBeInTheDocument();
    const actions = within(sheet).getByTestId("roster-day-sheet-actions");
    expect(within(actions).getByRole("link", { name: /Swap/ })).toHaveAttribute(
      "href",
      `/roster/requests?start=swap&assignment=5e000000-0000-4000-8000-000000000010&team=${TEAM}`,
    );
    expect(
      within(actions)
        .getByRole("link", { name: /Can't make/ })
        .getAttribute("href"),
    ).toContain("start=cant_make");
    // Who is on with you is read only now the sheet is open.
    expect(state.readCalls.some(([id, what]) => id === TEAM && what === "assignments")).toBe(true);
  });

  it("offers a day off the dates and leave hand-offs for that date", async () => {
    const user = userEvent.setup();
    render(<RosterMonthPage now={NOW} />);
    await user.click(screen.getByRole("button", { name: "Sun 11: Off" }));
    const sheet = await screen.findByTestId("roster-day-sheet");
    expect(within(sheet).getByText("Nothing rostered")).toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: "Can't work" })).toHaveAttribute(
      "href",
      `/roster/requests?start=dates&date=2026-10-11&team=${TEAM}&kind=cant`,
    );
    expect(within(sheet).getByRole("link", { name: /Plan leave from this day/ })).toHaveAttribute(
      "href",
      "/roster/requests?start=leave&date=2026-10-11",
    );
  });

  it("names who is on with you once the team roster is read", async () => {
    state.reads.assignments = {
      assignments: [
        {
          id: "a1",
          userId: SAM,
          name: "Dr Sam Example",
          grade: "registrar",
          siteId: null,
          siteName: null,
          startsAt: "2026-10-08T08:00:00+08:00",
          endsAt: "2026-10-08T17:00:00+08:00",
          shiftCode: "D",
          kind: "day",
        },
        {
          id: "a2",
          userId: SAM,
          name: "Dr Late Example",
          grade: "registrar",
          siteId: null,
          siteName: null,
          startsAt: "2026-10-08T18:00:00+08:00",
          endsAt: "2026-10-08T22:00:00+08:00",
          shiftCode: "L",
          kind: "evening",
        },
      ],
    };
    render(<RosterMonthPage now={NOW} />);
    fireEvent.click(screen.getByRole("button", { name: "Thu 8 D: Day" }));
    const sheet = await screen.findByTestId("roster-day-sheet");
    expect(within(sheet).getByText("Dr Sam Example")).toBeInTheDocument();
    expect(within(sheet).getByText("Day · until 17:00")).toBeInTheDocument();
    // Not overlapping your shift, so not "on with you".
    expect(within(sheet).queryByText("Dr Late Example")).toBeNull();
  });

  it("moves between days with the arrow keys and between months with the arrows", async () => {
    const user = userEvent.setup();
    render(<RosterMonthPage now={NOW} />);
    const today = screen.getByRole("button", { name: /^Tue 6 / });
    today.focus();
    await user.keyboard("{ArrowRight}");
    const wed7 = screen.getByRole("button", { name: "Wed 7: Off" });
    expect(wed7).toHaveFocus();
    expect(wed7).toHaveAttribute("tabindex", "0");
    expect(today).toHaveAttribute("tabindex", "-1");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "Wed 14: Off" })).toHaveFocus();
    await user.keyboard("{Home}");
    expect(screen.getByRole("button", { name: "Mon 12: Off" })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("button", { name: "Sun 18: Off" })).toHaveFocus();
    await user.keyboard("{PageDown}");
    expect(screen.getByRole("grid", { name: "Your shifts, November 2026" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Wed 18\b/ })).toHaveFocus();
    await user.keyboard("{PageUp}");
    expect(screen.getByRole("grid", { name: "Your shifts, October 2026" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sun 18: Off" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("grid", { name: "Your shifts, November 2026" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to this month" }));
    expect(screen.getByRole("grid", { name: "Your shifts, October 2026" })).toBeInTheDocument();
  });

  it("stops PageUp before what the roster loads", async () => {
    const user = userEvent.setup();
    render(<RosterMonthPage now={NOW} />);
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    const sep15 = screen.getByRole("button", { name: "Tue 15: Off" });
    sep15.focus();
    await user.keyboard("{PageUp}");
    expect(screen.getByRole("grid", { name: "Your shifts, September 2026" })).toBeInTheDocument();
    expect(sep15).toHaveFocus();
  });

  it("marks a WA public holiday and counts it as worked", async () => {
    const user = userEvent.setup();
    render(<RosterMonthPage now={NOW} />);
    await user.click(screen.getByRole("button", { name: "Next month" }));
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("button", { name: "Fri 25 D PH: Day, WA public holiday" })).toBeInTheDocument();
    expect(screen.getByTestId("roster-month-holidays")).toHaveTextContent("1");
  });

  it("stops going back before what the roster loads, and says which days did not load", async () => {
    const user = userEvent.setup();
    render(<RosterMonthPage now={NOW} />);
    const back = screen.getByRole("button", { name: "Previous month" });
    await user.click(back);
    expect(screen.getByRole("button", { name: "Mon 14: not loaded" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tue 15: Off" })).toBeInTheDocument();
    expect(screen.getByTestId("roster-month-totals")).toHaveTextContent("Counted from Tue 15 Sep");
    expect(back).toHaveAttribute("aria-disabled", "true");
    await user.click(back);
    expect(screen.getByRole("grid", { name: "Your shifts, September 2026" })).toBeInTheDocument();
  });

  it("shows a swap waiting on you, with its answer-by time and the dashed chip", () => {
    const assignment = (id: string, userId: string, date: string, kind: string) => ({
      id,
      userId,
      name: null,
      grade: "registrar",
      siteId: null,
      siteName: null,
      startsAt: `${date}T08:00:00+08:00`,
      endsAt: `${date}T16:30:00+08:00`,
      shiftCode: "D",
      kind,
    });
    state.reads.requests = {
      swaps: [
        {
          id: "5e000000-0000-4000-8000-000000000020",
          status: "requested",
          autoApproved: false,
          needsManagerBecause: null,
          cancelReason: null,
          requesterId: SAM,
          counterpartyId: ME,
          requesterName: "Dr Sam Example",
          counterpartyName: null,
          give: assignment("5e000000-0000-4000-8000-000000000021", SAM, "2026-10-11", "evening"),
          take: assignment("5e000000-0000-4000-8000-000000000010", ME, "2026-10-08", "day"),
          expiresAt: "2026-10-06T17:00:00+08:00",
          createdAt: "2026-10-05T19:20:00+08:00",
          decidedAt: null,
        },
      ],
      openShifts: [],
    };
    render(<RosterMonthPage now={NOW} />);
    const card = screen.getByTestId("roster-month-swap");
    expect(card).toHaveTextContent("Swap from Dr Sam Example");
    expect(card).toHaveTextContent("Your Thu 8 day for their Sun 11");
    expect(card).toHaveTextContent("Answer by 17:00 today");
    expect(within(card).getByRole("link", { name: "Answer" })).toHaveAttribute("href", "/roster/swaps");
    expect(screen.getByRole("button", { name: "Thu 8 D: Day, swap asked" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Sun 11 \w+: Off, a swap would give you/ })).toBeInTheDocument();
  });

  it("says a failed load changed nothing and checked nothing, and retries", () => {
    const reload = vi.fn();
    state.shifts = { status: "error", shifts: [], reload };
    render(<RosterMonthPage now={NOW} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load your roster");
    expect(screen.getByTestId("roster-hours-not-checked")).toHaveTextContent("No warning here does not mean none");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalled();
  });

  it("shows the page's shape while loading", () => {
    state.shifts = { status: "loading", shifts: [] };
    render(<RosterMonthPage now={NOW} />);
    expect(screen.getByTestId("roster-month-loading")).toHaveTextContent("Loading your roster…");
    // The words are for screen readers; the grey shape is what shows.
    expect(screen.getByRole("status")).toHaveClass("sr-only");
  });

  it("signed out, Sign in opens the sign-in dialog in place rather than leaving the page", async () => {
    state.shifts = { status: "signed-out", shifts: [] };
    render(<RosterMonthPage now={NOW} />);
    const notice = screen.getByTestId("roster-month-signed-out");
    expect(notice).toHaveAttribute("data-work-state", "signed-out");
    expect(within(notice).queryByRole("link")).toBeNull();
    fireEvent.click(within(notice).getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("dialog", { name: "Continue to your workspace" })).toBeInTheDocument();
  });

  it("offers an import, Add a shift and Join a team to a doctor with no roster yet", () => {
    ready([]);
    state.teams = { status: "ready", data: { actorId: ME, teams: [] } };
    render(<RosterMonthPage now={NOW} />);
    const empty = screen.getByTestId("roster-month-empty");
    expect(within(empty).getByText("No shifts yet")).toBeInTheDocument();
    expect(within(empty).getByRole("button", { name: "Import a roster file" })).toBeInTheDocument();
    expect(within(empty).getByRole("link", { name: /Join a team/ })).toHaveAttribute("href", "/roster/join");
  });

  it("keeps the part-loaded warning and makes the totals minimums", () => {
    ready([teamDay], { teamMessage: "Part of your team roster didn't load." });
    render(<RosterMonthPage now={NOW} />);
    expect(screen.getByText("Part of your team roster didn't load.")).toBeInTheDocument();
    expect(screen.getByTestId("roster-month-totals")).toHaveTextContent("these are minimums");
  });

  it("opens the account dialog to sign in, not the /sign-in address that forwards to Favourites", async () => {
    state.shifts = { status: "signed-out", shifts: [], reload: vi.fn(), addManual: vi.fn() };
    render(<RosterMonthPage now={NOW} />);
    const empty = screen.getByTestId("roster-month-signed-out");
    expect(within(empty).queryByRole("link")).toBeNull();
    fireEvent.click(within(empty).getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("dialog", { name: "Continue to your workspace" })).toBeInTheDocument();
  });

  it("never calls the sample made up, and offers no add button", () => {
    ready([teamDay], { sample: true });
    render(<RosterMonthPage now={NOW} />);
    expect(screen.queryByText(/made up/)).toBeNull();
    expect(screen.queryByTestId("roster-month-add")).toBeNull();
  });

  it("draws no example note over a demo build's roster", () => {
    ready([teamDay], { demoMode: true });
    render(<RosterMonthPage now={NOW} />);
    expect(screen.queryByText("Example only. Sign in to add your own shifts.")).toBeNull();
  });

  it("keeps the visible rotation end date verbatim inside the accessible name (WCAG 2.5.3)", () => {
    state.entries = [
      {
        id: "rot-1",
        kind: "rotation",
        title: "Consultation liaison",
        detail: "Term 1 · Royal Perth",
        start: "2026-09-01",
        end: "2027-01-31",
        href: "/roster/rotations",
      },
    ];
    render(<RosterMonthPage now={NOW} />);
    const band = screen.getByTestId("roster-month-rotation");
    const link = within(band).getByRole("link");
    expect(link).toHaveTextContent("to 31 Jan");
    expect(link.getAttribute("aria-label")).toContain("to 31 Jan");
    expect(link.getAttribute("aria-label")).toContain("Consultation liaison");
  });

  it("shows a +N overflow badge on multi-shift days in the month grid", () => {
    ready([
      teamDay,
      shift("oc8", "2026-10-08", "on_call", "17:00", "23:00", "2026-10-08"),
    ]);
    render(<RosterMonthPage now={NOW} />);
    expect(screen.getByTestId("roster-month-extra-2026-10-08")).toHaveTextContent("+1");
  });
});
