import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "playwright/test";

import { visibleByTestId } from "./playwright-settlement";
import { gotoSettled } from "./helpers/spec-navigation";

const smartModes = [
  ["services", "/services/search", "Where can a young person get support after discharge?"],
  ["forms", "/forms/search", "Which form extends detention?"],
  ["differentials", "/differentials/search", "What can cause hearing voices?"],
  ["formulation", "/formulation/search", "Why do I keep going over it?"],
  ["dsm", "/dsm/search", "Which diagnoses involve elevated mood?"],
  ["specifiers", "/specifiers/search", "Which specifier describes anxiety symptoms?"],
  ["therapy-compass", "/therapy-compass/search", "Which therapy helps with emotion regulation?"],
] as const;

const localOnlySmartModes = [
  ["prescribing", "/", "medicine that needs regular blood tests", "Warfarin"],
  ["tools", "/tools", "where can I check medication interactions?", "Medication Prescribing"],
  ["calculators", "/calculators/search", "screen depression severity", "PHQ-9"],
  [
    "factsheets",
    "/factsheets/search",
    "information for someone who worries all the time",
    "Generalised anxiety disorder",
  ],
  ["dictionary", "/dictionary/search", "term for hearing a voice that is not there", "Hallucination"],
] as const;

/**
 * A cross-mode chip is named by what it does — `Search "<query>" in Forms` —
 * rather than by its destination alone, so an `exact: true` match on the mode
 * label no longer reaches one. The exclusion assertions below keep the exact
 * match (a list option really is named by its label) and add this form, because
 * a negative assertion that can no longer match anything proves nothing.
 */
function crossModeChipName(mode: string) {
  return new RegExp(`\\bin ${mode}(,|$)`);
}

function composer(page: Page) {
  return visibleByTestId(page, "global-search-input");
}

/**
 * Typing or pressing Enter before React attaches the composer's handlers is lost
 * on slower engines (WebKit), so wait for both the input and its form to be live.
 */
async function expectComposerHandlers(input: ReturnType<typeof composer>) {
  await expect(input).toBeVisible();
  for (const [control, eventName] of [
    [input, "onChange"],
    [input.locator("xpath=ancestor::form[1]"), "onSubmit"],
  ] as const) {
    await expect
      .poll(() =>
        control.evaluate((element, handlerName) => {
          const propsKey = Object.keys(element).find((key) => key.startsWith("__reactProps$"));
          const props = propsKey ? (element as unknown as Record<string, Record<string, unknown>>)[propsKey] : null;
          return typeof props?.[handlerName] === "function";
        }, eventName),
      )
      .toBe(true);
  }
}

function searchOwner(page: Page, mode: (typeof localOnlySmartModes)[number][0]) {
  return mode === "tools" ? page.getByRole("textbox", { name: "Search tools" }) : composer(page);
}

test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      ["http:", "https:"].includes(url.protocol) &&
      !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)
    ) {
      await route.abort("blockedbyclient");
    } else await route.fallback();
  });
});

test("@critical keeps natural-language Smart search inside all seven selected modes", async ({ page }) => {
  let clinicalAskRequests = 0;
  await page.route("**/api/clinical-ask/stream", async (route) => {
    clinicalAskRequests += 1;
    await route.abort("blockedbyclient");
  });

  for (const [mode, pathname, query] of smartModes) {
    await gotoSettled(page, `/?mode=${mode}`);
    const input = composer(page);
    await expectComposerHandlers(input);
    // React can attach the handlers before it keeps the first WebKit fill (release run 52319170825, 28 Dec 2026:
    // the cue never appeared). Fill again until React holds the value, as the local-only test below does.
    await expect(async () => {
      await input.fill(query);
      await expect(page.getByRole("button", { name: "Clear search question", exact: true })).toBeVisible({
        timeout: 1_000,
      });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByTestId("smart-search-intent-cue")).toContainText("Smart search");
    await expect(page.getByRole("button", { name: "Get Smart answer" })).toHaveCount(0);
    await input.press("Enter");

    await expect(page).toHaveURL((url) => {
      return url.pathname === pathname && url.searchParams.get("q") === query && url.searchParams.get("run") === "1";
    });
    await expect(page.locator(".search-band-subject:visible")).toContainText(query);
  }

  expect(clinicalAskRequests).toBe(0);
});

test("@critical keeps local-only Smart search within five catalogue modes", async ({ page }) => {
  let clinicalAskRequests = 0;
  let universalSearchRequests = 0;
  await page.route("**/api/clinical-ask/stream", async (route) => {
    clinicalAskRequests += 1;
    await route.abort("blockedbyclient");
  });
  await page.route("**/api/search/universal**", async (route) => {
    universalSearchRequests += 1;
    await route.abort("blockedbyclient");
  });

  for (const [mode, pathname, query, expectedResult] of localOnlySmartModes) {
    await gotoSettled(page, `/?mode=${mode}`);
    const input = searchOwner(page, mode);
    // The composer is server-rendered, so it exists before React owns it. A WebKit release run
    // filled it 18 ms after `load`; the input event went unheard and React then restored its
    // empty controlled value, so the intent cue never appeared. Type once onChange is live.
    await expect
      .poll(() =>
        input.evaluate((element) => {
          const propsKey = Object.keys(element).find((key) => key.startsWith("__reactProps$"));
          const props = propsKey ? (element as unknown as Record<string, Record<string, unknown>>)[propsKey] : null;
          return typeof props?.onChange === "function";
        }),
      )
      .toBe(true);
    if (mode === "tools") {
      await input.fill(query);
      for (const [toolId, actionLabel] of [
        ["clinical-kb-search", "Ask evidence"],
        ["documents", "Documents"],
        ["favourites", "Favourites"],
      ]) {
        await expect(page.getByTestId(`tool-shortcut-${toolId}`)).toHaveCount(0);
        await expect(page.getByTestId(`application-card-${toolId}`)).toHaveCount(0);
        await expect(page.getByTestId(`application-row-${toolId}`)).toHaveCount(0);
        await expect(page.getByRole("button", { name: `Open ${actionLabel}`, exact: true })).toHaveCount(0);
      }
      for (const excludedMode of ["Documents", "Answer", "Favourites"]) {
        await expect(page.getByRole("option", { name: excludedMode, exact: true })).toHaveCount(0);
        await expect(page.getByRole("option", { name: crossModeChipName(excludedMode) })).toHaveCount(0);
      }
    } else {
      // React can attach the handler before it retains the first WebKit fill.
      await expect(async () => {
        await input.fill(query);
        await expect(page.getByRole("button", { name: "Clear search question", exact: true })).toBeVisible({
          timeout: 1_000,
        });
      }).toPass({ timeout: 10_000 });
      await expect(page.getByTestId("smart-search-intent-cue")).toContainText("Smart search");
      // The command panel is a desktop enhancement: `commandDropdownCanDisplay` in
      // src/lib/search-command-surface.ts opens it only on a tablet-sized or larger screen and
      // only for a fine pointer (or no touch hardware). Phones never get it, so demanding it made
      // this journey fail on both iPhone projects. Where it cannot open there is no list to hold
      // an excluded mode, and the absence checks below still run against the whole page.
      const commandPanelCanOpen = await page.evaluate(
        () =>
          window.matchMedia("(min-width: 1024px), (min-width: 768px) and (min-height: 480px)").matches &&
          (window.matchMedia("(hover: hover) and (pointer: fine)").matches || navigator.maxTouchPoints === 0),
      );
      if (commandPanelCanOpen) await expect(page.getByRole("listbox")).toBeVisible();
      else await expect(page.getByRole("listbox")).toHaveCount(0);
      for (const excludedMode of ["Documents", "Answer", "Favourites"]) {
        await expect(page.getByRole("option", { name: excludedMode, exact: true })).toHaveCount(0);
        await expect(page.getByRole("option", { name: crossModeChipName(excludedMode) })).toHaveCount(0);
      }
      if (mode === "prescribing") {
        for (const documentAction of ["Browse library", "Scope sources", "Recent documents"]) {
          await expect(page.getByText(documentAction, { exact: true })).toHaveCount(0);
        }
      }
    }
    await input.press("Enter");

    await expect(page).toHaveURL((url) => {
      return (
        url.pathname === pathname &&
        url.searchParams.get("q") === query &&
        url.searchParams.get("run") === "1" &&
        (mode !== "prescribing" || url.searchParams.get("mode") === "prescribing")
      );
    });
    await expect(page.getByText(expectedResult, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    if (mode === "tools") {
      for (const [title, id] of [
        ["PsychSift Search", "clinical-kb-search"],
        ["Documents", "documents"],
        ["Saved workflows", "favourites"],
      ] as const) {
        await expect(page.getByRole("heading", { name: title, exact: true })).toHaveCount(0);
        await expect(page.getByTestId(`tool-row-${id}`)).toHaveCount(0);
        await expect(page.getByRole("button", { name: `About ${title}`, exact: true })).toHaveCount(0);
      }
    }
    expect(clinicalAskRequests).toBe(0);
    expect(universalSearchRequests).toBe(0);
  }
});

test("@critical keeps compact codes literal and uses the ordinary Forms result route", async ({ page }) => {
  let clinicalAskRequests = 0;
  await page.route("**/api/clinical-ask/stream", async (route) => {
    clinicalAskRequests += 1;
    await route.abort("blockedbyclient");
  });

  await gotoSettled(page, "/?mode=forms");
  const input = composer(page);
  await expectComposerHandlers(input);
  await input.fill("form 4A?");
  await expect(page.getByTestId("smart-search-intent-cue")).toHaveCount(0);
  await input.press("Enter");
  await expect(page).toHaveURL((url) => {
    return url.pathname === "/forms/search" && url.searchParams.get("q") === "form 4A?";
  });
  expect(clinicalAskRequests).toBe(0);
});

test("@critical keeps unsupported modes free of a Smart promise", async ({ page }) => {
  for (const mode of ["documents", "answer", "favourites"]) {
    await gotoSettled(page, `/?mode=${mode}`);
    const input = composer(page);
    await input.fill("Which document should I read for this presentation?");
    await expect(page.getByTestId("smart-search-intent-cue")).toHaveCount(0);
    // The shared home's example ticker may render, but it must read as an
    // ordinary example search with no Smart wording in these dormant modes.
    const ticker = page.getByTestId("smart-search-phone-ticker");
    if (await ticker.count()) await expect(ticker).not.toContainText("Smart");
  }
});

test("@critical keeps the one-composer Smart cue accessible across phone and desktop", async ({ page }, testInfo) => {
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 844 : 900 });
    await page.emulateMedia({
      colorScheme: "dark",
      reducedMotion: "reduce",
      forcedColors: width === 320 ? "active" : "none",
    });
    await gotoSettled(page, "/?mode=differentials");
    const input = composer(page);
    // The tablet trace shows the first fill being lost even though the input
    // already had React props. Wait for the composer to accept the query before
    // checking the separate live announcement and accessibility contracts.
    await expect(async () => {
      await expectComposerHandlers(input);
      await input.fill("What can cause hearing voices?");
      await expect(page.getByRole("button", { name: "Clear search question", exact: true })).toBeVisible({
        timeout: 1_000,
      });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByText("Smart search selected for Differentials.")).toHaveCount(1);
    if (width >= 640) await expect(page.getByTestId("smart-search-intent-cue")).toBeVisible();
    await expect(page.locator('[data-testid="global-search-input"]:visible')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(2);

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    await testInfo.attach(`smart-search-axe-${width}`, {
      body: JSON.stringify(axe.violations),
      contentType: "application/json",
    });
    expect(axe.violations.filter((item) => item.impact === "critical" || item.impact === "serious")).toEqual([]);
  }
});
