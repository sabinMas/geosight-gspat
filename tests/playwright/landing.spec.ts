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
