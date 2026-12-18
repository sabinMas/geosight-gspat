import type { Coordinates } from "@/types";
import { toMgrsString, toUtmCoordinate } from "@/lib/geospatial";

export interface SpotFormat {
  label: string;
  value: string;
}

/** The spot in the formats GPS units and paper maps take: decimal degrees, UTM and MGRS. */
export function spotFormats(coords: Coordinates): SpotFormat[] {
  const formats: SpotFormat[] = [{ label: "Lat, long", value: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}` }];
  const utm = toUtmCoordinate(coords);
  if (utm) {
    formats.push({
      label: "UTM",
      value: `${utm.zoneNumber}${utm.zoneLetter} ${Math.round(utm.easting)}E ${Math.round(utm.northing)}N`,
    });
  }
  const mgrs = toMgrsString(coords);
  if (mgrs) formats.push({ label: "MGRS", value: mgrs });
  return formats;
}
