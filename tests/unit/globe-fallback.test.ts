import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GlobeErrorBoundary } from "@/components/Globe/GlobeErrorBoundary";

jest.mock("@sentry/nextjs", () => ({ captureException: jest.fn() }));

const render = (available?: boolean) =>
  renderToStaticMarkup(
    createElement(GlobeErrorBoundary, { available, fallback: "the 2D map", children: "the globe" }),
  );

describe("a site with no key for the 3D globe", () => {
  it("shows the 2D map and says so, not setup steps for its owner", () => {
    const shown = render(false);
    expect(shown).toContain("the 2D map");
    expect(shown).not.toContain("the globe");
    expect(shown).toContain("3D globe unavailable. Showing the 2D map.");
  });

  it("leaves a working globe alone", () => {
    expect(render(true)).toBe("the globe");
    expect(render()).toBe("the globe");
  });
});
