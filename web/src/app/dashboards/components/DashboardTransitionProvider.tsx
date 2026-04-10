"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import DashboardPreviewSurface, { type DashboardPreviewWidget } from "./DashboardPreviewSurface";

type DashboardEntryPhase = "armed" | "expanding" | "fading";
type DashboardEntryStage = "idle" | "hidden" | "revealing";

type RectSnapshot = {
  top: number;
  left: number;
  width: number;
  height: number;
};

type DashboardEntryPayload = {
  dashboardId: string;
  name: string;
  widgetCount: number;
  previewWidgets: DashboardPreviewWidget[];
  sourceRect: RectSnapshot;
  viewportWidth: number;
  viewportHeight: number;
};

type DashboardTransitionState = {
  phase: DashboardEntryPhase;
  payload: DashboardEntryPayload;
  contentVisible: boolean;
};

type BeginDashboardEntryInput = {
  dashboardId: string;
  name: string;
  widgetCount: number;
  previewWidgets: DashboardPreviewWidget[];
  sourceRect: DOMRect;
};

type DashboardTransitionContextValue = {
  beginDashboardEntry: (input: BeginDashboardEntryInput) => boolean;
  registerDashboardDestination: (dashboardId: string) => void;
  markDashboardReady: (dashboardId: string) => void;
  getDashboardEntryStage: (dashboardId: string) => DashboardEntryStage;
  isSourceDashboardActive: (dashboardId: string) => boolean;
};

const DashboardTransitionContext = createContext<DashboardTransitionContextValue | null>(null);

const NAVIGATION_TIMEOUT_MS = 2600;
const FADE_START_DELAY_MS = 160;
const CLEANUP_DELAY_MS = 760;

function snapshotRect(rect: DOMRect): RectSnapshot {
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
}

export function DashboardTransitionProvider({ children }: { children: ReactNode }) {
  const [transition, setTransition] = useState<DashboardTransitionState | null>(null);
  const timeoutIdsRef = useRef<number[]>([]);
  const rafIdsRef = useRef<number[]>([]);
  const reducedMotionRef = useRef(false);
  const transitionRef = useRef<DashboardTransitionState | null>(null);

  useEffect(() => {
    transitionRef.current = transition;
  }, [transition]);

  const clearTimeouts = useCallback(() => {
    for (const timeoutId of timeoutIdsRef.current) {
      window.clearTimeout(timeoutId);
    }
    timeoutIdsRef.current = [];
  }, []);

  const clearAnimationFrames = useCallback(() => {
    for (const rafId of rafIdsRef.current) {
      window.cancelAnimationFrame(rafId);
    }
    rafIdsRef.current = [];
  }, []);

  const resetTransition = useCallback(() => {
    clearTimeouts();
    clearAnimationFrames();
    setTransition(null);
  }, [clearAnimationFrames, clearTimeouts]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateReducedMotion = () => {
      reducedMotionRef.current = mediaQuery.matches;
    };

    updateReducedMotion();
    mediaQuery.addEventListener("change", updateReducedMotion);

    return () => {
      mediaQuery.removeEventListener("change", updateReducedMotion);
      clearTimeouts();
      clearAnimationFrames();
    };
  }, [clearAnimationFrames, clearTimeouts]);

  const beginDashboardEntry = useCallback((input: BeginDashboardEntryInput) => {
    if (reducedMotionRef.current) {
      resetTransition();
      return false;
    }

    clearTimeouts();
    clearAnimationFrames();

    setTransition({
      phase: "armed",
      contentVisible: false,
      payload: {
        dashboardId: input.dashboardId,
        name: input.name,
        widgetCount: input.widgetCount,
        previewWidgets: input.previewWidgets,
        sourceRect: snapshotRect(input.sourceRect),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      },
    });

    timeoutIdsRef.current.push(
      window.setTimeout(() => {
        setTransition((current) =>
          current?.payload.dashboardId === input.dashboardId ? null : current,
        );
      }, NAVIGATION_TIMEOUT_MS),
    );

    return true;
  }, [clearAnimationFrames, clearTimeouts, resetTransition]);

  const registerDashboardDestination = useCallback((dashboardId: string) => {
    if (transitionRef.current?.payload.dashboardId !== dashboardId) {
      return;
    }

    clearTimeouts();
    clearAnimationFrames();

    rafIdsRef.current.push(
      window.requestAnimationFrame(() => {
        rafIdsRef.current.push(
          window.requestAnimationFrame(() => {
            setTransition((current) => {
              if (!current || current.payload.dashboardId !== dashboardId) {
                return current;
              }

              if (current.phase !== "armed") {
                return current;
              }

              return { ...current, phase: "expanding" };
            });
          }),
        );
      }),
    );
  }, [clearAnimationFrames, clearTimeouts]);

  const markDashboardReady = useCallback((dashboardId: string) => {
    if (transitionRef.current?.payload.dashboardId !== dashboardId) {
      return;
    }

    clearTimeouts();

    setTransition((current) => {
      if (!current || current.payload.dashboardId !== dashboardId) {
        return current;
      }

      if (current.contentVisible && current.phase === "fading") {
        return current;
      }

      return {
        ...current,
        contentVisible: true,
        phase: current.phase === "armed" ? "expanding" : current.phase,
      };
    });

    timeoutIdsRef.current.push(
      window.setTimeout(() => {
        setTransition((current) => {
          if (!current || current.payload.dashboardId !== dashboardId) {
            return current;
          }

          return {
            ...current,
            phase: "fading",
            contentVisible: true,
          };
        });
      }, FADE_START_DELAY_MS),
    );

    timeoutIdsRef.current.push(window.setTimeout(resetTransition, CLEANUP_DELAY_MS));
  }, [clearTimeouts, resetTransition]);

  const getDashboardEntryStage = useCallback((dashboardId: string): DashboardEntryStage => {
    if (!transition || transition.payload.dashboardId !== dashboardId) {
      return "idle";
    }

    return transition.contentVisible ? "revealing" : "hidden";
  }, [transition]);

  const isSourceDashboardActive = useCallback((dashboardId: string) => {
    return transition?.payload.dashboardId === dashboardId && transition.phase === "armed";
  }, [transition]);

  const widgetCountLabel =
    transition?.payload.widgetCount === 1
      ? "1 widget"
      : `${transition?.payload.widgetCount ?? 0} widgets`;
  const isExpanded = transition ? transition.phase !== "armed" : false;
  const isFading = transition?.phase === "fading";
  const sourceRect = transition?.payload.sourceRect;

  return (
    <DashboardTransitionContext.Provider
      value={{
        beginDashboardEntry,
        registerDashboardDestination,
        markDashboardReady,
        getDashboardEntryStage,
        isSourceDashboardActive,
      }}
    >
      {children}

      {transition && sourceRect ? (
        <div className="dashboard-entry-overlay" aria-hidden="true">
          <div
            className="dashboard-entry-backdrop"
            style={{ opacity: isExpanded ? (isFading ? 0 : 1) : 0.18 }}
          />

          <div
            className={`dashboard-entry-source-outline${isExpanded ? " dashboard-entry-source-outline-hidden" : ""}`}
            style={{
              top: sourceRect.top,
              left: sourceRect.left,
              width: sourceRect.width,
              height: sourceRect.height,
            }}
          />

          <div
            className={`dashboard-entry-shell${isExpanded ? " dashboard-entry-shell-expanded" : ""}`}
            style={{
              top: isExpanded ? 0 : sourceRect.top,
              left: isExpanded ? 0 : sourceRect.left,
              width: isExpanded ? transition.payload.viewportWidth : sourceRect.width,
              height: isExpanded ? transition.payload.viewportHeight : sourceRect.height,
              opacity: isFading ? 0 : 1,
            }}
          >
            <div
              className={`dashboard-entry-frame${isExpanded ? " dashboard-entry-frame-expanded" : ""}`}
            >
              <div className="dashboard-entry-sheen" />
              <div className={`dashboard-entry-copy${isExpanded ? " dashboard-entry-copy-hidden" : ""}`}>
                <div className="dashboard-entry-name">{transition.payload.name}</div>
                <div className="dashboard-entry-meta">{widgetCountLabel}</div>
              </div>
              <div className={`dashboard-entry-status${transition.contentVisible ? " dashboard-entry-status-ready" : ""}`}>
                <span className="dashboard-entry-status-dot" />
                {transition.contentVisible ? "Workspace ready" : "Entering workspace"}
              </div>
              <DashboardPreviewSurface
                count={transition.payload.widgetCount}
                widgets={transition.payload.previewWidgets}
                immersive={isExpanded}
              />
            </div>
          </div>
        </div>
      ) : null}
    </DashboardTransitionContext.Provider>
  );
}

export function useDashboardTransition() {
  const context = useContext(DashboardTransitionContext);

  if (!context) {
    throw new Error("useDashboardTransition must be used within DashboardTransitionProvider");
  }

  return context;
}
