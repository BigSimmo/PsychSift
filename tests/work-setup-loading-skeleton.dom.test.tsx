// @vitest-environment jsdom
import { renderToString } from "react-dom/server";
import { within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/my-day/setup",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase/client", () => ({
  useAuthSession: () => ({ status: "authenticated", authEpoch: 1 }),
}));

vi.mock("@/components/clinical-dashboard/account-setup-dialog", () => ({
  AccountSetupDialog: () => null,
}));

vi.mock("@/components/clinical-dashboard/use-app-preferences", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/clinical-dashboard/use-app-preferences")>()),
  useAppPreferences: () => ({ preferences: { workStage: null, ranzcpStage: null }, setPreference: vi.fn() }),
}));

vi.mock("@/components/work-profile/use-work-profile-data", () => ({
  useWorkProfileData: () => ({
    roster: { status: "loading" },
    workplaces: { status: "loading" },
    teams: { status: "loading" },
    teaching: { status: "loading" },
    cpd: { status: "loading" },
    admin: { status: "loading" },
    hospitalPhone: false,
    payFortnightAnchor: { status: "loading" },
  }),
}));

import { WorkSetupPage } from "@/components/work-setup/work-setup-page";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("WorkSetupPage pre-hydration loading skeleton", () => {
  it("renders sr-only status and visible aria-hidden skeleton matching setup layout before hydration", () => {
    document.body.innerHTML = renderToString(<WorkSetupPage />);
    const container = within(document.body).getByTestId("work-setup-loading");

    expect(container).toHaveClass("work-setup");
    expect(container).toHaveAttribute("data-mode-identity", "my-day");

    const status = within(container).getByRole("status");
    expect(status).toHaveTextContent("Loading setup");
    expect(status).toHaveClass("sr-only");

    const top = container.querySelector(".work-setup__top");
    expect(top).not.toBeNull();
    expect(top).toHaveAttribute("aria-hidden", "true");
    expect(top?.children.length).toBeGreaterThanOrEqual(1);

    const body = container.querySelector(".work-setup__body");
    expect(body).not.toBeNull();
    expect(body).toHaveAttribute("aria-hidden", "true");
    // Title bar, subtitle bar, and 2 card placeholders.
    expect(body?.children.length).toBe(4);
    expect(body?.querySelectorAll(".border").length).toBe(2);
    expect(body?.querySelectorAll(".animate-pulse.motion-reduce\\:animate-none").length).toBe(4);

    // Ensure no inline styles and no visible role="status" nodes.
    expect(container.querySelector("[style]")).toBeNull();
    for (const node of container.querySelectorAll('[role="status"]')) {
      expect(node).toHaveClass("sr-only");
    }
  });
});
