import type { Metadata } from "next";
import { ExploreProvider } from "@/components/Explore/ExploreProvider";
import { ExploreWorkspace } from "@/components/Explore/ExploreWorkspace";
import { parseAppMode } from "@/lib/app-mode";
import { explorePageTitle } from "@/lib/page-title";
import { getExplorerLensById, resolveLensId } from "@/lib/explorer-lenses";
import { ExploreInitState } from "@/types";
import { parseCoordinate } from "@/lib/request-guards";

type SearchParams = Record<string, string | string[] | undefined>;

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams?: Promise<SearchParams>;
}): Promise<Metadata> {
  const params = (await searchParams) ?? {};
  return {
    title: explorePageTitle({
      location: firstValue(params.location),
      lat: firstValue(params.lat),
      lng: firstValue(params.lng),
    }),
  };
}

export default async function ExplorePage({
  searchParams,
}: {
  searchParams?: Promise<SearchParams>;
}) {
  const params = (await searchParams) ?? {};

  const rawLat = firstValue(params.lat);
  const rawLng = firstValue(params.lng);

  const lensId = resolveLensId(firstValue(params.lens));
  // If no explicit profile= param, resolve profile from the lens ID so explorer
  // lenses (e.g. trail-scout → hiking) initialise the correct profile and
  // evidence tray signals on first load.
  const profileId =
    firstValue(params.profile) ??
    (lensId ? getExplorerLensById(lensId)?.profileId : undefined);

  const initialState: ExploreInitState = {
    demoScenarioId: firstValue(params.demo),
    profileId,
    locationQuery: firstValue(params.location),
    lat: parseCoordinate(rawLat ?? null) ?? undefined,
    lng: parseCoordinate(rawLng ?? null) ?? undefined,
    entrySource: (firstValue(params.entrySource) as ExploreInitState["entrySource"]) ?? "direct",
    appMode: parseAppMode(firstValue(params.mode) ?? null),
    lensId,
    mapView: parseMapView(firstValue(params.view)),
  };

  return (
    <ExploreProvider initialState={initialState}>
      <ExploreWorkspace />
    </ExploreProvider>
  );
}

function parseMapView(value: string | undefined): "2d" | "3d" | undefined {
  return value === "2d" || value === "3d" ? value : undefined;
}
