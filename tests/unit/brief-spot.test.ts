import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FieldBrief } from "@/components/Mobile/FieldBrief";
import { describeBriefOffset } from "@/lib/way-back";
import type { Coordinates, GeodataResult } from "@/types";

const brief = (coordinates: Coordinates) =>
  ({ coordinates, elevationMeters: 300, sources: {}, weatherForecast: [], climate: {} }) as unknown as GeodataResult;

const render = (briefSpot: Coordinates, pin: Coordinates) =>
  renderToStaticMarkup(
    createElement(FieldBrief, {
      geodata: brief(briefSpot),
      loading: false,
      savedBriefAt: Date.now(),
      spot: pin,
      tab: "discover",
      onTabChange: () => {},
    }),
  );

describe("the brief belongs to the pin", () => {
  const pin = { lat: 47.500012, lng: -121.500034 };

  it("says how far off and which way a borrowed brief is", () => {
    // 0.008 deg of latitude and 0.0118 deg of longitude: about 1.25 km to the northeast.
    expect(describeBriefOffset({ lat: 47.508, lng: -121.4882 }, pin)).toBe(
      "This brief is for a spot 0.8 mi NE of your pin.",
    );
    expect(describeBriefOffset({ lat: 47.499, lng: -121.5 }, pin)).toBe("This brief is for a spot 370 ft S of your pin.");
  });

  it("stays quiet when the brief is the pin's own, rounded for the request", () => {
    expect(describeBriefOffset({ lat: 47.5, lng: -121.5 }, pin)).toBeNull();
    expect(describeBriefOffset({ lat: 47.5004, lng: -121.5 }, pin)).toBeNull();
  });

  it("gives the GPS box the pin, never the saved spot", () => {
    const html = render({ lat: 47.508, lng: -121.4882 }, pin);
    expect(html).toContain("47.50001, -121.50003");
    expect(html).not.toContain("47.50800, -121.48820");
    expect(html).toContain("This brief is for a spot 0.8 mi NE of your pin.");
  });

  it("gives the GPS box the exact pin online, where the request was rounded", () => {
    const html = render({ lat: 47.5, lng: -121.5 }, pin);
    expect(html).toContain("47.50001, -121.50003");
    expect(html).not.toContain("This brief is for a spot");
  });
});
