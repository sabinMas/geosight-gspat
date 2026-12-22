"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Castle,
  Globe2,
  Map as MapIcon,
  Mountain,
  Shuffle,
  Snowflake,
  TrainFront,
  Waves,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DISCOVERY_CATEGORIES,
  discoveriesIn,
  discoveryHref,
  pickDiscovery,
  type DiscoveryCategory,
} from "@/lib/lidar-discoveries";

const CATEGORY_ICONS: Record<DiscoveryCategory, LucideIcon> = {
  volcanoes: Mountain,
  "ice-age": Snowflake,
  "slides-faults": Zap,
  earthworks: Castle,
  "rivers-dunes": Waves,
  "rails-towns": TrainFront,
};

const CATEGORY_LABELS = Object.fromEntries(
  DISCOVERY_CATEGORIES.map((category) => [category.id, category.label]),
) as Record<DiscoveryCategory, string>;

export function DiscoveriesGallery() {
  const router = useRouter();
  const [category, setCategory] = useState<DiscoveryCategory | "all">("all");
  const shown = useMemo(() => discoveriesIn(category), [category]);

  const chip = (id: DiscoveryCategory | "all", label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setCategory(id)}
      aria-pressed={category === id}
      className={
        "min-h-10 rounded-full border px-4 text-sm font-medium transition " +
        (category === id
          ? "border-[color:var(--accent)] bg-[var(--accent-soft)] text-[var(--foreground)]"
          : "border-[color:var(--border-soft)] bg-[var(--surface-soft)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]")
      }
    >
      {label}
    </button>
  );

  return (
    <div className="min-h-screen" style={{ background: "var(--background)" }}>
      <div className="border-b" style={{ borderColor: "var(--border-soft)" }}>
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-8 sm:py-12">
          <Link href="/" className="inline-flex">
            <Button variant="ghost" size="sm" className="mb-4 gap-2">
              <ArrowLeft className="h-4 w-4" />
              Back
            </Button>
          </Link>
          <h1 className="text-4xl font-medium sm:text-5xl" style={{ color: "var(--foreground)" }}>
            LiDAR discoveries
          </h1>
          <p className="mt-3 max-w-2xl text-base" style={{ color: "var(--muted-foreground)" }}>
            Places where bare-earth LiDAR shows the ground under the trees and the grass: craters,
            flood channels, fault scarps, ancient earthworks and old railroad grades. Pick one and
            fly there in 3D, or open it on the 2D map.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button
              type="button"
              className="gap-2 rounded-full"
              onClick={() => router.push(discoveryHref(pickDiscovery(Math.random()), "3d"))}
            >
              <Shuffle className="h-4 w-4" />
              Surprise me
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by kind of place">
          {chip("all", "All")}
          {DISCOVERY_CATEGORIES.map((item) => chip(item.id, item.label))}
        </div>

        <ul className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
          {shown.map((discovery) => {
            const Icon = CATEGORY_ICONS[discovery.category];
            return (
              <li
                key={discovery.id}
                className="flex flex-col gap-3 rounded-2xl border p-5"
                style={{ borderColor: "var(--border-soft)", background: "var(--surface-panel)" }}
              >
                <div className="flex items-start gap-3">
                  <span
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                    style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                    aria-hidden="true"
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold" style={{ color: "var(--foreground)" }}>
                      {discovery.name}
                    </h2>
                    <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>
                      {discovery.place} · {CATEGORY_LABELS[discovery.category]}
                    </p>
                  </div>
                </div>
                <p className="text-sm leading-6" style={{ color: "var(--foreground)" }}>
                  {discovery.shows}
                </p>
                <p className="text-sm leading-6" style={{ color: "var(--muted-foreground)" }}>
                  <span className="font-semibold" style={{ color: "var(--foreground)" }}>
                    Look for:{" "}
                  </span>
                  {discovery.lookFor}
                </p>
                <p className="text-xs" style={{ color: "var(--muted-foreground)" }}>
                  Source: {discovery.source}
                </p>
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <Link
                    href={discoveryHref(discovery, "3d")}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-foreground)]"
                  >
                    <Globe2 className="h-4 w-4" aria-hidden="true" />
                    {discovery.demoScenarioId ? "Play the demo" : "Fly there in 3D"}
                  </Link>
                  <Link
                    href={discoveryHref(discovery, "2d")}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[color:var(--border-soft)] px-4 text-sm font-semibold text-[var(--foreground)] hover:bg-[var(--surface-soft)]"
                  >
                    <MapIcon className="h-4 w-4" aria-hidden="true" />
                    Open on 2D map
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>

        <p className="mt-10 max-w-2xl text-sm leading-6" style={{ color: "var(--muted-foreground)" }}>
          A shape in the LiDAR is a terrain feature, not a confirmed site. Earthworks and historic
          places are protected: visit on marked trails, take photos and leave everything where it
          is. LiDAR here is USGS 3DEP, 1 m where it has been flown and about 10 m elsewhere, and
          the brief says which survey is under each spot. Not for navigation.
        </p>
      </div>
    </div>
  );
}
