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

it("old service, for comparison", async () => {
  const response = await fetch(
    `https://waterservices.usgs.gov/nwis/iv/?format=json&parameterCd=00060&sites=${rivers.map((river) => river[3]).join(",")}`,
  );
  log(`old service ${response.status}`);
  const body = await response.json();
  for (const series of body.value.timeSeries) {
    log(`   ${series.sourceInfo.siteCode[0].value} ${series.sourceInfo.siteName}: ${JSON.stringify(series.values.map((v: { value: unknown[] }) => v.value[0]))}`);
  }
  for (const [name, lat, lng] of rivers.slice(0, 5)) {
    const box = await fetch(
      `https://waterservices.usgs.gov/nwis/iv/?format=json&bBox=${[lng - 0.5, lat - 0.5, lng + 0.5, lat + 0.5].map((d) => d.toFixed(4)).join(",")}&parameterCd=00060&siteType=ST&siteStatus=active`,
    );
    const series = box.ok ? (await box.json()).value.timeSeries : [];
    const stale = series.filter((s: { values: Array<{ value: Array<{ dateTime: string }> }> }) => Date.now() - Date.parse(s.values[0]?.value[0]?.dateTime ?? "") > 7 * 864e5).length;
    log(`   old box ${name}: ${box.status}, ${series.length} series, ${stale} older than 7 days`);
  }
});

it("groundwater", async () => {
  for (const [name, lat, lng] of rivers.slice(0, 5)) {
    const started = Date.now();
    const result = await getNearbyGroundwaterWells({ lat, lng });
    log(`${name}: ${result.wellCount} wells in ${Date.now() - started} ms ${JSON.stringify(result.nearestWell)}`);
  }
  const old = await fetch("https://waterservices.usgs.gov/nwis/gwlevels/?format=json&bBox=-122,38,-121,39&siteType=GW&period=P30D&siteStatus=active", { redirect: "manual" });
  log(`old gwlevels ${old.status} ${old.headers.get("location")} ${(await old.text()).slice(0, 200)}`);
});
