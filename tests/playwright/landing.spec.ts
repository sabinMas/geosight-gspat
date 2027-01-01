import { expect, test, type Page } from "@playwright/test";

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(2);
}

test("landing puts the start card first at phone and desktop widths", async ({ page }) => {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: /see the ground under the trees/i })).toBeVisible();
    await expect(page.getByText(/codex/i)).toHaveCount(0);

    const briefHere = page.getByRole("button", { name: /brief where i'm standing/i });
    await expect(briefHere).toBeVisible();
    await expect(briefHere).toBeInViewport();
    await expect(page.getByRole("combobox", { name: /place, address or coordinates/i })).toBeVisible();

    await page.getByRole("radio", { name: /hunt/i }).click();
    await expect(page.getByRole("radio", { name: /hunt/i })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/saddles, access, public land/i)).toBeVisible();

    await expectNoHorizontalOverflow(page);
  }
});

test("saved places lead with their names, list kept phone briefs, and can be put back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/saved");
  await expect(page.getByText("No saved places yet")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Save site/)).toBeHidden();

  await page.evaluate(() => {
    const spot = { lat: 48.7207, lng: -120.6706 };
    window.localStorage.setItem(
      "geosight.saved-sites",
      JSON.stringify([
        {
          id: "1",
          name: "Field Research Site 1",
          regionName: "Harts Pass, Okanogan County, Washington, United States",
          profileId: "field-research",
          coordinates: spot,
          score: { total: 72, recommendation: "", factors: [] },
        },
      ]),
    );
    window.localStorage.setItem(
      "geosight.savedBriefs.v1",
      JSON.stringify([
        { lat: 48.6, lng: -120.5, savedAt: Date.now(), name: "Camp saddle", pinned: true, data: { coordinates: spot } },
        { lat: 48.5, lng: -120.4, savedAt: Date.now(), name: "Just looked", data: { coordinates: spot } },
      ]),
    );
  });
  await page.reload();

  await expect(page.getByText("Harts Pass", { exact: true })).toBeVisible();
  await expect(page.getByText("Field Research Site 1")).toHaveCount(0);
  await expect(page.getByText("Camp saddle", { exact: true })).toBeVisible();
  await expect(page.getByText("Just looked")).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  for (const name of ["Harts Pass", "Camp saddle"]) {
    await page.getByRole("button", { name: `Remove ${name}` }).click();
    await expect(page.getByText(`Removed ${name}.`)).toBeVisible();
    await expect(page.getByRole("link", { name: `Open ${name}` })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("link", { name: `Open ${name}` })).toBeVisible();
  }
});

test("searching coordinates from the landing opens the explore page with the chosen tab", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("radio", { name: /trail/i }).click();
  await page.getByRole("combobox", { name: /place, address or coordinates/i }).fill("46.8717, -121.5167");
  await page.getByRole("button", { name: /open this place/i }).click();
  await page.waitForURL(/\/explore\?/);
  const url = new URL(page.url());
  expect(url.searchParams.get("lens")).toBe("trail-scout");
  expect(url.searchParams.get("location")).toBe("46.8717, -121.5167");
});

test.describe("finding a place", () => {
  // Answer the place search here, so the tests don't lean on outside data.
  test.use({ serviceWorkers: "block" });

  const PEAK = {
    name: "Mount Rainier, Pierce County, Washington, United States",
    fullName: "Mount Rainier, Pierce County, Washington, United States",
    coordinates: { lat: 46.8523, lng: -121.7603 },
  };
  const searchBox = (page: Page) => page.getByRole("combobox", { name: /place, address,? or coordinates/i });

  test.beforeEach(async ({ page }) => {
    await page.route("**/api/geodata?*", (route) => route.fulfill({ status: 503, json: { error: "test" } }));
  });

  test("a place that isn't found says so, and keeps what was typed, at every width", async ({ page }) => {
    await page.route("**/api/geocode?*", (route) =>
      route.fulfill({ status: 404, json: { error: "No matching place found." } }),
    );
    for (const width of [390, 1100, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/explore?location=Harts%20Pas");
      await expect(
        page.getByText("Couldn't find Harts Pas. Check the spelling, or type lat, long.").filter({ visible: true }),
      ).toBeVisible({ timeout: 60_000 });
      await expect(searchBox(page)).toHaveValue("Harts Pas");
      await expect(page.getByText(/resolving location/i)).toHaveCount(0);
    }
  });

  test("the phone says it's finding the place while it looks", async ({ page }) => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page.route("**/api/geocode?*", async (route) => {
      await held;
      await route.fulfill({ json: [PEAK] });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/explore?location=Mount%20Rainier");
    await expect(page.getByText("Finding Mount Rainier…").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
    finish();
    await expect(page.getByText(PEAK.name, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  });

  test("the landing search says when nothing matches, and a picked match keeps its name", async ({ page }) => {
    await page.route("**/api/geocode?*", (route) =>
      new URL(route.request().url()).searchParams.get("q") === "Mount Rainier"
        ? route.fulfill({ json: [PEAK] })
        : route.fulfill({ status: 404, json: { error: "No matching place found." } }),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(async () => {
      await searchBox(page).fill("");
      await searchBox(page).fill("Harts Pas");
      await expect(page.getByText(/^No matches/).first()).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });

    await searchBox(page).fill("Mount Rainier");
    await page.getByRole("option", { name: /Mount Rainier/ }).click();
    await page.waitForURL(/\/explore\?/, { timeout: 60_000 });
    const params = new URL(page.url()).searchParams;
    expect(params.get("location")).toBe(PEAK.name);
    expect(params.get("lat")).toBe("46.8523");
  });
});

test("the intro video is left off phones and waits when people ask for less motion", async ({ page }) => {
  const video = page.locator('video[title="GeoSight introduction"]');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  // The tabs only work once the page has hydrated, so the effect has run too.
  await expect(page.getByRole("radio", { name: /hunt/i })).toBeVisible();
  await page.getByRole("radio", { name: /hunt/i }).click();
  await expect(page.getByRole("radio", { name: /hunt/i })).toHaveAttribute("aria-checked", "true");
  await expect(video).not.toHaveAttribute("src", /./);

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(video).toHaveAttribute("src", "/videos/geosight-intro.mp4");
  await expect(video).toHaveAttribute("autoplay", "");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(video).toHaveAttribute("controls", "");
  await expect(video).not.toHaveAttribute("autoplay", "");
});

test("the demo picker takes focus, keeps it, closes on Escape and gives it back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const opener = page.getByRole("button", { name: /watch a guided demo/i });
  const picker = page.getByRole("dialog", { name: "Choose a demo" });
  const holdsFocus = () => picker.evaluate((dialog) => dialog.contains(document.activeElement));

  // The first press can land before the page hydrates.
  await expect(async () => {
    if (!(await picker.isVisible())) {
      await opener.focus();
      await page.keyboard.press("Enter");
    }
    await expect(picker).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  await expect.poll(holdsFocus).toBe(true);
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press("Tab");
    expect(await holdsFocus()).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect(await holdsFocus()).toBe(true);

  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(opener).toBeFocused();
});
