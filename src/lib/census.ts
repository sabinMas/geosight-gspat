import { Coordinates, GeodataResult } from "@/types";
import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { fetchEurostatDemographics, supportsEurostatCountry } from "@/lib/eurostat";
import { isInUsTerritory } from "@/lib/us-territory";

type FccAreaResponse = {
  results?: Array<{
    county_fips?: string;
    county_name?: string;
    state_code?: string;
    state_fips?: string;
  }>;
};

type CensusRow = [string, string, string, string, string, string];

type NominatimReverseResponse = {
  address?: {
    country_code?: string;
    country?: string;
  };
};

type WorldBankIndicatorResponse = [
  { page?: number; total?: number },
  Array<{
    value?: number | null;
    date?: string;
    countryiso3code?: string;
  }>?,
];

function parseNullableNumber(value: string | undefined) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isLikelyUsCoordinate(coords: Coordinates) {
  return isInUsTerritory(coords.lat, coords.lng);
}

async function reverseGeocodeCountry(coords: Coordinates) {
  const response = await fetchWithTimeout(
    `https://nominatim.openstreetmap.org/reverse?lat=${coords.lat}&lon=${coords.lng}&format=jsonv2&zoom=3&addressdetails=1`,
    {
      headers: {
        "Accept-Language": "en",
      "User-Agent": "GeoSight geospatial",
      },
      next: { revalidate: 60 * 60 * 24 },
    },
    EXTERNAL_TIMEOUTS.standard,
  );

  if (!response.ok) {
    throw new Error("Reverse geocode failed.");
  }

  const payload = (await response.json()) as NominatimReverseResponse;
  const countryCode = payload.address?.country_code?.toUpperCase() ?? null;
  const countryName = payload.address?.country ?? null;

  if (!countryCode || !countryName) {
    return null;
  }

  return { countryCode, countryName };
}

async function fetchWorldBankIndicator(countryIso2: string, indicator: string) {
  const response = await fetchWithTimeout(
    `https://api.worldbank.org/v2/country/${countryIso2}/indicator/${indicator}?format=json&mrv=1&per_page=1`,
    {
      next: { revalidate: 60 * 60 * 24 },
    },
    EXTERNAL_TIMEOUTS.fast,
  );

  if (!response.ok) {
    throw new Error(`World Bank indicator lookup failed for ${indicator}.`);
  }

  const payload = (await response.json()) as WorldBankIndicatorResponse;
  const value = payload[1]?.[0]?.value;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

async function fetchGlobalDemographics(coords: Coordinates): Promise<GeodataResult["demographics"]> {
  try {
    const country = await reverseGeocodeCountry(coords);
    if (!country) {
      return {
        countyName: null,
        stateCode: null,
        population: null,
        medianHouseholdIncome: null,
        medianHomeValue: null,
        geographicGranularity: "country",
        populationReferenceYear: null,
        incomeReferenceYear: null,
        incomeDefinition: null,
      };
    }

    if (supportsEurostatCountry(country.countryCode)) {
      return fetchEurostatDemographics(country.countryCode, country.countryName, coords);
    }

    const [population, gniPerCapita] = await Promise.all([
      fetchWorldBankIndicator(country.countryCode, "SP.POP.TOTL").catch(() => null),
      fetchWorldBankIndicator(country.countryCode, "NY.GNP.PCAP.CD").catch(() => null),
    ]);

    return {
      countyName: country.countryName,
      stateCode: country.countryCode,
      population,
      medianHouseholdIncome: gniPerCapita,
      medianHomeValue: null,
      geographicGranularity: "country",
      populationReferenceYear: null,
      incomeReferenceYear: null,
      incomeDefinition: gniPerCapita ? "World Bank GNI per capita" : null,
    };
  } catch {
    return {
      countyName: null,
      stateCode: null,
      population: null,
      medianHouseholdIncome: null,
      medianHomeValue: null,
      geographicGranularity: "country",
      populationReferenceYear: null,
      incomeReferenceYear: null,
      incomeDefinition: null,
    };
  }
}

type CensusGeocoderResponse = {
  result?: {
    geographies?: Record<
      string,
      Array<{ STATE?: string; COUNTY?: string; NAME?: string; BASENAME?: string }>
    >;
  };
};

type UsCounty = {
  countyFips: string | null;
  stateFips: string | null;
  stateCode: string | null;
  countyName: string | null;
};

const STATE_FIPS_TO_CODE: Record<string, string> = {
  "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", "10": "DE",
  "11": "DC", "12": "FL", "13": "GA", "15": "HI", "16": "ID", "17": "IL", "18": "IN", "19": "IA",
  "20": "KS", "21": "KY", "22": "LA", "23": "ME", "24": "MD", "25": "MA", "26": "MI", "27": "MN",
  "28": "MS", "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH", "34": "NJ", "35": "NM",
  "36": "NY", "37": "NC", "38": "ND", "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI",
  "45": "SC", "46": "SD", "47": "TN", "48": "TX", "49": "UT", "50": "VT", "51": "VA", "53": "WA",
  "54": "WV", "55": "WI", "56": "WY", "60": "AS", "66": "GU", "69": "MP", "72": "PR", "78": "VI",
};

/**
 * US Census Geocoder: official county and state for a point. Returns null
 * when the point is outside the US, throws when the service can't answer.
 */
async function lookupCountyViaCensusGeocoder(coords: Coordinates): Promise<UsCounty | null> {
  const url = new URL("https://geocoding.geo.census.gov/geocoder/geographies/coordinates");
  url.searchParams.set("x", String(coords.lng));
  url.searchParams.set("y", String(coords.lat));
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("layers", "Counties");
  url.searchParams.set("format", "json");

  const response = await fetchWithTimeout(
    url.toString(),
    { next: { revalidate: 60 * 60 * 24 } },
    EXTERNAL_TIMEOUTS.standard,
  );
  if (!response.ok) {
    throw new Error(`Census geocoder failed (${response.status}).`);
  }
  const data = (await response.json()) as CensusGeocoderResponse;
  const geographies = data.result?.geographies;
  if (!geographies) {
    throw new Error("Census geocoder returned no geographies.");
  }
  const county = geographies.Counties?.[0];
  if (!county?.STATE) {
    return null;
  }
  return {
    countyFips: county.COUNTY ?? null,
    stateFips: county.STATE,
    stateCode: STATE_FIPS_TO_CODE[county.STATE] ?? null,
    countyName: county.NAME ?? county.BASENAME ?? null,
  };
}

async function lookupCountyViaFcc(coords: Coordinates): Promise<UsCounty | null> {
  const response = await fetchWithTimeout(
    `https://geo.fcc.gov/api/census/area?lat=${coords.lat}&lon=${coords.lng}&format=json`,
    { next: { revalidate: 60 * 60 * 24 } },
    EXTERNAL_TIMEOUTS.fast,
  );
  if (!response.ok) {
    throw new Error("FCC county lookup failed.");
  }
  const data = (await response.json()) as FccAreaResponse;
  const county = data.results?.[0];
  if (!county) {
    return null;
  }
  return {
    countyFips: county.county_fips?.slice(-3) ?? null,
    stateFips: county.state_fips ?? null,
    stateCode: county.state_code ?? null,
    countyName: county.county_name ?? null,
  };
}

type NwsPointResponse = {
  properties?: {
    county?: string | null;
    relativeLocation?: { properties?: { state?: string | null } };
  };
};

const STATE_CODE_TO_FIPS = Object.fromEntries(
  Object.entries(STATE_FIPS_TO_CODE).map(([fips, code]) => [code, fips]),
) as Record<string, string>;

/**
 * NWS point metadata names the county zone (for example ".../zones/county/WAC053"),
 * which carries the state and county FIPS. It is the same service the weather
 * alerts use, so it is a good second source when the Census geocoder is slow.
 */
async function lookupCountyViaNws(coords: Coordinates): Promise<UsCounty | null> {
  const response = await fetchWithTimeout(
    `https://api.weather.gov/points/${coords.lat.toFixed(4)},${coords.lng.toFixed(4)}`,
    {
      headers: {
        Accept: "application/geo+json",
        "User-Agent": "GeoSight/1.0 (geosight-gspat.vercel.app)",
      },
      next: { revalidate: 60 * 60 * 24 },
    },
    EXTERNAL_TIMEOUTS.fast,
  );
  if (response.status === 404) {
    // Outside NWS coverage, so not a US point.
    return null;
  }
  if (!response.ok) {
    throw new Error(`NWS point lookup failed (${response.status}).`);
  }
  const data = (await response.json()) as NwsPointResponse;
  const zone = data.properties?.county?.split("/").pop() ?? "";
  const match = /^([A-Z]{2})C(\d{3})$/.exec(zone);
  const stateCode = match?.[1] ?? data.properties?.relativeLocation?.properties?.state ?? null;
  if (!stateCode) {
    return null;
  }
  return {
    countyFips: match?.[2] ?? null,
    stateFips: STATE_CODE_TO_FIPS[stateCode] ?? null,
    stateCode,
    countyName: null,
  };
}

async function lookupUsCounty(coords: Coordinates): Promise<UsCounty | null> {
  // Ask the Census geocoder and NWS at the same time and take the first
  // complete answer, so one slow service doesn't cost the brief its state.
  const [census, nws] = await Promise.allSettled([
    lookupCountyViaCensusGeocoder(coords),
    lookupCountyViaNws(coords),
  ]);
  const censusValue = census.status === "fulfilled" ? census.value : null;
  const nwsValue = nws.status === "fulfilled" ? nws.value : null;
  if (censusValue?.stateCode) return censusValue;
  if (nwsValue?.stateCode) return nwsValue;

  for (const [name, result] of [["Census", census], ["NWS", nws]] as const) {
    if (result.status === "rejected") {
      console.warn(
        `[census] ${name} county lookup failed.`,
        result.reason instanceof Error ? result.reason.message : result.reason,
      );
    }
  }

  if (census.status === "fulfilled" || nws.status === "fulfilled") {
    // At least one service answered and found no US county.
    return null;
  }
  return lookupCountyViaFcc(coords);
}

export async function fetchCountyDemographics(
  coords: Coordinates,
): Promise<GeodataResult["demographics"]> {
  if (!isLikelyUsCoordinate(coords)) {
    return fetchGlobalDemographics(coords);
  }

  const county = await lookupUsCounty(coords);
  if (!county) {
    // Inside the rough US box but not in a US county: Canada, Mexico, sea.
    return fetchGlobalDemographics(coords);
  }
  const countyFips = county.countyFips;
  const stateCode = county.stateCode;
  const stateFips = county.stateFips;

  if (!countyFips || !stateFips) {
    return {
      countyName: county.countyName,
      stateCode: stateCode ?? null,
      population: null,
      medianHouseholdIncome: null,
      medianHomeValue: null,
      geographicGranularity: "county",
      populationReferenceYear: null,
      incomeReferenceYear: null,
      incomeDefinition: null,
    };
  }

  const countyOnly: GeodataResult["demographics"] = {
    countyName: county.countyName,
    stateCode: stateCode ?? null,
    population: null,
    medianHouseholdIncome: null,
    medianHomeValue: null,
    geographicGranularity: "county",
    populationReferenceYear: null,
    incomeReferenceYear: null,
    incomeDefinition: null,
  };

  const acsUrl = new URL("https://api.census.gov/data/2022/acs/acs5");
  acsUrl.searchParams.set("get", "NAME,B01003_001E,B19013_001E,B25077_001E");
  acsUrl.searchParams.set("for", `county:${countyFips}`);
  acsUrl.searchParams.set("in", `state:${stateFips}`);
  if (process.env.CENSUS_API_KEY) {
    acsUrl.searchParams.set("key", process.env.CENSUS_API_KEY);
  }

  let censusResponse: Response;
  try {
    censusResponse = await fetchWithTimeout(
      acsUrl.toString(),
      {
        next: { revalidate: 60 * 60 * 24 },
      },
      EXTERNAL_TIMEOUTS.fast,
    );
  } catch (error) {
    console.warn("[census] ACS request failed.", error instanceof Error ? error.message : error);
    return countyOnly;
  }

  if (!censusResponse.ok) {
    // Keep the county and state so the app still knows it is in the US.
    console.warn(`[census] ACS lookup failed (${censusResponse.status}).`);
    return countyOnly;
  }

  // Without a key the ACS API can answer 200 with an HTML page instead of JSON.
  let censusData: [CensusRow, CensusRow?];
  try {
    censusData = (await censusResponse.json()) as [CensusRow, CensusRow?];
  } catch {
    console.warn("[census] ACS returned something other than JSON.");
    return countyOnly;
  }
  const row = censusData[1];

  return {
    countyName: row?.[0] ?? county.countyName,
    stateCode: stateCode ?? null,
    population: parseNullableNumber(row?.[1]),
    medianHouseholdIncome: parseNullableNumber(row?.[2]),
    medianHomeValue: parseNullableNumber(row?.[3]),
    geographicGranularity: "county",
    populationReferenceYear: 2022,
    incomeReferenceYear: 2022,
    incomeDefinition: "ACS 5-year median household income",
  };
}
