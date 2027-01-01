"use client";

import Link from "next/link";
import { ComponentType, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Compass,
  Crosshair,
  Footprints,
  Layers,
  Loader2,
  MapPinned,
  Mountain,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ThemeToggle } from "@/components/Theme/ThemeToggle";
import { WalkthroughOverlay } from "@/components/Explore/WalkthroughOverlay";
import { useAgentPanel } from "@/context/AgentPanelContext";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { getCurrentCoordinates, parseCoordinates } from "@/lib/cesium-search";
import { LANDING_WALKTHROUGH_STEPS } from "@/lib/demos/walkthrough";
import {
  fetchLocationSuggestions,
  MIN_LOCATION_SUGGESTION_LENGTH,
} from "@/lib/location-search";
import { MATCHES_FAILED_MESSAGE, NO_MATCHES_MESSAGE, PlaceNotFoundError } from "@/lib/place-lookup";
import { LocationSearchResult } from "@/types";
import { EXPLORER_LENSES } from "@/lib/explorer-lenses";
import { buildExploreHref, getStartersForLens } from "@/lib/landing";
import { DEMO_SCENARIOS } from "@/lib/demo-scenarios";
import { Button } from "../ui/button";
import { Footer } from "./Footer";

const LANDING_WALKTHROUGH_STORAGE_KEY = "geosight-landing-walkthrough-seen";

/** The three tabs of the field brief, in the order the app shows them. */
const LENS_TABS: {
  id: string;
  label: string;
  blurb: string;
  icon: ComponentType<{ className?: string; size?: number }>;
}[] = [
  {
    id: "general-explore",
    label: "Discover",
    blurb: "LiDAR terrain, slope, hazards and weather for any spot.",
    icon: Compass,
  },
  {
    id: "trail-scout",
    label: "Trail",
    blurb: "Elevation, water, shade and conditions before a hike.",
    icon: Footprints,
  },
  {
    id: "hunt-planner",
    label: "Hunt",
    blurb: "Saddles, access, public land and water before you go.",
    icon: Target,
  },
];

const FEATURES = [
  {
    icon: Layers,
    title: "Bare-earth LiDAR",
    body: "Hillshade, slope and contours from USGS 3DEP, down to 1 m where it has been flown. Every layer shows its survey year.",
  },
  {
    icon: Smartphone,
    title: "A field brief on your phone",
    body: "Saddles nearby, what you can see from a spot, GPS coordinates in lat/long, UTM and MGRS, and a 3-day forecast. Briefs you open stay on the phone for when you lose signal.",
  },
  {
    icon: MapPinned,
    title: "Who manages the land",
    body: "Land mapped as public in PAD-US, with the agency that manages it. Boundaries can be off by tens of meters, so check signs on the ground.",
  },
] as const;

const TRUST_SOURCES = ["USGS 3DEP LiDAR", "PAD-US", "NOAA", "Open-Meteo", "NASA FIRMS", "OpenStreetMap"];

function TrustStrip() {
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-5"
      style={{ borderColor: "var(--border-soft)" }}
    >
      <span className="eyebrow">Data from</span>
      {TRUST_SOURCES.map((src) => (
        <span
          key={src}
          className="inline-flex items-center gap-1 text-xs"
          style={{ color: "var(--muted-foreground)" }}
        >
          <ShieldCheck className="h-3 w-3" style={{ color: "var(--accent)" }} />
          {src}
        </span>
      ))}
      <Link
        href="/sources"
        className="text-xs underline underline-offset-2"
        style={{ color: "var(--muted-foreground)" }}
      >
        All sources
      </Link>
    </div>
  );
}

export function LandingPage() {
  const router = useRouter();
  const { setUiContext } = useAgentPanel();
  const [lensId, setLensId] = useState<string>(LENS_TABS[0].id);
  const [locationQuery, setLocationQuery] = useState("");
  const [locationError, setLocationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const [demoPickerOpen, setDemoPickerOpen] = useState(false);
  const demoPickerRef = useDialogFocus<HTMLElement>(demoPickerOpen, () => setDemoPickerOpen(false));
  const [suggestions, setSuggestions] = useState<LocationSearchResult[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsNote, setSuggestionsNote] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [videoAudioEnabled, setVideoAudioEnabled] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Null until the screen is known. "play" starts it, "still" waits for a press of Play.
  const [introVideo, setIntroVideo] = useState<"play" | "still" | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const lens = useMemo(
    () => EXPLORER_LENSES.find((candidate) => candidate.id === lensId) ?? EXPLORER_LENSES[0],
    [lensId],
  );
  const activeTab = LENS_TABS.find((tab) => tab.id === lensId) ?? LENS_TABS[0];

  // Hiding the video with CSS still lets a phone download it, so it only gets an
  // address on screens that show it. It waits when people ask for less motion.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1024px)");
    const lessMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setIntroVideo(wide.matches ? (lessMotion.matches ? "still" : "play") : null);
    update();
    wide.addEventListener("change", update);
    lessMotion.addEventListener("change", update);
    return () => {
      wide.removeEventListener("change", update);
      lessMotion.removeEventListener("change", update);
    };
  }, []);

  const dismissWalkthrough = useCallback(() => {
    setWalkthroughOpen(false);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LANDING_WALKTHROUGH_STORAGE_KEY, "true");
    }
  }, []);

  useEffect(() => {
    setUiContext({
      activeProfile: lens.profileId,
      visiblePrimaryCardId: null,
      visibleWorkspaceCardIds: [],
      visibleControlCount: 5,
      visibleTextBlockCount: 4,
      shellMode: "minimal",
      locationSelected: false,
      geodataLoaded: false,
      geodataLoading: false,
      reportOpen: false,
    });
  }, [lens.profileId, setUiContext]);

  useEffect(() => {
    const query = locationQuery.trim();
    setActiveIndex(-1);
    setSuggestionsNote(null);

    if (parseCoordinates(query) || query.length < MIN_LOCATION_SUGGESTION_LENGTH) {
      setSuggestions([]);
      setSuggestionsLoading(false);
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setSuggestionsLoading(true);
      try {
        const results = await fetchLocationSuggestions(query, controller.signal);
        if (!controller.signal.aborted) setSuggestions(results);
      } catch (error) {
        if (!controller.signal.aborted) {
          setSuggestions([]);
          setSuggestionsNote(error instanceof PlaceNotFoundError ? NO_MATCHES_MESSAGE : MATCHES_FAILED_MESSAGE);
        }
      } finally {
        if (!controller.signal.aborted) setSuggestionsLoading(false);
      }
    }, 280);

    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [locationQuery]);

  const openPlace = (query: string) => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setLocationError("Type a place, an address or coordinates.");
      inputRef.current?.focus();
      return;
    }
    setLocationError(null);
    setSubmitting(true);
    router.push(
      buildExploreHref({
        profileId: lens.profileId,
        locationQuery: trimmed,
        entrySource: "landing",
        appMode: "explorer",
        lensId: lens.id,
      }),
    );
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (activeIndex >= 0 && suggestions[activeIndex]) {
      openSuggestion(suggestions[activeIndex]);
      return;
    }
    openPlace(locationQuery);
  };

  const openSuggestion = (suggestion: LocationSearchResult) => {
    setShowSuggestions(false);
    setLocationQuery(suggestion.name);
    setSubmitting(true);
    router.push(
      buildExploreHref({
        profileId: lens.profileId,
        // The coordinates decide the spot; this only names it.
        locationQuery: suggestion.fullName ?? suggestion.name,
        entrySource: "landing",
        appMode: "explorer",
        lensId: lens.id,
        lat: Number(suggestion.coordinates.lat.toFixed(6)),
        lng: Number(suggestion.coordinates.lng.toFixed(6)),
      }),
    );
  };

  const handleBriefHere = async () => {
    setLocationError(null);
    setLocating(true);
    try {
      const coords = await getCurrentCoordinates();
      router.push(
        buildExploreHref({
          profileId: lens.profileId,
          entrySource: "landing",
          appMode: "explorer",
          lensId: lens.id,
          lat: Number(coords.lat.toFixed(6)),
          lng: Number(coords.lng.toFixed(6)),
        }),
      );
    } catch (err) {
      setLocationError(err instanceof Error ? err.message : "Unable to read your location.");
      setLocating(false);
    }
  };

  const dropdownOpen = showSuggestions && (suggestionsLoading || suggestions.length > 0 || suggestionsNote !== null);
  const listOpen = showSuggestions && !suggestionsLoading && suggestions.length > 0;

  return (
    <div
      className="flex min-h-screen flex-col overflow-x-hidden"
      style={{
        background: `radial-gradient(ellipse at 20% 0%, color-mix(in srgb, var(--accent) 7%, transparent) 0%, transparent 60%), var(--background)`,
      }}
    >
      <header
        className="sticky top-0 z-30 border-b px-4 py-2.5 backdrop-blur-md sm:px-8"
        style={{
          borderColor: "var(--border-soft)",
          background: "color-mix(in srgb, var(--background) 90%, transparent)",
        }}
      >
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg border"
              style={{ borderColor: "var(--border-soft)", background: "var(--surface-panel)", color: "var(--accent)" }}
              aria-hidden="true"
            >
              <Mountain className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight" style={{ color: "var(--foreground)" }}>
              GeoSight
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/explore"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition hover:bg-[var(--surface-soft)]"
              style={{ borderColor: "var(--border-soft)", color: "var(--foreground)" }}
            >
              Open the map
            </Link>
            <ThemeToggle compact />
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto flex w-full max-w-5xl flex-col gap-12 px-4 pb-12 pt-6 sm:gap-16 sm:px-8 sm:pt-12"
      >
        <section className="grid items-start gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12">
          <div className="flex min-w-0 flex-col gap-5">
            <span
              className="inline-flex w-fit items-center rounded-full border px-3 py-1 text-xs font-medium"
              style={{
                borderColor: "var(--accent-strong)",
                background: "var(--accent-soft)",
                color: "var(--accent-foreground)",
              }}
            >
              Version 2 · LiDAR field scout
            </span>
            <h1
              className="text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl"
              style={{ color: "var(--foreground)" }}
            >
              See the ground <span style={{ color: "var(--muted-foreground)" }}>under the trees.</span>
            </h1>
            <p className="max-w-xl text-base leading-relaxed" style={{ color: "var(--muted-foreground)" }}>
              Scout a spot from home with bare-earth LiDAR, then take the same brief into the field. Live
              weather, trails and water load whenever you have signal.
            </p>

            {/* Start card: the one thing to do on this page */}
            <div
              className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-5"
              style={{
                background: "var(--surface-panel)",
                borderColor: "var(--border-soft)",
                boxShadow: "var(--shadow-soft)",
              }}
            >
              <div
                role="radiogroup"
                aria-label="What are you scouting for?"
                data-walkthrough="landing-lens-tabs"
                className="grid grid-cols-3 gap-1 rounded-xl border p-1"
                style={{ background: "var(--surface-soft)", borderColor: "var(--border-soft)" }}
              >
                {LENS_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const selected = tab.id === lensId;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setLensId(tab.id)}
                      className="flex h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition"
                      style={{
                        background: selected ? "var(--background-elevated, var(--surface-panel))" : "transparent",
                        color: selected ? "var(--foreground)" : "var(--muted-foreground)",
                        boxShadow: selected ? "var(--shadow-soft)" : "none",
                      }}
                    >
                      <Icon size={15} />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <p className="-mt-1 text-sm" style={{ color: "var(--muted-foreground)" }}>
                {activeTab.blurb}
              </p>

              <Button
                type="button"
                onClick={handleBriefHere}
                disabled={locating}
                size="lg"
                data-walkthrough="landing-locate-button"
                className="h-12 w-full gap-2 rounded-xl text-[15px]"
              >
                {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4" />}
                {locating ? "Finding you…" : "Brief where I'm standing"}
              </Button>

              <div className="flex items-center gap-3 text-xs" style={{ color: "var(--muted-foreground)" }}>
                <span className="h-px flex-1" style={{ background: "var(--border-soft)" }} />
                or search a place
                <span className="h-px flex-1" style={{ background: "var(--border-soft)" }} />
              </div>

              <form onSubmit={handleSubmit} className="relative flex gap-2" role="search">
                <label htmlFor="location-input" className="sr-only">
                  Place, address or coordinates
                </label>
                <div
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl border px-3 transition focus-within:ring-2"
                  style={{
                    background: "var(--surface-raised)",
                    borderColor: "var(--border-strong, var(--border-soft))",
                    ["--tw-ring-color" as string]: "var(--accent-soft)",
                  }}
                >
                  <Search className="h-4 w-4 shrink-0" style={{ color: "var(--muted-foreground)" }} />
                  <input
                    id="location-input"
                    ref={inputRef}
                    data-walkthrough="landing-location-input"
                    type="search"
                    enterKeyHint="go"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={locationQuery}
                    onChange={(e) => {
                      setLocationQuery(e.target.value);
                      setLocationError(null);
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => {
                      window.setTimeout(() => setShowSuggestions(false), 150);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown" && dropdownOpen) {
                        e.preventDefault();
                        setActiveIndex((i) => Math.min(i + 1, suggestions.length - 1));
                      } else if (e.key === "ArrowUp" && dropdownOpen) {
                        e.preventDefault();
                        setActiveIndex((i) => Math.max(i - 1, -1));
                      } else if (e.key === "Escape" && dropdownOpen) {
                        e.preventDefault();
                        setShowSuggestions(false);
                        setActiveIndex(-1);
                      }
                    }}
                    placeholder="Place, address or lat, long"
                    role="combobox"
                    aria-controls="landing-location-suggestions"
                    aria-describedby={locationError ? "location-error" : undefined}
                    aria-invalid={!!locationError}
                    aria-autocomplete="list"
                    aria-expanded={listOpen}
                    aria-activedescendant={activeIndex >= 0 ? `landing-sug-${activeIndex}` : undefined}
                    className="min-w-0 flex-1 bg-transparent py-3 text-base outline-none focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
                    style={{ color: "var(--foreground)" }}
                  />
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={submitting}
                  aria-label="Open this place"
                  className="h-12 shrink-0 rounded-xl px-4"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                  <span className="ml-1.5 hidden sm:inline">Go</span>
                </Button>

                {dropdownOpen && (
                  <div
                    className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-2xl border p-2 shadow-[var(--shadow-panel)]"
                    style={{ background: "var(--background-elevated)", borderColor: "var(--border-soft)" }}
                    id="landing-location-suggestions"
                    role={listOpen ? "listbox" : undefined}
                    aria-label={listOpen ? "Matching places" : undefined}
                  >
                    {suggestionsLoading ? (
                      <div
                        className="flex items-center gap-2 px-2 py-2 text-sm"
                        style={{ color: "var(--muted-foreground)" }}
                      >
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Finding places…
                      </div>
                    ) : suggestionsNote ? (
                      <p className="px-2 py-2 text-sm" style={{ color: "var(--foreground)" }}>
                        {suggestionsNote}
                      </p>
                    ) : (
                      suggestions.map((suggestion, index) => (
                        <button
                          key={`${suggestion.name}-${suggestion.coordinates.lat}-${suggestion.coordinates.lng}`}
                          id={`landing-sug-${index}`}
                          type="button"
                          role="option"
                          aria-selected={index === activeIndex}
                          onMouseEnter={() => setActiveIndex(index)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => openSuggestion(suggestion)}
                          className="block w-full rounded-xl px-3 py-2.5 text-left transition"
                          style={{
                            background: index === activeIndex ? "var(--accent-soft)" : "transparent",
                            color: "var(--foreground)",
                          }}
                        >
                          <div className="truncate text-sm font-medium">{suggestion.name}</div>
                          <div className="mt-0.5 text-xs" style={{ color: "var(--muted-foreground)" }}>
                            {suggestion.coordinates.lat.toFixed(4)}, {suggestion.coordinates.lng.toFixed(4)}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
                <span role="status" className="sr-only">
                  {!dropdownOpen || suggestionsLoading
                    ? ""
                    : suggestionsNote ?? `${suggestions.length} ${suggestions.length === 1 ? "match" : "matches"}`}
                </span>
              </form>

              {locationError && (
                <div
                  id="location-error"
                  role="alert"
                  className="rounded-lg border px-3 py-2 text-sm"
                  style={{
                    color: "var(--danger-foreground)",
                    background: "var(--danger-soft)",
                    borderColor: "var(--danger-border)",
                  }}
                >
                  {locationError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs" style={{ color: "var(--muted-foreground)" }}>
                  Try
                </span>
                {getStartersForLens(lens.id).map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => {
                      setLocationQuery(starter.label);
                      openPlace(starter.label);
                    }}
                    className="min-h-9 rounded-full border px-3 py-1.5 text-xs transition hover:border-[color:var(--accent-strong)]"
                    style={{
                      background: "var(--surface-raised)",
                      borderColor: "var(--border-soft)",
                      color: "var(--foreground)",
                    }}
                  >
                    {starter.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <button
                type="button"
                onClick={() => setDemoPickerOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 font-medium transition hover:underline"
                style={{ color: "var(--foreground)" }}
              >
                <Sparkles className="h-4 w-4" style={{ color: "var(--accent)" }} /> Watch a guided demo
              </button>
              <button
                type="button"
                onClick={() => setWalkthroughOpen(true)}
                className="inline-flex min-h-10 items-center transition hover:underline"
                style={{ color: "var(--muted-foreground)" }}
              >
                Take a quick tour
              </button>
            </div>
          </div>

          {/* Intro video: large screens only, so phones in the field don't spend data on it */}
          <div className="hidden lg:block">
            <div
              className="relative aspect-square w-full overflow-hidden rounded-3xl border shadow-lg"
              style={{ borderColor: "var(--border-soft)" }}
            >
              <video
                ref={videoRef}
                src={introVideo ? "/videos/geosight-intro.mp4" : undefined}
                poster={introVideo ? "/videos/geosight-intro.jpg" : undefined}
                title="GeoSight introduction"
                autoPlay={introVideo === "play"}
                controls={introVideo === "still"}
                muted={!videoAudioEnabled}
                loop
                playsInline
                preload={introVideo === "still" ? "none" : "metadata"}
                className="absolute inset-0 h-full w-full object-cover"
              />
              {introVideo === "still" ? null : (
                <button
                  type="button"
                  onClick={() => {
                    setVideoAudioEnabled(!videoAudioEnabled);
                    if (videoRef.current) {
                      videoRef.current.muted = videoAudioEnabled;
                    }
                  }}
                  aria-label={videoAudioEnabled ? "Mute video" : "Unmute video"}
                  className="absolute bottom-4 right-4 flex h-10 w-10 items-center justify-center rounded-full border"
                  style={{ background: "rgba(0,0,0,0.5)", borderColor: "rgba(255,255,255,0.3)", color: "white" }}
                >
                  {videoAudioEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
              </button>
              )}
            </div>
          </div>
        </section>

        <section aria-labelledby="features-heading" className="flex flex-col gap-4">
          <h2 id="features-heading" className="eyebrow">
            What you get
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="flex flex-col gap-2 rounded-xl border p-4"
                  style={{ background: "var(--surface-panel)", borderColor: "var(--border-soft)" }}
                >
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-lg"
                    style={{ background: "color-mix(in srgb, var(--accent) 12%, transparent)", color: "var(--accent)" }}
                  >
                    <Icon size={16} />
                  </span>
                  <h3 className="text-sm font-semibold" style={{ color: "var(--foreground)" }}>
                    {feature.title}
                  </h3>
                  <p className="text-sm leading-relaxed" style={{ color: "var(--muted-foreground)" }}>
                    {feature.body}
                  </p>
                </div>
              );
            })}
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--muted-foreground)" }}>
            Coverage is deepest in Washington. The rest of the US has the USGS 3DEP baseline. On a phone, add
            GeoSight to your home screen and it opens like an app. Not for navigation.
          </p>
        </section>

        <TrustStrip />

        <Footer />
      </main>

      <WalkthroughOverlay open={walkthroughOpen} steps={LANDING_WALKTHROUGH_STEPS} onClose={dismissWalkthrough} />

      {demoPickerOpen && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-[rgba(4,10,18,0.72)] p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <button
            type="button"
            className="absolute inset-0 cursor-default"
            aria-label="Close demo picker"
            onClick={() => setDemoPickerOpen(false)}
          />
          <section
            ref={demoPickerRef}
            tabIndex={-1}
            className="relative z-10 outline-none flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--background-elevated)] shadow-[var(--shadow-panel)]"
            role="dialog"
            aria-modal="true"
            aria-label="Choose a demo"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[color:var(--border-soft)] px-5 py-4">
              <div>
                <div className="eyebrow">Guided demo</div>
                <h2 className="mt-1 text-xl font-semibold text-[var(--foreground)]">Choose a demo</h2>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="rounded-full"
                aria-label="Close"
                onClick={() => setDemoPickerOpen(false)}
              >
                <span className="text-base">✕</span>
              </Button>
            </div>
            <div className="space-y-2 overflow-y-auto p-4">
              {DEMO_SCENARIOS.map((scenario) => {
                const href = buildExploreHref({
                  profileId: scenario.profileId,
                  lensId: scenario.lensId,
                  lat: scenario.lat,
                  lng: scenario.lng,
                  appMode: scenario.appMode,
                  entrySource: "landing",
                  demoScenarioId: scenario.id,
                });
                return (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => router.push(href)}
                    className="group flex w-full items-start gap-4 rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-4 py-4 text-left transition hover:border-[color:var(--accent-strong)] hover:bg-[var(--accent-soft)]"
                  >
                    <span className="mt-0.5 text-2xl">{scenario.icon}</span>
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--foreground)] group-hover:text-[var(--accent)]">
                        {scenario.label}
                      </div>
                      <div className="mt-0.5 text-sm leading-5 text-[var(--muted-foreground)]">
                        {scenario.tagline}
                      </div>
                      <div className="mt-2 text-xs text-[var(--accent)]">Start the tour →</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
