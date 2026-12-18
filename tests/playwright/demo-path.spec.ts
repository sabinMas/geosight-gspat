import { expect, test } from "@playwright/test";
import { DEMO_SCENARIOS } from "@/lib/demo-scenarios";

// The 60-second demo path: the demos page, then the Franklin tour, step by
// step, on the 3D globe and on the 2D map.

const franklin = DEMO_SCENARIOS.find((scenario) => scenario.id === "franklin");
if (!franklin) throw new Error("The Franklin demo scenario is missing.");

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
    await expect(page.getByText(franklin.steps[0].title, { exact: true })).toBeVisible({
      timeout: 90_000,
    });

    // Steps advance on a timer too, so jump to each one by its dot.
    for (const [index, step] of franklin.steps.entries()) {
      await page.getByRole("button", { name: `Go to step ${index + 1}`, exact: true }).click();
      await expect(
        page.getByRole("dialog", { name: `Franklin ghost town demo step ${index + 1}` }),
      ).toBeVisible();
      await expect(page.getByText(step.title, { exact: true })).toBeVisible();
    }

    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await expect(page.getByRole("dialog", { name: /Franklin ghost town demo step/ })).toHaveCount(0);

    // The workspace stays on the same view once the tour ends.
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  });
}
