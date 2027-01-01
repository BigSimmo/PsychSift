/** @vitest-environment jsdom */

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClinicalDesktopSidebar, deriveSidebarIdentity } from "@/components/clinical-dashboard/ClinicalSidebar";
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts/keyboard-shortcuts";
import {
  OPEN_KEYBOARD_SHORTCUTS_EVENT,
  TOGGLE_SIDEBAR_EVENT,
  isTypingTarget,
  shortcutFor,
  shortcutRows,
} from "@/lib/keyboard-shortcuts";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));

function key(init: Partial<KeyboardEventInit> & { key: string }) {
  return { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...init };
}

describe("shortcutFor", () => {
  it("reads / and Ctrl or Command K as search, Ctrl or Command B as toggle-sidebar, ? as the list", () => {
    expect(shortcutFor(key({ key: "/" }))).toBe("search");
    expect(shortcutFor(key({ key: "k", ctrlKey: true }))).toBe("search");
    expect(shortcutFor(key({ key: "K", metaKey: true }))).toBe("search");
    expect(shortcutFor(key({ key: "b", ctrlKey: true }))).toBe("toggle-sidebar");
    expect(shortcutFor(key({ key: "B", metaKey: true }))).toBe("toggle-sidebar");
    expect(shortcutFor(key({ key: "?", shiftKey: true }))).toBe("help");
  });

  it("ignores other keys and chords", () => {
    expect(shortcutFor(key({ key: "k" }))).toBeNull();
    expect(shortcutFor(key({ key: "b" }))).toBeNull();
    expect(shortcutFor(key({ key: "/", ctrlKey: true }))).toBeNull();
    expect(shortcutFor(key({ key: "/", altKey: true }))).toBeNull();
    expect(shortcutFor(key({ key: "k", ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(shortcutFor(key({ key: "b", ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(shortcutFor(key({ key: "b", altKey: true, ctrlKey: true }))).toBeNull();
    expect(shortcutFor(key({ key: "/", isComposing: true }))).toBeNull();
  });

  it("treats fields and rich-text boxes as typing", () => {
    expect(isTypingTarget(document.createElement("input"))).toBe(true);
    expect(isTypingTarget(document.createElement("textarea"))).toBe(true);
    expect(isTypingTarget(document.createElement("button"))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });

  it("names the platform's command key and lists submit and sidebar toggle shortcuts", () => {
    expect(shortcutRows(true)[0].keys[1]).toEqual(["⌘", "K"]);
    expect(shortcutRows(false)[0].keys[1]).toEqual(["Ctrl", "K"]);
    expect(shortcutRows(false).some((row) => row.keys[0]?.includes("Enter"))).toBe(true);
    expect(shortcutRows(true)).toContainEqual({ keys: [["⌘", "B"]], label: "Toggle the sidebar" });
    expect(shortcutRows(false)).toContainEqual({ keys: [["Ctrl", "B"]], label: "Toggle the sidebar" });
  });
});

describe("KeyboardShortcuts", () => {
  let fine = true;
  beforeEach(() => {
    fine = true;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(pointer: fine)" ? fine : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    document.body.innerHTML = "";
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  function mountSearchPage() {
    const main = document.createElement("div");
    main.id = "main-content";
    const box = document.createElement("input");
    box.type = "search";
    // jsdom has no layout: report the box as on screen.
    box.getClientRects = () => [{}] as unknown as DOMRectList;
    main.append(box);
    document.body.append(main);
    return box;
  }

  it("puts the cursor in a page's own search box on /", () => {
    const box = mountSearchPage();
    render(<KeyboardShortcuts />);
    const event = new KeyboardEvent("keydown", { key: "/", cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(document.activeElement).toBe(box);
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves a key a page owner already handled", () => {
    const box = mountSearchPage();
    render(<KeyboardShortcuts />);
    const event = new KeyboardEvent("keydown", { key: "/", cancelable: true });
    event.preventDefault();
    act(() => {
      window.dispatchEvent(event);
    });
    expect(document.activeElement).not.toBe(box);
  });

  it("does nothing on a touch-only screen", () => {
    fine = false;
    const box = mountSearchPage();
    render(<KeyboardShortcuts />);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", cancelable: true }));
    });
    expect(document.activeElement).not.toBe(box);
  });

  it("opens the list on ?", async () => {
    render(<KeyboardShortcuts />);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "?", shiftKey: true, cancelable: true }));
    });
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("opens the list when the Help page asks", async () => {
    render(<KeyboardShortcuts />);
    act(() => {
      window.dispatchEvent(new Event(OPEN_KEYBOARD_SHORTCUTS_EVENT));
    });
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("supports hybrid touch devices reporting (any-pointer: fine) and finds DocumentViewer search", () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(any-pointer: fine)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    const viewer = document.createElement("div");
    viewer.id = "document-viewer-main";
    const box = document.createElement("input");
    box.type = "search";
    box.getClientRects = () => [{}] as unknown as DOMRectList;
    viewer.append(box);
    document.body.append(viewer);

    render(<KeyboardShortcuts />);
    const event = new KeyboardEvent("keydown", { key: "/", cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(document.activeElement).toBe(box);
    expect(event.defaultPrevented).toBe(true);
  });

  it("dispatches cancelable toggle-sidebar on Ctrl/Cmd+B and leaves unhandled keys alone", () => {
    render(<KeyboardShortcuts />);
    let seen = 0;
    const listener = () => {
      seen += 1;
    };
    window.addEventListener(TOGGLE_SIDEBAR_EVENT, listener);
    const unhandled = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, cancelable: true });
    act(() => {
      window.dispatchEvent(unhandled);
    });
    expect(seen).toBe(1);
    expect(unhandled.defaultPrevented).toBe(false);
    window.removeEventListener(TOGGLE_SIDEBAR_EVENT, listener);

    const handle = (event: Event) => event.preventDefault();
    window.addEventListener(TOGGLE_SIDEBAR_EVENT, handle);
    const handled = new KeyboardEvent("keydown", { key: "b", metaKey: true, cancelable: true });
    act(() => {
      window.dispatchEvent(handled);
    });
    expect(handled.defaultPrevented).toBe(true);
    window.removeEventListener(TOGGLE_SIDEBAR_EVENT, handle);

    const input = document.createElement("input");
    document.body.append(input);
    let typingDispatches = 0;
    const countTypingDispatch = () => {
      typingDispatches += 1;
    };
    window.addEventListener(TOGGLE_SIDEBAR_EVENT, countTypingDispatch);
    const typing = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => {
      input.dispatchEvent(typing);
    });
    expect(typingDispatches).toBe(0);
    expect(typing.defaultPrevented).toBe(false);
    window.removeEventListener(TOGGLE_SIDEBAR_EVENT, countTypingDispatch);
  });

  it("toggles ClinicalDesktopSidebar on Ctrl/Cmd+B only on desktop when unlocked", () => {
    let desktop = true;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(pointer: fine)" ? fine : query === "(min-width: 1024px)" ? desktop : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;

    const onCollapsedChange = vi.fn();
    const sidebarProps = {
      recentQueries: [],
      identity: deriveSidebarIdentity(null),
      activeMode: "answer" as const,
      onCollapsedChange,
      onNewChat: () => undefined,
      onPickRecent: () => undefined,
      onOpenSettings: () => undefined,
      onOpenAccount: () => undefined,
      onPrefetchApplications: () => undefined,
      onOpenSearch: () => undefined,
    };

    const { rerender } = render(
      <>
        <KeyboardShortcuts />
        <ClinicalDesktopSidebar {...sidebarProps} collapsed />
      </>,
    );

    const expandEvent = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, cancelable: true });
    act(() => {
      window.dispatchEvent(expandEvent);
    });
    expect(expandEvent.defaultPrevented).toBe(true);
    expect(onCollapsedChange).toHaveBeenCalledWith(false);

    rerender(
      <>
        <KeyboardShortcuts />
        <ClinicalDesktopSidebar {...sidebarProps} collapsed={false} />
      </>,
    );
    const collapseEvent = new KeyboardEvent("keydown", { key: "b", metaKey: true, cancelable: true });
    act(() => {
      window.dispatchEvent(collapseEvent);
    });
    expect(collapseEvent.defaultPrevented).toBe(true);
    expect(onCollapsedChange).toHaveBeenLastCalledWith(true);

    // Below desktop width (< 1024px), leave the stored preference untouched.
    desktop = false;
    onCollapsedChange.mockClear();
    const tabletEvent = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, cancelable: true });
    act(() => {
      window.dispatchEvent(tabletEvent);
    });
    expect(tabletEvent.defaultPrevented).toBe(false);
    expect(onCollapsedChange).not.toHaveBeenCalled();

    // When collapseLocked is true, ignore Ctrl/Cmd+B.
    desktop = true;
    rerender(
      <>
        <KeyboardShortcuts />
        <ClinicalDesktopSidebar {...sidebarProps} collapsed collapseLocked />
      </>,
    );
    const lockedEvent = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, cancelable: true });
    act(() => {
      window.dispatchEvent(lockedEvent);
    });
    expect(lockedEvent.defaultPrevented).toBe(false);
    expect(onCollapsedChange).not.toHaveBeenCalled();
  });
});
