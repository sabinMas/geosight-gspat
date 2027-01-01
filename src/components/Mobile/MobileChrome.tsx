"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  Crosshair,
  Globe,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation2,
  Sparkles,
  WifiOff,
  X,
} from "lucide-react";
import { SearchBar } from "@/components/Shell/SearchBar";
import { MobileBottomSheet } from "@/components/Mobile/MobileBottomSheet";
import { FieldBrief } from "@/components/Mobile/FieldBrief";
import { SavedOnPhone } from "@/components/Mobile/SavedOnPhone";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { requestCompassPermission, useCompassHeading } from "@/hooks/useCompassHeading";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BRIEF_TABS, defaultBriefTab, type BriefTab } from "@/lib/brief-tabs";
import type { LandCheck } from "@/lib/land-status";
import { findSavedBrief } from "@/lib/offline-briefs";
import { describeFollowing, locateAction } from "@/lib/phone-locate";
import { NO_BRIEF_WATCH, watchBrief, type SheetSnap } from "@/lib/phone-sheet";
import {
  arrowRotation,
  bearingDeg,
  describeAccuracy,
  describeWayToSpot,
  fixFromPosition,
  type UserFix,
} from "@/lib/way-back";
import { describeScoreBasis } from "@/lib/scoring";
import { Coordinates, GeodataResult, LocationSearchResult, SiteScore } from "@/types";

interface MobileChromeProps {
  locationName: string;
  locationReady: boolean;
  /** The explorer lens the user picked, which sets the brief's opening tab. */
  lensId?: string | null;
  score: SiteScore | null;
  loading: boolean;
  onLocate: (result: LocationSearchResult) => void;
  /** The place in the link that opened this page, while there's no spot yet. */
  lookupQuery?: string;
  /** True while that place is being looked up. */
  lookingUp?: boolean;
  /** Why that place didn't open, in plain words. */
  lookupError?: string | null;
  /** Goes up with each picked spot; see SearchBar. */
  pickCount?: number;
  /** Called when the person edits the search text. */
  onSearchEdit?: () => void;
  /** The selected spot, for the "way back" line while following your position. */
  spot?: Coordinates | null;
  /** Every GPS fix while following, with its accuracy; null when following stops. */
  onUserPositionChange?: (fix: UserFix | null) => void;
  /** Called with the user's position when it should become the spot. */
  onUseMyLocation?: (coords: Coordinates) => void;
  onOpenChat: () => void;
  geodata?: GeodataResult | null;
  error?: string | null;
  savedBriefAt?: number | null;
  /** True when this device couldn't look up roads, trails and water. */
  fieldAccessFailed?: boolean;
  landCheck?: LandCheck;
  mapEngine?: "cesium" | "maplibre";
  onMapEngineChange?: (engine: "cesium" | "maplibre") => void;
  /** Keep the sheet down when a brief arrives, while a tour is showing. */
  keepSheetDown?: boolean;
  /** Open a brief saved on this phone. */
  onOpenSavedBrief?: (coords: Coordinates, name: string) => void;
}

export function MobileChrome({
  locationName,
  locationReady,
  lensId = null,
  score,
  loading,
  onLocate,
  lookupQuery = "",
  lookingUp = false,
  lookupError = null,
  pickCount,
  onSearchEdit,
  spot = null,
  onUserPositionChange,
  onUseMyLocation,
  onOpenChat,
  geodata = null,
  error = null,
  savedBriefAt = null,
  fieldAccessFailed = false,
  landCheck = "unknown",
  mapEngine,
  onMapEngineChange,
  keepSheetDown = false,
  onOpenSavedBrief,
}: MobileChromeProps) {
  const [snap, setSnap] = useState<SheetSnap>("peek");
  const [tab, setTab] = useState<BriefTab>(() => defaultBriefTab(lensId));
  useEffect(() => {
    setTab(defaultBriefTab(lensId));
  }, [lensId]);

  // Open the brief by itself once per spot, when it arrives.
  const briefWatch = useRef(NO_BRIEF_WATCH);
  const spotKey = locationReady && spot ? `${spot.lat},${spot.lng}` : null;
  useEffect(() => {
    const next = watchBrief(briefWatch.current, { spotKey, loading, brief: geodata, error });
    briefWatch.current = next.watch;
    if (next.open && !keepSheetDown) setSnap((current) => (current === "peek" ? "half" : current));
  }, [spotKey, loading, geodata, error, keepSheetDown]);

  const moveSheet = useCallback((next: SheetSnap) => {
    briefWatch.current = { ...briefWatch.current, settled: true };
    setSnap(next);
  }, []);
  const [tracking, setTracking] = useState(false);
  const [locateMessage, setLocateMessage] = useState<string | null>(null);
  /** "Following you… Brief here instead", while a spot somewhere else is open. */
  const [followNoteOpen, setFollowNoteOpen] = useState(false);
  const [fix, setFix] = useState<UserFix | null>(null);
  const watchId = useRef<number | null>(null);
  const awaitingFirstFix = useRef(false);
  const online = useOnlineStatus();
  // Read when the first fix lands, which can be well after the tap.
  const openSpotRef = useRef<Coordinates | null>(null);
  useEffect(() => {
    openSpotRef.current = locationReady ? spot : null;
  }, [locationReady, spot]);

  const stopTracking = useCallback(() => {
    if (watchId.current !== null && typeof navigator !== "undefined") {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
    setTracking(false);
    setFollowNoteOpen(false);
    setFix(null);
    onUserPositionChange?.(null);
  }, [onUserPositionChange]);

  const startTracking = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocateMessage("This browser can't share your location.");
      return;
    }
    setTracking(true);
    setLocateMessage("Finding your position…");
    // Ask for the compass inside the same tap; iPhones refuse the ask otherwise.
    void requestCompassPermission();
    awaitingFirstFix.current = true;
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const nextFix = fixFromPosition(pos);
        const coords = { lat: nextFix.lat, lng: nextFix.lng };
        setFix(nextFix);
        onUserPositionChange?.(nextFix);
        if (awaitingFirstFix.current) {
          awaitingFirstFix.current = false;
          setLocateMessage(null);
          const action = locateAction(nextFix, openSpotRef.current);
          if (action === "brief") onUseMyLocation?.(coords);
          setFollowNoteOpen(action === "offer");
        }
      },
      (positionError) => {
        awaitingFirstFix.current = false;
        setTracking(false);
        setFollowNoteOpen(false);
        setFix(null);
        onUserPositionChange?.(null);
        if (watchId.current !== null) {
          navigator.geolocation.clearWatch(watchId.current);
        }
        watchId.current = null;
        setLocateMessage(
          positionError.code === positionError.PERMISSION_DENIED
            ? "Location is off for this site. Allow it in your browser settings to see where you are."
            : "Couldn't get a GPS fix. Try again with a clearer view of the sky.",
        );
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
  }, [onUserPositionChange, onUseMyLocation]);

  useEffect(() => () => stopTracking(), [stopTracking]);

  const tabLabel = BRIEF_TABS.find((item) => item.id === tab)?.label;
  const scoreValue = score && score.total !== null && !loading ? Math.round(score.total) : null;
  const scoreBasis = scoreValue !== null ? describeScoreBasis(score) : null;
  const wayToSpot = tracking && fix && spot && locationReady ? describeWayToSpot(fix, spot) : null;
  const wayBack =
    wayToSpot && fix ? [wayToSpot, describeAccuracy(fix.accuracyM)].filter(Boolean).join(" · ") : null;
  const followNoteShown = followNoteOpen && fix !== null;
  // With no signal, only offer a brief here if one is saved on this phone.
  const fixLat = fix ? Number(fix.lat.toFixed(3)) : null;
  const fixLng = fix ? Number(fix.lng.toFixed(3)) : null;
  const canBriefHere = useMemo(
    () =>
      online ||
      (followNoteShown && fixLat !== null && fixLng !== null && findSavedBrief(fixLat, fixLng) !== null),
    [online, followNoteShown, fixLat, fixLng],
  );
  const compassHeading = useCompassHeading(tracking);
  // Point the arrow with the compass, or with the direction of travel while walking.
  const facing = compassHeading ?? fix?.headingDeg ?? null;
  const arrowDeg =
    wayToSpot && fix && spot && facing !== null && wayToSpot !== "You're at the spot"
      ? arrowRotation(bearingDeg(fix, spot), facing)
      : null;

  const finding = !locationReady && lookingUp;
  const title = locationReady
    ? locationName
    : finding
      ? `Finding ${lookupQuery}…`
      : lookupError ?? "Search a place to begin";

  const peek = (
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)]">
        {scoreValue !== null ? (
          <>
            <span aria-hidden="true" className="text-center leading-none text-[var(--foreground)]">
              <span className="block text-sm font-semibold leading-none tabular-nums">{scoreValue}</span>
              <span className="text-xs leading-none">/100</span>
            </span>
            <span className="sr-only">Score {scoreValue} out of 100</span>
          </>
        ) : finding ? (
          <Loader2 className="h-4 w-4 animate-spin text-[var(--muted-foreground)]" />
        ) : (
          <MapPin className="h-4 w-4 text-[var(--muted-foreground)]" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {/* One lasting element, so screen readers hear finding, found and not found. */}
        <div
          role="status"
          className={cn(
            "text-sm font-semibold text-[var(--foreground)]",
            locationReady || finding || !lookupError ? "truncate" : "line-clamp-3",
          )}
        >
          {title}
        </div>
        {wayBack ? (
          <div className="flex items-center gap-1 text-xs font-medium text-[var(--accent-text)]" aria-live="polite">
            {arrowDeg !== null ? (
              <Navigation2
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 fill-current transition-transform"
                style={{ transform: `rotate(${Math.round(arrowDeg)}deg)` }}
              />
            ) : null}
            <span className="truncate">{wayBack}</span>
          </div>
        ) : lookupError && !locationReady ? null : (
          <div className="truncate text-xs text-[var(--muted-foreground)]">
            {locationReady
              ? [tabLabel, scoreBasis && `Score ${scoreBasis}`].filter(Boolean).join(" · ")
              : finding
                ? "This can take a few seconds"
                : "Tap the search above"}
          </div>
        )}
      </div>
      {locationReady ? (
        <Button
          type="button"
          size="icon"
          variant="default"
          className="h-11 w-11 shrink-0 rounded-full"
          onClick={(e) => {
            e.stopPropagation();
            onOpenChat();
          }}
          aria-label="Ask GeoSight about this place"
        >
          <Sparkles className="h-4 w-4" />
        </Button>
      ) : null}
    </div>
  );

  const body = (
    <div className="space-y-3">
      {error ? (
        <p role="status" className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--foreground)]">
          {error}
        </p>
      ) : null}

      <FieldBrief
        geodata={locationReady ? geodata : null}
        loading={loading}
        savedBriefAt={savedBriefAt}
        fieldAccessFailed={fieldAccessFailed}
        landCheck={landCheck}
        spot={spot}
        tab={tab}
        onTabChange={setTab}
        spotName={locationReady ? locationName : null}
      />

      {locationReady ? (
        <Button
          type="button"
          variant="default"
          className="min-h-11 w-full rounded-full"
          onClick={onOpenChat}
          disabled={!online}
        >
          <Sparkles className="mr-2 h-4 w-4" />
          {online ? "Ask GeoSight about this place" : "Ask GeoSight needs signal"}
        </Button>
      ) : null}

      {onOpenSavedBrief ? (
        <SavedOnPhone
          geodata={locationReady && !loading ? geodata : null}
          spot={spot}
          locationName={locationName}
          locationReady={locationReady}
          online={online}
          showingSavedCopy={savedBriefAt !== null}
          onOpen={(coords, name) => {
            setSnap("half");
            onOpenSavedBrief(coords, name);
          }}
        />
      ) : null}
    </div>
  );

  return (
    <div className="lg:hidden">
      {/* Floating top bar: back + search */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex items-start gap-2 px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
        <Link
          href="/"
          aria-label="Back to landing"
          className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[color:var(--border-soft)] bg-[var(--background-elevated)] text-[var(--foreground)] shadow-[var(--shadow-panel)]"
        >
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <div className="pointer-events-auto min-w-0 flex-1 rounded-full border border-[color:var(--border-soft)] bg-[var(--background-elevated)] px-1 shadow-[var(--shadow-panel)]">
          <SearchBar
            compact
            placeholder="Search a place"
            submitLabel="Go"
            pickCount={pickCount}
            syncValue={locationReady ? locationName : lookupQuery}
            onLocate={onLocate}
            onEdit={onSearchEdit}
          />
        </div>
      </div>

      {!online || locateMessage || followNoteShown ? (
        <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+3.75rem)] z-30 flex flex-col items-center gap-2 px-3">
          {!online ? (
            <div
              role="status"
              className="pointer-events-auto flex items-center gap-2 rounded-full bg-amber-500 px-4 py-2 text-sm font-semibold text-black shadow-[var(--shadow-panel)]"
            >
              <WifiOff className="h-4 w-4" />
              No signal. Showing saved briefs.
            </div>
          ) : null}
          {locateMessage ? (
            <button
              type="button"
              onClick={() => setLocateMessage(null)}
              className="pointer-events-auto max-w-sm rounded-2xl bg-[var(--background-elevated)] px-4 py-2 text-sm text-[var(--foreground)] shadow-[var(--shadow-panel)]"
            >
              {locateMessage}
            </button>
          ) : null}
          {followNoteShown ? (
            <div className="pointer-events-auto flex max-w-sm items-start gap-1 rounded-2xl bg-[var(--background-elevated)] py-1 pl-4 pr-1 text-sm text-[var(--foreground)] shadow-[var(--shadow-panel)]">
              <div className="min-w-0 flex-1 py-2">
                <p role="status">
                  {describeFollowing({ canBriefHere, onGlobe: mapEngine === "cesium" })}
                </p>
                {canBriefHere ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFollowNoteOpen(false);
                      onUseMyLocation?.({ lat: fix.lat, lng: fix.lng });
                    }}
                    className="mt-2 min-h-11 rounded-full border border-[color:var(--border-strong)] px-4 font-semibold"
                  >
                    Brief here instead
                  </button>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setFollowNoteOpen(false)}
                aria-label="Dismiss"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {mapEngine && onMapEngineChange ? (
        <button
          type="button"
          onClick={() => onMapEngineChange(mapEngine === "cesium" ? "maplibre" : "cesium")}
          aria-label={mapEngine === "cesium" ? "Switch to 2D map" : "Switch to 3D globe"}
          className={cn(
            "fixed left-3 z-30 flex h-12 items-center gap-2 rounded-full border border-[color:var(--border-soft)] bg-[var(--background-elevated)] px-4 text-sm font-semibold text-[var(--foreground)] shadow-[var(--shadow-panel)]",
            "bottom-[calc(var(--phone-controls)+4.5rem)]",
          )}
        >
          {mapEngine === "cesium" ? <MapIcon className="h-4 w-4" /> : <Globe className="h-4 w-4" />}
          {mapEngine === "cesium" ? "2D" : "3D"}
        </button>
      ) : null}

      {/* Floating locate-me */}
      <button
        type="button"
        onClick={() => (tracking ? stopTracking() : startTracking())}
        aria-label={
          tracking
            ? "Stop following my location"
            : locationReady
              ? "Show where I am"
              : "Brief where I'm standing"
        }
        className={cn(
          "fixed right-3 z-30 flex h-12 w-12 items-center justify-center rounded-full border bg-[var(--background-elevated)] shadow-[var(--shadow-panel)] transition",
          "bottom-[calc(var(--phone-controls)+1rem)]",
          tracking
            ? "border-[color:var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
            : "border-[color:var(--border-soft)] text-[var(--foreground)]",
        )}
      >
        <Crosshair className="h-5 w-5" />
      </button>

      <MobileBottomSheet snap={snap} onSnapChange={moveSheet} peekContent={peek}>
        {body}
      </MobileBottomSheet>
    </div>
  );
}
