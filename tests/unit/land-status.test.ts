import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FieldBrief } from "@/components/Mobile/FieldBrief";
import { buildLandStatusUrl, describeLandStatus, needsLandStatus, summarizeLandStatus } from "@/lib/land-status";
import type { GeodataResult } from "@/types";

describe("summarizeLandStatus", () => {
  it("decodes PAD-US codes and puts public, open parcels first", () => {
    const status = summarizeLandStatus(
      [
        { attributes: { Unit_Nm: "Nature Trust Preserve", Mang_Name: "NGO", Mang_Type: "NGO", Pub_Access: "RA" } },
        { attributes: { Unit_Nm: "Okanogan National Forest", Mang_Name: "USFS", Mang_Type: "FED", Pub_Access: "OA" } },
      ],
      "2026-12-18T00:00:00Z",
    );
    expect(status.units[0]).toEqual({
      name: "Okanogan National Forest",
      manager: "U.S. Forest Service",
      managerKind: "public",
      access: "open",
    });
    expect(status.units[1].managerKind).toBe("private");
    expect(status.units[1].access).toBe("restricted");
  });

  it("drops duplicate parcels and keeps at most three", () => {
    const parcel = { attributes: { Unit_Nm: "Taneum", Mang_Name: "SDNR", Mang_Type: "STAT", Pub_Access: "OA" } };
    const status = summarizeLandStatus([parcel, parcel]);
    expect(status.units).toHaveLength(1);
    expect(status.units[0].manager).toBe("State natural resources department");
  });
});

describe("describeLandStatus", () => {
  it("never calls land legal and says when nothing is mapped", () => {
    const empty = describeLandStatus(summarizeLandStatus([]));
    expect(empty.headline).toBe("Not mapped as public land in PAD-US");
    const open = describeLandStatus(
      summarizeLandStatus([{ attributes: { Unit_Nm: "Wenatchee NF", Mang_Name: "USFS", Mang_Type: "FED", Pub_Access: "OA" } }]),
    );
    expect(open.headline).toBe("Mapped as public (PAD-US), open access");
    expect(open.detail).toBe("Wenatchee NF · U.S. Forest Service");
    for (const text of [empty.headline, empty.detail, open.headline, open.detail]) {
      expect(String(text).toLowerCase()).not.toContain("legal");
    }
  });

  it("notes that most national parks don't allow hunting", () => {
    const park = describeLandStatus(
      summarizeLandStatus([{ attributes: { Unit_Nm: "Mount Rainier National Park", Mang_Name: "NPS", Mang_Type: "FED", Pub_Access: "OA" } }]),
    );
    expect(park.detail).toContain("Hunting isn't allowed in most national parks");
  });

  it("flags tribal land", () => {
    const tribal = describeLandStatus(
      summarizeLandStatus([{ attributes: { Unit_Nm: "Yakama Reservation", Mang_Name: "TRIB", Mang_Type: "TRIB", Pub_Access: "UK" } }]),
    );
    expect(tribal.headline).toBe("Mapped as tribal land (PAD-US)");
    expect(tribal.detail).toContain("Tribal rules and permits apply");
  });
});

describe("land status lookup", () => {
  it("queries the point with lng,lat order", () => {
    const url = new URL(buildLandStatusUrl({ lat: 47.43, lng: -121.77 }));
    expect(url.searchParams.get("geometry")).toBe("-121.77,47.43");
    expect(url.searchParams.get("returnGeometry")).toBe("false");
  });

  it("only looks up US spots that have no land status yet", () => {
    const geodata = {} as GeodataResult;
    expect(needsLandStatus(geodata, { lat: 47.43, lng: -121.77 })).toBe(true);
    expect(needsLandStatus(geodata, { lat: 48.85, lng: 2.35 })).toBe(false);
    // Banff and Chihuahua are inside the map tiles' box but not in the US.
    expect(needsLandStatus(geodata, { lat: 51.18, lng: -115.57 })).toBe(false);
    expect(needsLandStatus(geodata, { lat: 28.63, lng: -106.08 })).toBe(false);
    expect(needsLandStatus({ landStatus: summarizeLandStatus([]) } as GeodataResult, { lat: 47.43, lng: -121.77 })).toBe(false);
  });
});

describe("describeLandStatus for trails", () => {
  it("leaves out the national park hunting note on the Trail tab", () => {
    const status = {
      units: [
        {
          name: "Mount Rainier National Park",
          manager: "National Park Service",
          managerKind: "public" as const,
          access: "open" as const,
        },
      ],
      source: "PAD-US 4.1 (USGS, 2025)",
      checkedAt: "2026-12-18T00:00:00Z",
    };
    expect(describeLandStatus(status, "trail").detail).toBe(
      "Mount Rainier National Park · National Park Service",
    );
    expect(describeLandStatus(status).detail).toContain("Hunting isn't allowed");
  });
});

describe("land status near the border", () => {
  it("says PAD-US is US only when the spot may be across the line", () => {
    const nothing = summarizeLandStatus([]);
    expect(describeLandStatus(nothing, "hunt", { lat: 47.43, lng: -121.77 }).detail).toBe(
      "Treat it as private unless you know otherwise.",
    );
    // Across the river from El Paso.
    expect(describeLandStatus(nothing, "hunt", { lat: 31.69, lng: -106.42 }).detail).toContain("covers the US only");
  });
});

describe("the brief's land box", () => {
  const brief = (lat: number, lng: number, extra: object = {}) =>
    ({ coordinates: { lat, lng }, sources: {}, weatherForecast: [], climate: {}, ...extra }) as unknown as GeodataResult;
  const render = (geodata: GeodataResult, landCheck: "outside" | "done") =>
    renderToStaticMarkup(
      createElement(FieldBrief, {
        geodata,
        loading: false,
        savedBriefAt: null,
        tab: "hunt",
        onTabChange: () => {},
        landCheck,
      }),
    );

  it("never tells someone in Banff to treat it as private US land", () => {
    for (const geodata of [brief(51.18, -115.57), brief(51.18, -115.57, { landStatus: summarizeLandStatus([]) })]) {
      const html = render(geodata, "outside");
      expect(html).toContain("PAD-US, which covers the US only");
      expect(html).not.toContain("Treat it as private");
    }
    expect(render(brief(47.43, -121.77, { landStatus: summarizeLandStatus([]) }), "done")).toContain("Treat it as private");
  });
});
