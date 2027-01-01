/** Long geocoder names list every county and country; the first part is enough for a tab. */
function shortPlace(name: string): string {
  const parts = name.split(",").map((part) => part.trim()).filter(Boolean);
  // "123, Main Street, Kent": a house number alone isn't a name. A pair of
  // coordinates isn't either, so keep both halves.
  return /^-?[\d.]+[a-z]?$/i.test(parts[0] ?? "") ? parts.slice(0, 2).join(", ") : parts[0] ?? "";
}

/** The browser tab's title for the map, so several open places can be told apart. */
export function explorePageTitle(place: { location?: string; lat?: string; lng?: string }): string {
  const named = shortPlace(place.location ?? "");
  if (named) return `${named} | GeoSight`;
  const lat = Number(place.lat);
  const lng = Number(place.lng);
  if (place.lat && place.lng && Number.isFinite(lat) && Number.isFinite(lng)) {
    return `${lat.toFixed(4)}, ${lng.toFixed(4)} | GeoSight`;
  }
  return "Map | GeoSight";
}
