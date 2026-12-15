import { expect, type Page } from "playwright/test";

/**
 * Shared by ui-accessibility.spec.ts, ui-document-image-status-mockup.spec.ts,
 * ui-smoke.spec.ts, ui-stress.spec.ts, ui-tools-show-all.spec.ts and
 * ui-tools.spec.ts, which previously each carried a byte-identical inline copy
 * (md5 0bae7b2e332efabceb3f4f4d23c5ba66 for the whole function body). A change
 * to the `<= 2`px overflow allowance had to be made six times, and byte-identical
 * inline copies are exactly the region a whole-file rewrite tool can silently
 * re-diverge (the #Y30AXB failure mode). Extracted with no assertion change
 * (L127).
 */
export async function expectNoPageHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const documentWidth = Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth ?? 0);
    return documentWidth - document.documentElement.clientWidth;
  });

  expect(overflow).toBeLessThanOrEqual(2);
}

/**
 * Shared by ui-accessibility.spec.ts and ui-smoke.spec.ts, whose inline
 * `gotoApp` bodies were byte-identical (only the default-argument signature
 * differed, and every ui-smoke.spec.ts call site already passes an explicit
 * path, so making the parameter optional here changes no call's behaviour).
 */
export async function gotoApp(page: Page, path = "/") {
  await gotoSettled(page, path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#main-content").first()).toBeVisible({ timeout: 15_000 });
}

// Chromium: "is interrupted by another navigation"; WebKit: "Frame load interrupted";
// Firefox: "NS_BINDING_ABORTED".
const SUPERSEDED_NAVIGATION = /is interrupted by another navigation|Frame load interrupted|NS_BINDING_ABORTED/;

/**
 * `page.goto` that survives the previous page's own pending client navigation.
 *
 * After hydration the app may still issue a same-document router navigation of its
 * own (a `router.replace` that normalises the URL, or a route redirect). WebKit
 * reports a `page.goto` issued in that window as "interrupted by another
 * navigation" even though the intended navigation never started: the stale one won
 * the race, not a failure of the page under test. Reissue the goto once the
 * superseding navigation has committed (bounded, no timers). Every other error,
 * and an interruption that persists past the bound, still fails the test, and
 * callers still assert the final URL themselves.
 */
export async function gotoSettled(
  page: Page,
  path: string,
  options?: Parameters<Page["goto"]>[1],
): ReturnType<Page["goto"]> {
  const maxAttempts = 3;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await page.goto(path, options);
    } catch (error) {
      if (attempt >= maxAttempts || !SUPERSEDED_NAVIGATION.test(String(error))) throw error;
      await waitForSupersedingNavigation(page);
    }
  }
}

/**
 * Let the navigation that interrupted a `page.goto` commit before reissuing it.
 *
 * `waitForLoadState` alone resolves at once for a same-document `router.replace`
 * (the document is already loaded), so it cannot order the retry after that replace.
 * Instead wait until the URL has stopped changing across consecutive animation
 * frames, which is when a pending client navigation has committed. A cross-document
 * navigation destroys the execution context mid-evaluate; that is caught and the
 * new document's load is awaited instead. Bounded by Playwright's expect timeout.
 */
async function waitForSupersedingNavigation(page: Page) {
  await page.waitForLoadState("domcontentloaded");
  let previous = "";
  await expect
    .poll(
      async () => {
        const current = await page
          .evaluate(
            () =>
              new Promise<string>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.location.href))),
              ),
          )
          .catch(async () => {
            await page.waitForLoadState("domcontentloaded");
            return "";
          });
        const settled = current !== "" && current === previous;
        previous = current;
        return settled;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
}
