"use client";

import { useEffect } from "react";
import { ChevronDown, ChevronUp, MessageSquareText } from "lucide-react";
import { AgentPanelProvider, useAgentPanel } from "@/context/AgentPanelContext";
import { useRightPanel } from "@/context/RightPanelContext";
import { Button } from "@/components/ui/button";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { cn } from "@/lib/utils";
import AgentChat from "./AgentChat";

/** The chat covers most of a phone, so it holds focus there. Beside the map it doesn't. */
const coversScreen = () => window.matchMedia("(max-width: 1023px)").matches;

function AgentPanelDrawer() {
  const { openChat, openDefaultPanel, panelOpen, setPanelOpen, uiContext } = useAgentPanel();
  const { rightPanelOpen } = useRightPanel();
  const canShowPanel =
    uiContext?.currentRoute !== "/" && Boolean(uiContext?.locationSelected);
  const showFloatingTrigger = canShowPanel && uiContext?.visiblePrimaryCardId !== "chat";

  useEffect(() => {
    if (!canShowPanel && panelOpen) {
      setPanelOpen(false);
    }
  }, [canShowPanel, panelOpen, setPanelOpen]);

  useEffect(() => {
    if (!panelOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPanelOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [panelOpen, setPanelOpen]);

  const dialogRef = useDialogFocus<HTMLDivElement>(
    canShowPanel && panelOpen,
    () => setPanelOpen(false),
    coversScreen,
  );

  if (!canShowPanel) {
    return null;
  }

  return (
    <>
      <div
        id="geosight-agent-panel"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-label="Ask GeoSight"
        className={cn(
          "map-frame fixed bottom-4 right-4 z-40 w-[420px] max-w-[calc(100vw-2rem)] transform-gpu transition-all duration-300 ease-out md:right-6 lg:right-[var(--map-right)]",
          panelOpen
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-4 opacity-0",
          "outline-none",
        )}
        data-right-panel={rightPanelOpen ? "open" : "closed"}
        aria-hidden={!panelOpen}
        inert={!panelOpen}
      >
        <div className="glass-panel h-[480px] max-h-[60vh] rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-overlay-light)] px-4 pb-4 pt-4 md:px-5">
          <div className="flex h-full flex-col gap-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-medium uppercase tracking-[0.2em] text-[var(--muted-foreground)]">
                  Ask GeoSight
                </div>
                <h2 className="mt-2 text-lg font-semibold text-[var(--foreground)]">
                  Ask about the active place
                </h2>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  Ask about the spot, or have a report written from its readings.
                </p>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="rounded-full"
                onClick={() => setPanelOpen(false)}
                aria-label="Close Ask GeoSight panel"
              >
                <ChevronDown className="h-4 w-4" />
              </Button>
            </div>

            <AgentChat />
          </div>
        </div>
      </div>

      {showFloatingTrigger ? (
        <Button
          type="button"
          variant="secondary"
          className={cn(
            // Phones use the Ask button in the bottom sheet instead. On a
            // computer it sits above the location card and under the 2D/3D switch.
            "map-frame fixed z-50 hidden h-12 lg:bottom-[calc(5rem+var(--map-tour-card))] lg:right-[var(--map-right)] xl:bottom-[calc(6rem+var(--map-tour-card))] rounded-full lg:inline-flex border border-[color:var(--border-soft)] bg-[var(--surface-overlay-light)] px-4 shadow-[var(--shadow-panel)] transition-all duration-300 ease-out md:px-5 backdrop-blur-lg",
          )}
          data-right-panel={rightPanelOpen ? "open" : "closed"}
          onClick={() => {
            if (panelOpen) setPanelOpen(false);
            openChat();
          }}
          aria-expanded={panelOpen}
          aria-controls="geosight-agent-panel"
          aria-label={panelOpen ? "Hide Ask GeoSight" : "Ask GeoSight"}
          title={panelOpen ? "Hide Ask GeoSight" : "Ask GeoSight"}
        >
          <MessageSquareText className="h-4 w-4" />
          <span className="ml-2 hidden text-sm md:inline">Ask GeoSight</span>
          {panelOpen ? (
            <ChevronDown className="ml-2 h-4 w-4" />
          ) : (
            <ChevronUp className="ml-2 h-4 w-4" />
          )}
        </Button>
      ) : null}
    </>
  );
}

export default function AgentPanel({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AgentPanelProvider>
      {children}
      <AgentPanelDrawer />
    </AgentPanelProvider>
  );
}
