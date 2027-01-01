import { isInOrNearUs, isInUsTerritory } from "@/lib/us-territory";
import type { Coordinates, GeodataResult } from "@/types";

/**
 * Land status from the USGS Protected Areas Database of the United States
 * (PAD-US 4.1, fee managers layer). Looked up from the user's own browser and
 * folded into the brief, like field access and LiDAR slope.
 *
 * GeoSight never says land is "legal" to use. It reports what PAD-US maps:
 * who manages the parcel under the spot and what public access PAD-US lists.
 */
export const PADUS_QUERY_URL =
  "https://services.arcgis.com/v01gqwM5QqNysAAi/ArcGIS/rest/services/Fee_Managers_PADUS/FeatureServer/0/query";

export const PADUS_SOURCE_LABEL = "PAD-US 4.1 (USGS, 2025)";

/** Where the PAD-US lookup stands for the current spot. */
export type LandCheck = "done" | "checking" | "failed" | "outside" | "unknown";

export type LandAccess = "open" | "restricted" | "closed" | "unknown";
export type LandManagerKind = "public" | "tribal" | "private" | "unknown";

export interface LandUnit {
  name: string | null;
  manager: string;
  managerKind: LandManagerKind;
  access: LandAccess;
}

export interface LandStatus {
  /** Parcels under the spot, the most useful first. Empty means PAD-US maps nothing here. */
  units: LandUnit[];
  source: string;
  checkedAt: string;
}

const MANAGER_NAMES: Record<string, string> = {
  TVA: "Tennessee Valley Authority",
  BLM: "Bureau of Land Management",
  BOEM: "Bureau of Ocean Energy Management",
  USBR: "Bureau of Reclamation",
  FWS: "U.S. Fish and Wildlife Service",
  USFS: "U.S. Forest Service",
  DOD: "Department of Defense",
  USACE: "Army Corps of Engineers",
  DOE: "Department of Energy",
  NPS: "National Park Service",
  NRCS: "Natural Resources Conservation Service",
  ARS: "Agricultural Research Service",
  BIA: "Bureau of Indian Affairs",
  NOAA: "NOAA",
  BPA: "Bonneville Power Administration",
  OTHF: "Other federal agency",
  TRIB: "Tribal land",
  SPR: "State parks and recreation",
  SDC: "State conservation department",
  SLB: "State land board",
  SFW: "State fish and wildlife agency",
  SDNR: "State natural resources department",
  SDOL: "State land department",
  OTHS: "Other state agency",
  REG: "Regional agency",
  RWD: "Regional water district",
  CITY: "City",
  CNTY: "County",
  UNKL: "Local government",
  NGO: "Nonprofit",
  PVT: "Private owner",
  JNT: "Joint management",
  OTHR: "Other manager",
  UNK: "Unknown manager",
};

const MANAGER_TYPE_NAMES: Record<string, string> = {
  FED: "Federal agency",
  STAT: "State agency",
  DIST: "Regional district",
  LOC: "Local government",
  TERR: "Territorial government",
  TRIB: "Tribal land",
  NGO: "Nonprofit",
  PVT: "Private owner",
  JNT: "Joint management",
  UNK: "Unknown manager",
};

const PUBLIC_TYPES = new Set(["FED", "STAT", "DIST", "LOC", "TERR", "JNT"]);

function managerKind(type: string | null | undefined): LandManagerKind {
  if (!type) return "unknown";
  if (PUBLIC_TYPES.has(type)) return "public";
  if (type === "TRIB") return "tribal";
  if (type === "NGO" || type === "PVT") return "private";
  return "unknown";
}

function accessOf(code: string | null | undefined): LandAccess {
  switch (code) {
    case "OA":
      return "open";
    case "RA":
      return "restricted";
    case "XA":
      return "closed";
    default:
      return "unknown";
  }
}

const ACCESS_RANK: Record<LandAccess, number> = { open: 0, restricted: 1, unknown: 2, closed: 3 };
const KIND_RANK: Record<LandManagerKind, number> = { public: 0, tribal: 1, unknown: 2, private: 3 };

type PadusAttributes = {
  Unit_Nm?: string | null;
  Loc_Mang?: string | null;
  Mang_Name?: string | null;
  Mang_Type?: string | null;
  Pub_Access?: string | null;
};

export function summarizeLandStatus(
  features: Array<{ attributes?: PadusAttributes }>,
  checkedAt = new Date().toISOString(),
): LandStatus {
  const units: LandUnit[] = [];
  const seen = new Set<string>();
  for (const feature of features) {
    const a = feature.attributes ?? {};
    const name = a.Unit_Nm?.trim() || null;
    const code = a.Mang_Name?.trim() ?? "";
    const type = a.Mang_Type?.trim() ?? "";
    const manager = MANAGER_NAMES[code] ?? MANAGER_TYPE_NAMES[type] ?? (a.Loc_Mang?.trim() || "Unknown manager");
    const unit: LandUnit = { name, manager, managerKind: managerKind(type), access: accessOf(a.Pub_Access) };
    const key = `${unit.name}|${unit.manager}|${unit.access}`;
    if (seen.has(key)) continue;
    seen.add(key);
    units.push(unit);
  }
  units.sort(
    (x, y) => KIND_RANK[x.managerKind] - KIND_RANK[y.managerKind] || ACCESS_RANK[x.access] - ACCESS_RANK[y.access],
  );
  return { units: units.slice(0, 3), source: PADUS_SOURCE_LABEL, checkedAt };
}

export function buildLandStatusUrl(center: Coordinates) {
  const params = new URLSearchParams({
    where: "1=1",
    geometry: `${center.lng},${center.lat}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "Unit_Nm,Loc_Mang,Mang_Name,Mang_Type,Pub_Access",
    returnGeometry: "false",
    resultRecordCount: "10",
    f: "json",
  });
  return `${PADUS_QUERY_URL}?${params.toString()}`;
}

export async function fetchLandStatus(center: Coordinates, timeoutMs = 15_000): Promise<LandStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(buildLandStatusUrl(center), { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`PAD-US returned ${response.status}`);
    }
    const json = (await response.json()) as { features?: Array<{ attributes?: PadusAttributes }>; error?: unknown };
    if (json.error || !Array.isArray(json.features)) {
      throw new Error("PAD-US returned an error");
    }
    return summarizeLandStatus(json.features);
  } finally {
    clearTimeout(timer);
  }
}

/** True until this device has looked up PAD-US for a US spot. */
export function needsLandStatus(geodata: GeodataResult | null | undefined, center: Coordinates) {
  return Boolean(geodata) && !geodata?.landStatus && isInOrNearUs(center.lat, center.lng);
}

export function mergeLandStatus(geodata: GeodataResult, landStatus: LandStatus): GeodataResult {
  return { ...geodata, landStatus };
}

const ACCESS_PHRASE: Record<LandAccess, string> = {
  open: "open access",
  restricted: "restricted access",
  closed: "closed to public access",
  unknown: "access not listed",
};

export type LandUse = "hunt" | "trail";

/** One plain headline for the spot. Never says the land is legal to use. */
export function describeLandStatus(
  status: LandStatus,
  use: LandUse = "hunt",
  spot: Coordinates | null = null,
): { headline: string; detail: string | null } {
  const unit = status.units[0];
  if (!unit) {
    return {
      headline: "Not mapped as public land in PAD-US",
      detail:
        spot && !isInUsTerritory(spot.lat, spot.lng)
          ? "This spot is at the edge of the US, and PAD-US covers the US only. Treat it as private unless you know otherwise."
          : "Treat it as private unless you know otherwise.",
    };
  }
  const where = [unit.name, unit.manager].filter(Boolean).join(" · ");
  if (unit.managerKind === "public") {
    const parkNote =
      use === "hunt" && unit.manager === MANAGER_NAMES.NPS ? ". Hunting isn't allowed in most national parks, so check this park's rules." : "";
    return { headline: `Mapped as public (PAD-US), ${ACCESS_PHRASE[unit.access]}`, detail: `${where}${parkNote}` };
  }
  if (unit.managerKind === "tribal") {
    return { headline: "Mapped as tribal land (PAD-US)", detail: `${where}. Tribal rules and permits apply.` };
  }
  if (unit.managerKind === "private") {
    return {
      headline: `Mapped as protected land with a private or nonprofit owner (PAD-US), ${ACCESS_PHRASE[unit.access]}`,
      detail: where,
    };
  }
  return { headline: `Mapped in PAD-US, ${ACCESS_PHRASE[unit.access]}`, detail: where };
}
