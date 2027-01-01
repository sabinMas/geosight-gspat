/**
 * Asks the real USGS service, so it is kept out of the normal unit tests:
 *   npx jest --ci --testMatch '<rootDir>/tests/live/**' --testTimeout 60000
 */
import { getNearbyGroundwaterWells } from "@/lib/groundwater";
import { USGS_WATER_API } from "@/lib/usgs-water-api";
import { getNearbyStreamGauges } from "@/lib/water";

// Each spot is beside a long-running USGS gauge.
const rivers: Array<[string, number, number, string]> = [
  ["Green River near Auburn, WA", 47.3123, -122.2035, "12113000"],
  ["Potomac River near Washington, DC", 38.9498, -77.1276, "01646500"],
  ["Colorado River at Lees Ferry, AZ", 36.8647, -111.5876, "09380000"],
  ["Mississippi River at St. Louis, MO", 38.629, -90.1798, "07010000"],
  ["Sacramento River at Freeport, CA", 38.4561, -121.5003, "11447650"],
  ["Butte Creek near Chico, CA", 39.726, -121.709, "11390000"],
  ["Hudson River at Green Island, NY", 42.7522, -73.6894, "01358000"],
  ["Yukon River at Pilot Station, AK", 61.9338, -162.8829, "15565447"],
];

const log = (line: string) => process.stdout.write(`${line}\n`);

it("shows what USGS sends and the hourly limit", async () => {
  for (const path of [
    "latest-continuous/items?f=json&bbox=-121.9,39.5,-121.5,39.9&parameter_code=00060&time=P7D&limit=3",
    "latest-continuous/items?f=json&bbox=-121.9,39.5,-121.5,39.9&parameter_code=00060&limit=50",
    "monitoring-locations/items?f=json&id=USGS-11390000,USGS-01646500&limit=2",
  ]) {
    const started = Date.now();
    const response = await fetch(`${USGS_WATER_API}/${path}`);
    log(`${path} -> ${response.status} in ${Date.now() - started} ms, limit ${response.headers.get("x-ratelimit-limit")}, left ${response.headers.get("x-ratelimit-remaining")}`);
    log((await response.text()).slice(0, 2500));
  }
});

it.each(rivers)("%s has a gauge with a flow", async (name, lat, lng, siteNumber) => {
  const started = Date.now();
  const gauges = await getNearbyStreamGauges(lat, lng);
  log(`${name}: ${gauges.length} gauges in ${Date.now() - started} ms, ${gauges.filter((g) => g.dischargeCfs === null).length} unknown; nearest ${JSON.stringify(gauges.slice(0, 3))}`);
  log(`   expected: ${JSON.stringify(gauges.find((gauge) => gauge.siteNumber === siteNumber))}`);
});

it("EXPLORE old boxes", async () => {
  const limits = await fetch(`${USGS_WATER_API}/latest-continuous/items?f=json&limit=1&monitoring_location_id=USGS-01646500&parameter_code=00060`);
  log(JSON.stringify([...limits.headers]));
  for (const [name, lat, lng] of [rivers[0], rivers[1], rivers[3]]) {
    try {
      const box = await fetch(
        `https://waterservices.usgs.gov/nwis/iv/?format=json&bBox=${[lng - 0.5, lat - 0.5, lng + 0.5, lat + 0.5].map((d) => d.toFixed(4)).join(",")}&parameterCd=00060&siteType=ST&siteStatus=active`,
      );
      const now = await getNearbyStreamGauges(lat, lng, 1000);
      const ids = new Set(now.map((gauge) => gauge.siteNumber));
      const series = (await box.json()).value.timeSeries.map((s: any) => [s.sourceInfo.siteCode[0].value, s.sourceInfo.siteName, s.values.map((v: any) => v.value[0]?.dateTime + "=" + v.value[0]?.value).join("|")]);
      const old = new Set(series.map((s: string[]) => s[0]));
      log(`${name}: old ${series.length} series ${old.size} sites; new ${ids.size}; only old: ${JSON.stringify(series.filter((s: string[]) => !ids.has(s[0])))}; only new: ${JSON.stringify(now.filter((g) => !old.has(g.siteNumber)).map((g) => [g.siteNumber, g.siteName, g.dischargeCfs]))}`);
    } catch (error) { log(`${name}: ${String(error)}`); }
  }
}, 100000);

it("EXPLORE groundwater timing", async () => {
  const start = new Date(Date.now() - 30 * 864e5).toISOString();
  for (const [name, lat, lng] of rivers.slice(0, 4)) {
    const bbox = [lng - 0.5, lat - 0.5, lng + 0.5, lat + 0.5].map((d) => d.toFixed(4)).join(",");
    for (const [label, url] of [
      ["v0 sorted", `https://api.waterdata.usgs.gov/ogcapi/v0/collections/field-measurements/items?bbox=${bbox}&parameter_code=72019&time=${start}/..&sortby=-time&limit=200`],
      ["v1 sorted", `${USGS_WATER_API}/field-measurements/items?f=json&bbox=${bbox}&parameter_code=72019&time=P30D&sortby=-time&limit=200`],
      ["v1 latest", `${USGS_WATER_API}/latest-field-measurements/items?f=json&bbox=${bbox}&parameter_code=72019&time=P30D&limit=200`],
    ]) {
      const t = Date.now();
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
        const text = await r.text();
        log(`${name} ${label}: ${r.status} ${Date.now() - t} ms, ${(JSON.parse(text).features ?? []).length} rows; ${text.slice(0, 700)}`);
      } catch (error) { log(`${name} ${label}: ${Date.now() - t} ms ${String(error)}`); }
    }
  }
}, 250000);
