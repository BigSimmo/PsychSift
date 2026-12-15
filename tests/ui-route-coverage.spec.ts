import { resolve } from "node:path";
import type { Route } from "playwright-core";
import { expect, test, type Locator, type Page } from "playwright/test";

import { demoDocuments, getDemoDocument, getDemoDocumentPayload } from "../src/lib/demo-data";
import { getDifferentialDetailContext, getDifferentialRecord } from "../src/lib/differentials";
import { loadMedicationSnapshot } from "../src/lib/medication-snapshot";
import { clickWhenSettled, expectSingleSettledOwner, visibleByTestId, visibleByText } from "./playwright-settlement";
import { gotoSettled } from "./helpers/spec-navigation";

const routeViewports = [
  { name: "desktop", width: 1280, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;

const differentialDesignSweepViewports = [320, 390, 639, 768, 1440, 1920] as const;

const readySetupChecks = [
  { id: "env", label: ".env.local configured", status: "ready", detail: "Local route fixture ready." },
  { id: "project", label: "PsychSift Production target", status: "ready", detail: "Local route fixture ready." },
  { id: "schema", label: "supabase/schema.sql applied", status: "ready", detail: "Local route fixture ready." },
  { id: "search", label: "Search RPC and vector indexes", status: "ready", detail: "Local route fixture ready." },
  { id: "openai", label: "OpenAI API key available", status: "ready", detail: "Not used by this test." },
  { id: "worker", label: "npm run worker running", status: "unknown", detail: "Not required by this test." },
];

const problemsByPage = new WeakMap<Page, string[]>();

/**
 * WebKit's report of a load cancelled by navigation names the URL without its scheme,
 * e.g. "/localhost:4342/api/differentials/delirium?kind=diagnosis due to access control
 * checks." True only when that URL is on the app's own host.
 */
function sameOriginLoadAbortedByNavigation(message: string, appHost: string) {
  const reported = /(?:^|\s)(\S+) due to access control checks\.$/.exec(message)?.[1];
  if (!reported) return false;
  const withoutScheme = reported.replace(/^[a-z]+:/i, "").replace(/^\/+/, "");
  return withoutScheme === appHost || withoutScheme.startsWith(`${appHost}/`);
}

function externalHttpUrlPattern(baseURL: string) {
  const localOrigin = new URL(baseURL).origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^(?!${localOrigin}(?:/|$))https?://`);
}

async function blockExternalRequests(page: Page, problems: string[], baseURL: string) {
  await page.route(externalHttpUrlPattern(baseURL), async (route) => {
    const url = new URL(route.request().url());
    problems.push(`external ${route.request().method()} ${url.origin}${url.pathname}`);
    await route.abort("blockedbyclient");
  });
}

async function proveExternalRequestGuard(page: Page, problems: string[]) {
  const problemCountBeforeProbe = problems.length;
  const outcome = await page.evaluate(async () => {
    try {
      await fetch("https://example.invalid/route-coverage-acl-probe");
      return "resolved";
    } catch {
      return "blocked";
    }
  });
  const records = problems.splice(problemCountBeforeProbe);
  expect(outcome).toBe("blocked");
  expect(records).toEqual(["external GET https://example.invalid/route-coverage-acl-probe"]);
}

async function fulfillDocumentRequest(route: Route, pathname: string, url: URL) {
  const signedUrlMatch = pathname.match(/^\/api\/documents\/([^/]+)\/signed-url$/);
  if (signedUrlMatch) {
    const document = getDemoDocument(decodeURIComponent(signedUrlMatch[1]));
    if (!document) {
      await route.fulfill({ status: 404, json: { error: "Local demo document not found." } });
      return true;
    }
    await route.fulfill({
      json: { url: document.storage_path, fileType: document.file_type, demoMode: true },
    });
    return true;
  }

  const documentMatch = pathname.match(/^\/api\/documents\/([^/]+)$/);
  if (!documentMatch) return false;
  const payload = getDemoDocumentPayload(
    decodeURIComponent(documentMatch[1]),
    url.searchParams.get("chunk") ?? undefined,
  );
  if (!payload) {
    await route.fulfill({ status: 404, json: { error: "Local demo document not found." } });
    return true;
  }
  await route.fulfill({ json: { ...payload, demoMode: true } });
  return true;
}

async function installOfflineApiFixtures(page: Page, problems: string[]) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const { pathname } = url;

    if (pathname === "/api/local-project-id") {
      await route.fulfill({
        json: {
          appName: "PsychSift",
          projectId: "route-coverage-fixture",
          identityPath: "/api/local-project-id",
          localServer: { safeLocalOrigin: true },
        },
      });
      return;
    }
    if (pathname === "/api/setup-status") {
      await route.fulfill({ json: { demoMode: true, checks: readySetupChecks } });
      return;
    }
    if (pathname === "/api/medications") {
      const records = loadMedicationSnapshot();
      await route.fulfill({ json: { records, total: records.length, governance: {}, demoMode: true } });
      return;
    }
    if (pathname === "/api/documents") {
      await route.fulfill({
        json: {
          documents: demoDocuments,
          demoMode: true,
          pagination: {
            limit: 150,
            offset: 0,
            total: demoDocuments.length,
            nextOffset: demoDocuments.length,
            hasMore: false,
          },
        },
      });
      return;
    }
    if (/^\/api\/ingestion\/(jobs|batches|quality)$/.test(pathname)) {
      await route.fulfill({ json: { jobs: [], batches: [], items: [], demoMode: true } });
      return;
    }
    if (pathname === "/api/registry/records") {
      await route.fulfill({ json: { records: [], total: 0, governance: {}, demoMode: true } });
      return;
    }
    if (pathname === "/api/search/universal") {
      const query = url.searchParams.get("q") ?? "";
      const response = {
        query,
        tookMs: 0,
        demoMode: true,
        contextMode: url.searchParams.get("mode") ?? "therapy-compass",
        preferredDomains: ["therapies"],
        domainOrder: [],
        groups: [],
      };
      await route.fulfill({
        body: `${JSON.stringify({ type: "complete", response })}\n`,
        contentType: "application/x-ndjson; charset=utf-8",
      });
      return;
    }
    const differentialMatch = pathname.match(/^\/api\/differentials\/([^/]+)$/);
    if (differentialMatch) {
      const record = getDifferentialRecord(decodeURIComponent(differentialMatch[1]));
      if (!record) {
        await route.fulfill({ status: 404, json: { error: "Local differential fixture not found." } });
        return;
      }
      await route.fulfill({
        json: {
          record,
          detailContext: getDifferentialDetailContext(record),
          governance: { sourceStatus: "current", validationStatus: "approved" },
          demoMode: true,
        },
      });
      return;
    }
    if (await fulfillDocumentRequest(route, pathname, url)) return;

    problems.push(`api ${route.request().method()} ${pathname}`);
    await route.abort("blockedbyclient");
  });
}

async function installTherapyFixtures(page: Page) {
  await page.route("**/therapy-compass-data/*.json", async (route) => {
    const filename = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    if (!/^(?:therapies(?:-index)?\.[a-f0-9]{16}|pathways|reference)\.json$/.test(filename)) {
      await route.abort("blockedbyclient");
      return;
    }
    await route.fulfill({
      contentType: "application/json",
      path: resolve(process.cwd(), "public", "therapy-compass-data", filename),
    });
  });
}

async function gotoApp(page: Page, path: string) {
  await gotoSettled(page, path, { waitUntil: "domcontentloaded" });
  await page
    .locator("#main-content")
    .first()
    .waitFor({ state: "visible", timeout: 20_000 })
    .catch(() => undefined);
}

async function expectNoHorizontalOverflow(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const documentWidth = Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth ?? 0);
          return documentWidth - document.documentElement.clientWidth;
        }),
      { timeout: 5_000 },
    )
    .toBeLessThanOrEqual(2);
}

/**
 * `gotoApp` settles on `domcontentloaded` and the ready assertions below read
 * server-rendered markup, so every one of them can pass before React has
 * hydrated the route. `toBeEnabled()` does not close that gap — the SSR button
 * is enabled and clickable while its `onClick` is still absent, and a click
 * landing in that window is simply dropped, leaving the state attribute at its
 * server value until the assertion times out. That is how the DSM review-lens
 * step failed on PR #2211's `Production UI (1)` (run 32470201734), where
 * `aria-pressed` stayed `"false"` for the full 10s on a single resolved button.
 * Wait for the handler itself before clicking, the same way `ui-smoke.spec.ts`
 * and `ui-tools.spec.ts` do.
 */
async function waitForReactEventHandler(locator: Locator, eventName: "onChange" | "onClick" | "onSubmit" = "onClick") {
  await expect
    .poll(
      async () =>
        locator.evaluate((element, reactEventName) => {
          const propsKey = Object.keys(element).find((key) => key.startsWith("__reactProps$"));
          if (!propsKey) return false;
          const props = (element as unknown as Record<string, Record<string, unknown>>)[propsKey];
          return typeof props?.[reactEventName] === "function";
        }, eventName),
      { timeout: 15_000 },
    )
    .toBe(true);
}

async function proveRenderedRoute(
  page: Page,
  path: string,
  assertReady: (page: Page) => Promise<void>,
  provePhoneAction: (page: Page) => Promise<void>,
) {
  await page.setViewportSize(routeViewports[0]);
  await gotoApp(page, path);
  for (const viewport of routeViewports) {
    await page.setViewportSize(viewport);
    await assertReady(page);
    await expectNoHorizontalOverflow(page);
  }
  await provePhoneAction(page);
}

test.describe("previously uncovered production routes", () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(async ({ page, baseURL, browserName }) => {
    const problems: string[] = [];
    problemsByPage.set(page, problems);
    if (!baseURL) throw new Error("ui-route-coverage requires the verified Playwright base URL.");
    const appHost = new URL(baseURL).host;
    page.on("pageerror", (error) => {
      // WebKit reports a same-origin load that navigation aborted as an uncaught "access
      // control checks" error: first seen for Next.js route prefetches (?_rsc=), then for
      // the differential detail fetch when the next goto landed before it settled (run
      // 36156676861). A same-origin request cannot fail an access-control check, so only
      // this app's own host is excused; anything cross-origin still fails.
      if (browserName === "webkit" && sameOriginLoadAbortedByNavigation(error.message, appHost)) return;
      // WebKit keeps a `contain-intrinsic-size: auto` row's last size with its own
      // resize observer, and reports that observer's deferred notifications as a page
      // error (run 38371739748, Differentials). The spec calls this a notice, not a
      // failure, and no app code throws it, so only this exact WebKit message is excused,
      // and only on the two routes whose rows use it (Differentials and Dictionary).
      if (
        browserName === "webkit" &&
        error.message === "ResizeObserver loop completed with undelivered notifications." &&
        /^\/(?:dictionary|differentials|dsm\/diagnoses\/[^/]+\/differentials)(?:\/|$)/.test(
          new URL(page.url()).pathname,
        )
      )
        return;
      problems.push(`pageerror ${error.message}`);
    });
    await blockExternalRequests(page, problems, baseURL);
    await proveExternalRequestGuard(page, problems);
    await installOfflineApiFixtures(page, problems);
    await installTherapyFixtures(page);
  });

  test.afterEach(async ({ page }) => {
    expect(
      problemsByPage.get(page) ?? [],
      "route made an unmocked API/external request or raised a page error",
    ).toEqual([]);
  });

  test("Therapy Compass renders responsively and opens its local search", async ({ page }) => {
    await proveRenderedRoute(
      page,
      "/therapy-compass",
      async (currentPage) => {
        // `/therapy-compass` redirects onto the shared home, whose per-mode title
        // is a level-2 heading under the page's sr-only "PsychSift" h1.
        await expect(currentPage.getByRole("main")).toBeVisible();
        await expect(currentPage.getByRole("heading", { name: "Therapy", level: 2, exact: true })).toBeVisible({
          timeout: 30_000,
        });
      },
      async (currentPage) => {
        // The "Common therapy searches" pills lived on the retired detailed home,
        // which moved to /mockups when Therapy joined the shared home. The
        // destination they opened is what this step is really about, so go there:
        // a submitted therapy search, which is also where the mode nav renders.
        await currentPage.goto("/therapy-compass/search?q=Anxiety+in+outpatient+care&run=1", {
          waitUntil: "domcontentloaded",
        });
        await expect(
          currentPage.getByRole("heading", { name: "Anxiety in outpatient care", level: 1, exact: true }),
        ).toBeVisible({ timeout: 30_000 });
        await expect(visibleByTestId(currentPage, "search-query-ribbon")).toBeVisible();
        // The common-search pill lands on `/therapy-compass/search`, which is the
        // shared `ModeNav`. It portals into the header collapse host (outside
        // [data-therapy-root]), so read the canvas colour from the workspace root
        // still in the page, and prove the bar is anchored under the collapsing top bar.
        const nav = currentPage.getByRole("navigation", { name: "Therapy pages" });
        await expect
          .poll(
            () => nav.evaluate((element) => Boolean(element.closest('[data-testid="universal-header-collapse"]'))),
            {
              message: "Therapy navigation must settle into the shared header after hydration",
            },
          )
          .toBe(true);
        const layout = await nav.evaluate((element) => {
          const bar = element.querySelector<HTMLElement>(".mode-nav__bar");
          const root = document.querySelector("[data-therapy-root]");
          return {
            backgroundColor: root ? getComputedStyle(root).backgroundColor : "",
            portaledIntoCollapse: Boolean(element.closest('[data-testid="universal-header-collapse"]')),
            // The bar must never scroll sideways: a strip that hides
            // destinations past its right edge is the defect this replaced.
            inlineOverflow: bar ? bar.scrollWidth - bar.clientWidth : Number.POSITIVE_INFINITY,
          };
        });
        // [data-therapy-root] is `background: var(--background)`, so this tracks the app's
        // page floor — canonical v2 white from the root-mounted `.ckb-v2`
        // layer, while the route keeps ownership of its specialised layout.
        expect(layout.backgroundColor).toBe("rgb(255, 255, 255)");
        expect(layout.portaledIntoCollapse).toBe(true);
        expect(layout.inlineOverflow).toBeLessThanOrEqual(1);
      },
    );
  });

  test("Therapy result rows are compact, show the full Avoid warning and keep 48px controls", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, "/therapy-compass/search?q=CBT&run=1");

    const card = page.locator("[data-therapy-result-card]").first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card).toHaveAttribute("data-therapy-result-featured", "");
    await expect(card.getByText("Best match", { exact: true })).toBeVisible();
    await expect(page.locator("[data-therapy-result-highlight]")).toHaveCount(1);
    // "Best used for" and the evidence block moved into the record.
    await expect(card.getByText("Best used for", { exact: false })).toHaveCount(0);

    for (const width of [320, 390, 639, 768, 1440, 1920]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await expectNoHorizontalOverflow(page);

      const layout = await card.evaluate((element) => {
        const avoid = element.querySelector<HTMLElement>("[data-therapy-result-avoid]")!;
        const text = avoid.lastElementChild as HTMLElement;
        const actions = element.querySelector<HTMLElement>("[data-therapy-result-actions]")!;
        const buttons = [...actions.querySelectorAll<HTMLElement>("button, a")].map((button) => {
          const bounds = button.getBoundingClientRect();
          return { top: bounds.top, width: bounds.width, height: bounds.height };
        });
        return {
          // The owner decision: the warning is never clamped or ellipsised.
          avoidClipped: avoid.scrollHeight - avoid.clientHeight,
          avoidOverflow: getComputedStyle(text).textOverflow,
          avoidClamp: getComputedStyle(text).webkitLineClamp,
          buttons,
        };
      });

      expect(layout.avoidClipped, `${width}px avoid warning clipped`).toBeLessThanOrEqual(1);
      expect(layout.avoidOverflow, `${width}px avoid warning ellipsis`).not.toBe("ellipsis");
      expect(["none", ""], `${width}px avoid warning line clamp`).toContain(layout.avoidClamp);
      expect(new Set(layout.buttons.map((button) => Math.round(button.top))).size, `${width}px button row`).toBe(1);
      for (const button of layout.buttons) {
        expect(button.height, `${width}px action target height`).toBeGreaterThanOrEqual(48);
        expect(button.width, `${width}px action target width`).toBeGreaterThanOrEqual(48);
      }
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const compare = card.getByTestId("therapy-result-compare");
    await expect(compare).toHaveAccessibleName(/^Add .+ to compare$/);
    await compare.focus();
    const focusStyle = await compare.evaluate((element) => {
      const style = getComputedStyle(element);
      return { outlineStyle: style.outlineStyle, outlineWidth: Number.parseFloat(style.outlineWidth) };
    });
    expect(focusStyle.outlineStyle).not.toBe("none");
    expect(focusStyle.outlineWidth).toBeGreaterThanOrEqual(2);
    await testInfo.attach("therapy-result-card-phone", {
      body: await card.screenshot(),
      contentType: "image/png",
    });

    await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    await expectNoHorizontalOverflow(page);
    await expect(card.locator("[data-therapy-result-actions] button, [data-therapy-result-actions] a")).toHaveCount(3);
    // The shared Compare tray exists only once something is ticked.
    await expect(page.getByTestId("therapy-compare-tray")).toHaveCount(0);

    // Adding deliberately keeps the reader where they are. The set moves into
    // the URL (so it is still shareable and survives a reload) and into the tray
    // above the composer; the page does not change.
    await compare.focus();
    await page.keyboard.press("Space");
    await expect(compare).toHaveAccessibleName(/^Remove .+ from compare$/);
    await expect(compare).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/\/therapy-compass\/search/);
    // The set commits to component state first and reaches the URL through a
    // `router.replace` soft navigation, so the accessible name flips before
    // `page.url()` carries `ids`. Wait for the parameter itself.
    await expect(page).toHaveURL(/[?&]ids=/);
    const stayedPut = new URL(page.url());
    expect(stayedPut.searchParams.get("q")).toBe("CBT");
    expect(stayedPut.searchParams.get("ids")).toBeTruthy();
    await expect(page.getByTestId("therapy-compare-tray")).toBeVisible();
    await expect(page.getByTestId("therapy-compare-tray-count")).toHaveText(/^1 of \d+ selected$/);
    await expect(page.getByRole("heading", { name: "Therapy Comparison", level: 1 })).toHaveCount(0);
  });

  // `/dsm` redirects onto the shared home, so the route this proves is the shared
  // one with DSM preselected. Comparison moved with it: the Compare action was on
  // the retired detailed home, and its live entry point is the DSM mode nav.
  test("DSM home renders responsively and opens comparison", async ({ page }) => {
    await proveRenderedRoute(
      page,
      "/dsm",
      async (currentPage) => {
        // Scope to the visible owner: Next streaming can leave a hidden duplicate
        // page root (#093), and bare getByTestId then fails Playwright strict mode
        // (Production UI shard 2 on PR #1729).
        await expect(visibleByTestId(currentPage, "shared-home-empty-state")).toBeVisible();
        await expect(currentPage.getByRole("heading", { name: "DSM-5 Diagnosis", level: 2 })).toBeVisible();
      },
      async (currentPage) => {
        await currentPage.goto("/dsm/search?q=major+depressive&run=1", { waitUntil: "domcontentloaded" });
        const compare = currentPage
          .getByRole("navigation", { name: "DSM-5 Diagnosis pages" })
          .getByRole("link", { name: "Compare", exact: true });
        await expect(compare).toBeVisible();
        await compare.click();
        await expect(currentPage).toHaveURL(/\/dsm\/compare/);
        await expect(currentPage.getByRole("heading", { name: "Compare diagnoses", level: 1 })).toBeVisible();
      },
    );
  });

  test("DSM comparison renders responsively and removes a selected diagnosis", async ({ page }) => {
    await proveRenderedRoute(
      page,
      "/dsm/compare?ids=major-depressive-disorder,bipolar-ii-disorder",
      async (currentPage) => {
        await expect(visibleByTestId(currentPage, "dsm-comparison-page")).toBeVisible();
        await expect(currentPage.getByRole("heading", { name: "Compare diagnoses", level: 1 })).toBeVisible();
      },
      async (currentPage) => {
        // Scope to the visible comparison owner (#093): under Production UI load,
        // Next streaming can leave a hidden duplicate root. Removal lives on the
        // shared compare slot strip (`Remove ${title}`), not the old
        // `DsmCompareRemoveLink` row.
        const pageRoot = visibleByTestId(currentPage, "dsm-comparison-page");
        const remove = pageRoot.getByRole("button", {
          name: "Remove Major depressive disorder",
        });
        await expect(remove).toBeEnabled();
        await waitForReactEventHandler(remove);
        // Slot clear commits through `router.push` with compacted ids. Click first, then poll
        // the URL: a same-route `?ids=` soft navigation fires no document load, which
        // `waitForURL` waits for, and inside `Promise.all` its timeout also hid whether the
        // click itself ever landed (WebKit, 12 Oct 2026).
        // iPad WebKit on main dropped this click once on 13 Oct 2026 (URL unchanged for 30 s), so a
        // click that leaves no trace is repeated while the button is still there. Removal must still
        // land on exactly the remaining id.
        await expect(async () => {
          if (await remove.isVisible()) await remove.click({ timeout: 5_000 });
          await expect(currentPage).toHaveURL(/\/dsm\/compare\?ids=bipolar-ii-disorder$/, { timeout: 10_000 });
        }).toPass({ timeout: 40_000, intervals: [1_000, 2_000, 4_000] });
        // Empty dashed panel is suppressed in favour of the slot tiles
        // and inline starter chips when fewer than two diagnoses remain.
        await expect(currentPage.getByTestId("compare-slot-tile").first()).toBeVisible();
        await expect(currentPage.getByTestId("dsm-compare-starters").getByRole("link").first()).toBeVisible();
      },
    );
  });

  test("DSM differential considerations render responsively and change review lens", async ({ page }) => {
    await proveRenderedRoute(
      page,
      "/dsm/diagnoses/major-depressive-disorder/differentials",
      async (currentPage) => {
        await expect(visibleByTestId(currentPage, "dsm-differential-considerations-page")).toBeVisible();
        await expect(currentPage.getByRole("heading", { name: "Major depressive disorder", level: 1 })).toBeVisible();
      },
      async (currentPage) => {
        const medicalLens = currentPage.getByRole("button", { name: /Substance \/ medical/ });
        await expect(medicalLens).toBeEnabled();
        await waitForReactEventHandler(medicalLens);
        await medicalLens.click();
        await expect(medicalLens).toHaveAttribute("aria-pressed", "true");
      },
    );
  });

  test("Specifier comparison renders responsively and swaps both selections", async ({ page }) => {
    await proveRenderedRoute(
      page,
      "/specifiers/compare?a=with-mixed-features&b=with-anxious-distress",
      async (currentPage) => {
        await expect(currentPage.getByRole("main")).toBeVisible();
        await expect(currentPage.getByRole("heading", { name: "Compare two specifiers", level: 1 })).toBeVisible();
        await expect(currentPage.getByText("Side-by-side review", { exact: true })).toBeVisible();
        await expect(currentPage.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
      },
      async (currentPage) => {
        const swap = currentPage.getByRole("button", { name: "Swap compared specifiers" });
        await expect(swap).toBeEnabled();
        await waitForReactEventHandler(swap);
        // The jump from 1280px to the phone width reflows the page and moves the chrome for a
        // few hundred milliseconds. Release WebKit tablet (main run 39941788372) hit-tested the
        // swap at y=343 while it was sliding to y=282, so the press missed it and no navigation
        // started. Wait for the control to stop moving, then click it once.
        await clickWhenSettled(swap);
        await expect(currentPage).toHaveURL(/\/specifiers\/compare\?a=with-anxious-distress&b=with-mixed-features$/);
      },
    );
  });

  test("Specifier map renders responsively and changes its selected specifier", async ({ page }) => {
    await proveRenderedRoute(
      page,
      "/specifiers/map?selected=with-anxious-distress",
      async (currentPage) => {
        await expect(currentPage.getByRole("main")).toBeVisible();
        await expect(currentPage.getByRole("heading", { name: "Find the right specifier", level: 1 })).toBeVisible();
        await expect(currentPage.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
      },
      async (currentPage) => {
        const courseJump = currentPage.getByTestId("specifier-map-jump-course-onset");
        await waitForReactEventHandler(courseJump);
        // Same phone-width reflow as the comparison swap: a plain click missed the moving card
        // and aria-current never changed (release WebKit tablet, main runs 39545758213 and
        // 39571252644).
        await clickWhenSettled(courseJump);
        await expect(courseJump).toHaveAttribute("aria-current", "true");
        await expect(currentPage).toHaveURL(/#course-onset$/);

        const mixedFeatures = currentPage.getByRole("button", { name: "Mixed features" });
        await expect(mixedFeatures).toBeEnabled();
        await waitForReactEventHandler(mixedFeatures);
        // The section jump above scrolls the page, which hides or reveals the chrome.
        await clickWhenSettled(mixedFeatures);
        await expect(mixedFeatures).toHaveAttribute("aria-pressed", "true");
        await expect(currentPage.getByRole("heading", { name: "Mixed features", level: 2 })).toBeVisible();
      },
    );
  });

  test("Differential search anchored filters receive keyboard focus after placement and restore it on Escape", async ({
    page,
  }) => {
    // This consumer searches both catalogues and source evidence. Keep its
    // responses local to this case rather than widening the shared fixture.
    await page.route("**/api/search", (route) => route.fulfill({ json: { documentMatches: [], demoMode: true } }));
    await page.route("**/api/differentials?*", async (route) => {
      const diagnosis = new URL(route.request().url()).searchParams.get("kind") === "diagnosis";
      await route.fulfill({
        json: {
          matches: diagnosis
            ? [{ record: getDifferentialRecord("delirium"), score: 1, reasons: ["Synthetic browser fixture"] }]
            : [],
          demoMode: true,
        },
      });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoApp(page, "/differentials/search?q=agitation");
    const trigger = visibleByTestId(page, "differential-filter-trigger-desktop");
    await expect(trigger).toBeVisible();
    await waitForReactEventHandler(trigger);

    const motionConditions = [
      { os: "reduce", preference: null },
      { os: "no-preference", preference: null },
      { os: "no-preference", preference: "reduced" },
    ] as const;
    for (const motion of motionConditions) {
      await page.emulateMedia({ reducedMotion: motion.os });
      // Exercise OS and in-app suppression separately, without a stored Full
      // preference masking the OS condition in this synthetic browser fixture.
      await page.evaluate((preference) => {
        if (preference) document.documentElement.dataset.motion = preference;
        else delete document.documentElement.dataset.motion;
      }, motion.preference);
      for (const key of ["Enter", "Space"]) {
        await trigger.focus();
        await page.keyboard.press(key);
        const panel = visibleByTestId(page, "differential-filter-panel");
        await expect(panel).toBeVisible();
        await expect(panel).not.toHaveAttribute("aria-modal");
        await expect.poll(() => panel.evaluate((element) => element.contains(document.activeElement))).toBe(true);
        await page.keyboard.press("Tab");
        await expect(panel.getByRole("button", { name: "Close filter differentials" })).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("differential-filter-panel")).toHaveCount(0);
        await expect(trigger).toBeFocused();
      }
    }
  });

  test("Differential streams use lightweight controls and open a local entry", async ({ page, browserName }) => {
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      const text = message.text();
      const isWebKitViewportDiagnostic =
        browserName === "webkit" && text === 'Viewport argument key "interactive-widget" not recognized and ignored.';
      // The offline test environment points Supabase at http://127.0.0.1:1 (scripts/test-environment.mjs), and the
      // app preconnects to its Supabase origin. WebKit refuses port 1 as a restricted port and logs that refusal
      // as a console error; no request of the page's own failed.
      const isWebKitOfflineSupabasePreconnect =
        browserName === "webkit" &&
        text.startsWith("Failed to preconnect to http://127.0.0.1:1/") &&
        text.includes("restricted network port");
      if (message.type() === "error" && !isWebKitViewportDiagnostic && !isWebKitOfflineSupabasePreconnect) {
        consoleErrors.push(text);
      }
    });
    await proveRenderedRoute(
      page,
      "/differentials/diagnoses?q=delirium",
      async (currentPage) => {
        await expect(currentPage.getByRole("main")).toBeVisible();
        await expect(currentPage.getByRole("heading", { name: "Diagnoses", level: 1 })).toBeVisible();
        await expect(visibleByText(currentPage, "Compare likely causes and exclusion clues.")).toBeVisible();
        await expect(visibleByTestId(currentPage, "search-query-ribbon")).toBeVisible();
        await expect(currentPage.getByTestId("differentials-stream-match-controls")).toHaveCount(0);
        await expect(currentPage.getByRole("button", { name: "Prev match" })).toHaveCount(0);
        await expect(currentPage.getByRole("button", { name: "Next match" })).toHaveCount(0);

        const headerMetrics = await visibleByTestId(currentPage, "differentials-stream-header").evaluate((header) => {
          const heading = header.querySelector("h1");
          return {
            height: header.getBoundingClientRect().height,
            headingSize: heading ? Number.parseFloat(getComputedStyle(heading).fontSize) : Number.POSITIVE_INFINITY,
          };
        });
        expect(headerMetrics.height).toBeLessThan(100);
        expect(headerMetrics.headingSize).toBeLessThanOrEqual(30);

        const scrollOffset = await currentPage.evaluate(() =>
          Math.max(document.scrollingElement?.scrollTop ?? 0, document.querySelector("#main-content")?.scrollTop ?? 0),
        );
        expect(scrollOffset).toBeLessThanOrEqual(2);
      },
      async (currentPage) => {
        for (const width of differentialDesignSweepViewports) {
          await currentPage.setViewportSize({ width, height: width < 768 ? 844 : 900 });
          await expect(currentPage.getByRole("heading", { name: "Diagnoses", level: 1 })).toBeVisible();
          await expectNoHorizontalOverflow(currentPage);
        }
        await currentPage.setViewportSize({ width: 390, height: 844 });

        const filterTrigger = visibleByTestId(currentPage, "differentials-stream-filter-trigger");
        await expect(filterTrigger).toBeVisible();
        await waitForReactEventHandler(filterTrigger);
        await filterTrigger.focus();
        await currentPage.keyboard.press("Enter");

        const filterPanel = visibleByTestId(currentPage, "differentials-stream-filter-panel");
        await expect(filterPanel).toBeVisible();
        const familyView = filterPanel.getByRole("radiogroup", { name: "Family view" });
        const allEntries = familyView.getByRole("radio", { name: "All entries", exact: true });
        await allEntries.focus();
        await currentPage.keyboard.press("ArrowRight");
        await expect(familyView.getByRole("radio", { name: /Focused family/ })).toHaveAttribute("aria-checked", "true");
        await filterPanel.getByTestId("differentials-stream-filter-panel-done").click();
        await expect(filterTrigger).toBeFocused();

        const removeFamily = currentPage.getByRole("button", { name: /Remove Family: .+ filter/ });
        await expect(removeFamily).toBeVisible();
        await removeFamily.click();
        await expect(removeFamily).toHaveCount(0);

        const entry = currentPage.locator('main a[href^="/differentials/diagnoses/"]:visible').first();
        await expect(entry).toBeVisible();
        const entryHref = await entry.getAttribute("href");
        expect(entryHref).toMatch(/^\/differentials\/diagnoses\/[a-z0-9-]+$/);
        await Promise.all([
          currentPage.waitForURL((url) => url.pathname === entryHref, { timeout: 30_000 }),
          entry.click(),
        ]);
        // The URL changes before the entry's page has loaded its code. Leaving at that point
        // cancels the chunk load, and WebKit's error boundary logged the cancelled load as a
        // ChunkLoadError. Wait until the entry has actually opened.
        await expectSingleSettledOwner(currentPage.getByTestId("differential-detail-page"), {
          message: "differential entry opened",
          timeout: 30_000,
        });
        await expect(currentPage.getByRole("heading", { level: 1 })).toBeVisible();
      },
    );

    await gotoApp(page, "/differentials/presentations");
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(visibleByTestId(page, "search-query-ribbon")).toBeVisible();
    const presentationBrowseTrigger = visibleByTestId(page, "differentials-stream-filter-trigger-desktop");
    await waitForReactEventHandler(presentationBrowseTrigger);
    await presentationBrowseTrigger.click();
    await expect(page.getByRole("radiogroup", { name: "Clinical urgency" })).toBeVisible();
    await page.getByTestId("differentials-stream-filter-panel-done").click();
    await expect(page.getByText("High-priority presentation pathways")).toBeVisible();
    // The title is the link; its name ends ", open pathway" for presentations.
    await expect(page.getByRole("link", { name: /open pathway$/ }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Show family" })).toHaveCount(0);

    await gotoApp(page, "/differentials/presentations?q=agitation");
    for (const width of differentialDesignSweepViewports) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await expect(page.getByRole("heading", { name: "Presentations", level: 1 })).toBeVisible();
      // Visible owner only: WebKit can still hold the hidden streaming twin of this lede beside
      // the live one under the reserve pad, and a bare getByText then fails strict mode (#093).
      await expect(
        visibleByText(page, "Start with what is happening now, then open a pathway to compare likely causes."),
      ).toBeVisible();
      await expect(visibleByTestId(page, "search-query-ribbon")).toBeVisible();
      await expect(page.getByTestId("differentials-stream-match-controls")).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    const presentationFilterTrigger = visibleByTestId(page, "differentials-stream-filter-trigger");
    await waitForReactEventHandler(presentationFilterTrigger);
    await presentationFilterTrigger.focus();
    await page.keyboard.press("Enter");
    const presentationFilterPanel = visibleByTestId(page, "differentials-stream-filter-panel");
    await expect(presentationFilterPanel).toBeVisible();
    const allPriorities = presentationFilterPanel.getByRole("radio", { name: "All priorities" });
    await allPriorities.focus();
    await page.keyboard.press("ArrowRight");
    await expect(presentationFilterPanel.getByRole("radio", { name: "Emergent" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await presentationFilterPanel.getByTestId("differentials-stream-filter-panel-done").click();
    await expect(presentationFilterTrigger).toBeFocused();
    await expect(page.getByRole("button", { name: "Remove Priority: Emergent filter" })).toBeVisible();
    const visiblePresentationCards = page.locator('[data-testid^="differential-stream-card-"]:visible');
    await expect(visiblePresentationCards.first()).toHaveAttribute("data-status", "emergent");
    // Filters highlight, never hide: a spoken note says how many are highlighted.
    await expect(visibleByTestId(page, "differentials-stream-highlight-note")).toContainText(
      /\d+ of \d+ highlighted, all rows stay/,
    );
    await expect.poll(async () => visiblePresentationCards.count()).toBeGreaterThan(0);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectNoHorizontalOverflow(page);
    await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    await expect(page.getByRole("heading", { name: "Presentations", level: 1 })).toBeVisible();
    await expect(visibleByTestId(page, "search-query-ribbon")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(consoleErrors, "differential stream and detail should stay console-error free").toEqual([]);
  });

  test("colour-coding reference renders responsively and targets main content from the skip link", async ({ page }) => {
    await proveRenderedRoute(
      page,
      "/reference/colour-coding",
      async (currentPage) => {
        await expect(currentPage.getByRole("main")).toBeVisible();
        await expect(currentPage.getByRole("heading", { name: "Colour coding & badges", level: 1 })).toBeVisible();
      },
      async (currentPage) => {
        const skipLink = currentPage.getByRole("link", { name: "Skip to main content" });
        await expect(skipLink).toHaveAttribute("href", "#main-content");
        await expect(skipLink).toBeEnabled();
        await skipLink.focus();
        await expect(skipLink).toBeVisible();
        await skipLink.press("Enter");
        const mainContent = currentPage.locator("#main-content");
        await expect(mainContent).toBeFocused();
        await expect
          .poll(() => mainContent.evaluate((element) => window.getComputedStyle(element).outlineStyle))
          .not.toBe("none");
      },
    );
  });

  test("legacy Applications redirect preserves query parameters at canonical Tools", async ({ page }) => {
    await gotoApp(page, "/applications?source=legacy&tag=one&tag=two");
    const destination = new URL(page.url());
    expect(destination.pathname).toBe("/tools");
    expect(destination.searchParams.get("source")).toBe("legacy");
    expect(destination.searchParams.getAll("tag")).toEqual(["one", "two"]);
    await expect(page.getByRole("heading", { name: "Tools", level: 1 })).toBeVisible();
  });

  test("Medications index redirects to the shared home with prescribing preselected", async ({ page }) => {
    // Consolidated like most other modes (2026-09): `/medications` no longer
    // renders its own idle-view content (the retired Dose/Safety/Monitoring/Access
    // shortcut pills), it forwards to the shared home. This test previously
    // asserted the opposite — that `/medications` stayed on `/medications` and
    // rendered its own body — with a comment reading "Previously a 307 to
    // /?mode=prescribing", proving this exact reversal happened once before with
    // no reason recorded in this repo's (squash-merged) git history. Reversing it
    // again is a deliberate, approved product decision, not a rediscovery of the
    // same mistake.
    await gotoApp(page, "/medications");
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe("/");
    const destination = new URL(page.url());
    expect(destination.pathname).toBe("/");
    expect(destination.searchParams.get("mode")).toBe("prescribing");
    await expect(page.getByRole("button", { name: "Mode Medication" })).toBeVisible({ timeout: 30_000 });
  });

  test("Document source redirect forwards a valid page and chunk", async ({ page }) => {
    const id = demoDocuments[0].id;
    await gotoApp(page, `/documents/source?id=${id}&page=2&chunk=safety%20plan`);
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toBe(`/documents/${id}`);
    const destination = new URL(page.url());
    expect(destination.pathname).toBe(`/documents/${id}`);
    expect(destination.searchParams.get("page")).toBe("2");
    expect(destination.searchParams.get("chunk")).toBe("safety plan");
  });

  test("Document source evidence alias preserves invalid-id fallback", async ({ page }) => {
    await gotoApp(page, "/documents/source/evidence?id=not-a-uuid&page=2");
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe("/documents/search");
    const destination = new URL(page.url());
    expect(destination.pathname).toBe("/documents/search");
    expect(destination.search).toBe("");
  });
});
