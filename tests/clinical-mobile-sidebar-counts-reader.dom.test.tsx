/** @vitest-environment jsdom */

// The phone menu's work counts come from one reader. The clinical dashboard has no
// other reader, so its menu mounts its own once first opened; the standalone search
// shell already runs one shared reader and turns the menu's own off.

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ClinicalMobileSidebar, deriveSidebarIdentity } from "@/components/clinical-dashboard/ClinicalSidebar";

const readerProps = vi.hoisted(() => [] as Array<{ active: boolean }>);

vi.mock("@/lib/supabase/client", () => ({
  useAuthSession: () => ({ status: "authenticated" }),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/work-mode-launch/work-mode-launch-provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/work-mode-launch/work-mode-launch-provider")>()),
  useNewWorkMode: () => true,
}));

vi.mock("@/components/work-frame/lazy-work-side-counts", () => ({
  LazyWorkSideCounts: (props: { active: boolean }) => {
    readerProps.push(props);
    return null;
  },
}));

function menu(open: boolean, readsOwnCounts?: boolean) {
  return (
    <ClinicalMobileSidebar
      open={open}
      readsOwnCounts={readsOwnCounts}
      recentQueries={[]}
      identity={deriveSidebarIdentity("alex.morgan@example.org")}
      activeMode="answer"
      onOpenChange={vi.fn()}
      onNewChat={vi.fn()}
      onPickRecent={vi.fn()}
      onOpenSettings={vi.fn()}
      onOpenAccount={vi.fn()}
      onPrefetchApplications={vi.fn()}
      onOpenSearch={vi.fn()}
    />
  );
}

afterEach(() => {
  cleanup();
  readerProps.length = 0;
});

describe("phone menu counts reader", () => {
  it("mounts its own reader by default, idle until the menu first opens and kept after it closes", () => {
    const view = render(menu(false));
    expect(readerProps.at(-1)).toEqual({ active: false });
    view.rerender(menu(true));
    expect(readerProps.at(-1)).toEqual({ active: true });
    view.rerender(menu(false));
    expect(readerProps.at(-1)).toEqual({ active: true });
  });

  it("mounts no reader of its own when the shell already runs one", () => {
    render(menu(true, false));
    expect(readerProps).toEqual([]);
  });
});
