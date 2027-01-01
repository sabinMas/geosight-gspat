/**
 * Asks the real USGS service, so it is kept out of the normal unit tests:
 *   npx jest --ci --testMatch '<rootDir>/tests/live/**' --testTimeout 30000
 */
import { getNearbyGroundwaterWells } from "@/lib/groundwater";
import { getNearbyStreamGauges } from "@/lib/water";

const log = (line: string) => process.stdout.write(`${line}\n`);

// Each spot is beside a long-running USGS gauge that reports all year.
const rivers: Array<[string, number, number, string]> = [
  ["Green River near Auburn, WA", 47.3123, -122.2035, "12113000"],
  ["Potomac River near Washington, DC", 38.9498, -77.1276, "01646500"],
  ["Colorado River at Lees Ferry, AZ", 36.8647, -111.5876, "09380000"],
  ["Mississippi River at St. Louis, MO", 38.629, -90.1798, "07010000"],
  ["Sacramento River at Freeport, CA", 38.4561, -121.5003, "11447650"],
  ["Butte Creek near Chico, CA", 39.726, -121.709, "11390000"],
  ["Hudson River at Green Island, NY", 42.7522, -73.6894, "01358000"],
];

it("finds a named gauge with a current flow on each river", async () => {
  const missing: string[] = [];
  for (const [river, lat, lng, siteNumber] of rivers) {
    const started = Date.now();
    const gauges = await getNearbyStreamGauges(lat, lng);
    const gauge = gauges.find((candidate) => candidate.siteNumber === siteNumber);
    log(`${river}: ${gauge?.dischargeCfs ?? "unknown"} cfs, ${gauges.length} gauges, ${Date.now() - started} ms`);
    if (!gauge || gauge.siteName.startsWith("USGS gauge")) missing.push(river);
    else if (gauge.dischargeCfs === null) missing.push(`${river} (flow unknown)`);
  }
  // One gauge can be down for repairs. Two at once means the source changed.
  expect(missing.length).toBeLessThan(2);
});

it("gets groundwater levels", async () => {
  const started = Date.now();
  const { wellCount, nearestWell } = await getNearbyGroundwaterWells({ lat: 38.9498, lng: -77.1276 });
  log(`Groundwater near Washington, DC: ${wellCount} wells, ${Date.now() - started} ms, ${JSON.stringify(nearestWell)}`);
  expect(wellCount).toBeGreaterThan(0);
});
