/** @vitest-environment jsdom */

import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PhoneFocusClearance } from "@/components/phone-focus-clearance";

const observe = vi.fn();
const originalMatches = Element.prototype.matches;

beforeEach(() => {
  observe.mockClear();
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = observe;
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  // jsdom has no keyboard modality, so treat every focus here as keyboard focus.
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
    return selector === ":focus-visible" ? true : originalMatches.call(this, selector);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PhoneFocusClearance", () => {
  function renderSurface() {
    render(
      <>
        <PhoneFocusClearance />
        <div className="phone-scroll-surface">
          <h1 tabIndex={-1}>Diagnoses</h1>
          <button type="button">Filter</button>
        </div>
      </>,
    );
  }

  it("keeps a focused control in view while the layout settles", () => {
    renderSurface();
    act(() => screen.getByRole("button", { name: "Filter" }).focus());
    expect(observe).toHaveBeenCalledTimes(1);
  });

  it("does not hold the page at a heading that a route change focused", () => {
    renderSurface();
    act(() => screen.getByRole("heading", { name: "Diagnoses" }).focus());
    expect(observe).not.toHaveBeenCalled();
  });
});
