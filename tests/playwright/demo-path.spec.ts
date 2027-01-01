import { expect, test, type Page } from "@playwright/test";
import { DEMO_SCENARIOS, demoStepsFor } from "@/lib/demo-scenarios";
import { discoveryHref, LIDAR_DISCOVERIES } from "@/lib/lidar-discoveries";
import { answerBriefs, briefFixture } from "./phone-fixtures";

// The 60-second demo path: the demos page, then the Franklin tour, step by
// step, on the 3D globe and on the 2D map.

const franklin = DEMO_SCENARIOS.find((scenario) => scenario.id === "franklin");
if (!franklin) throw new Error("The Franklin demo scenario is missing.");

const franklinSteps = demoStepsFor(franklin, false);

const franklinUrl = (view: "2d" | "3d") =>
  `/explore?lens=${franklin.lensId ?? "general-explore"}&lat=${franklin.lat}&lng=${franklin.lng}&mode=${franklin.appMode}&demo=franklin&view=${view}`;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => window.localStorage.clear());
});

test("the demos page lists the tours and opens Franklin", async ({ page }) => {
  await page.goto("/demos");
  await expect(page.getByRole("heading", { name: "Demo walkthroughs" })).toBeVisible();
  for (const scenario of DEMO_SCENARIOS) {
    await expect(page.getByText(scenario.label, { exact: true }).first()).toBeVisible();
  }

  // On a cold dev server the first click can land before the page hydrates,
  // and the explore route compiles on first visit, so retry the click until
  // the navigation starts and allow time for the compile.
  const franklinLink = /\/explore\?.*demo=franklin/;
  await expect(async () => {
    if (!franklinLink.test(page.url())) {
      await page.getByRole("button", { name: /Franklin ghost town/ }).click({ timeout: 5_000 });
    }
    await expect(page).toHaveURL(franklinLink, { timeout: 20_000 });
  }).toPass({ timeout: 90_000 });
  await expect(page.getByRole("dialog", { name: /Franklin ghost town demo step 1/ })).toBeVisible({
    timeout: 30_000,
  });
});

for (const view of ["3d", "2d"] as const) {
  test(`the Franklin tour runs through every step on the ${view.toUpperCase()} view`, async ({ page }) => {
    await page.goto(franklinUrl(view));

    const toggle = page.getByRole("button", {
      name: view === "2d" ? "Switch to 2D map" : "Switch to 3D globe",
    });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");

    // The first step waits for the spot's data before it shows its text.
    await expect(page.getByText(franklinSteps[0].title, { exact: true })).toBeVisible({
      timeout: 90_000,
    });

    // The step waits for the reader, and the map under it can be used.
    await page.waitForTimeout(8_000);
    await expect(page.getByText(franklinSteps[0].title, { exact: true })).toBeVisible();
    const mapIsReachable = await page.evaluate(() =>
      Boolean(document.elementFromPoint(700, 300)?.closest("#main-content")),
    );
    expect(mapIsReachable).toBe(true);

    for (const [index, step] of franklinSteps.entries()) {
      if (index > 0) await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(
        page.getByRole("dialog", { name: `Franklin ghost town demo step ${index + 1}` }),
      ).toBeVisible();
      await expect(page.getByText(step.title, { exact: true })).toBeVisible();
      if (step.forestSwipe) {
        // The step splits the map itself, where this browser can draw one. When the
        // 3D globe can't start, the 2D map stands in and splits just the same.
        const divider = page.getByRole("slider", { name: "Forest vs bare earth divider" });
        const noMap = page.getByRole("heading", { name: /can't draw maps/ });
        await expect(divider.or(noMap)).toBeVisible({ timeout: 60_000 });
      }
    }

    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await expect(page.getByRole("dialog", { name: /Franklin ghost town demo step/ })).toHaveCount(0);

    // The workspace stays on the same view once the tour ends.
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  });
}

test.describe("map controls on a computer", () => {
  test.use({ serviceWorkers: "block" });

  const spotUrl = (view: "2d" | "3d") =>
    `/explore?lens=hunt-planner&lat=48.7207&lng=-120.6706&location=Harts%20Pass&view=${view}`;

  test.beforeEach(async ({ page }) => {
    await answerBriefs(page);
  });

  /** Buttons over the map, and the floating Ask button, that something else covers. */
  const coveredControls = (page: Page) =>
    page.evaluate(() => {
      const buttons = Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          '#main-content button, button[aria-controls="geosight-agent-panel"]',
        ),
      );
      return buttons
        .filter((button) => {
          const box = button.getBoundingClientRect();
          // The drawing tools scroll on a short screen; their first one stands for them.
          const tools = button.closest('[data-walkthrough="drawing-tools"]');
          if (box.width === 0 || button.disabled) return false;
          if (tools && tools.querySelector("button") !== button) return false;
          const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return !top || !button.contains(top);
        })
        .map((button) => button.getAttribute("aria-label") ?? button.textContent ?? "?");
    });

  for (const view of ["3d", "2d"] as const) {
    test(`nothing covers them on the ${view.toUpperCase()} view, side panels open or folded`, async ({ page }) => {
      await page.goto(spotUrl(view));
      const mapButton = page.getByRole("button", { name: view === "3d" ? /^LiDAR layers/ : /^Map layers/ });
      const noMap = page.getByText(/can't draw maps|globe unavailable/i).first();
      await expect(mapButton.or(noMap).first()).toBeVisible({ timeout: 90_000 });
      await expect(page.locator('button[aria-controls="geosight-agent-panel"]')).toBeVisible({
        timeout: 60_000,
      });

      const checkEverySize = async () => {
        for (const [width, height] of [
          [1024, 768],
          [1280, 720],
          [1440, 900],
          [1920, 1080],
        ]) {
          await page.setViewportSize({ width, height });
          await expect.poll(() => coveredControls(page), { timeout: 15_000, message: `at ${width}` }).toEqual([]);
          // The map itself must have room too.
          const map = await page.locator("#main-content").boundingBox();
          expect(map?.height ?? 0).toBeGreaterThan(400);
        }
      };
      await checkEverySize();
      await page.getByRole("button", { name: "Collapse tools panel" }).click();
      await page.getByRole("button", { name: "Collapse cards panel" }).click();
      await checkEverySize();
    });
  }

  for (const view of ["3d", "2d"] as const) {
    test(`a discovery card leaves the ${view.toUpperCase()} map's buttons and panels in reach`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(discoveryHref(LIDAR_DISCOVERIES[0], view));
      const card = page.getByRole("region", { name: "LiDAR discovery tour" });
      await expect(card).toBeVisible({ timeout: 90_000 });
      const mapButton = page.getByRole("button", { name: view === "3d" ? /^LiDAR layers/ : /^Map layers/ });
      const noMap = page.getByText(/can't draw maps|globe unavailable/i).first();
      await expect(mapButton.or(noMap).first()).toBeVisible({ timeout: 90_000 });
      await expect(page.locator('button[aria-controls="geosight-agent-panel"]')).toBeVisible({ timeout: 60_000 });

      for (const [width, height] of [[1280, 720], [1024, 768], [1366, 768], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        await expect.poll(() => coveredControls(page), { timeout: 15_000, message: `at ${width}` }).toEqual([]);
      }

      // A short window keeps the card to one row, with what to look for a press away.
      await page.setViewportSize({ width: 1280, height: 720 });
      const lookFor = card.getByText("Look for:");
      await expect(lookFor).toBeHidden();
      await card.getByRole("button", { name: /what to look for/ }).click();
      await expect(lookFor).toBeVisible();
      await card.getByRole("button", { name: /what to look for/ }).click();

      // The 2D panel scrolls all the way to its last button.
      const layers = page.getByRole("button", { name: /^Map layers/ });
      if (!(await layers.isVisible())) return;
      await layers.click();
      const save = page.getByRole("button", { name: /^Save this area for offline/ });
      test.skip((await save.count()) === 0, "This browser can't keep map tiles.");
      await save.click({ trial: true });
    });
  }

  test("the 2D/3D switch and the LiDAR button work with both side panels open", async ({ page }) => {
    await page.goto(spotUrl("3d"));
    const to2d = page.getByRole("button", { name: "Switch to 2D map" });
    const to3d = page.getByRole("button", { name: "Switch to 3D globe" });
    await expect(page.getByRole("button", { name: "Collapse tools panel" })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole("button", { name: "Collapse cards panel" })).toBeVisible();

    await expect(async () => {
      await to2d.click({ timeout: 5_000 });
      await expect(to2d).toHaveAttribute("aria-pressed", "true", { timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await to3d.click();
    await expect(to3d).toHaveAttribute("aria-pressed", "true");

    const lidar = page.getByRole("button", { name: /^LiDAR layers/ });
    const noGlobe = page.getByText(/can't draw maps|globe unavailable/i).first();
    await expect(lidar.or(noGlobe).first()).toBeVisible({ timeout: 60_000 });
    test.skip(!(await lidar.isVisible()), "This browser can't draw the 3D globe.");
    await lidar.click();
    await expect(lidar).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText("Forest vs bare earth")).toBeVisible();
  });
});

test.describe("cards and chat on a computer", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }) => {
    await answerBriefs(page);
    await page.goto(
      "/explore?lens=hunt-planner&lat=48.7207&lng=-120.6706&location=Harts%20Pass&view=2d",
    );
    await expect(page.getByRole("button", { name: "See all sources" })).toBeVisible({
      timeout: 90_000,
    });
  });

  test("a card opened from More cards shows up with Hunt on", async ({ page }) => {
    await page.getByRole("button", { name: /^More cards/ }).first().click();
    await page.getByPlaceholder("Search cards").fill("fire history");
    await page.getByRole("button", { name: "Open card" }).first().click();
    await expect(page.locator("#workspace-card-fire-history")).toBeVisible({ timeout: 30_000 });
  });

  test("Ask GeoSight puts the keyboard in the question box", async ({ page }) => {
    const ask = page.locator('button[aria-controls="geosight-agent-panel"]');
    await ask.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#evidence-panel").getByPlaceholder(/Ask anything about this place/)).toBeFocused();
  });

  test("a live weather warning is on the first card", async ({ page }) => {
    await page.route("**/api/geodata?*", (route) =>
      route.fulfill({
        json: {
          ...briefFixture(48.7207, -120.6706),
          weatherAlerts: {
            totalAlerts: 1,
            extremeOrSevere: 1,
            alerts: [
              {
                id: "a", event: "Flash Flood Warning", severity: "Severe", urgency: "Immediate", areaDesc: "Okanogan",
                headline: null, effective: null, onset: null, expires: null,
                ends: new Date(Date.now() + 6 * 3_600_000).toISOString(), url: null,
              },
            ],
          },
        },
      }),
    );
    await page.reload();
    await expect(page.locator("#evidence-panel").getByText("Flash Flood Warning")).toBeInViewport({ timeout: 60_000 });
  });

  test("See all sources opens them", async ({ page }) => {
    await page.getByRole("button", { name: "See all sources" }).click();
    await expect(page.locator("#workspace-card-source-awareness")).toBeVisible({ timeout: 30_000 });
  });

  test("the chat keeps an overview's question and answer, also after another tab", async ({ page }) => {
    await page.route("**/api/analyze", (route) =>
      route.fulfill({ json: { answer: "A high pass with a track to it.", fallbackMode: true } }),
    );
    const panel = page.locator("#evidence-panel");
    await panel.getByRole("button", { name: "Ask anything", exact: true }).click();
    await panel.getByPlaceholder(/Ask anything about this place/).fill("Give me a quick overview of this spot");
    await panel.locator('button[type="submit"]').click();
    const answer = panel.getByText("A high pass with a track to it.");
    await expect(answer).toBeVisible({ timeout: 30_000 });
    await panel.getByRole("button", { name: "Nearby places", exact: true }).click();
    await expect(answer).toHaveCount(0);
    await panel.getByRole("button", { name: "Ask anything", exact: true }).click();
    await expect(answer).toBeVisible();
    await expect(panel.getByText("Give me a quick overview of this spot")).toBeVisible();
  });
});

test.describe("lenses and keys on a computer", () => {
  test.use({ serviceWorkers: "block" });

  test("the picker and the number keys offer Discover, Trail and Hunt", async ({ page }) => {
    await answerBriefs(page);
    await page.goto(
      "/explore?lens=general-explore&lat=48.7207&lng=-120.6706&location=Harts%20Pass&view=2d",
    );
    const picker = page.getByRole("radiogroup", { name: "Lens", exact: true });
    const lens = (name: string) => picker.getByRole("radio", { name, exact: true });
    await expect(lens("Discover")).toHaveAttribute("aria-checked", "true", { timeout: 90_000 });
    await expect(picker.getByRole("radio")).toHaveCount(3);
    await expect(page.getByText("Field Research", { exact: true }).filter({ visible: true })).toHaveCount(0);

    await expect(async () => {
      await lens("Hunt").click();
      await expect(lens("Hunt")).toHaveAttribute("aria-checked", "true", { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page).toHaveURL(/lens=hunt-planner/);

    await page.keyboard.press("2");
    await expect(lens("Trail")).toHaveAttribute("aria-checked", "true");
    await expect(page).toHaveURL(/lens=trail-scout/);

    // The older ones are folded away, and take the lens off.
    await page.getByText("Older lenses", { exact: true }).click();
    await page.getByRole("radiogroup", { name: "Older lenses" }).getByRole("radio", { name: "Emergency Response" }).click();
    await expect(page).toHaveURL(/profile=emergency-response/);
    await expect(page).not.toHaveURL(/lens=/);
    await expect(picker.getByRole("radio", { checked: true })).toHaveCount(0);
    // Its link opens the same one again.
    await page.reload();
    await expect(page.getByText("Older lenses, Emergency Response is on")).toBeVisible({ timeout: 60_000 });
    // The first press can land before the page hydrates.
    await expect(async () => {
      await lens("Trail").click();
      await expect(lens("Trail")).toHaveAttribute("aria-checked", "true", { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page).toHaveURL(/lens=trail-scout/);

    // M opens Map Style and nothing else.
    await page.keyboard.press("m");
    await expect(page.getByRole("button", { name: /^Map Style/ })).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: "Stop measure tool" })).toHaveCount(0);
  });

  test("the map opened with no lens, as from Saved, is on Discover", async ({ page }) => {
    await answerBriefs(page);
    await page.goto("/explore?lat=48.7207&lng=-120.6706&location=Harts%20Pass&profile=field-research&view=2d");
    const picker = page.getByRole("radiogroup", { name: "Lens", exact: true });
    await expect(picker.getByRole("radio", { name: "Discover", exact: true })).toHaveAttribute("aria-checked", "true", {
      timeout: 90_000,
    });
    await expect(page.getByText("Field Research", { exact: true }).filter({ visible: true })).toHaveCount(0);
  });

  test("places saved with two lenses are both counted, and Compare says why it can't open", async ({ page }) => {
    await answerBriefs(page);
    await page.addInitScript(() => {
      const coordinates = { lat: 48.7207, lng: -120.6706 };
      const score = { total: 60, recommendation: "", factors: [] };
      window.localStorage.setItem(
        "geosight.saved-sites",
        JSON.stringify(
          ["field-research", "hiking"].map((profileId, index) => ({
            id: String(index), name: `Place ${index}`, regionName: `Place ${index}`, profileId, coordinates, score,
          })),
        ),
      );
    });
    await page.goto("/explore?lens=general-explore&lat=48.7207&lng=-120.6706&location=Harts%20Pass&view=2d");
    await expect(page.getByRole("link", { name: "Saved places" })).toContainText("2", { timeout: 90_000 });
    await page.getByRole("button", { name: "Compare saved places" }).click();
    await expect(page.getByText("Compare works on places saved with the same lens.")).toBeVisible();
  });

  test("the System theme is still on after a reload", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/explore?view=2d");
    const system = page.getByRole("radio", { name: "Switch to System theme" });
    await expect(async () => {
      await system.click({ timeout: 5_000 });
      await expect(system).toHaveAttribute("aria-checked", "true", { timeout: 2_000 });
    }).toPass({ timeout: 90_000 });
    // This suite clears storage on every load, so check what was kept for the next one.
    expect(await page.evaluate(() => window.localStorage.getItem("geosight.theme-mode.v1"))).toBe("system");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });
});

test.describe("saving, sharing and the 2D map on a computer", () => {
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }) => {
    await answerBriefs(page);
  });

  const url = "/explore?lens=trail-scout&lat=48.7207&lng=-120.6706&location=Harts%20Pass&view=2d";

  test("Saved and Compare are in the top bar, and the search box keeps its room", async ({ page }) => {
    await page.goto(url);
    const header = page.getByRole("banner", { name: "GeoSight workspace header" });
    const search = header.getByRole("combobox");
    await expect(search).toBeVisible({ timeout: 90_000 });
    for (const width of [1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(header.getByRole("link", { name: "Saved places" })).toBeInViewport();
      await expect(header.getByRole("button", { name: "Compare saved places" })).toBeInViewport();
      await expect(header.getByRole("button", { name: "Open command palette" })).toBeInViewport();
      expect((await search.boundingBox())?.width ?? 0).toBeGreaterThan(120);
    }
    await expect(async () => {
      await header.getByRole("button", { name: "Compare saved places" }).click();
      await expect(page.getByText(/Save this place first/)).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  });

  test("Share says what happened", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: () => (window.location.hash ? Promise.reject(new Error("no")) : Promise.resolve()) },
      });
    });
    await page.goto(url);
    const share = page.getByRole("button", { name: "Copy shareable link" });
    await expect(async () => {
      await share.click({ timeout: 5_000 });
      await expect(page.getByText("Link copied", { exact: true })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 90_000 });
    await page.evaluate(() => window.history.replaceState(window.history.state, "", "#refuse"));
    await share.click();
    await expect(page.getByText(/Couldn't copy the link/)).toBeVisible();
  });

  test("the 2D map offers the globe instead of tools that do nothing", async ({ page }) => {
    await page.goto(url);
    const note = page.getByText("Drawing and extra layers work on the 3D globe.");
    const noMap = page.getByText(/can't draw maps/);
    await expect(note.or(noMap).first()).toBeVisible({ timeout: 90_000 });
    test.skip(await noMap.isVisible(), "This browser can't draw maps, so there is nothing to offer.");
    await expect(page.getByRole("button", { name: /draw area tool/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /map layers panel/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Switch to 3D", exact: true }).click();
    await expect(page.getByRole("button", { name: "Switch to 3D globe" })).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("the brief on a phone", () => {
  test.use({ serviceWorkers: "block" });

  const spotUrl = (view: "2d" | "3d", extra = "") =>
    `/explore?lens=hunt-planner&lat=48.7207&lng=-120.6706&location=Harts%20Pass&view=${view}${extra}`;

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await answerBriefs(page);
  });

  test("opens by itself once, and can be tapped, dragged and reached by keyboard", async ({ page }) => {
    await page.goto(spotUrl("2d"));
    const sheet = page.getByRole("region", { name: "Brief for this spot" });
    const open = page.getByRole("button", { name: "Open the brief" });
    const more = page.getByRole("button", { name: "Show the whole brief" });
    const close = page.getByRole("button", { name: "Close the brief" });

    // The brief arrives and the sheet opens to half, on the tab they picked.
    await expect(more).toBeVisible({ timeout: 90_000 });
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("tab", { name: "Hunt" })).toHaveAttribute("aria-selected", "true");
    await expect(sheet).not.toContainText("Field Research");
    await expect.poll(async () => (await sheet.boundingBox())?.y ?? 0).toBeGreaterThan(380);

    // All the way up: the whole brief, once, and no old toolbar underneath.
    await more.click();
    await expect(close).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Brief view" })).toHaveCount(1);
    await expect(page.locator("#brief-tabpanel")).toHaveCount(1);
    await expect(page.getByRole("toolbar", { name: "Workspace actions" })).toBeHidden();

    // Down again: it stays down, and what's hidden can't be reached.
    await close.click();
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#phone-brief")).toHaveAttribute("inert", "");
    await page.waitForTimeout(1_000);
    await expect(open).toBeVisible();
    const handle = await open.boundingBox();
    expect(handle?.height ?? 0).toBeGreaterThanOrEqual(44);

    // The place name works as well as the handle, and so does the keyboard.
    await sheet.getByText("Harts Pass", { exact: true }).click();
    await expect(more).toBeVisible();
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(close).toBeVisible();
    await close.click();
    await expect(open).toBeVisible();

    // One long pull on the row goes all the way up.
    await expect.poll(async () => (await sheet.boundingBox())?.height ?? 0).toBeLessThan(140);
    const name = await sheet.getByText("Harts Pass", { exact: true }).boundingBox();
    if (!name) throw new Error("The place name isn't on the sheet.");
    await page.mouse.move(name.x + 20, name.y + 8);
    await page.mouse.down();
    await page.mouse.move(name.x + 20, name.y - 300, { steps: 8 });
    await page.mouse.move(name.x + 20, name.y - 620, { steps: 8 });
    await page.mouse.up();
    await expect(close).toBeVisible();
  });

  test("the handle works while a discovery card shows, and nothing covers the map buttons", async ({ page }) => {
    await page.goto(spotUrl("2d", `&discovery=${LIDAR_DISCOVERIES[0].id}`));
    await expect(page.getByRole("region", { name: "LiDAR discovery tour" })).toBeVisible({ timeout: 90_000 });

    // Playwright refuses to click a button that something else covers.
    await page.getByRole("button", { name: "Show where I am" }).click({ trial: true });
    await page.getByRole("button", { name: "Switch to 3D globe" }).click({ trial: true });
    await page.getByRole("button", { name: "Next discovery" }).click({ trial: true });
    await page.getByRole("button", { name: "Open the brief" }).click();
    await expect(page.getByRole("button", { name: "Show the whole brief" })).toBeVisible();
  });

  test("locating keeps the scouted spot and offers a brief here", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 48.6, longitude: -120.5, accuracy: 8 });
    await page.goto(spotUrl("2d"));
    const sheet = page.getByRole("region", { name: "Brief for this spot" });
    await expect(page.getByRole("button", { name: "Show the whole brief" })).toBeVisible({ timeout: 90_000 });
    await page.getByRole("button", { name: "Show the whole brief" }).click();
    await page.getByRole("button", { name: "Close the brief" }).click();

    await page.getByRole("button", { name: "Show where I am" }).click();
    await expect(sheet.getByText(/^Spot is .* mi NW of you/)).toBeVisible({ timeout: 30_000 });
    await expect(sheet.getByText("Harts Pass", { exact: true })).toBeVisible();

    // No signal: the spot's brief stays, and there's nothing to offer here.
    await context.setOffline(true);
    await expect(page.getByText(/no signal for a brief where you stand/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Brief here instead" })).toHaveCount(0);
    await expect(sheet.getByText("Harts Pass", { exact: true })).toBeVisible();

    await context.setOffline(false);
    await page.getByRole("button", { name: "Brief here instead" }).click();
    await expect(sheet.getByText("My location", { exact: true })).toBeVisible();
  });

  test("the Franklin tour leaves the brief and the map buttons usable", async ({ page }) => {
    const steps = demoStepsFor(franklin, true);
    await page.goto(franklinUrl("2d"));
    await expect(page.getByText(steps[0].title, { exact: true })).toBeVisible({ timeout: 90_000 });
    await page.getByRole("button", { name: "Open the brief" }).click({ trial: true });
    await page.getByRole("button", { name: "Show where I am" }).click({ trial: true });
    for (const step of steps.slice(1)) {
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(page.getByText(step.title, { exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await expect(page.getByRole("dialog", { name: /demo step/ })).toHaveCount(0);
    await expect(page).toHaveTitle("47.3031, -121.9711 | GeoSight");
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  });

  test("the 3D globe's LiDAR button stays clear of the sheet", async ({ page }) => {
    await page.goto(spotUrl("3d"));
    await expect(page.getByRole("button", { name: "Show the whole brief" })).toBeVisible({ timeout: 90_000 });
    const lidar = page.getByRole("button", { name: /^LiDAR layers/ });
    const noGlobe = page.getByText(/can't draw maps|globe unavailable/i).filter({ visible: true }).first();
    await expect(lidar.or(noGlobe).first()).toBeVisible({ timeout: 60_000 });
    // The notice has to be readable, not under the search bar.
    if (!(await lidar.isVisible())) await noGlobe.click({ trial: true });
    test.skip(!(await lidar.isVisible()), "This browser can't draw the 3D globe.");

    await page.getByRole("button", { name: "Show the whole brief" }).click();
    await page.getByRole("button", { name: "Close the brief" }).click();
    await lidar.click();
    await expect(lidar).toHaveAttribute("aria-expanded", "true");
  });
});
