"use client";

import { describeSpotSurvey } from "@/lib/lidar-terrain";
import type { UserFix } from "@/lib/way-back";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toPng } from "html-to-image";
import {
  Bookmark,
  BookOpen,
  ChevronLeft,
  Columns2,
  Command,
  Crosshair,
  Settings,
  Download,
  Loader2,
  FileText,
  Globe,
  Grid2x2,
  HelpCircle,
  Keyboard,
  Layers3,
  Library,
  Link2,
  Map,
  MapPinned,
  Menu,
  MoreHorizontal,
  PenTool,
  Plus,
  Route,
  Ruler,
  ScanSearch,
  Sparkles,
  X,
} from "lucide-react";
import { DemoRunner } from "@/components/Demo/DemoRunner";
import { DiscoveryTourCard } from "@/components/Discoveries/DiscoveryTourCard";
import { MobileChrome } from "@/components/Mobile/MobileChrome";
import { DEMO_SCENARIOS } from "@/lib/demo-scenarios";
import { AnalysisOverviewBanner } from "@/components/Explore/AnalysisOverviewBanner";
import { AttributeTable } from "@/components/Explore/AttributeTable";
import { PrintLayout } from "@/components/Explore/PrintLayout";
import { TopographicCaptureOverlay } from "@/components/Explore/TopographicCaptureOverlay";
import { WalkthroughOverlay } from "@/components/Explore/WalkthroughOverlay";
import {
  WorkspaceCommandItem,
  WorkspaceCommandPalette,
} from "@/components/Explore/WorkspaceCommandPalette";
import { WorkspaceToolRail } from "@/components/Explore/WorkspaceToolRail";
import { FileDropZone, type FileDropZoneHandle } from "@/components/Globe/FileDropZone";
import { MapCallout } from "@/components/Globe/MapCallout";
import { CardDisplayProvider } from "@/context/CardDisplayContext";
import { GeoScribeReportPanel } from "@/components/Explore/GeoScribeReportPanel";
import {
  ExplorePrimaryPanel,
  ExploreWorkspacePanel,
} from "@/components/Explore/ExploreWorkspacePanels";
import { WorkspaceBoard } from "@/components/Explore/WorkspaceBoard";
import { WorkspaceLibrary } from "@/components/Explore/WorkspaceLibrary";
import { DataLayers } from "@/components/Globe/DataLayers";
import { DrawingToolbar } from "@/components/Globe/DrawingToolbar";
import { FlatMapNote } from "@/components/Globe/FlatMapNote";
import { FeatureInspectorPanel } from "@/components/Globe/FeatureInspectorPanel";
import { GoToCoordinateDialog } from "@/components/Globe/GoToCoordinateDialog";
import { GlobeViewSelector } from "@/components/Globe/GlobeViewSelector";
import { ResultsModeToggle } from "@/components/Results/ResultsModeToggle";
import { KeyboardShortcuts } from "@/components/Shell/KeyboardShortcuts";
import { ModeSwitcher } from "@/components/Shell/ModeSwitcher";
import { SettingsPanel } from "@/components/Shell/SettingsPanel";
import { ToolReferenceSheet } from "@/components/Shell/ToolReferenceSheet";
import { SearchBar } from "@/components/Shell/SearchBar";
import { Sidebar } from "@/components/Shell/Sidebar";
import { isExplorerMode } from "@/lib/app-mode";
import { WALKTHROUGH_STEPS } from "@/lib/demos/walkthrough";
import { EXPLORER_LENSES, getExplorerLensById, lensNameFor } from "@/lib/explorer-lenses";
import { toLensParam } from "@/lib/lenses";
import { ClientErrorBoundary } from "@/components/ui/client-error-boundary";
import { NoMapNotice } from "@/components/Globe/NoMapNotice";
import { browserSupportsWebGL } from "@/lib/webgl";
import { GlobeErrorBoundary } from "@/components/Globe/GlobeErrorBoundary";
import { useAgentPanel } from "@/context/AgentPanelContext";
import { useLeftSidebar } from "@/context/LeftSidebarContext";
import { useRightPanel } from "@/context/RightPanelContext";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { useExploreData } from "@/hooks/useExploreData";
import { useExploreState } from "@/hooks/useExploreState";
import {
  buildAnalysisTablesBundle,
  buildAnalystExportBundle,
  buildDrawnShapesGeoJson,
  buildDrawnShapesCsv,
  buildExportManifest,
  buildExportBasename,
  buildQuickRegionsCsv,
  buildSiteSummaryCsv,
  downloadBlob,
  downloadText,
} from "@/lib/analysis-export";
import { hasWorkToRestore } from "@/lib/autosave";
import { copyLink } from "@/lib/copy-link";
import type { ImportedLayer } from "@/lib/file-import";
import {
  deserializeProject,
  downloadProject,
  loadProjectFromFile,
  serializeProject,
  type GeoSightProject,
} from "@/lib/project";
import { DISCOVERY_PARAM, discoveryById } from "@/lib/lidar-discoveries";
import { getProfileById, PROFILES } from "@/lib/profiles";
import { shortPlaceName } from "@/lib/saved-places";
import { formatHeight, unitsFor } from "@/lib/units";
import { cn } from "@/lib/utils";
import { cardLabel, cardSummary } from "@/lib/workspace-cards";
import {
  CaptureFigureOptions,
  DrawnShape,
  GlobeViewSnapshot,
  MissionProfile,
  RegionSelection,
  WorkspaceCardId,
} from "@/types";
import { Button } from "../ui/button";
import { useExploreInit } from "./ExploreProvider";

const CesiumGlobe = dynamic(
  () =>
    import("@/components/Globe/CesiumGlobe").then((mod) => mod.CesiumGlobe),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center bg-[var(--surface-panel)] text-[var(--muted-foreground)]">
        Loading 3D globe...
      </div>
    ),
  },
);

const MapLibreMap = dynamic(
  () =>
    import("@/components/Globe/MapLibreMap").then((mod) => mod.MapLibreMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center bg-[var(--surface-panel)] text-[var(--muted-foreground)]">
        Loading 2D map...
      </div>
    ),
  },
);

/** The 3D globe needs a Cesium Ion key. Without one, the 2D map stands in for it. */
const GLOBE_AVAILABLE = Boolean(process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN?.trim());

/** Commands the 2D map can't carry out. */
const GLOBE_ONLY_COMMANDS = new Set([
  "action-toggle-rotate",
  "action-draw-area",
  "action-drop-pin",
  "action-measure-distance",
  "action-draw-radius",
  "action-toggle-snap-grid",
]);
const BOARD_MODE_NOTICE_STORAGE_KEY = "geosight-board-mode-notice-shown";
const HEADER_BUTTON =
  "flex h-8 px-2 items-center justify-center gap-1.5 rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-panel)] text-[var(--muted-foreground)] shadow-[var(--shadow-panel)] backdrop-blur-lg transition hover:text-[var(--foreground)] text-xs";
const WALKTHROUGH_STORAGE_KEY = "geosight-explore-walkthrough-seen";
const AUTOSAVE_STORAGE_KEY = "geosight.autosave.v1";
const AUTOSAVE_DEBOUNCE_MS = 2_000;
const AUTOSAVE_MAX_IMPORTED_LAYER_BYTES = 5 * 1024 * 1024;

function isTypingContext(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  );
}

function locationsRoughlyMatch(
  project: GeoSightProject,
  point: { lat: number; lng: number },
  locationName: string,
) {
  const latDiff = Math.abs(project.location.lat - point.lat);
  const lngDiff = Math.abs(project.location.lng - point.lng);
  const sameCoordinates = latDiff < 0.0005 && lngDiff < 0.0005;
  const sameName =
    project.location.name.trim().toLowerCase() === locationName.trim().toLowerCase();

  return sameCoordinates || sameName;
}

export function ExploreWorkspace() {
  const router = useRouter();
  const init = useExploreInit();
  const { setGeoContext, setUiContext, primeAgent, setPanelOpen: setAgentPanelOpen, registerOpenChat } = useAgentPanel();
  const { setDesktopSidebarOpen: setContextDesktopSidebarOpen } = useLeftSidebar();
  const { setRightPanelOpen } = useRightPanel();
  const state = useExploreState(init);
  const data = useExploreData({ state, setGeoContext });
  const inExplorer = isExplorerMode(state.appMode);
  const {
    addSite,
    closeCard,
    generateReport,
    geodata,
    handleLocationSelection,
    loading,
    openAdvancedBoard,
    openCard: openWorkspaceCard,
    openCardFromTray,
    openLibrary,
    setCardVisible,
    setShellMode,
    setViewMode,
    siteScore,
    sites,
    visibility,
  } = data;
  const {
    activeProfile,
    addDrawnShape,
    addImportedLayer,
    addCustomLayer,
    customLayers,
    drawingTool,
    featureInspectMode,
    goToCoordsOpen,
    identifyResult,
    importedLayers,
    locationReady,
    moveCustomLayer,
    removeCustomLayer,
    selectPoint: selectWorkspacePoint,
    selectedLocationName,
    selectedPoint,
    selectedRegion,
    setActiveProfile,
    setActiveImportedLayerId,
    setActiveLensId,
    setCustomLayerOpacity,
    setDrawingTool,
    setFeatureInspectMode,
    setGoToCoordsOpen,
    setIdentifyResult,
    setSelectedImportedFeatureId,
    setSelectedRegion,
    toggleCustomLayer,
  } = state;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const sidebarRef = useDialogFocus<HTMLDivElement>(sidebarOpen, () => setSidebarOpen(false));
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [desktopRightPanelOpen, setDesktopRightPanelOpen] = useState(true);
  const [calloutDismissed, setCalloutDismissed] = useState(false);
  const [webglAvailable, setWebglAvailable] = useState(true);
  useEffect(() => {
    setWebglAvailable(browserSupportsWebGL());
  }, []);
  /** The 3D globe crashed while starting, so the 2D map stands in for it. */
  const [globeCrashed, setGlobeCrashed] = useState(false);
  const [globeTry, setGlobeTry] = useState(0);
  const globeFailed = globeCrashed || (!GLOBE_AVAILABLE && state.mapEngine === "cesium");
  const flatMap = state.mapEngine === "maplibre" || globeFailed;
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [keyboardShortcutsOpen, setKeyboardShortcutsOpen] = useState(false);
  const [toolReferenceOpen, setToolReferenceOpen] = useState(false);
  const [settingsPanelOpen, setSettingsPanelOpen] = useState(false);
  const [layersPanelOpen, setLayersPanelOpen] = useState(false);
  const [captureMode, setCaptureMode] = useState(false);
  const [printLayoutOpen, setPrintLayoutOpen] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const [activeDemoScenario, setActiveDemoScenario] = useState(() =>
    state.init.demoScenarioId
      ? DEMO_SCENARIOS.find((s) => s.id === state.init.demoScenarioId) ?? null
      : null,
  );
  /** Set by a demo step; undefined leaves the map's own switch alone. */
  const [demoForestSwipe, setDemoForestSwipe] = useState<boolean | undefined>(undefined);
  const searchParams = useSearchParams();
  // Known from the first render, so a fast brief can't open the phone's sheet over the tour.
  const [discoveryShown, setDiscoveryShown] = useState(
    () => discoveryById(searchParams.get(DISCOVERY_PARAM)) !== null,
  );
  const [captureOverlayArmed, setCaptureOverlayArmed] = useState(false);
  const [captureViewSnapshot, setCaptureViewSnapshot] = useState<GlobeViewSnapshot | null>(null);
  /** Live GPS fix while the phone's locate button is following the user. */
  const [userFix, setUserFix] = useState<UserFix | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [captureFigure, setCaptureFigure] = useState<CaptureFigureOptions>({
    title: "",
    subtitle: "",
    notes: "",
    showScaleBar: true,
    showLegend: true,
    showNorthArrow: true,
    emphasizeAoi: true,
  });
  const globeAreaRef = useRef<HTMLElement | null>(null);
  const fileDropZoneRef = useRef<FileDropZoneHandle | null>(null);
  const projectFileInputRef = useRef<HTMLInputElement | null>(null);
  const rightPanelContentRef = useRef<HTMLDivElement | null>(null);
  const autosaveBannerCheckedRef = useRef(false);
  const globeApiRef = useRef<{
    getViewSnapshot: () => GlobeViewSnapshot | null;
    requestRender: () => void;
    flyToBounds: (bounds: [number, number, number, number]) => void;
    flyToPoint: (point: { lat: number; lng: number }, region: RegionSelection) => void;
  } | null>(null);

  const captureOverlayVisible = captureMode || captureOverlayArmed;

  useEffect(() => {
    setContextDesktopSidebarOpen(desktopSidebarOpen);
  }, [desktopSidebarOpen, setContextDesktopSidebarOpen]);

  useEffect(() => {
    if (!captureOverlayVisible) {
      setCaptureViewSnapshot(null);
      return;
    }

    const syncSnapshot = () => {
      setCaptureViewSnapshot(globeApiRef.current?.getViewSnapshot() ?? null);
    };

    syncSnapshot();
    const interval = window.setInterval(syncSnapshot, 400);
    return () => window.clearInterval(interval);
  }, [captureOverlayVisible]);

  const { setMapEngine } = state;
  const showMap = useCallback(
    (engine: "cesium" | "maplibre") => {
      if (engine === "maplibre") {
        // The 2D map can't draw, identify or show the extra layers.
        setDrawingTool("none");
        setFeatureInspectMode(false);
        setLayersPanelOpen(false);
      }
      // Pressing 3D again after the globe failed gives it another go.
      if (globeCrashed) {
        setGlobeCrashed(false);
        setGlobeTry((current) => current + 1);
      }
      setMapEngine(engine);
    },
    [globeCrashed, setDrawingTool, setFeatureInspectMode, setMapEngine],
  );

  const [workspaceNotice, setWorkspaceNotice] = useState<{
    tone: "info" | "warning";
    message: string;
  } | null>(null);
  const handleCopyLink = useCallback(() => {
    void copyLink(window.location.href, navigator.clipboard).then(setWorkspaceNotice);
  }, []);

  /** For the keys and commands that do nothing on the 2D map. */
  const sayNeedsGlobe = useCallback(() => {
    setWorkspaceNotice({
      tone: "info",
      message: "That works on the 3D globe. Switch to 3D first.",
    });
  }, []);

  const [restoreAutosaveProject, setRestoreAutosaveProject] = useState<GeoSightProject | null>(null);

  const restorable =
    restoreAutosaveProject !== null && hasWorkToRestore(restoreAutosaveProject, state.drawnShapes);

  useEffect(() => {
    if (!workspaceNotice) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setWorkspaceNotice(null);
    }, 5000);

    return () => window.clearTimeout(timeout);
  }, [workspaceNotice]);

  const dismissWalkthrough = useCallback(() => {
    setWalkthroughOpen(false);

    if (typeof window !== "undefined") {
      window.localStorage.setItem(WALKTHROUGH_STORAGE_KEY, "true");
    }
  }, []);

  // The walkthrough no longer opens by itself on first load; it covered the
  // globe before people could use it. It stays in the command palette.

  const handleSaveCurrentSite = useCallback(() => {
    if (!geodata || !siteScore) {
      return;
    }

    addSite({
      id: crypto.randomUUID(),
      name: shortPlaceName(selectedLocationName),
      regionName: selectedLocationName,
      profileId: activeProfile.id,
      coordinates: selectedPoint,
      geodata,
      score: siteScore,
    });

    setWorkspaceNotice({
      tone: "info",
      message: `${selectedLocationName} saved.`,
    });
  }, [
    activeProfile.id,
    addSite,
    geodata,
    selectedLocationName,
    selectedPoint,
    siteScore,
  ]);

  const handleOpenGuidedMode = useCallback(() => {
    if (!locationReady) {
      setWorkspaceNotice({
        tone: "warning",
        message: "Pick a place first.",
      });
      return;
    }

    setDesktopRightPanelOpen(true);
    setShellMode("guided");
    setViewMode("board");
    setWorkspaceNotice({
      tone: "info",
      message: "Showing one card at a time.",
    });
  }, [locationReady, setShellMode, setViewMode]);

  const handleOpenBoardMode = useCallback(() => {
    setDesktopRightPanelOpen(true);
    openAdvancedBoard();

    if (typeof window === "undefined") {
      return;
    }

    const noticeAlreadySeen =
      window.localStorage.getItem(BOARD_MODE_NOTICE_STORAGE_KEY) === "true";
    if (!noticeAlreadySeen) {
      window.localStorage.setItem(BOARD_MODE_NOTICE_STORAGE_KEY, "true");
      setWorkspaceNotice({
        tone: "info",
        message: "Showing all your cards.",
      });
    }
  }, [openAdvancedBoard]);

  /** Sets the lens and its profile together, and keeps the page's link on it. */
  const selectLens = useCallback(
    (lensId: string) => {
      const lens = getExplorerLensById(lensId);
      if (!lens) return;
      setActiveLensId(lens.id);
      setActiveProfile(getProfileById(lens.profileId));

      const params = new URLSearchParams(window.location.search);
      params.set("lens", lens.id);
      params.delete("profile");
      window.history.replaceState(window.history.state, "", `?${params.toString()}`);
    },
    [setActiveLensId, setActiveProfile],
  );

  /** Turns on one of the older profiles, which takes the lens off. */
  const selectOlderLens = useCallback(
    (profile: MissionProfile) => {
      setActiveLensId(toLensParam(profile.id) ?? null);
      setActiveProfile(profile);

      const params = new URLSearchParams(window.location.search);
      params.set("profile", profile.id);
      params.delete("lens");
      window.history.replaceState(window.history.state, "", `?${params.toString()}`);
    },
    [setActiveLensId, setActiveProfile],
  );

  /** How often each card was opened by hand, and the last one, to bring into view. */
  const [openedCards, setOpenedCards] = useState<Partial<Record<WorkspaceCardId, number>>>({});
  const [lastOpenedCard, setLastOpenedCard] = useState<{ id: WorkspaceCardId } | null>(null);

  useEffect(() => {
    if (!lastOpenedCard) return;
    document
      .getElementById(`workspace-card-${lastOpenedCard.id}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [lastOpenedCard]);

  const openCard = useCallback((cardId: WorkspaceCardId) => {
    // It opens unfolded, in a panel that's open, and scrolls into view.
    setDesktopRightPanelOpen(true);
    setOpenedCards((current) => ({ ...current, [cardId]: (current[cardId] ?? 0) + 1 }));
    setLastOpenedCard({ id: cardId });

    if (data.shellMode === "board") {
      if (!visibility[cardId]) {
        setCardVisible(cardId, true);
      }
      openWorkspaceCard(cardId);
      setViewMode("board");
      return;
    }

    // workspace-zone cards only render inside the board panel — auto-switch so
    // buttons like "Why score" work regardless of the current shell mode
    const card = data.cards.find((c) => c.id === cardId);
    if (card?.zone === "workspace") {
      setShellMode("board");
      setViewMode("board");
      if (!visibility[cardId]) {
        setCardVisible(cardId, true);
      }
      openWorkspaceCard(cardId);
      return;
    }

    openCardFromTray(cardId);
  }, [
    data.cards,
    data.shellMode,
    openCardFromTray,
    openWorkspaceCard,
    setCardVisible,
    setShellMode,
    setViewMode,
    visibility,
  ]);

  const savedCount = data.sites.length;
  const handleCompare = useCallback(() => {
    if (savedCount >= 2) {
      openCard("compare");
      return;
    }
    setWorkspaceNotice({
      tone: "info",
      message:
        savedCount === 0
          ? "Save this place first, then search for a second one to compare."
          : "Search for one more place and save it to compare the two.",
    });
    const searchInput = document.querySelector<HTMLInputElement>(
      '[data-walkthrough="search-bar"] input',
    );
    searchInput?.focus();
    searchInput?.select();
  }, [openCard, savedCount]);

  // Register so the floating "Ask GeoSight" button in AgentPanel opens the
  // real Cerebras-backed chat card instead of the deterministic geo-analyst agent.
  // "chat" is a primary-zone card so it needs setActivePrimaryCardId, not openCard.
  useEffect(() => {
    registerOpenChat(() => {
      setDesktopRightPanelOpen(true);
      data.setActivePrimaryCardId("chat");
      if (data.shellMode !== "guided") setShellMode("guided");
    });
  }, [registerOpenChat, data.setActivePrimaryCardId, data.shellMode, setShellMode]);

  const resultsHeader = (
    <div data-demo-id="demo-nearby">
      <ResultsModeToggle mode={state.resultsMode} onChange={state.setResultsMode} />
    </div>
  );
  const reportPrompt = useMemo(
    () =>
      `Generate a full intelligence report for the ${lensNameFor(state.activeLensId, state.activeProfile.name)} mission at ${state.selectedLocationName}. Keep it grounded in the live GeoSight context, call out data gaps explicitly, and structure it as a professional site assessment briefing.`,
    [state.activeLensId, state.activeProfile.name, state.selectedLocationName],
  );
  const reportSources = useMemo(
    () =>
      data.geodata
        ? [
            data.geodata.sources.climate,
            data.geodata.sources.hazards,
            data.geodata.sources.floodZone,
            data.geodata.sources.broadband,
            data.geodata.sources.groundwater,
            data.geodata.sources.soilProfile,
            data.geodata.sources.seismicDesign,
          ]
        : [],
    [data.geodata],
  );

  const handleOpenLibraryMode = useCallback(() => {
    setDesktopRightPanelOpen(true);
    openLibrary();
  }, [openLibrary]);

  const handleSelectRegion = useCallback(
    (region: RegionSelection) => {
      const regionLabel = region.name;
      setSelectedRegion(region);
      selectWorkspacePoint(region.center, regionLabel, regionLabel);
      handleLocationSelection();
    },
    [
      activeProfile.id,
      handleLocationSelection,
      selectWorkspacePoint,
      setSelectedRegion,
    ],
  );

  const handleGenerateReport = useCallback(() => {
    if (!geodata) {
      setWorkspaceNotice({
        tone: "warning",
        message: "Pick a place first, then ask for a report.",
      });
      return;
    }

    if (loading) {
      setWorkspaceNotice({
        tone: "warning",
        message: "Still loading this place. Try again in a moment.",
      });
      return;
    }

    void generateReport();
  }, [generateReport, geodata, loading, reportPrompt]);

  const handleGlobeApiChange = useCallback((api: {
    getViewSnapshot: () => GlobeViewSnapshot | null;
    requestRender: () => void;
    flyToBounds: (bounds: [number, number, number, number]) => void;
    flyToPoint: (point: { lat: number; lng: number }, region: RegionSelection) => void;
  } | null) => {
    globeApiRef.current = api;
  }, []);

  const handleShapeComplete = useCallback((shape: DrawnShape) => {
    addDrawnShape(shape);
    if (shape.type !== "marker") {
      setDrawingTool("none");
    }
  }, [addDrawnShape, setDrawingTool]);

  const handleOpenImport = useCallback(() => {
    fileDropZoneRef.current?.openFilePicker();
  }, []);

  const handleImportedLayer = useCallback((layer: ImportedLayer) => {
    addImportedLayer(layer);
    setWorkspaceNotice({
      tone: "info",
      message: `Imported ${layer.name} (${layer.features.features.length} features).${
        flatMap ? " Switch to 3D to see it." : ""
      }`,
    });
  }, [addImportedLayer, flatMap]);

  const buildSerializableProject = useCallback(
    (importedLayersOverride?: ImportedLayer[]) =>
      serializeProject({
        selectedPoint: state.selectedPoint,
        selectedLocationName: state.selectedLocationName,
        activeProfileId: state.activeProfile.id,
        activeLensId: state.activeLensId,
        appMode: state.appMode,
        drawnShapes: state.drawnShapes,
        openCardIds: data.openCardIds,
        wmsLayers: state.wmsLayers,
        wfsLayers: state.wfsLayers,
        importedLayers: importedLayersOverride ?? state.importedLayers,
        layers: state.layers,
        globeViewMode: state.globeViewMode,
      }),
    [
      data.openCardIds,
      state.activeLensId,
      state.activeProfile.id,
      state.appMode,
      state.drawnShapes,
      state.globeViewMode,
      state.importedLayers,
      state.layers,
      state.selectedLocationName,
      state.selectedPoint,
      state.wmsLayers,
      state.wfsLayers,
    ],
  );

  const buildAutosaveProject = useCallback(() => {
    const serializedImportedLayers = JSON.stringify(
      state.importedLayers.map((layer) => ({
        name: layer.name,
        format: layer.format,
        features: layer.features,
        style: {
          color: layer.style.color,
          opacity: layer.style.opacity,
          weight: layer.style.weight,
          fillOpacity: layer.style.fillOpacity,
          filled: layer.style.filled,
        },
        visible: layer.visible,
      })),
    );
    const importedLayerBytes = new Blob([serializedImportedLayers]).size;

    return buildSerializableProject(
      importedLayerBytes > AUTOSAVE_MAX_IMPORTED_LAYER_BYTES ? [] : state.importedLayers,
    );
  }, [buildSerializableProject, state.importedLayers]);

  const applyLoadedProject = useCallback(
    (project: GeoSightProject) => {
      const restored = deserializeProject(project);

      state.applyProjectState({
        appMode: restored.appMode,
        activeProfileId: restored.activeProfileId,
        activeLensId: restored.activeLensId,
        selectedPoint: restored.selectedPoint,
        selectedLocationName: restored.selectedLocationName,
        selectedLocationDisplayName: restored.selectedLocationName,
        layers: restored.layers,
        globeViewMode: restored.globeViewMode,
        drawnShapes: restored.drawnShapes,
        importedLayers: restored.importedLayers,
        wmsLayers: restored.wmsLayers,
        wfsLayers: restored.wfsLayers,
      });

      for (const cardId of data.openCardIds) {
        closeCard(cardId);
      }

      for (const cardId of restored.openCardIds) {
        if (!visibility[cardId]) {
          setCardVisible(cardId, true);
        }
        openWorkspaceCard(cardId);
      }

      if (restored.openCardIds.length > 0) {
        setShellMode("board");
        setViewMode("board");
      }

      setRestoreAutosaveProject(null);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(project));
      }
      setWorkspaceNotice({
        tone: "info",
        message: `Loaded project: ${restored.selectedLocationName}.`,
      });
    },
    [
      closeCard,
      data.openCardIds,
      openWorkspaceCard,
      setCardVisible,
      setShellMode,
      setViewMode,
      state,
      visibility,
    ],
  );

  const handleSaveProject = useCallback(() => {
    const project = buildSerializableProject();
    downloadProject(project);
    setWorkspaceNotice({
      tone: "info",
      message: `Saved project for ${project.location.name}.`,
    });
  }, [buildSerializableProject]);

  const handleOpenProjectFile = useCallback(() => {
    projectFileInputRef.current?.click();
  }, []);

  const handleLoadProjectFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) {
        return;
      }

      try {
        const project = await loadProjectFromFile(file);
        applyLoadedProject(project);
      } catch (error) {
        setWorkspaceNotice({
          tone: "warning",
          message:
            error instanceof Error
              ? error.message
              : "The selected project could not be loaded.",
        });
      } finally {
        event.target.value = "";
      }
    },
    [applyLoadedProject],
  );

  const activeImportedLayer = useMemo(
    () =>
      importedLayers.find((layer) => layer.id === state.activeImportedLayerId) ??
      importedLayers[0] ??
      null,
    [importedLayers, state.activeImportedLayerId],
  );

  const attributeTableOpen = data.openCardIds.includes("attribute-table");
  const stackedOpenBoardCards = useMemo(
    () => data.openBoardCards.filter((card) => card.id !== "attribute-table"),
    [data.openBoardCards],
  );

  const handleOpenImportedLayerTable = useCallback(
    (layer: ImportedLayer) => {
      setActiveImportedLayerId(layer.id);
      setSelectedImportedFeatureId(null);
      openCard("attribute-table");
    },
    [openCard, setActiveImportedLayerId, setSelectedImportedFeatureId],
  );

  const handleCloseAttributeTable = useCallback(() => {
    closeCard("attribute-table");
    setSelectedImportedFeatureId(null);
  }, [closeCard, setSelectedImportedFeatureId]);

  useEffect(() => {
    if (typeof window === "undefined" || !state.locationReady) {
      return;
    }

    const timeout = window.setTimeout(() => {
      try {
        const project = buildAutosaveProject();
        // While older work is on offer, don't write an empty session over it.
        if (restorable && !hasWorkToRestore(project, [])) return;
        window.localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(project));
      } catch {
        // Ignore quota / serialization failures so the workspace stays responsive.
      }
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => window.clearTimeout(timeout);
  }, [
    buildAutosaveProject,
    restorable,
    data.openCardIds,
    state.drawnShapes,
    state.globeViewMode,
    state.importedLayers,
    state.layers,
    state.locationReady,
    state.selectedPoint,
    state.wmsLayers,
  ]);

  useEffect(() => {
    if (
      autosaveBannerCheckedRef.current ||
      typeof window === "undefined" ||
      !state.locationReady ||
      state.initStatus === "resolving"
    ) {
      return;
    }

    autosaveBannerCheckedRef.current = true;
    const stored = window.localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!stored) {
      return;
    }

    try {
      const parsed = JSON.parse(stored) as GeoSightProject;
      if (locationsRoughlyMatch(parsed, state.selectedPoint, state.selectedLocationName)) {
        setRestoreAutosaveProject(parsed);
      }
    } catch {
      window.localStorage.removeItem(AUTOSAVE_STORAGE_KEY);
    }
  }, [
    state.initStatus,
    state.locationReady,
    state.selectedLocationName,
    state.selectedPoint,
  ]);

  const handleAcceptAutosaveRestore = useCallback(() => {
    if (!restoreAutosaveProject) {
      return;
    }

    applyLoadedProject(restoreAutosaveProject);
  }, [applyLoadedProject, restoreAutosaveProject]);

  const handleDismissAutosaveRestore = useCallback(() => {
    setRestoreAutosaveProject(null);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(AUTOSAVE_STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "g") {
        event.preventDefault();
        setGoToCoordsOpen(true);
        return;
      }

      const tag = (event.target as HTMLElement)?.tagName;
      if (event.key.toLowerCase() === "i" && tag !== "INPUT" && tag !== "TEXTAREA") {
        if (flatMap) {
          sayNeedsGlobe();
          return;
        }
        setFeatureInspectMode((v) => !v);
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();

        if (activeDemoScenario) {
          setActiveDemoScenario(null);
          return;
        }

        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }

        if (keyboardShortcutsOpen) {
          setKeyboardShortcutsOpen(false);
          return;
        }

        if (toolReferenceOpen) {
          setToolReferenceOpen(false);
          return;
        }

        if (settingsPanelOpen) {
          setSettingsPanelOpen(false);
          return;
        }

        if (walkthroughOpen) {
          dismissWalkthrough();
          return;
        }

        if (printLayoutOpen) {
          setPrintLayoutOpen(false);
          return;
        }

        if (attributeTableOpen) {
          handleCloseAttributeTable();
          return;
        }

        if (layersPanelOpen) {
          setLayersPanelOpen(false);
          return;
        }

        if (sidebarOpen) {
          setSidebarOpen(false);
          return;
        }

        if (drawingTool !== "none") {
          setDrawingTool("none");
        }
        return;
      }

      if (isTypingContext(event.target)) {
        return;
      }

      if (event.key === "?" || (event.key === "/" && event.shiftKey)) {
        event.preventDefault();
        setKeyboardShortcutsOpen(true);
        return;
      }

      // Undo / redo drawn shapes — Ctrl+Z / Ctrl+Shift+Z (Cmd on Mac)
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          state.redoDrawing();
        } else {
          state.undoDrawing();
        }
        return;
      }

      if (event.altKey || event.metaKey || event.ctrlKey) {
        return;
      }

      const lensForKey = /^[1-9]$/.test(event.key) ? EXPLORER_LENSES[Number(event.key) - 1] : undefined;
      if (lensForKey) {
        event.preventDefault();
        selectLens(lensForKey.id);
        return;
      }

      const key = event.key.toLowerCase();
      if (flatMap && ["d", "l", "r", "f"].includes(key)) {
        event.preventDefault();
        sayNeedsGlobe();
        return;
      }

      switch (key) {
        case "d":
          event.preventDefault();
          setDrawingTool((current) => (current === "none" ? "polygon" : "none"));
          return;
        case "l":
          event.preventDefault();
          setLayersPanelOpen((current) => !current);
          return;
        // M is the Map Style menu, which listens for it itself.
        case "r":
          event.preventDefault();
          setDrawingTool((current) => (current === "measure" ? "none" : "measure"));
          return;
        case "f":
          event.preventDefault();
          if (locationReady) {
            globeApiRef.current?.flyToPoint(selectedPoint, selectedRegion);
          }
          return;
        default:
          return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    attributeTableOpen,
    commandPaletteOpen,
    dismissWalkthrough,
    handleCloseAttributeTable,
    keyboardShortcutsOpen,
    layersPanelOpen,
    printLayoutOpen,
    sidebarOpen,
    drawingTool,
    locationReady,
    selectedPoint,
    selectedRegion,
    selectLens,
    flatMap,
    sayNeedsGlobe,
    setDrawingTool,
    state.undoDrawing,
    state.redoDrawing,
    walkthroughOpen,
    activeDemoScenario,
  ]);

  // Push a history entry when the demo starts so the browser Back button
  // dismisses the tour instead of navigating away from /explore.
  useEffect(() => {
    if (activeDemoScenario) {
      window.history.pushState({ demoActive: true }, "");
      const onPopState = () => setActiveDemoScenario(null);
      window.addEventListener("popstate", onPopState);
      return () => window.removeEventListener("popstate", onPopState);
    }
  }, [activeDemoScenario]);

  const visibleUiCardIds = useMemo(
    () =>
      data.shellMode === "board"
        ? data.boardCards.map((card) => card.id)
        : data.openBoardCards.map((card) => card.id),
    [data.openBoardCards, data.boardCards, data.shellMode],
  );

  const activeLayerLabels = useMemo(() => {
    const labels: string[] = [];
    if (state.layers.water) labels.push("Water bodies");
    if (state.layers.power) labels.push("Power");
    if (state.layers.roads) labels.push("Roads");
    if (state.layers.heatmap) labels.push("Elevation heat");
    const visibleWmsLayers = state.wmsLayers.filter((layer) => layer.visible ?? true);
    if (visibleWmsLayers.length > 0) {
      labels.push(`Map services: ${visibleWmsLayers.map((layer) => layer.name).join(", ")}`);
    }
    const visibleImportedLayers = state.importedLayers.filter((layer) => layer.visible);
    if (visibleImportedLayers.length > 0) {
      labels.push(`Imported: ${visibleImportedLayers.map((layer) => layer.name).join(", ")}`);
    }
    labels.push(`Basemap: ${state.globeViewMode}`);
    return labels;
  }, [
    state.globeViewMode,
    state.importedLayers,
    state.layers.heatmap,
    state.layers.power,
    state.layers.roads,
    state.layers.water,
    state.wmsLayers,
  ]);

  const siteSummaryCsv = useMemo(
    () =>
      buildSiteSummaryCsv({
        locationName: state.selectedLocationName,
        selectedPoint: state.selectedPoint,
        geodata: data.geodata,
        siteScore: data.siteScore,
        savedSites: data.sites,
        profile: state.activeProfile,
      }),
    [
      data.geodata,
      data.siteScore,
      data.sites,
      state.activeProfile,
      state.selectedLocationName,
      state.selectedPoint,
    ],
  );

  const quickRegionsCsv = useMemo(
    () => buildQuickRegionsCsv(state.quickRegions),
    [state.quickRegions],
  );

  const drawnShapesGeoJson = useMemo(
    () => buildDrawnShapesGeoJson(state.drawnShapes),
    [state.drawnShapes],
  );

  const drawnShapesCsv = useMemo(
    () => buildDrawnShapesCsv(state.drawnShapes),
    [state.drawnShapes],
  );

  const captureGlobeArea = useCallback(async () => {
    const node = globeAreaRef.current;
    if (!node) {
      throw new Error("Map capture is not ready yet.");
    }

    setCaptureOverlayArmed(true);

    try {
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null)));
      globeApiRef.current?.requestRender();
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null)));

      return await toPng(node, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: "#08141d",
      });
    } finally {
      if (!captureMode) {
        setCaptureOverlayArmed(false);
      }
    }
  }, [captureMode]);

  const handleExportGeoJson = useCallback(() => {
    const basename = buildExportBasename(
      state.selectedLocationName,
      new Date().toISOString(),
    );
    downloadText(
      `${basename}-drawn-shapes.geojson`,
      JSON.stringify(drawnShapesGeoJson, null, 2),
      "application/geo+json",
    );
    setWorkspaceNotice({ tone: "info", message: "Drawing shapes exported as GeoJSON." });
  }, [drawnShapesGeoJson, state.selectedLocationName]);

  const handleExportCsv = useCallback(async () => {
    setExportBusy(true);
    try {
      const basename = buildExportBasename(
        state.selectedLocationName,
        new Date().toISOString(),
      );
      const bundle = await buildAnalysisTablesBundle({
        siteSummaryCsv,
        quickRegionsCsv,
        drawnShapesCsv,
      });
      downloadBlob(`${basename}-analysis-tables.zip`, bundle);
      setWorkspaceNotice({
        tone: "info",
        message: "Tables saved.",
      });
    } catch (error) {
      setWorkspaceNotice({
        tone: "warning",
        message: error instanceof Error ? error.message : "Couldn't save the tables.",
      });
    } finally {
      setExportBusy(false);
    }
  }, [drawnShapesCsv, quickRegionsCsv, siteSummaryCsv, state.selectedLocationName]);

  const handleCapturePng = useCallback(async () => {
    setExportBusy(true);
    try {
      const basename = buildExportBasename(
        state.selectedLocationName,
        new Date().toISOString(),
      );
      const screenshotDataUrl = await captureGlobeArea();
      const response = await fetch(screenshotDataUrl);
      const blob = await response.blob();
      downloadBlob(`${basename}-topographic-capture.png`, blob);
      setWorkspaceNotice({
        tone: "info",
        message: "Map picture saved.",
      });
    } catch (error) {
      setWorkspaceNotice({
        tone: "warning",
        message:
          error instanceof Error ? error.message : "Couldn't save the map picture.",
      });
    } finally {
      setExportBusy(false);
    }
  }, [captureGlobeArea, state.selectedLocationName]);

  const handleExportBundle = useCallback(async () => {
    setExportBusy(true);
    try {
      const exportedAt = new Date().toISOString();
      const basename = buildExportBasename(state.selectedLocationName, exportedAt);
      const screenshotDataUrl = await captureGlobeArea();
      const manifest = buildExportManifest({
        exportedAt,
        locationName: state.selectedLocationName,
        selectedPoint: state.selectedPoint,
        selectedRegion: state.selectedRegion,
        profile: state.activeProfile,
        geodata: data.geodata,
        siteScore: data.siteScore,
        savedSites: data.sites,
        quickRegions: state.quickRegions,
        drawnShapes: state.drawnShapes,
        globeView: globeApiRef.current?.getViewSnapshot() ?? null,
        terrainExaggeration: state.terrainExaggeration,
        activeLayers: {
          ...state.layers,
          globeViewMode: state.globeViewMode,
        },
        activeLayerLabels,
        captureModeEnabled: captureMode,
        figure: captureFigure,
      });

      const bundle = await buildAnalystExportBundle({
        manifest,
        geoJson: drawnShapesGeoJson,
        siteSummaryCsv,
        quickRegionsCsv,
        drawnShapesCsv,
        screenshotDataUrl,
      });

      downloadBlob(`${basename}-analyst-bundle.zip`, bundle);
      setWorkspaceNotice({
        tone: "info",
        message: "ZIP saved.",
      });
    } catch (error) {
      setWorkspaceNotice({
        tone: "warning",
        message:
          error instanceof Error ? error.message : "Couldn't make the ZIP.",
      });
    } finally {
      setExportBusy(false);
    }
  }, [
    captureGlobeArea,
    captureMode,
    captureFigure,
    data.geodata,
    data.siteScore,
    data.sites,
    drawnShapesCsv,
    drawnShapesGeoJson,
    activeLayerLabels,
    quickRegionsCsv,
    siteSummaryCsv,
    state.activeProfile,
    state.drawnShapes,
    state.globeViewMode,
    state.layers,
    state.quickRegions,
    state.selectedLocationName,
    state.selectedPoint,
    state.selectedRegion,
    state.terrainExaggeration,
  ]);

  const commandPaletteItems = useMemo<WorkspaceCommandItem[]>(() => {
    const actionItems: WorkspaceCommandItem[] = [
      {
        id: "action-focused-mode",
        label: "Show one card at a time",
        description: "The Focus view.",
        section: "Actions",
        Icon: Sparkles,
        keywords: "focused guided mode minimal workspace",
      },
      {
        id: "action-workspace-mode",
        label: "Show all my cards",
        description: "The Cards view, with every card you added.",
        section: "Actions",
        Icon: Layers3,
        keywords: "workbench workspace advanced evidence panels",
      },
      {
        id: "action-card-library",
        label: "Add more cards",
        description: "Search every card you can add.",
        section: "Actions",
        Icon: Library,
        keywords: "evidence library browse registry panels",
      },
      {
        id: "action-compare",
        label: "Compare saved places",
        description:
          data.sites.length >= 2
            ? "See them side by side."
            : "Save two places first.",
        section: "Actions",
        Icon: Plus,
        keywords: "compare saved sites shortlist",
      },
      {
        id: "action-generate-report",
        label: data.reportLoading ? "Report is being written" : "Write a report",
        description: data.geodata
          ? "A written summary of this place."
          : "Pick a place first.",
        section: "Actions",
        Icon: FileText,
        keywords: "report export geoscribe assessment",
      },
      {
        id: "action-copy-link",
        label: "Copy shareable link",
        description: state.locationReady
          ? "A link to this place with this lens."
          : "Pick a place first.",
        section: "Actions",
        Icon: Link2,
        keywords: "share link url copy",
      },
      {
        id: "action-keyboard-shortcuts",
        label: "Show keyboard shortcuts",
        description: "Every key and what it does.",
        section: "Actions",
        Icon: Keyboard,
        keywords: "keyboard shortcuts hotkeys help",
      },
      {
        id: "action-start-walkthrough",
        label: "Start guided walkthrough",
        description: "Shows the main controls one by one.",
        section: "Actions",
        Icon: Sparkles,
        keywords: "walkthrough onboarding guided tour",
      },
      {
        id: "action-save-site",
        label: "Save this place",
        description: data.geodata && data.siteScore
          ? "Keep it to come back to or compare."
          : "You can save it once its readings have loaded.",
        section: "Actions",
        Icon: MapPinned,
        keywords: "save site shortlist compare",
      },
      {
        id: "action-view-saved",
        label: `View saved places${data.sites.length > 0 ? ` (${data.sites.length})` : ""}`,
        description: "Everything you saved.",
        section: "Actions",
        Icon: Bookmark,
        keywords: "saved sites library bookmark manage delete",
      },
      {
        id: "action-toggle-rotate",
        label: state.globeRotateMode ? "Disable globe rotation" : "Enable globe rotation",
        description: "Lets you turn the 3D globe freely.",
        section: "Actions",
        Icon: Globe,
        keywords: "rotate globe 3d explore",
      },
      // Drive mode hidden — not demo-ready
      {
        id: "action-draw-area",
        label: "Start draw area tool",
        description: "Draw an area on the globe.",
        section: "Actions",
        Icon: PenTool,
        keywords: "drawing polygon area tool",
      },
      {
        id: "action-drop-pin",
        label: "Start drop pin tool",
        description: "Place a labeled marker anywhere on the globe.",
        section: "Actions",
        Icon: MapPinned,
        keywords: "drawing marker pin tool",
      },
      {
        id: "action-measure-distance",
        label: "Start measure distance tool",
        description: "Measure a straight-line distance between two points.",
        section: "Actions",
        Icon: Ruler,
        keywords: "drawing measure ruler tool",
      },
      {
        id: "action-draw-radius",
        label: "Start radius tool",
        description: "Draw a radius circle from a center point.",
        section: "Actions",
        Icon: Route,
        keywords: "drawing circle radius buffer tool",
      },
      {
        id: "action-toggle-snap-grid",
        label: state.snapToGrid ? "Disable snap grid" : "Enable snap grid",
        description: "Snap the drawing cursor to the approximate 100 meter grid.",
        section: "Actions",
        Icon: Grid2x2,
        keywords: "snap grid drawing precision",
      },
      {
        id: "action-clear-drawings",
        label: "Clear drawn shapes",
        description:
          state.drawnShapes.length > 0
            ? `Remove all ${state.drawnShapes.length} drawn shapes from the globe.`
            : "No drawn shapes yet.",
        section: "Actions",
        Icon: X,
        keywords: "clear drawings shapes annotations",
      },
      {
        id: "action-toggle-capture-mode",
        label: captureMode ? "Stop framing the map picture" : "Frame a map picture",
        description: "Adds a title, scale and legend for a picture of the map.",
        section: "Actions",
        Icon: FileText,
        keywords: "capture export screenshot topographic",
      },
      {
        id: "action-export-geojson",
        label: "Export GeoJSON",
        description: "Download what you drew, for other map programs.",
        section: "Actions",
        Icon: Download,
        keywords: "geojson export shapes",
      },
      {
        id: "action-export-csv",
        label: "Download tables",
        description: "The place, nearby regions and your drawings as CSV files.",
        section: "Actions",
        Icon: FileText,
        keywords: "csv export site summary tables quick regions drawings",
      },
      {
        id: "action-capture-png",
        label: "Download a map picture",
        description: "Saves the map as a PNG.",
        section: "Actions",
        Icon: FileText,
        keywords: "png screenshot capture map",
      },
      {
        id: "action-export-bundle",
        label: "Download everything",
        description: "One ZIP with your drawings, tables and a map picture.",
        section: "Actions",
        Icon: FileText,
        keywords: "zip bundle export manifest",
      },
    ];

    const quickRegionItems: WorkspaceCommandItem[] = state.quickRegions.map((region, index) => ({
      id: `quick-region-${index}-${region.name}`,
      label: region.name,
      description: region.secondaryLabel ?? "Jump to a nearby quick region.",
      section: "Quick regions",
      Icon: Map,
      keywords: `quick region nearby ${region.name} ${region.secondaryLabel ?? ""}`,
    }));

    const cardItems: WorkspaceCommandItem[] = data.cards.map((card) => ({
      id: `card-${card.id}`,
      label: cardLabel(card),
      description: cardSummary(card),
      section: "Cards",
      Icon: Command,
      keywords: `${card.id} ${card.title} ${card.questionAnswered} ${card.category} ${card.summary}`,
    }));

    const lensItems: WorkspaceCommandItem[] = EXPLORER_LENSES.map((lens) => ({
      id: `lens-${lens.id}`,
      label: lens.label,
      description: lens.tagline,
      section: "Lenses",
      Icon: Layers3,
      keywords: `lens ${lens.id} ${lens.factors?.join(" ") ?? ""} ${lens.whyItMatters}`,
    }));

    return [...actionItems, ...quickRegionItems, ...cardItems, ...lensItems];
  }, [
    data.cards,
    data.geodata,
    data.reportLoading,
    data.siteScore,
    data.sites.length,
    state.drawnShapes.length,
    state.globeRotateMode,
    state.locationReady,
    state.quickRegions,
    state.snapToGrid,
    captureMode,
  ]);

  const handleCommandPaletteSelect = useCallback(
    (item: WorkspaceCommandItem) => {
      if (item.id.startsWith("quick-region-")) {
        const region = state.quickRegions.find(
          (candidate, index) => `quick-region-${index}-${candidate.name}` === item.id,
        );

        if (region) {
          handleSelectRegion(region);
        }
        return;
      }

      if (item.id.startsWith("lens-")) {
        selectLens(item.id.replace("lens-", ""));
        return;
      }

      if (item.id.startsWith("card-")) {
        const cardId = item.id.replace("card-", "") as WorkspaceCardId;
        const card = data.cards.find((candidate) => candidate.id === cardId);
        if (!card) {
          return;
        }

        if (card.zone === "primary") {
          setDesktopRightPanelOpen(true);
          data.setActivePrimaryCardId(card.id);
          if (data.shellMode === "minimal") {
            data.setShellMode("guided");
          }
          return;
        }

        openCard(card.id);
        return;
      }

      if (flatMap && GLOBE_ONLY_COMMANDS.has(item.id)) {
        sayNeedsGlobe();
        return;
      }

      switch (item.id) {
        case "action-focused-mode":
          handleOpenGuidedMode();
          return;
        case "action-workspace-mode":
          handleOpenBoardMode();
          return;
        case "action-card-library":
          handleOpenLibraryMode();
          return;
        case "action-compare":
          openCard("compare");
          return;
        case "action-generate-report":
          handleGenerateReport();
          return;
        case "action-copy-link":
          if (state.locationReady) {
            handleCopyLink();
          }
          return;
        case "action-keyboard-shortcuts":
          setKeyboardShortcutsOpen(true);
          return;
        case "action-start-walkthrough":
          setWalkthroughOpen(true);
          return;
        case "action-save-site":
          handleSaveCurrentSite();
          return;
        case "action-view-saved":
          router.push("/saved");
          return;
        case "action-toggle-rotate":
          state.setGlobeRotateMode((current) => !current);
          return;
        case "action-toggle-drive":
          state.setDriveMode((current) => !current);
          return;
        case "action-draw-area":
          state.setDrawingTool("polygon");
          return;
        case "action-drop-pin":
          state.setDrawingTool("marker");
          return;
        case "action-measure-distance":
          state.setDrawingTool("measure");
          return;
        case "action-draw-radius":
          state.setDrawingTool("circle");
          return;
        case "action-toggle-snap-grid":
          state.setSnapToGrid((current) => !current);
          return;
        case "action-clear-drawings":
          state.setDrawnShapes([]);
          return;
        case "action-toggle-capture-mode":
          setCaptureMode((current) => !current);
          return;
        case "action-export-geojson":
          handleExportGeoJson();
          return;
        case "action-export-csv":
          void handleExportCsv();
          return;
        case "action-capture-png":
          void handleCapturePng();
          return;
        case "action-export-bundle":
          void handleExportBundle();
          return;
        default:
          return;
      }
    },
    [
      data,
      flatMap,
      sayNeedsGlobe,
      handleCopyLink,
      handleCapturePng,
      handleExportBundle,
      handleExportCsv,
      handleExportGeoJson,
      handleGenerateReport,
      handleOpenBoardMode,
      handleOpenGuidedMode,
      handleOpenLibraryMode,
      handleSaveCurrentSite,
      handleSelectRegion,
      openCard,
      router,
      selectLens,
      state,
    ],
  );

  const visibleControlCount =
    6 +
    data.primaryCards.length +
    data.suggestedCards.length +
    (data.shellMode === "board" ? data.boardCards.length : visibleUiCardIds.length);

  const visibleTextBlockCount =
    5 +
    (data.activePrimaryCard ? 1 : 0) +
    data.openBoardCards.length +
    data.suggestedCards.length;

  useEffect(() => {
    setUiContext({
      activeProfile: state.activeProfile.id,
      reportDraftTemplate: reportPrompt,
      visiblePrimaryCardId: data.activePrimaryCard?.id ?? null,
      visibleWorkspaceCardIds: visibleUiCardIds,
      visibleControlCount,
      visibleTextBlockCount,
      shellMode: data.shellMode,
      locationSelected: state.locationReady,
      geodataLoading: data.loading,
      geodataLoaded: Boolean(data.geodata),
      reportOpen: data.reportOpen,
    });
  }, [
    data.openBoardCards,
    data.activePrimaryCard,
    data.geodata,
    data.loading,
    data.reportOpen,
    data.shellMode,
    data.suggestedCards.length,
    setUiContext,
    reportPrompt,
    state.activeProfile.id,
    state.locationReady,
    visibleControlCount,
    visibleTextBlockCount,
    visibleUiCardIds,
  ]);

  const lensOn = Boolean(inExplorer && state.activeLensId && getExplorerLensById(state.activeLensId));

  const sidebarElement = (
    <Sidebar
      activeProfile={state.activeProfile}
      lenses={EXPLORER_LENSES}
      activeLensId={state.activeLensId}
      selectedRegion={state.selectedRegion}
      onSelectLens={(lensId) => {
        selectLens(lensId);
        setSidebarOpen(false);
      }}
      olderLenses={PROFILES}
      activeOlderId={lensOn ? null : state.activeProfile.id}
      onSelectOlder={(profile) => {
        selectOlderLens(profile);
        setSidebarOpen(false);
      }}
      onSelectRegion={(region) => {
        const regionLabel = region.name;
        state.setSelectedRegion(region);
        state.selectPoint(region.center, regionLabel, regionLabel);
        data.handleLocationSelection();
        setSidebarOpen(false);
      }}
      quickRegions={state.quickRegions}
      quickRegionsLoading={state.quickRegionsLoading}
    />
  );

  const rightPanelOpen = Boolean(
    data.activePrimaryCard ||
    stackedOpenBoardCards.length > 0 ||
    attributeTableOpen ||
    data.shellMode === "board"
  );

  useEffect(() => {
    setRightPanelOpen(desktopRightPanelOpen);
  }, [desktopRightPanelOpen, setRightPanelOpen]);

  const openWorkspaceCards = stackedOpenBoardCards.map((card) => {
    const timesOpened = openedCards[card.id] ?? 0;
    return (
      <div key={`${card.id}-${timesOpened}`} id={`workspace-card-${card.id}`}>
        <CardDisplayProvider value={{ defaultCollapsed: true, openedByHand: timesOpened > 0 }}>
          <ExploreWorkspacePanel cardId={card.id} state={state} data={data} onOpenCard={openCard} />
        </CardDisplayProvider>
      </div>
    );
  });

  // Card content rendered in right panel (desktop) or inline below globe (mobile)
  const rightPanelContent = (
    <div ref={rightPanelContentRef} className="space-y-3 p-3">
      <div className="rounded-[1.25rem] border border-[color:var(--border-soft)] bg-[var(--surface-panel)] px-3 py-2.5 shadow-[var(--shadow-soft)]">
        <div className="text-xs uppercase tracking-[0.15em] text-[var(--muted-foreground)]">
          Cards
        </div>
        <div className="mt-0.5 text-xs font-semibold text-[var(--foreground)]">
          What&apos;s known about this spot
        </div>
      </div>

      {/* Primary card tabs */}
      {data.primaryCards.length > 0 && data.shellMode !== "board" ? (
        <div className="flex flex-wrap gap-1.5">
          {data.primaryCards.map((card) => (
            <Button
              key={card.id}
              type="button"
              size="sm"
              variant={card.id === data.activePrimaryCard?.id ? "default" : "secondary"}
              className="rounded-full"
              onClick={() => data.setActivePrimaryCardId(card.id)}
            >
              {cardLabel(card)}
            </Button>
          ))}
        </div>
      ) : null}

      {/* First-run loading status */}
      {data.loading && !data.geodata && state.locationReady && (
        <div
          className="flex flex-col gap-3 rounded-2xl border p-5"
          style={{ background: "var(--surface-panel)", borderColor: "var(--border-soft)" }}
        >
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: "var(--accent-text)" }} />
            <span className="text-sm font-semibold" style={{ color: "var(--foreground)" }}>
              Loading {state.selectedLocationName}
            </span>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--muted-foreground)" }}>
            Asking the sources for terrain, weather, hazards, roads and water.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {["Terrain", "Flood zones", "Air quality", "Climate", "Broadband"].map((label) => (
              <span
                key={label}
                className="animate-pulse rounded-full border px-2.5 py-0.5 text-xs"
                style={{
                  background: "var(--surface-soft)",
                  borderColor: "var(--border-soft)",
                  color: "var(--muted-foreground)",
                }}
              >
                {label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Primary panel */}
      {data.activePrimaryCard ? (
        <div id="primary-card-active-location">
          <ExplorePrimaryPanel
            cardId={data.activePrimaryCard.id}
            state={state}
            data={data}
            headerContent={resultsHeader}
            onSaveCurrentSite={handleSaveCurrentSite}
            onOpenCard={openCard}
          />
        </div>
      ) : null}

      {/* Open workspace cards (guided mode) */}
      {data.shellMode !== "board" && stackedOpenBoardCards.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
            <Sparkles className="h-4 w-4 text-[var(--accent-text)]" />
            Cards you opened
          </div>
          {openWorkspaceCards}
        </section>
      ) : null}

      {/* Board / Library */}
      {data.shellMode === "board" ? (
        data.viewMode === "board" ? (
          <WorkspaceBoard
            cards={data.boardCards}
            openCardIds={data.openCardIds}
            onToggleCard={data.toggleOpenCard}
            onOpenLibrary={data.openLibrary}
            onReorderCards={data.reorderCards}
            savedBoards={data.savedBoards}
            activeBoardId={data.activeBoardId}
            onSaveBoard={data.saveCurrentBoard}
            onRestoreBoard={data.restoreBoard}
            onDeleteBoard={data.deleteBoard}
            onUpdateActiveBoard={data.updateActiveBoard}
            onRenameBoard={data.renameBoard}
          >
            {stackedOpenBoardCards.length > 0 ? (
              <div className="space-y-4">
                {openWorkspaceCards}
              </div>
            ) : attributeTableOpen ? (
              <div className="flex min-h-[120px] items-center justify-center rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-4 text-sm text-[var(--muted-foreground)]">
                The table is open under the map.
              </div>
            ) : (
              <div className="flex min-h-[120px] items-center justify-center">
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-full"
                  onClick={data.openLibrary}
                >
                  Add cards
                </Button>
              </div>
            )}
          </WorkspaceBoard>
        ) : (
          <WorkspaceLibrary
            cards={data.cards.filter((card) => card.zone === "workspace")}
            visibility={data.visibility}
            onToggleCard={data.setCardVisible}
            onOpenCard={openCard}
          />
        )
      ) : null}
    </div>
  );

  return (
    <div
      className="map-frame fixed inset-0 flex flex-col overflow-hidden bg-[var(--background)]"
      data-left-panel={desktopSidebarOpen ? "open" : "closed"}
      data-right-panel={desktopRightPanelOpen ? "open" : "closed"}
    >
      <h1 className="sr-only">
        {state.locationReady ? state.selectedLocationName : "GeoSight map"}
      </h1>

      {/* ── Topbar (desktop only) ── */}
      <header className="hidden shrink-0 items-center gap-3 border-b border-[color:var(--border-soft)] bg-[var(--background-elevated)] px-4 py-3 lg:flex xl:h-[52px] xl:py-0" aria-label="GeoSight workspace header">
        {/* Mobile menu */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0 rounded-full xl:hidden"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open sidebar"
          data-walkthrough="lens-selector"
        >
          <Menu className="h-4 w-4" />
        </Button>

        {/* Toggle left sidebar (desktop) */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0 rounded-full hidden xl:flex"
          onClick={() => setDesktopSidebarOpen(!desktopSidebarOpen)}
          aria-label="Toggle workspace navigation"
          aria-pressed={desktopSidebarOpen}
        >
          <Menu className="h-4 w-4" />
        </Button>

        {/* Brand pill */}
        <Link href="/" aria-label="GeoSight home" className="flex shrink-0 items-center gap-2.5 rounded-[1.25rem] border border-[color:var(--border-soft)] bg-[var(--surface-panel)] px-3 py-1.5 shadow-[var(--shadow-panel)] backdrop-blur-lg transition-opacity hover:opacity-80">
          <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-[var(--accent)] text-[var(--accent-text)]">
            <Globe className="h-3 w-3" />
          </div>
          <span className="text-sm font-semibold text-[var(--foreground)]">GeoSight</span>
        </Link>

        {/* Active profile pill, for older links that open without a lens */}
        <span className={cn("hidden shrink-0 cursor-default select-none rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-2.5 py-0.5 text-xs text-[var(--muted-foreground)] pointer-events-none", !lensOn && "xl:inline")}>
          {state.activeProfile.name}
        </span>

        {/* Lens badge (explorer mode) */}
        {inExplorer && state.activeLensId && (() => {
          const lens = getExplorerLensById(state.activeLensId);
          return lens ? (
            <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-[color:var(--accent-strong)] bg-[var(--accent-soft)] pl-3 pr-1.5 py-1 text-xs uppercase tracking-[0.18em] text-[var(--accent-foreground)] cursor-default select-none xl:inline-flex">
              {lens.label}
              <button
                type="button"
                onClick={() => state.setActiveLensId(null)}
                className="flex h-4 w-4 items-center justify-center rounded-full transition hover:bg-[color:var(--accent-strong)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
                aria-label="Clear lens filter"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ) : null;
        })()}

        {/* Search bar — centered, flex-1 */}
        <div className="min-w-0 flex-1" data-walkthrough="search-bar">
          <SearchBar
            compact
            submitLabel={state.locationReady ? "Update" : "Analyze"}
            pickCount={state.pickCount}
            syncValue={
              state.locationReady
                ? state.selectedLocationDisplayName
                : state.init.locationQuery ?? ""
            }
            onLocate={(result) => {
              state.setInitError(null);
              setCalloutDismissed(false);
              state.selectPoint(
                result.coordinates,
                result.fullName ?? result.name,
                result.shortName,
              );
              data.handleLocationSelection();
            }}
            onEdit={() => state.setInitError(null)}
          />
        </div>

        {/* Right cluster — minimal action icons */}
        <div className="flex shrink-0 items-center gap-1.5">
          <Link href="/saved" title="Saved places" aria-label="Saved places" className={HEADER_BUTTON}>
            <Bookmark className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xl:inline">Saved</span>
            {data.sites.length > 0 ? <span className="tabular-nums">{data.sites.length}</span> : null}
          </Link>
          <button
            type="button"
            onClick={handleCompare}
            title={
              data.sites.length >= 2
                ? `Compare your ${data.sites.length} saved places side by side`
                : "Save two places to compare them"
            }
            aria-label="Compare saved places"
            className={HEADER_BUTTON}
          >
            <Columns2 className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xl:inline">Compare</span>
          </button>
          {flatMap || !webglAvailable ? null : (
          <button
            type="button"
            onClick={() => setFeatureInspectMode((v) => !v)}
            className={`flex h-8 px-2 items-center justify-center gap-1.5 rounded-full border transition cursor-pointer text-xs ${featureInspectMode ? "border-[color:var(--accent-strong)] bg-[var(--accent-soft)] text-[var(--accent-text)]" : "border-[color:var(--border-soft)] bg-[var(--surface-panel)] text-[var(--muted-foreground)] shadow-[var(--shadow-panel)] backdrop-blur-lg hover:text-[var(--foreground)]"}`}
            aria-label={featureInspectMode ? "Exit identify mode" : "Identify features (I)"}
            title="Identify features (I)"
          >
            <ScanSearch className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden min-[1440px]:inline">Identify</span>
          </button>
          )}
          <button
            type="button"
            onClick={() => setSettingsPanelOpen(true)}
            className="flex h-8 px-2 items-center justify-center gap-1.5 rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-panel)] text-[var(--muted-foreground)] shadow-[var(--shadow-panel)] backdrop-blur-lg transition hover:text-[var(--foreground)] text-xs"
            aria-label="Open settings"
            title="Settings"
          >
            <Settings className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden min-[1440px]:inline">Settings</span>
          </button>
          {state.locationReady ? (
            <button
              type="button"
              onClick={handleCopyLink}
              className="flex h-8 px-2 items-center justify-center gap-1.5 rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-panel)] text-[var(--muted-foreground)] shadow-[var(--shadow-panel)] backdrop-blur-lg transition hover:text-[var(--foreground)] text-xs"
              title="Copy a shareable link"
              aria-label="Copy shareable link"
            >
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">Share</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="flex h-8 px-2 items-center justify-center gap-1.5 rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-panel)] text-[var(--muted-foreground)] shadow-[var(--shadow-panel)] backdrop-blur-lg transition hover:text-[var(--foreground)] text-xs"
            title="Open command palette"
            aria-label="Open command palette"
          >
            <Command className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden min-[1440px]:inline">Commands</span>
          </button>
        </div>
      </header>

      {/* Looking up the place in the link; phones say this on the sheet instead. */}
      <div role="status" className="hidden shrink-0 lg:block">
        {!state.locationReady && state.initStatus === "resolving" ? (
          <p className="border-b border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-4 py-2 text-sm text-[var(--foreground)]">
            Finding {state.init.locationQuery}…
          </p>
        ) : !state.locationReady && state.initError ? (
          <p className="border-b border-[color:var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2 text-sm text-[var(--danger-foreground)]">
            {state.initError}
          </p>
        ) : null}
      </div>

      {/* Only with work to bring back, and not on phones, where the search bar covers it */}
      {restoreAutosaveProject && restorable ? (
        <div className="hidden border-b lg:block border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-4 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-[var(--foreground)]">
                Bring back what you had on the map?
              </div>
              <p className="text-sm text-[var(--muted-foreground)]">
                You drew or added things at {restoreAutosaveProject.location.name} last time.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="rounded-full"
                onClick={handleDismissAutosaveRestore}
              >
                Dismiss
              </Button>
              <Button
                type="button"
                size="sm"
                className="rounded-full"
                onClick={handleAcceptAutosaveRestore}
              >
                Restore
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ── Body ── */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden relative">

        {/* Left panel — floating on desktop, docked on mobile */}
        <aside
          className={cn(
            "hidden flex-col overflow-hidden border-r border-[color:var(--border-soft)]",
            "xl:absolute xl:left-0 xl:top-0 xl:bottom-0 xl:z-30",
            "xl:border-r xl:border-l-0 xl:bg-[var(--background)] xl:shadow-lg",
            "xl:transition-all xl:duration-300 xl:ease-out",
            desktopSidebarOpen
              ? "xl:flex xl:w-80"
              : "xl:flex xl:w-16 xl:items-center"
          )}
          role="region"
          aria-label="Workspace navigation and quick regions"
        >

          {/* Collapse toggle button (desktop only) */}
          <div className="hidden xl:flex shrink-0 justify-center px-2 py-2 border-b border-[color:var(--border-soft)]">
            <Button
              type="button"
              variant="ghost"
              className={cn("rounded-full gap-1.5 transition-all", desktopSidebarOpen ? "px-3" : "px-2")}
              onClick={() => setDesktopSidebarOpen(!desktopSidebarOpen)}
              aria-label={desktopSidebarOpen ? "Collapse tools panel" : "Expand tools panel"}
              aria-pressed={desktopSidebarOpen}
            >
              <ChevronLeft className={cn("h-4 w-4 transition-transform shrink-0", !desktopSidebarOpen && "rotate-180")} />
              {desktopSidebarOpen && <span className="text-xs font-medium">Collapse</span>}
            </Button>
          </div>

          {/* Main content — hidden when collapsed */}
          <div className={cn(
            "min-h-0 flex-1 overflow-y-auto p-2.5 space-y-2.5",
            !desktopSidebarOpen && "xl:hidden"
          )} data-demo-id="demo-drawing">
            <WorkspaceToolRail
              shellMode={data.shellMode}
              viewMode={data.viewMode}
              drawingTool={state.drawingTool}
              snapToGrid={state.snapToGrid}
              drawCount={state.drawnShapes.length}
              exportBusy={exportBusy}
              captureMode={captureMode}
              figureTitle={captureFigure.title}
              figureSubtitle={captureFigure.subtitle}
              onOpenFocused={handleOpenGuidedMode}
              onOpenWorkspace={handleOpenBoardMode}
              onOpenLibrary={handleOpenLibraryMode}
              onSelectDrawingTool={state.setDrawingTool}
              onOpenImport={handleOpenImport}
              onToggleSnapGrid={() => state.setSnapToGrid((value) => !value)}
              onClearDrawings={() => state.setDrawnShapes([])}
              onToggleCaptureMode={() => setCaptureMode((value) => !value)}
              onFigureTitleChange={(value) =>
                setCaptureFigure((current) => ({ ...current, title: value }))
              }
              onFigureSubtitleChange={(value) =>
                setCaptureFigure((current) => ({ ...current, subtitle: value }))
              }
              onExportGeoJson={handleExportGeoJson}
              onExportCsv={() => {
                void handleExportCsv();
              }}
              onCapturePng={() => {
                void handleCapturePng();
              }}
              onExportBundle={() => {
                void handleExportBundle();
              }}
              onOpenPrint={() => setPrintLayoutOpen(true)}
              onSaveProject={handleSaveProject}
              onLoadProject={handleOpenProjectFile}
            />

            {/* Sidebar (profiles + quick regions) */}
            <div className="min-h-0" data-walkthrough="lens-selector">{sidebarElement}</div>
          </div>

          {/* AddViewTray removed — use toolbar workbench button instead */}

        </aside>

        {/* Globe area */}
        <main
          id="main-content"
          ref={globeAreaRef}
          className="relative flex-1 min-h-0 lg:min-h-0 xl:min-h-0"
          data-walkthrough="globe"
          data-demo-id="demo-globe"
        >
          <FileDropZone
            ref={fileDropZoneRef}
            onImportLayer={handleImportedLayer}
            onImportError={(message) =>
              setWorkspaceNotice({
                tone: "warning",
                message,
              })
            }
          >
          <ClientErrorBoundary
            title="The map needs a restart"
            message="The rest of the page still works. Try the map again, or use the cards in the meantime."
          >
            <div className="absolute inset-0">
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-28 bg-gradient-to-b from-[var(--surface-overlay)] to-transparent" />
              {!webglAvailable ? (
                <NoMapNotice />
              ) : !state.mapEngineReady ? (
                <div className="flex h-full items-center justify-center bg-[var(--surface-panel)] text-[var(--muted-foreground)]">
                  Loading map...
                </div>
              ) : state.mapEngine === "maplibre" ? (
                <MapLibreMap
                  selectedPoint={state.selectedPoint}
                  selectedRegion={state.selectedRegion}
                  globeViewMode={state.globeViewMode}
                  spotSurvey={describeSpotSurvey(data.geodata?.terrainDerivatives, data.lidarCheck)}
                  onRetrySurvey={data.lidarCheck === "failed" ? data.retryLidarCheck : undefined}
                  spotSlopeDegrees={data.geodata?.terrainDerivatives?.slopeDegrees ?? null}
                  userFix={userFix}
                  forestSwipe={demoForestSwipe}
                  onPointSelect={(coords) => {
                    setCalloutDismissed(false);
                    state.selectPoint(coords);
                    data.handleLocationSelection();
                  }}
                />
              ) : (
                <GlobeErrorBoundary
                  key={globeTry}
                  available={GLOBE_AVAILABLE}
                  onError={() => setGlobeCrashed(true)}
                  fallback={
                    <MapLibreMap
                      selectedPoint={state.selectedPoint}
                      selectedRegion={state.selectedRegion}
                      globeViewMode={state.globeViewMode}
                      spotSurvey={describeSpotSurvey(data.geodata?.terrainDerivatives, data.lidarCheck)}
                      onRetrySurvey={data.lidarCheck === "failed" ? data.retryLidarCheck : undefined}
                      spotSlopeDegrees={data.geodata?.terrainDerivatives?.slopeDegrees ?? null}
                      userFix={userFix}
                      forestSwipe={demoForestSwipe}
                      onPointSelect={(coords) => {
                        setCalloutDismissed(false);
                        state.selectPoint(coords);
                        data.handleLocationSelection();
                      }}
                    />
                  }
                >
                <CesiumGlobe
                  selectedPoint={state.selectedPoint}
                  selectedRegion={state.selectedRegion}
                  globeViewMode={state.globeViewMode}
                  globeRotateMode={state.globeRotateMode}
                  subsurfaceRenderMode={state.subsurfaceRenderMode}
                  onPointSelect={(coords) => {
                    setCalloutDismissed(false);
                    state.selectPoint(coords);
                    data.handleLocationSelection();
                  }}
                  savedSites={data.sites}
                  layers={state.layers}
                  subsurfaceDatasets={data.subsurfaceDatasets}
                  terrainExaggeration={state.terrainExaggeration}
                  earthquakeMarkers={state.earthquakeMarkers}
                  trailMarkers={data.npsParks}
                  driveMode={state.driveMode}
                  onExitDriveMode={() => state.setDriveMode(false)}
                  drawingTool={state.drawingTool}
                  drawnShapes={state.drawnShapes}
                  importedLayers={state.importedLayers}
                  activeImportedLayerId={state.activeImportedLayerId}
                  selectedImportedFeatureId={state.selectedImportedFeatureId}
                  wmsLayers={state.wmsLayers}
                  onShapeComplete={handleShapeComplete}
                  onVertexDrag={state.updateDrawnShapeVertex}
                  onCancelDrawing={() => state.setDrawingTool("none")}
                  snapToGrid={state.snapToGrid}
                  captureMode={captureOverlayVisible}
                  forestSwipe={demoForestSwipe}
                  routeCoordinates={state.routeCoordinates}
                  onGlobeApiChange={handleGlobeApiChange}
                  featureInspectMode={state.featureInspectMode}
                  onIdentifyResult={state.setIdentifyResult}
                  customLayers={state.customLayers}
                />
                </GlobeErrorBoundary>
              )}
            </div>
          </ClientErrorBoundary>

          {/* Globe controls — pill cluster bottom-right (desktop only) */}
          <div className="absolute bottom-[calc(var(--map-floor)+3.75rem)] right-[var(--map-right)] z-20 hidden flex-col overflow-hidden rounded-[2rem] border border-[color:var(--border-soft)] bg-[var(--surface-overlay)] shadow-[var(--shadow-panel)] backdrop-blur-xl lg:flex">
            <button
              type="button"
              aria-pressed={state.mapEngine === "cesium"}
              aria-label="Switch to 3D globe"
              title="3D globe (Cesium)"
              onClick={() => showMap("cesium")}
              className={cn(
                "flex h-11 w-11 items-center justify-center transition duration-150",
                state.mapEngine === "cesium"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-foreground)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--surface-soft)] hover:text-[var(--foreground)]",
              )}
            >
              <Globe className="h-4 w-4" />
            </button>
            <div className="h-px bg-[color:var(--border-soft)]" />
            <button
              type="button"
              aria-pressed={state.mapEngine === "maplibre"}
              aria-label="Switch to 2D map"
              title="2D flat map (MapLibre)"
              onClick={() => showMap("maplibre")}
              className={cn(
                "flex h-11 w-11 items-center justify-center transition duration-150",
                state.mapEngine === "maplibre"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-foreground)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--surface-soft)] hover:text-[var(--foreground)]",
              )}
            >
              <Map className="h-4 w-4" />
            </button>
            {/* Drive mode hidden — not demo-ready */}
          </div>

          <div className="hidden lg:contents">
          <GlobeViewSelector
            globeViewMode={state.globeViewMode}
            onChange={state.setGlobeViewMode}
            subsurfaceRenderMode={state.subsurfaceRenderMode}
          />
          {flatMap || !webglAvailable ? null : (
          <DataLayers
            layers={state.layers}
            onChange={state.setLayers}
            open={layersPanelOpen}
            onOpenChange={setLayersPanelOpen}
            importedLayers={state.importedLayers}
            activeImportedLayerId={state.activeImportedLayerId}
            onToggleImportedLayerVisibility={state.toggleImportedLayerVisibility}
            onUpdateImportedLayerStyle={state.updateImportedLayerStyle}
            onRemoveImportedLayer={state.removeImportedLayer}
            onMoveImportedLayer={state.moveImportedLayer}
            onFlyToImportedLayer={(layer) => globeApiRef.current?.flyToBounds(layer.bounds)}
            onOpenImportedLayerTable={handleOpenImportedLayerTable}
            drawnShapes={state.drawnShapes}
            wmsLayers={state.wmsLayers}
            onAddWmsLayer={state.addWmsLayer}
            onRemoveWmsLayer={state.removeWmsLayer}
            onToggleWmsLayerVisibility={state.toggleWmsLayerVisibility}
            onSetWmsLayerOpacity={state.setWmsLayerOpacity}
            onMoveWmsLayer={state.moveWmsLayer}
            customLayers={customLayers}
            onAddCustomLayer={addCustomLayer}
            onRemoveCustomLayer={removeCustomLayer}
            onToggleCustomLayer={toggleCustomLayer}
            onSetCustomLayerOpacity={setCustomLayerOpacity}
            onMoveCustomLayer={moveCustomLayer}
          />
          )}
          </div>
          {captureOverlayVisible ? (
            <TopographicCaptureOverlay
              locationName={state.selectedLocationName}
              selectedPoint={state.selectedPoint}
              selectedRegionName={state.selectedRegion.name}
              profile={state.activeProfile}
              globeView={captureViewSnapshot}
              terrainExaggeration={state.terrainExaggeration}
              activeLayerLabels={activeLayerLabels}
              figure={captureFigure}
              drawnShapeCount={state.drawnShapes.length}
              savedSiteCount={data.sites.length}
            />
          ) : null}

          {/* Centred between the Map Style button and the LiDAR button; it scrolls
              on a short screen instead of covering them. */}
          <div className={cn(
            "pointer-events-none absolute bottom-[calc(var(--map-floor)+10.25rem)] left-[var(--map-left)] top-[4.5rem] z-20 hidden items-center transition-all duration-300 ease-out",
            // With no map at all there's nothing to draw on.
            webglAvailable && "lg:flex",
          )}>
            <div data-walkthrough="drawing-tools" className="pointer-events-auto max-h-full overflow-y-auto scrollbar-thin rounded-[1.75rem] border border-[color:var(--border-soft)] bg-[var(--surface-overlay-light)] px-2.5 py-3 shadow-[var(--shadow-panel)] backdrop-blur-lg flex flex-col items-center gap-2">
              {flatMap ? (
                <FlatMapNote
                  globeFailed={globeFailed}
                  onShowGlobe={globeFailed && !GLOBE_AVAILABLE ? undefined : () => showMap("cesium")}
                />
              ) : (
              <DrawingToolbar
                drawingTool={state.drawingTool}
                onSelectTool={state.setDrawingTool}
                drawnShapes={state.drawnShapes}
                onClearAll={() => state.setDrawnShapes([])}
                onDeleteShape={state.removeDrawnShape}
                canUndo={state.canUndo}
                canRedo={state.canRedo}
                onUndo={state.undoDrawing}
                onRedo={state.redoDrawing}
                onRenameShape={state.renameShape}
                onExportGeoJSON={handleExportGeoJson}
                snapToGrid={state.snapToGrid}
                onToggleSnapToGrid={() => state.setSnapToGrid((v) => !v)}
                onOpenImport={handleOpenImport}
              />
              )}
            </div>
          </div>

          {/* Map callout — appears on point select, hides when right panel opens */}
          {(state.locationReady || data.loading) && !rightPanelOpen && !calloutDismissed ? (
            <div className="hidden lg:contents">
            <MapCallout
              geodata={data.geodata}
              score={data.siteScore}
              profile={state.activeProfile}
              locationName={state.selectedLocationName}
              loading={data.loading}
              pendingCoords={state.selectedPoint}
              lensLabel={state.activeLensId ? getExplorerLensById(state.activeLensId)?.label : undefined}
              onOpenAnalysis={() => {
                const firstCard = data.primaryCards[0];
                if (firstCard) data.setActivePrimaryCardId(firstCard.id);
                if (data.shellMode === "minimal") setShellMode("guided");
                if (typeof window !== "undefined") {
                  window.requestAnimationFrame(() => {
                    document
                      .getElementById("primary-card-active-location")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  });
                }
              }}
              onDismiss={() => setCalloutDismissed(true)}
            />
            </div>
          ) : null}

          {/* The spot's coordinates on the 2D map; the 3D globe has its own readout there */}
          {state.selectedPoint && flatMap && (
            <div className="absolute bottom-[var(--map-floor)] left-[var(--map-left)] z-20 hidden lg:flex items-center gap-2 rounded-[1.75rem] border border-[color:var(--border-soft)] bg-[var(--surface-panel)] px-4 py-2.5 shadow-[var(--shadow-panel)] backdrop-blur-lg text-xs text-[var(--muted-foreground)] tabular-nums">
              <span>
                {Math.abs(state.selectedPoint.lat).toFixed(4)}°{state.selectedPoint.lat >= 0 ? "N" : "S"}
              </span>
              <span>
                {Math.abs(state.selectedPoint.lng).toFixed(4)}°{state.selectedPoint.lng >= 0 ? "E" : "W"}
              </span>
              {data.geodata?.elevationMeters != null ? (
                <span className="ml-2 border-l border-[color:var(--border-soft)] pl-2">
                  {formatHeight(data.geodata.elevationMeters, unitsFor(state.selectedPoint))}
                </span>
              ) : null}
            </div>
          )}

          {/* Floating location footer card */}
          {(state.locationReady || data.loading) ? (
            <div className={cn(
              "absolute bottom-8 z-20 hidden xl:flex items-center gap-3",
              "left-[calc((100%+var(--map-left)-var(--map-right))/2)] -translate-x-1/2",
              "max-w-[calc(100%-var(--map-left)-var(--map-right))]",
              "rounded-[1.75rem] border border-[color:var(--border-soft)] bg-[var(--surface-panel)] px-4 py-2.5 shadow-[var(--shadow-panel)] backdrop-blur-lg",
              "animate-in fade-in slide-in-from-bottom-2 duration-300",
            )}>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[var(--foreground)]">
                  {data.loading && !state.selectedLocationName ? "Analyzing…" : (state.selectedLocationDisplayName ?? state.selectedLocationName)}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2 border-l border-[color:var(--border-soft)] pl-3">
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  className="rounded-full h-8 text-xs"
                  onClick={() => {
                    if (!rightPanelOpen) {
                      const firstCard = data.primaryCards[0];
                      if (firstCard) data.setActivePrimaryCardId(firstCard.id);
                      if (data.shellMode === "minimal") setShellMode("guided");
                    }
                    setDesktopRightPanelOpen(true);
                  }}
                >
                  <Globe className="mr-1.5 h-3 w-3" />
                  Explore
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="rounded-full h-8 text-xs"
                  disabled={data.reportLoading}
                  onClick={handleGenerateReport}
                >
                  <FileText className="mr-1.5 h-3 w-3" />
                  {data.reportLoading ? "Building…" : "Report"}
                </Button>
                <button
                  type="button"
                  onClick={() => setCommandPaletteOpen(true)}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)] text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
                  title="More actions"
                  aria-label="More actions"
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : null}

          {/* Coord readout — click to copy */}
          </FileDropZone>
        </main>

        {/* Right panel (desktop) / inline content (mobile) */}
        {rightPanelOpen ? (
          <aside
            id="evidence-panel"
            tabIndex={-1}
            className={cn(
              "hidden flex-col border-[color:var(--border-soft)] lg:flex",
              "lg:absolute lg:right-0 lg:top-0 lg:bottom-0 lg:border-l lg:overflow-y-auto",
              "lg:bg-[var(--background)] lg:shadow-lg lg:z-20",
              "lg:transition-all lg:duration-300 lg:ease-out",
              desktopRightPanelOpen
                ? "lg:w-[380px]"
                : "lg:w-16 lg:items-center"
            )}
            role="region"
            aria-label="Analysis cards and workspace panels"
            data-demo-id="demo-panel"
          >
            {/* Collapse toggle button (desktop only) */}
            <div className="hidden lg:flex shrink-0 justify-center px-2 py-2 border-b border-[color:var(--border-soft)]">
              <Button
                type="button"
                variant="ghost"
                className={cn("rounded-full gap-1.5 transition-all", desktopRightPanelOpen ? "px-3" : "px-2")}
                onClick={() => setDesktopRightPanelOpen(!desktopRightPanelOpen)}
                aria-label={desktopRightPanelOpen ? "Collapse cards panel" : "Expand cards panel"}
                aria-pressed={desktopRightPanelOpen}
              >
                <ChevronLeft className={cn("h-4 w-4 transition-transform shrink-0", desktopRightPanelOpen && "rotate-180")} />
                {desktopRightPanelOpen && <span className="text-xs font-medium">Collapse</span>}
              </Button>
            </div>

            <CardDisplayProvider value={{ defaultCollapsed: true }}>
              {desktopRightPanelOpen && rightPanelContent}
            </CardDisplayProvider>
          </aside>
        ) : null}
      </div>

      {/* ── Bottom bar for 1024 to 1279 wide. Phones have the sheet, wider screens the floating location card ── */}
      <footer
        role="toolbar"
        className="hidden shrink-0 items-center gap-3 border-t border-[color:var(--border-soft)] bg-[var(--background-elevated)] px-4 py-3 lg:flex xl:hidden"
        aria-label="Workspace actions"
      >
        <div className="min-w-0 flex-1 xl:max-w-[28rem]" data-walkthrough="score-card" data-demo-id="demo-score">
          {(state.locationReady || data.loading || data.error) ? (
            <AnalysisOverviewBanner
              compact
              geodata={data.geodata}
              score={data.siteScore}
              profile={state.activeProfile}
              locationName={state.selectedLocationName}
              loading={data.loading}
              error={data.error}
              onOpenFactorBreakdown={() => openCard("factor-breakdown")}
              onOpenSources={() => openCard("source-awareness")}
              lensLabel={state.activeLensId ? getExplorerLensById(state.activeLensId)?.label : undefined}
            />
          ) : (
            <span className="text-sm text-[var(--muted-foreground)]">
              Search a location to begin analysis
            </span>
          )}
        </div>

        <div className="ml-auto flex flex-nowrap shrink-0 items-center gap-3">
          <Button
            type="button"
            variant="default"
            size="sm"
            className="shrink-0 whitespace-nowrap rounded-full"
            disabled={data.reportLoading}
            onClick={handleGenerateReport}
          >
          <FileText className="mr-1.5 h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {data.reportLoading ? "Building…" : "Generate report"}
          </span>
          <span className="sm:hidden">Report</span>
          </Button>
        </div>
      </footer>

      {/* Workspace notice — floating toast */}
      <PrintLayout
        open={printLayoutOpen}
        locationName={state.selectedLocationName}
        profileName={lensNameFor(state.activeLensId, state.activeProfile.name)}
        siteScore={data.siteScore}
        geodata={data.geodata}
        workspaceContentRef={rightPanelContentRef}
        captureMapSnapshot={captureGlobeArea}
        onClose={() => setPrintLayoutOpen(false)}
      />

      <AttributeTable
        open={attributeTableOpen}
        layer={activeImportedLayer}
        selectedFeatureId={state.selectedImportedFeatureId}
        onSelectFeature={state.setSelectedImportedFeatureId}
        onClose={handleCloseAttributeTable}
      />

      {workspaceNotice ? (
        <div
          className={cn(
            "fixed bottom-20 left-1/2 z-50 -translate-x-1/2 lg:left-[calc((100vw+var(--map-left)-var(--map-right))/2)] rounded-full border px-4 py-2 text-sm backdrop-blur-sm",
            workspaceNotice.tone === "warning"
              ? "border-[color:var(--warning-border)] bg-[var(--warning-solid)] text-[var(--warning-foreground)]"
              : "border-[color:var(--accent-strong)] bg-[var(--background-elevated)] text-[var(--foreground)]",
          )}
          role="status"
          aria-live="polite"
        >
          {workspaceNotice.message}
        </div>
      ) : null}

      {data.rateLimitToast ? (
        <div
          className="fixed bottom-36 left-1/2 z-50 -translate-x-1/2 lg:left-[calc((100vw+var(--map-left)-var(--map-right))/2)] rounded-full border border-[color:var(--warning-border)] bg-[var(--warning-solid)] px-4 py-2 text-sm text-[var(--warning-foreground)] backdrop-blur-sm"
          role="status"
          aria-live="polite"
        >
          {data.rateLimitToast}
        </div>
      ) : null}

      <KeyboardShortcuts
        open={keyboardShortcutsOpen}
        onClose={() => setKeyboardShortcutsOpen(false)}
      />

      <ToolReferenceSheet
        open={toolReferenceOpen}
        onClose={() => setToolReferenceOpen(false)}
      />

      <SettingsPanel
        open={settingsPanelOpen}
        onClose={() => setSettingsPanelOpen(false)}
      />

      <WalkthroughOverlay
        open={walkthroughOpen}
        steps={WALKTHROUGH_STEPS}
        onClose={dismissWalkthrough}
      />

      <FeatureInspectorPanel
        result={identifyResult}
        onClose={() => { setIdentifyResult(null); setFeatureInspectMode(false); }}
      />

      <GoToCoordinateDialog
        open={goToCoordsOpen}
        onClose={() => setGoToCoordsOpen(false)}
        onGoTo={(coords) => {
          selectWorkspacePoint(coords, `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`, undefined);
          setGoToCoordsOpen(false);
        }}
      />

      <WorkspaceCommandPalette
        open={commandPaletteOpen}
        items={commandPaletteItems}
        onClose={() => setCommandPaletteOpen(false)}
        onSelect={handleCommandPaletteSelect}
      />

      <input
        ref={projectFileInputRef}
        type="file"
        accept=".geosight,.json,application/json"
        className="hidden"
        onChange={(event) => {
          void handleLoadProjectFile(event);
        }}
      />

      {/* Mobile sidebar overlay */}
      {sidebarOpen ? (
        <div className="fixed inset-0 z-50 bg-[var(--background)]/70 backdrop-blur-sm xl:hidden">
          <div ref={sidebarRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Menu" className="absolute inset-y-0 left-0 outline-none flex w-full max-w-sm flex-col p-4">
            <div className="mb-3 flex shrink-0 justify-end">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="rounded-full"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            {/* Mode buttons in mobile sidebar */}
            <div className="mb-3 flex shrink-0 flex-wrap gap-1.5">
              <Button type="button" size="sm" variant={data.shellMode !== "board" ? "default" : "ghost"} className="rounded-full" onClick={() => { handleOpenGuidedMode(); setSidebarOpen(false); }}>
                Focus
              </Button>
              <Button type="button" size="sm" variant={data.shellMode === "board" && data.viewMode === "board" ? "default" : "ghost"} className="rounded-full" onClick={() => { handleOpenBoardMode(); setSidebarOpen(false); }}>
                Cards
              </Button>
              <Button type="button" size="sm" variant={data.shellMode === "board" && data.viewMode === "library" ? "default" : "ghost"} className="rounded-full" onClick={() => { handleOpenLibraryMode(); setSidebarOpen(false); }}>
                More cards
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden" data-walkthrough="lens-selector">{sidebarElement}</div>
          </div>
        </div>
      ) : null}

      <MobileChrome
        locationName={state.selectedLocationName}
        locationReady={state.locationReady}
        lensId={state.activeLensId}
        score={data.siteScore}
        loading={data.loading}
        spot={state.selectedPoint}
        onUserPositionChange={setUserFix}
        onLocate={(result) => {
          state.setInitError(null);
          setCalloutDismissed(false);
          state.selectPoint(
            result.coordinates,
            result.fullName ?? result.name,
            result.shortName,
          );
          data.handleLocationSelection();
        }}
        lookupQuery={state.init.locationQuery}
        lookingUp={state.initStatus === "resolving"}
        lookupError={state.initError}
        pickCount={state.pickCount}
        onSearchEdit={() => state.setInitError(null)}
        onOpenChat={() => {
          primeAgent("geo-analyst");
          setAgentPanelOpen(true);
        }}
        onUseMyLocation={(coords) => {
          state.setInitError(null);
          setCalloutDismissed(false);
          state.selectPoint(coords, "My location");
          data.handleLocationSelection();
        }}
        geodata={data.geodata}
        error={data.error}
        savedBriefAt={data.savedBriefAt}
        fieldAccessFailed={data.fieldAccessFailed}
        landCheck={data.landCheck}
        mapEngine={state.mapEngine}
        onMapEngineChange={showMap}
        keepSheetDown={discoveryShown || activeDemoScenario !== null}
        onOpenSavedBrief={(coords, name) => {
          state.setInitError(null);
          setCalloutDismissed(false);
          state.selectPoint(coords, name);
          data.handleLocationSelection();
        }}
      />

      {activeDemoScenario && (
        <DemoRunner
          scenario={activeDemoScenario}
          dataReady={!data.loading && (!!data.geodata || !!data.error)}
          onOpenCard={(cardId) => {
            setDesktopRightPanelOpen(true);
            if (data.primaryCards.some((card) => card.id === cardId)) {
              data.setActivePrimaryCardId(cardId);
              setShellMode("guided");
            } else {
              openCard(cardId);
            }
          }}
          onForestSwipe={setDemoForestSwipe}
          onStop={() => setActiveDemoScenario(null)}
        />
      )}

      <GeoScribeReportPanel
        open={data.reportOpen}
        locationName={state.selectedLocationName}
        loading={data.reportLoading}
        error={data.reportError}
        markdown={data.reportMarkdown}
        mode={data.reportMode}
        generatedAt={data.reportGeneratedAt}
        sources={reportSources}
        sourceNotes={data.geodata?.sourceNotes ?? []}
        onClose={data.closeReportPanel}
      />

      {!activeDemoScenario ? (
        <DiscoveryTourCard
          onShownChange={setDiscoveryShown}
          onGo={(discovery) => {
            setCalloutDismissed(false);
            state.selectPoint({ lat: discovery.lat, lng: discovery.lng }, discovery.name);
            data.handleLocationSelection();
          }}
        />
      ) : null}
    </div>
  );
}
