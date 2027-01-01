"use client";

import { useEffect, useState } from "react";
import { Copy, Download, FileJson, FileText, X } from "lucide-react";
import { TrustSummaryPanel } from "@/components/Source/TrustSummaryPanel";
import { StatePanel } from "@/components/Status/StatePanel";
import { MarkdownContent } from "@/components/ui/markdown-content";
import { Button } from "@/components/ui/button";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { copyText } from "@/lib/copy-link";
import {
  buildExportFilename,
  downloadJsonFile,
  downloadTextFile,
} from "@/lib/export";
import { summarizeGeneratedTrust } from "@/lib/source-trust";
import { AgentExecutionMode, DataSourceMeta } from "@/types";

interface GeoScribeReportPanelProps {
  open: boolean;
  locationName: string;
  loading: boolean;
  error: string | null;
  markdown: string;
  mode: AgentExecutionMode | null;
  generatedAt: string | null;
  sources: Array<DataSourceMeta | null | undefined>;
  sourceNotes: string[];
  onClose: () => void;
}

export function GeoScribeReportPanel({
  open,
  locationName,
  loading,
  error,
  markdown,
  mode,
  generatedAt,
  sources,
  sourceNotes,
  onClose,
}: GeoScribeReportPanelProps) {
  const [copyResult, setCopyResult] = useState<"copied" | "failed" | null>(null);

  const dialogRef = useDialogFocus<HTMLElement>(open, onClose);

  useEffect(() => {
    setCopyResult(null);
  }, [markdown, open]);

  const exportParts = ["geosight", locationName || "active-location", "report"];
  const trustSummary =
    mode && markdown
      ? summarizeGeneratedTrust(mode, sources, "This report")
      : null;

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[rgba(4,10,18,0.58)]">
      <button
        type="button"
        className="absolute inset-0"
        aria-label="Close the report"
        onClick={onClose}
      />

      <aside
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Report on this place"
        className="relative outline-none flex h-full w-full max-w-[760px] flex-col border-l border-[color:var(--border-soft)] bg-[var(--background-elevated)] shadow-[var(--shadow-panel)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[color:var(--border-soft)] px-5 py-4">
          <div className="min-w-0">
            <div className="eyebrow">Report</div>
            <div className="mt-2 flex items-center gap-2">
              <FileText className="h-5 w-5 text-[var(--accent-text)]" />
              <h2 className="text-xl font-semibold text-[var(--foreground)]">
                Report on this place
              </h2>
            </div>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              {locationName || "The spot you picked"}
            </p>
            {generatedAt ? (
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Written {new Date(generatedAt).toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              className="rounded-full"
              disabled={!markdown || loading}
              onClick={() => {
                if (!markdown) {
                  return;
                }

                downloadTextFile(
                  markdown,
                  buildExportFilename(exportParts, "md"),
                  "text/markdown;charset=utf-8",
                );
              }}
            >
              <Download className="mr-2 h-4 w-4" />
              Download .md
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="rounded-full"
              disabled={!markdown || loading}
              onClick={() => {
                if (!markdown) {
                  return;
                }

                downloadJsonFile(
                  {
                    title: "Site assessment report",
                    locationName: locationName || "Active location",
                    exportedAt: new Date().toISOString(),
                    generationMode: mode,
                    generatedAt,
                    markdown,
                  },
                  buildExportFilename(exportParts, "json"),
                );
              }}
            >
              <FileJson className="mr-2 h-4 w-4" />
              Download JSON
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="rounded-full"
              disabled={!markdown || loading}
              onClick={async () => {
                if (!markdown) {
                  return;
                }

                setCopyResult((await copyText(markdown, navigator.clipboard)) ? "copied" : "failed");
              }}
            >
              <Copy className="mr-2 h-4 w-4" />
              {copyResult === "copied" ? "Copied" : "Copy"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="rounded-full"
              onClick={onClose}
              aria-label="Close the report"
            >
              <X className="h-4 w-4" />
            </Button>
            {copyResult === "failed" ? (
              <p role="alert" className="basis-full text-right text-sm text-[var(--warning-foreground)]">
                Couldn&apos;t copy the report. Use Download .md instead.
              </p>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {loading && !markdown ? (
            <div className="flex h-full min-h-[240px] items-center justify-center">
              <span className="text-sm text-[var(--muted-foreground)]">Writing the report…</span>
            </div>
          ) : error ? (
            <StatePanel
              tone="error"
              eyebrow="Report"
              title="Couldn't write the report"
              description={error}
            />
          ) : markdown ? (
            <div className="space-y-5">
              {trustSummary ? (
                <TrustSummaryPanel
                  summary={trustSummary}
                  sources={sources}
                  eyebrow="How far to trust it"
                  note={
                    sourceNotes.length
                      ? sourceNotes.slice(0, 2).join(" ")
                      : "It only knows the readings GeoSight has for this place. Check anything that matters with the people in charge there."
                  }
                />
              ) : null}
              <MarkdownContent content={markdown} className="space-y-4" />
              {loading ? (
                <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-[var(--accent)] align-middle" />
              ) : null}
            </div>
          ) : (
            <StatePanel
              tone="cached"
              eyebrow="Report"
              title="No report yet"
              description="A report puts what GeoSight knows about this place in writing, with what it couldn't check, so you can keep it or send it."
            />
          )}
        </div>
      </aside>
    </div>
  );
}
