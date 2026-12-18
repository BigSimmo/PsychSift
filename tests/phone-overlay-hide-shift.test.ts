import { describe, expect, it } from "vitest";

import { nextPhoneOverlayHideShiftPx } from "@/components/clinical-dashboard/use-phone-overlay-hide-shift";

describe("phone overlay hide shift", () => {
  it("tracks the stack height while the chrome is visible", () => {
    expect(nextPhoneOverlayHideShiftPx(0, 208.5, false)).toBe(208.5);
    expect(nextPhoneOverlayHideShiftPx(208.5, 169, false)).toBe(169);
  });

  it("keeps the hidden translation from shrinking when the stack does", () => {
    // The WebKit failure was a ~40px pull-back: -208px then -169px, which is
    // `translate: 0 -100%` retargeting after the stack lost a row mid-hide.
    const hidden = nextPhoneOverlayHideShiftPx(208.48, 168.92, true);
    expect(hidden).toBe(208.48);
    expect(nextPhoneOverlayHideShiftPx(hidden, 240, true)).toBe(240);
  });

  it("does not replace a frozen shift with an unmeasurable frame", () => {
    expect(nextPhoneOverlayHideShiftPx(208, 0, true)).toBe(208);
    expect(nextPhoneOverlayHideShiftPx(208, Number.NaN, true)).toBe(208);
    expect(nextPhoneOverlayHideShiftPx(208, 0, false)).toBe(0);
  });
});
