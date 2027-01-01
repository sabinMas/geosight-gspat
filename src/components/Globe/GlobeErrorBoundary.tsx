"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import * as Sentry from "@sentry/nextjs";

interface GlobeErrorBoundaryProps {
  children: ReactNode;
  /** False when this site has no key for the 3D globe, so there's nothing to start. */
  available?: boolean;
  /** Rendered in place of the globe when init fails — typically a MapLibre 2D map. */
  fallback: ReactNode;
  /** Called once when the fallback takes over. */
  onError?: () => void;
}

interface GlobeErrorBoundaryState {
  hasError: boolean;
}

/**
 * Wraps the 3D globe. On WebGL / Cesium Ion failures, or with no Ion token at
 * all, renders a 2D MapLibre fallback so the rest of the workspace keeps working even without a valid
 * Ion token or a GPU context.
 */
export class GlobeErrorBoundary extends Component<
  GlobeErrorBoundaryProps,
  GlobeErrorBoundaryState
> {
  state: GlobeErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.props.onError?.();
    Sentry.captureException(error, {
      tags: {
        boundary: "globe-error-boundary",
        component: "3d-globe",
      },
      contexts: {
        react: {
          componentStack: errorInfo.componentStack,
        },
      },
    });
  }

  render() {
    if (!this.state.hasError && this.props.available !== false) {
      return this.props.children;
    }

    return (
      <div className="relative h-full w-full">
        {this.props.fallback}
        {/* On a phone, below the search bar and the forest split's own labels. */}
        <div className="pointer-events-auto absolute left-3 top-[10.75rem] z-30 lg:left-[var(--map-left)] lg:top-16 flex items-center gap-2 rounded-full border border-[color:var(--warning-border)] bg-[var(--warning-solid)] px-3 py-1.5 text-xs text-[var(--warning-foreground)] shadow-[var(--shadow-soft)]">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          3D globe unavailable. Showing the 2D map.
        </div>
      </div>
    );
  }
}
