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
