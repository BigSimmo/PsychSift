/** @vitest-environment jsdom */

// Roster month and Open shifts skip reads that can only answer 401 for a signed-out visitor. The
// browser's session cookie is not known on the server, so the first render must be the loading state
// on both sides: drawing "Sign in" there showed it to signed-in readers and broke hydration.

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ status: "signed_out", authEpoch: 1 }));
vi.mock("@/lib/supabase/client", () => ({ useAuthSession: () => auth }));

import { usePostedShifts } from "@/components/open-shifts/use-posted-shifts";
import { RosterSignedOutSampleProvider } from "@/components/roster/roster-sample-context";
import { useRotations } from "@/components/roster/rotations/use-rotations";
import { useRosterLinks } from "@/components/roster/use-roster-links";
import { useRosterSettings } from "@/components/roster/use-roster-settings";
import { useRosterShifts } from "@/components/roster/use-roster-shifts";
import { resetExampleDataForTests, setExampleDataOn } from "@/lib/example-data/store";
import { resetSharedGets } from "@/lib/shared-get";

const COOKIE = "sb-example-auth-token";
let fetchSpy: ReturnType<typeof vi.fn>;

function Statuses() {
  const states = {
    shifts: useRosterShifts(undefined, { skipWhenUnauthenticated: true }).status,
    links: useRosterLinks({ skipWhenUnauthenticated: true }).status,
    settings: useRosterSettings({ skipWhenUnauthenticated: true }).status,
    posted: usePostedShifts().status,
    rotations: useRotations().status,
  };
  return <output data-testid="statuses">{Object.values(states).join(" ")}</output>;
}

const LOADING = "loading loading loading loading loading";
const SIGNED_OUT = "signed-out signed-out signed-out signed-out signed-out";

beforeEach(() => {
  // The offline test environment runs in demo mode, where the server answers without a session.
  vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "false");
  vi.stubEnv("NEXT_PUBLIC_LOCAL_NO_AUTH", "false");
  auth.status = "signed_out";
  resetExampleDataForTests();
  setExampleDataOn(false);
  resetSharedGets();
  fetchSpy = vi.fn(async () => Response.json({}, { status: 401 }));
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  cleanup();
  document.cookie = `${COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Roster reads for a visitor who may not be signed in", () => {
  it("draws loading on the server and through hydration, then signed out, without a request", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = renderToString(<Statuses />);
    expect(container.textContent).toBe(LOADING);
    const onRecoverableError = vi.fn();
    render(<Statuses />, { container, hydrate: true, onRecoverableError });
    await waitFor(() => expect(screen.getByTestId("statuses")).toHaveTextContent(SIGNED_OUT));
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps loading while sign-in is still settling, so no sign-in card flashes before the example", () => {
    auth.status = "loading";
    render(<Statuses />);
    expect(screen.getByTestId("statuses")).toHaveTextContent(LOADING);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reads for a signed-in reader, never passing through signed out", () => {
    auth.status = "loading";
    document.cookie = `${COOKIE}=token; path=/`;
    render(<Statuses />);
    expect(screen.getByTestId("statuses")).toHaveTextContent(LOADING);
    expect(fetchSpy).toHaveBeenCalled();
  });

  it("reads inside the example gate and where the server has no accounts", () => {
    const { unmount } = render(
      <RosterSignedOutSampleProvider value>
        <Statuses />
      </RosterSignedOutSampleProvider>,
    );
    expect(fetchSpy).toHaveBeenCalled();
    unmount();
    fetchSpy.mockClear();
    resetSharedGets();
    auth.status = "unconfigured";
    render(<Statuses />);
    expect(fetchSpy).toHaveBeenCalled();
  });
});
