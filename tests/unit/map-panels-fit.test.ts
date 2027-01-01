import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FeatureInspectorPanel } from "@/components/Globe/FeatureInspectorPanel";

const source = (file: string) => readFileSync(join(process.cwd(), "src/components", file), "utf8");

/** Works out a class's calc() in px for a window this high and a discovery card this tall. */
function pixels(expression: string, windowHeight: number, tourCard: number): number {
  const sum = expression
    .replace(/calc/g, "")
    .replace(/var\(--map-tour-card\)/g, String(tourCard))
    .replace(/var\(--map-floor\)/g, String(96 + tourCard))
    .replace(/([\d.]+)rem/g, (_, n) => String(Number(n) * 16))
    .replace(/([\d.]+)d?vh/g, (_, n) => String((Number(n) * windowHeight) / 100))
    .replace(/min/g, "Math.min");
  if (!/^[\d.\s,()+\-*/]*(Math\.min[\d.\s,()+\-*/]*)?$/.test(sum)) throw new Error(`Can't work out ${expression}`);
  return Number(new Function(`return ${sum}`)());
}

const HEADER = 52;
/** The Ask button, from the bottom of the window to its top edge. */
const ASK = 96 + 48;
/** No card, the one row card of a short window, and the full one. */
const windows = [
  [720, 0],
  [720, 74],
  [768, 74],
  [900, 0],
  [900, 216],
  [1080, 216],
];

describe("panels over the map on a computer", () => {
  it.each([
    ["the 2D Map layers panel", "Globe/MapLibreMap.tsx", /lg:max-h-\[([^\]]+)\]/, HEADER + 64 + 44 + 8],
    ["the 3D Layers panel", "Globe/DataLayers.tsx", /max-h-\[([^\]]+)\] w-\[320px\]/, HEADER + 16 + 56],
  ])("%s ends above the Ask button, so its last lines can be read", (_name, file, pattern, top) => {
    const limit = source(file).match(pattern)![1];
    for (const [height, tourCard] of windows) {
      const bottom = top + pixels(limit, height, tourCard);
      expect(height - ASK - tourCard - bottom).toBeGreaterThanOrEqual(0);
      expect(bottom - top).toBeGreaterThan(250);
    }
  });

  it("opens what Identify found beside the left panel, and below the Map Style button", () => {
    const markup = renderToStaticMarkup(
      createElement(FeatureInspectorPanel, {
        result: { clickCoordinates: { lat: 47, lng: -121 }, hits: [] } as never,
        onClose: () => undefined,
      }),
    );
    expect(markup).toContain("lg:left-[var(--map-left)]");
    const limit = markup.match(/lg:max-h-\[([^\]]+)\]/)![1];
    const lift = markup.match(/lg:bottom-\[([^\]]+)\]/)![1];
    for (const [height, tourCard] of windows) {
      const top = height - pixels(lift, height, tourCard) - pixels(limit, height, tourCard);
      expect(top).toBeGreaterThanOrEqual(HEADER + 60);
    }
  });
});
