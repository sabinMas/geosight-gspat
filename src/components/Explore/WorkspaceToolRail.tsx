"use client";

import type { ReactNode } from "react";
import {
  Camera,
  Download,
  FileArchive,
  FileSpreadsheet,
  FolderOpen,
  Grid2x2,
  Layers3,
  Printer,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { DrawingTool } from "@/types";

interface WorkspaceToolRailProps {
  shellMode: "minimal" | "guided" | "board";
  viewMode: "board" | "library";
  drawingTool: DrawingTool;
  snapToGrid: boolean;
  drawCount: number;
  exportBusy: boolean;
  captureMode: boolean;
  figureTitle: string;
  figureSubtitle: string;
  onOpenFocused: () => void;
  onOpenWorkspace: () => void;
  onOpenLibrary: () => void;
  onSelectDrawingTool: (tool: DrawingTool) => void;
  onOpenImport: () => void;
  onToggleSnapGrid: () => void;
  onClearDrawings: () => void;
  onToggleCaptureMode: () => void;
  onFigureTitleChange: (value: string) => void;
  onFigureSubtitleChange: (value: string) => void;
  onExportGeoJson: () => void;
  onExportCsv: () => void;
  onCapturePng: () => void;
  onExportBundle: () => void;
  onOpenPrint: () => void;
  onSaveProject: () => void;
  onLoadProject: () => void;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
      {children}
    </div>
  );
}

export function WorkspaceToolRail({
  shellMode,
  viewMode,
  drawingTool,
  snapToGrid,
  drawCount,
  exportBusy,
  captureMode,
  figureTitle,
  figureSubtitle,
  onOpenFocused,
  onOpenWorkspace,
  onOpenLibrary,
  onSelectDrawingTool,
  onOpenImport,
  onToggleSnapGrid,
  onClearDrawings,
  onToggleCaptureMode,
  onFigureTitleChange,
  onFigureSubtitleChange,
  onExportGeoJson,
  onExportCsv,
  onCapturePng,
  onExportBundle,
  onOpenPrint,
  onSaveProject,
  onLoadProject,
}: WorkspaceToolRailProps) {
  return (
    <section
      className="space-y-4 rounded-[1.75rem] border border-[color:var(--border-soft)] bg-[var(--surface-panel)] p-4 shadow-[var(--shadow-panel)] backdrop-blur-lg"
      role="region"
      aria-label="Tools"
    >
      <div className="space-y-1">
        <div className="text-sm font-semibold text-[var(--foreground)]">Tools</div>
        <p className="text-xs leading-5 text-[var(--muted-foreground)]">
          Choose which cards show on the right, and save or export what you found.
        </p>
      </div>

      <div className="space-y-2">
        <SectionTitle>View</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="sm"
            variant={shellMode !== "board" ? "default" : "secondary"}
            className="justify-start rounded-2xl"
            aria-label="Focus: one card at a time"
            aria-pressed={shellMode !== "board"}
            title="One card at a time"
            onClick={onOpenFocused}
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            Focus
          </Button>
          <Button
            type="button"
            size="sm"
            variant={shellMode === "board" && viewMode === "board" ? "default" : "secondary"}
            className="justify-start rounded-2xl"
            aria-label="Cards: all your cards together"
            aria-pressed={shellMode === "board" && viewMode === "board"}
            title="All your cards together"
            onClick={onOpenWorkspace}
          >
            <Layers3 className="mr-1.5 h-3.5 w-3.5" />
            Cards
          </Button>
          <Button
            type="button"
            size="sm"
            variant={shellMode === "board" && viewMode === "library" ? "default" : "secondary"}
            className="col-span-2 justify-start rounded-2xl"
            aria-label="More cards: see every card you can add"
            aria-pressed={shellMode === "board" && viewMode === "library"}
            title="Every card you can add"
            data-walkthrough="card-library"
            onClick={onOpenLibrary}
          >
            <Grid2x2 className="mr-1.5 h-3.5 w-3.5" />
            More cards
          </Button>
        </div>
      </div>

      {/* Spatial tools moved to floating toolbar */}

      <div className="space-y-2">
        <SectionTitle>Save & export</SectionTitle>
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="justify-start rounded-2xl"
              aria-label="Save the current GeoSight project"
              onClick={onSaveProject}
            >
              <Save className="mr-1.5 h-3.5 w-3.5" />
              Save
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="justify-start rounded-2xl"
              aria-label="Load a saved GeoSight project"
              onClick={onLoadProject}
            >
              <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
              Load
            </Button>
          </div>

          <Button
            type="button"
            size="sm"
            variant={captureMode ? "default" : "secondary"}
            className="w-full justify-start rounded-2xl"
            aria-label={captureMode ? "Stop framing the map picture" : "Frame a map picture with a title and scale"}
            aria-pressed={captureMode}
            onClick={onToggleCaptureMode}
          >
            <Camera className="mr-1.5 h-3.5 w-3.5" />
            {captureMode ? "Done framing" : "Frame a map picture"}
          </Button>

          {captureMode ? (
            <div className="space-y-2 rounded-[1.25rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-3">
              <Input
                value={figureTitle}
                onChange={(event) => onFigureTitleChange(event.target.value)}
                placeholder="Title"
                aria-label="Map picture title"
                className="h-10 rounded-xl bg-[var(--surface-panel)] px-3"
              />
              <Input
                value={figureSubtitle}
                onChange={(event) => onFigureSubtitleChange(event.target.value)}
                placeholder="Second line"
                aria-label="Map picture second line"
                className="h-10 rounded-xl bg-[var(--surface-panel)] px-3"
              />
              <p className="text-xs leading-5 text-[var(--muted-foreground)]">
                Leave these blank to use the place and the lens.
              </p>
            </div>
          ) : null}

          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="w-full justify-start rounded-2xl"
            aria-label="Open print layout composer"
            onClick={onOpenPrint}
          >
            <Printer className="mr-1.5 h-3.5 w-3.5" />
            Print layout
          </Button>

          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="justify-start rounded-2xl"
              aria-label="Download what you drew as GeoJSON"
              onClick={onExportGeoJson}
              disabled={exportBusy}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              GeoJSON
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="justify-start rounded-2xl"
              aria-label="Download tables (CSV)"
              onClick={onExportCsv}
              disabled={exportBusy}
            >
              <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
              Tables
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="justify-start rounded-2xl"
              aria-label="Download the map as a PNG picture"
              onClick={onCapturePng}
              disabled={exportBusy}
            >
              <Camera className="mr-1.5 h-3.5 w-3.5" />
              PNG
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className={cn("col-span-2 justify-start rounded-2xl", exportBusy && "opacity-80")}
              aria-label="Download everything as a ZIP"
              onClick={onExportBundle}
              disabled={exportBusy}
            >
              <FileArchive className="mr-1.5 h-3.5 w-3.5" />
              {exportBusy ? "Packing..." : "Everything (ZIP)"}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
