"use client";

import dynamic from "next/dynamic";
import { ReactNode } from "react";
import { ChatPanel } from "@/components/Analysis/ChatPanel";
import { ActiveLocationCard } from "@/components/Explore/ActiveLocationCard";
import { CardSkeleton } from "@/components/Explore/CardSkeleton";
import { AnalysisTrendsPanel } from "@/components/Results/AnalysisTrendsPanel";
import { NearbyPlacesList } from "@/components/Results/NearbyPlacesList";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatePanel } from "@/components/Status/StatePanel";
import { useExploreData } from "@/hooks/useExploreData";
import { useExploreState } from "@/hooks/useExploreState";
import { getExplorerLensById, lensNameFor } from "@/lib/explorer-lenses";
import { WORKSPACE_CARD_MAP } from "@/lib/workspace-cards";
import { WorkspaceCardId } from "@/types";

// Cards load on demand: only the ones a lens shows get downloaded, which keeps
// recharts and the rest of the card code out of the first /explore load.
// next/dynamic must be called at the top level with a literal import() for
// Next to split and preload each card, so each one is spelled out.
const ImageUpload = dynamic(() => import("@/components/Analysis/ImageUpload").then((m) => m.ImageUpload), {
  loading: () => <CardSkeleton />,
});
const LandClassifier = dynamic(() => import("@/components/Analysis/LandClassifier").then((m) => m.LandClassifier), {
  loading: () => <CardSkeleton />,
});
const AirQualityCard = dynamic(() => import("@/components/Explore/AirQualityCard").then((m) => m.AirQualityCard), {
  loading: () => <CardSkeleton />,
});
const BroadbandCard = dynamic(() => import("@/components/Explore/BroadbandCard").then((m) => m.BroadbandCard), {
  loading: () => <CardSkeleton />,
});
const ClimateHistoryCard = dynamic(() => import("@/components/Explore/ClimateHistoryCard").then((m) => m.ClimateHistoryCard), {
  loading: () => <CardSkeleton />,
});
const ContaminationRiskCard = dynamic(() => import("@/components/Explore/ContaminationRiskCard").then((m) => m.ContaminationRiskCard), {
  loading: () => <CardSkeleton />,
});
const DataDiscoveryCard = dynamic(() => import("@/components/Explore/DataDiscoveryCard").then((m) => m.DataDiscoveryCard), {
  loading: () => <CardSkeleton />,
});
const DemographicsCard = dynamic(() => import("@/components/Explore/DemographicsCard").then((m) => m.DemographicsCard), {
  loading: () => <CardSkeleton />,
});
const EarthquakeHistoryCard = dynamic(() => import("@/components/Explore/EarthquakeHistoryCard").then((m) => m.EarthquakeHistoryCard), {
  loading: () => <CardSkeleton />,
});
const FireHistoryCard = dynamic(() => import("@/components/Explore/FireHistoryCard").then((m) => m.FireHistoryCard), {
  loading: () => <CardSkeleton />,
});
const CoolingWaterCard = dynamic(() => import("@/components/Explore/CoolingWaterCard").then((m) => m.CoolingWaterCard), {
  loading: () => <CardSkeleton />,
});
const FloodRiskCard = dynamic(() => import("@/components/Explore/FloodRiskCard").then((m) => m.FloodRiskCard), {
  loading: () => <CardSkeleton />,
});
const GroundwaterCard = dynamic(() => import("@/components/Explore/GroundwaterCard").then((m) => m.GroundwaterCard), {
  loading: () => <CardSkeleton />,
});
const DisasterAlertsCard = dynamic(() => import("@/components/Explore/DisasterAlertsCard").then((m) => m.DisasterAlertsCard), {
  loading: () => <CardSkeleton />,
});
const WildfireRiskCard = dynamic(() => import("@/components/Explore/WildfireRiskCard").then((m) => m.WildfireRiskCard), {
  loading: () => <CardSkeleton />,
});
const ThermalLoadCard = dynamic(() => import("@/components/Explore/ThermalLoadCard").then((m) => m.ThermalLoadCard), {
  loading: () => <CardSkeleton />,
});
const StreamGaugeCard = dynamic(() => import("@/components/Explore/StreamGaugeCard").then((m) => m.StreamGaugeCard), {
  loading: () => <CardSkeleton />,
});
const SolarResourceCard = dynamic(() => import("@/components/Explore/SolarResourceCard").then((m) => m.SolarResourceCard), {
  loading: () => <CardSkeleton />,
});
const DroughtRiskCard = dynamic(() => import("@/components/Explore/DroughtRiskCard").then((m) => m.DroughtRiskCard), {
  loading: () => <CardSkeleton />,
});
const HazardCard = dynamic(() => import("@/components/Explore/HazardCard").then((m) => m.HazardCard), {
  loading: () => <CardSkeleton />,
});
const InfrastructureAccessCard = dynamic(() => import("@/components/Explore/InfrastructureAccessCard").then((m) => m.InfrastructureAccessCard), {
  loading: () => <CardSkeleton />,
});
const LocalAccessCard = dynamic(() => import("@/components/Explore/LocalAccessCard").then((m) => m.LocalAccessCard), {
  loading: () => <CardSkeleton />,
});
const SiteReadinessCard = dynamic(() => import("@/components/Explore/SiteReadinessCard").then((m) => m.SiteReadinessCard), {
  loading: () => <CardSkeleton />,
});
const MultiHazardResilienceCard = dynamic(() => import("@/components/Explore/MultiHazardResilienceCard").then((m) => m.MultiHazardResilienceCard), {
  loading: () => <CardSkeleton />,
});
const ResilienceScoreCard = dynamic(() => import("@/components/Explore/ResilienceScoreCard").then((m) => m.ResilienceScoreCard), {
  loading: () => <CardSkeleton />,
});
const HazardDetailsCard = dynamic(() => import("@/components/Explore/HazardDetailsCard").then((m) => m.HazardDetailsCard), {
  loading: () => <CardSkeleton />,
});
const OutdoorFitCard = dynamic(() => import("@/components/Explore/OutdoorFitCard").then((m) => m.OutdoorFitCard), {
  loading: () => <CardSkeleton />,
});
const SeismicDesignCard = dynamic(() => import("@/components/Explore/SeismicDesignCard").then((m) => m.SeismicDesignCard), {
  loading: () => <CardSkeleton />,
});
const SoilProfileCard = dynamic(() => import("@/components/Explore/SoilProfileCard").then((m) => m.SoilProfileCard), {
  loading: () => <CardSkeleton />,
});
const SourceAwarenessCard = dynamic(() => import("@/components/Explore/SourceAwarenessCard").then((m) => m.SourceAwarenessCard), {
  loading: () => <CardSkeleton />,
});
const TripSummaryCard = dynamic(() => import("@/components/Explore/TripSummaryCard").then((m) => m.TripSummaryCard), {
  loading: () => <CardSkeleton />,
});
const NpsTrailsCard = dynamic(() => import("@/components/Explore/NpsTrailsCard").then((m) => m.NpsTrailsCard), {
  loading: () => <CardSkeleton />,
});
const TerrainExportCard = dynamic(() => import("@/components/Explore/TerrainExportCard").then((m) => m.TerrainExportCard), {
  loading: () => <CardSkeleton />,
});
const RoutePlannerCard = dynamic(() => import("@/components/Explore/RoutePlannerCard").then((m) => m.RoutePlannerCard), {
  loading: () => <CardSkeleton />,
});
const WeatherForecastCard = dynamic(() => import("@/components/Explore/WeatherForecastCard").then((m) => m.WeatherForecastCard), {
  loading: () => <CardSkeleton />,
});
const CompareTable = dynamic(() => import("@/components/Scoring/CompareTable").then((m) => m.CompareTable), {
  loading: () => <CardSkeleton />,
});
const FactorBreakdown = dynamic(() => import("@/components/Scoring/FactorBreakdown").then((m) => m.FactorBreakdown), {
  loading: () => <CardSkeleton />,
});
const ScoreCard = dynamic(() => import("@/components/Scoring/ScoreCard").then((m) => m.ScoreCard), {
  loading: () => <CardSkeleton />,
});
const ElevationProfile = dynamic(() => import("@/components/Terrain/ElevationProfile").then((m) => m.ElevationProfile), {
  loading: () => <CardSkeleton />,
});
const TerrainViewer = dynamic(() => import("@/components/Terrain/TerrainViewer").then((m) => m.TerrainViewer), {
  loading: () => <CardSkeleton />,
});

type ExploreStateValue = ReturnType<typeof useExploreState>;
type ExploreDataValue = ReturnType<typeof useExploreData>;

interface SharedPanelProps {
  cardId: WorkspaceCardId;
  state: ExploreStateValue;
  data: ExploreDataValue;
  onOpenCard: (cardId: WorkspaceCardId) => void;
}

interface PrimaryPanelProps extends SharedPanelProps {
  headerContent: ReactNode;
  onSaveCurrentSite: () => void;
}

function WorkspaceCardPlaceholder({
  cardId,
  detail,
}: {
  cardId: WorkspaceCardId;
  detail: string;
}) {
  const card = WORKSPACE_CARD_MAP[cardId];

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="eyebrow">Supporting view</div>
        <CardTitle>{card.title}</CardTitle>
        <p className="max-w-3xl text-sm leading-6 text-[var(--muted-foreground)]">{card.summary}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <StatePanel
          tone="partial"
          eyebrow="Card status"
          title={`${card.title} is waiting on supporting inputs`}
          description={detail}
          compact
        />
        <div className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4">
          <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
            What this view answers
          </div>
          <p className="mt-2 text-sm leading-6 text-[var(--foreground)]">{card.questionAnswered}</p>
          <div className="mt-4 text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
            Next best moves
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {card.compactActions.map((action) => (
              <span
                key={action}
                className="rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-raised)] px-3 py-1 text-xs text-[var(--muted-foreground)]"
              >
                {action}
              </span>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function getDataDependencyPlaceholder(
  cardId: WorkspaceCardId,
  state: ExploreStateValue,
  data: ExploreDataValue,
) {
  const locationLabel =
    state.selectedLocationName && state.selectedLocationName !== "New focus"
      ? state.selectedLocationName
      : "this place";

  const scoreCards = new Set<WorkspaceCardId>(["score", "factor-breakdown"]);
  const geodataCards = new Set<WorkspaceCardId>([
    "source-awareness",
    "hazard-context",
    "climate-history",
    "broadband-context",
    "flood-risk",
    "cooling-water",
    "groundwater",
    "soil-profile",
    "seismic-design",
    "air-quality",
    "contamination-risk",
    "weather-forecast",
    "demographics-context",
    "outdoor-fit",
    "trip-summary",
    "local-access",
    "earthquake-history",
    "fire-history",
    "multi-hazard-resilience",
    "resilience-score",
    "site-readiness",
    "infrastructure-access",
    "hazard-details",
    "drought-risk",
    "disaster-alerts",
    "wildfire-risk",
    "thermal-load",
    "stream-gauges",
    "solar-resource",
    "nps-trails",
  ]);

  if (scoreCards.has(cardId) && !data.siteScore) {
    return (
      <WorkspaceCardPlaceholder
        cardId={cardId}
        detail={
          data.loading
            ? `GeoSight is still preparing the live score inputs for ${locationLabel}. This view will populate as soon as the current location analysis completes.`
            : `GeoSight does not have enough live scoring inputs for ${locationLabel} yet. Try re-running the location analysis or opening source awareness to inspect the coverage gap.`
        }
      />
    );
  }

  if (geodataCards.has(cardId) && !data.geodata) {
    if (data.loading) {
      return <CardSkeleton />;
    }

    return (
      <WorkspaceCardPlaceholder
        cardId={cardId}
        detail={
          `Live geodata is unavailable for ${locationLabel} right now, so GeoSight cannot populate this view yet. Try another region, rerun the search, or inspect the trust panel for provider status.`
        }
      />
    );
  }

  return null;
}

export function ExplorePrimaryPanel({
  cardId,
  state,
  data,
  headerContent,
  onSaveCurrentSite,
  onOpenCard,
}: PrimaryPanelProps) {
  if (cardId === "active-location") {
    return (
      <ActiveLocationCard
        geodata={data.geodata}
        loading={data.loading}
        error={data.error}
        locationName={state.selectedLocationName}
        lat={state.selectedPoint.lat}
        lng={state.selectedPoint.lng}
        profile={state.activeProfile}
        siteScore={data.siteScore}
        onSaveSite={onSaveCurrentSite}
        onOpenSources={() => onOpenCard("source-awareness")}
        showSourceDetailsCta={data.showSourcePrompt}
        showCompareCta={data.showComparePrompt}
        onOpenCompare={() => onOpenCard("compare")}
        analysisCapabilities={data.analysisCapabilities}
        capabilityAnalysisLoading={data.capabilityAnalysisLoading}
        capabilityAnalysisError={data.capabilityAnalysisError}
        capabilityAnalysisResult={data.capabilityAnalysisResult}
        onRunCapabilityAnalysis={data.runCapabilityAnalysis}
        onClearCapabilityAnalysis={data.clearCapabilityAnalysis}
      />
    );
  }

  if (cardId === "chat") {
    return (
      <ChatPanel
        session={data.chatSession}
        lensQuestions={state.activeLensId ? getExplorerLensById(state.activeLensId)?.questions : undefined}
        profile={state.activeProfile}
        location={state.selectedPoint}
        locationName={state.selectedLocationName}
        resultsMode={state.resultsMode}
        geodata={data.geodata}
        geodataLoading={data.loading}
        groundingFallbackSources={data.groundingFallbackSources}
        nearbyPlaces={data.places}
        nearbySource={data.nearbySource}
        dataTrends={data.locationTrends}
        imageSummary={state.imageSummary}
        classification={data.effectiveClassification}
        onQuestionAsked={data.handleQuestionIntent}
      />
    );
  }

  if (cardId === "results") {
    return state.resultsMode === "analysis" ? (
      <AnalysisTrendsPanel trends={data.locationTrends} headerContent={headerContent} />
    ) : (
      <NearbyPlacesList
        category={data.category}
        categories={data.categories}
        places={data.places}
        loading={data.nearbyLoading}
        error={data.nearbyError}
        source={data.nearbySource}
        onCategoryChange={data.setCategory}
        headerContent={headerContent}
      />
    );
  }

  return null;
}

export function ExploreWorkspacePanel({
  cardId,
  state,
  data,
  onOpenCard,
}: SharedPanelProps) {
  const lensName = lensNameFor(state.activeLensId, state.activeProfile.name);
  const dataDependencyPlaceholder = getDataDependencyPlaceholder(cardId, state, data);
  if (dataDependencyPlaceholder) {
    return dataDependencyPlaceholder;
  }

  switch (cardId) {
    case "score":
      return (
        <ScoreCard
          score={data.siteScore}
          title={`${lensName} score`}
          profile={state.activeProfile}
          onOpenDetails={() => onOpenCard("factor-breakdown")}
        />
      );
    case "factor-breakdown":
      return (
        <FactorBreakdown
          score={data.siteScore}
          title={`${lensName} factor breakdown`}
        />
      );
    case "compare":
      return data.sites.length >= 2 ? (
        <CompareTable
          sites={data.sites}
          title={`${lensName} comparison`}
          emptyMessage={"Save two places to compare them here."}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Comparison</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-[var(--muted-foreground)]">
            Save at least two sites to unlock side-by-side comparison.
          </CardContent>
        </Card>
      );
    case "terrain-viewer":
      return (
        <TerrainViewer
          exaggeration={state.terrainExaggeration}
          onExaggerationChange={state.setTerrainExaggeration}
        />
      );
    case "elevation-profile":
      return (
        <ElevationProfile
          center={state.selectedPoint}
          region={state.selectedRegion}
          locationName={state.selectedLocationName}
        />
      );
    case "image-upload":
      return (
        <ImageUpload
          previewUrl={state.previewUrl}
          onClassify={(summary, buckets, nextPreviewUrl) => {
            state.setImageSummary(summary);
            state.setUploadedClassification(buckets);
            state.setPreviewUrl(nextPreviewUrl);
          }}
        />
      );
    case "land-classifier":
      return <LandClassifier results={data.effectiveClassification} />;
    case "source-awareness":
      return <SourceAwarenessCard geodata={data.geodata} />;
    case "hazard-context":
      return <HazardCard geodata={data.geodata} />;
    case "climate-history":
      return <ClimateHistoryCard geodata={data.geodata} />;
    case "weather-forecast":
      return <WeatherForecastCard geodata={data.geodata} />;
    case "demographics-context":
      return <DemographicsCard geodata={data.geodata} />;
    case "broadband-context":
      return <BroadbandCard geodata={data.geodata} score={data.siteScore} />;
    case "flood-risk":
      return <FloodRiskCard geodata={data.geodata} />;
    case "cooling-water":
      return <CoolingWaterCard geodata={data.geodata} />;
    case "groundwater":
      return <GroundwaterCard geodata={data.geodata} />;
    case "soil-profile":
      return <SoilProfileCard geodata={data.geodata} />;
    case "seismic-design":
      return <SeismicDesignCard geodata={data.geodata} />;
    case "air-quality":
      return <AirQualityCard geodata={data.geodata} />;
    case "contamination-risk":
      return <ContaminationRiskCard geodata={data.geodata} />;
    case "outdoor-fit":
      return <OutdoorFitCard geodata={data.geodata} />;
    case "trip-summary":
      return (
        <TripSummaryCard geodata={data.geodata} locationName={state.selectedLocationName} />
      );
    case "earthquake-history":
      return (
        <EarthquakeHistoryCard
          geodata={data.geodata}
          lat={state.selectedPoint.lat}
          lng={state.selectedPoint.lng}
          appMode={state.appMode}
          onMarkersChange={state.setEarthquakeMarkers}
        />
      );
    case "fire-history":
      return (
        <FireHistoryCard
          geodata={data.geodata}
          lat={state.selectedPoint.lat}
          lng={state.selectedPoint.lng}
          appMode={state.appMode}
        />
      );
    case "local-access":
      return <LocalAccessCard geodata={data.geodata} />;
    case "site-readiness":
      return <SiteReadinessCard geodata={data.geodata} />;
    case "infrastructure-access":
      return <InfrastructureAccessCard geodata={data.geodata} />;
    case "multi-hazard-resilience":
      return <MultiHazardResilienceCard geodata={data.geodata} />;
    case "resilience-score":
      return <ResilienceScoreCard geodata={data.geodata} />;
    case "hazard-details":
      return <HazardDetailsCard geodata={data.geodata} />;
    case "drought-risk":
      return <DroughtRiskCard geodata={data.geodata} />;
    case "disaster-alerts":
      return <DisasterAlertsCard geodata={data.geodata} />;
    case "wildfire-risk":
      return <WildfireRiskCard geodata={data.geodata} />;
    case "thermal-load":
      return <ThermalLoadCard geodata={data.geodata} />;
    case "stream-gauges":
      return <StreamGaugeCard geodata={data.geodata} />;
    case "solar-resource":
      return <SolarResourceCard geodata={data.geodata} />;
    case "nps-trails":
      return (
        <NpsTrailsCard
          parks={data.npsParks}
          loading={data.npsLoading}
          error={data.npsError}
          source={data.npsSource}
        />
      );
    case "terrain-export":
      return (
        <TerrainExportCard
          lat={state.selectedPoint?.lat ?? null}
          lng={state.selectedPoint?.lng ?? null}
          locationName={state.selectedLocationName ?? "location"}
        />
      );
    case "route-planner": {
      // Foot routing for trail-scout lens, car routing for road-trip
      const profile = state.activeLensId === "trail-scout" ? "foot" : "car";
      return (
        <RoutePlannerCard
          routingProfile={profile}
          onRouteChange={state.setRouteCoordinates}
          onFlyToBounds={undefined}
        />
      );
    }
    case "data-discovery":
      return <DataDiscoveryCard />;
    default:
      return null;
  }
}
