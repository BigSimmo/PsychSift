import { describe, expect, it } from "vitest";

import { isSupersededNavigationError } from "./helpers/superseded-navigation";

describe("superseded document navigations", () => {
  it("retries the Firefox codes for a cancelled document load, including NS_ERROR_FAILURE", () => {
    expect(isSupersededNavigationError(new Error("page.goto: NS_ERROR_FAILURE"))).toBe(true);
    expect(isSupersededNavigationError(new Error("page.goto: NS_BINDING_ABORTED"))).toBe(true);
    expect(isSupersededNavigationError(new Error("page.goto: Navigation is interrupted by another navigation"))).toBe(
      true,
    );
    expect(isSupersededNavigationError(new Error("page.goto: Frame load interrupted"))).toBe(true);
    expect(isSupersededNavigationError(new Error("page.goto: Timeout 15000ms exceeded"))).toBe(false);
    expect(isSupersededNavigationError(new Error("net::ERR_CONNECTION_REFUSED"))).toBe(false);
  });
});
