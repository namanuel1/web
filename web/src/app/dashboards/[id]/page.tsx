"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiDelete, apiGet, apiPost } from "@/lib/api-client";
import Dashboard from "@/app/components/Dashboard";
import type { WidgetData } from "@/app/components/Widget";
import { useDashboardTransition } from "@/app/dashboards/components/DashboardTransitionProvider";
import type { DashboardMemory } from "@/lib/dashboard-memory";
import { shouldRequireEmailVerification } from "@/lib/email-verification";
import {
  logSignupQueryError,
  logSignupQueryStep,
  logSignupQueryWarn,
} from "@/lib/signup-query-logger";
import { useAuthStore } from "@/store/auth-store";

interface CanvasInkStroke {
  id: string;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

interface DashboardResponse {
  id: string;
  name: string;
  widgets: WidgetData[];
  widgetState: Record<string, Record<string, unknown>>;
  canvasInk?: CanvasInkStroke[];
  memory: DashboardMemory;
}

interface DashboardShareResponse {
  enabled: boolean;
  sharePath: string | null;
}

export default function DashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { user, loading: authLoading } = useAuthStore();
  const {
    registerDashboardDestination,
    markDashboardReady,
    getDashboardEntryStage,
  } = useDashboardTransition();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareInfo, setShareInfo] = useState<DashboardShareResponse | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareWorking, setShareWorking] = useState(false);
  const [shareMessage, setShareMessage] = useState<string | null>(null);

  useEffect(() => {
    registerDashboardDestination(id);
  }, [id, registerDashboardDestination]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      logSignupQueryWarn("dashboard_workspace_missing_user_redirect");
      router.replace("/login");
      return;
    }
    if (shouldRequireEmailVerification(user)) {
      logSignupQueryStep("dashboard_workspace_email_verification_redirect");
      router.replace("/verify-email");
      return;
    }

    logSignupQueryStep("dashboard_workspace_load_started");
    apiGet<DashboardResponse>(`/dashboards/${id}`)
      .then((nextData) => {
        logSignupQueryStep("dashboard_workspace_load_completed", {
          widget_count: nextData.widgets.length,
        });
        setData(nextData);
      })
      .catch((nextError) => {
        logSignupQueryError("dashboard_workspace_load_failed", nextError);
        setError(nextError.message);
      });
  }, [authLoading, id, router, user]);

  useEffect(() => {
    if (authLoading || !user || shouldRequireEmailVerification(user)) return;

    apiGet<DashboardShareResponse>(`/dashboards/${id}/share`)
      .then(setShareInfo)
      .catch(() => {
        setShareInfo({ enabled: false, sharePath: null });
      });
  }, [authLoading, id, user]);

  useEffect(() => {
    if (!data && !error) return;
    markDashboardReady(id);
  }, [data, error, id, markDashboardReady]);

  const entryStage = getDashboardEntryStage(id);
  const contentStyle = {
    opacity: entryStage === "hidden" ? 0 : 1,
    transform: entryStage === "hidden" ? "scale(1.03)" : "scale(1)",
    filter: entryStage === "hidden" ? "blur(18px)" : "blur(0px)",
    pointerEvents: entryStage === "hidden" ? ("none" as const) : ("auto" as const),
    transition:
      "opacity 360ms cubic-bezier(0.22, 1, 0.36, 1), transform 700ms cubic-bezier(0.18, 0.84, 0.22, 1), filter 360ms ease",
  };
  const chromeStyle = {
    opacity: entryStage === "hidden" ? 0 : 1,
    filter: entryStage === "hidden" ? "blur(18px)" : "blur(0px)",
    pointerEvents: entryStage === "hidden" ? ("none" as const) : ("auto" as const),
    transition:
      "opacity 360ms cubic-bezier(0.22, 1, 0.36, 1), filter 360ms ease",
  };

  const shareUrl =
    shareInfo?.sharePath && typeof window !== "undefined"
      ? `${window.location.origin}${shareInfo.sharePath}`
      : null;

  async function refreshShare() {
    setShareLoading(true);
    try {
      const next = await apiGet<DashboardShareResponse>(`/dashboards/${id}/share`);
      setShareInfo(next);
    } catch (nextError) {
      setShareMessage(
        nextError instanceof Error ? nextError.message : "Failed to load share settings",
      );
    } finally {
      setShareLoading(false);
    }
  }

  async function createShare() {
    setShareWorking(true);
    setShareMessage(null);
    try {
      const next = await apiPost<DashboardShareResponse>(`/dashboards/${id}/share`);
      setShareInfo(next);
      setShareMessage("Share link created.");
    } catch (nextError) {
      setShareMessage(
        nextError instanceof Error ? nextError.message : "Failed to create share link",
      );
    } finally {
      setShareWorking(false);
    }
  }

  async function regenerateShare() {
    setShareWorking(true);
    setShareMessage(null);
    try {
      const next = await apiPost<DashboardShareResponse>(
        `/dashboards/${id}/share/regenerate`,
      );
      setShareInfo(next);
      setShareMessage("Share link regenerated.");
    } catch (nextError) {
      setShareMessage(
        nextError instanceof Error ? nextError.message : "Failed to regenerate share link",
      );
    } finally {
      setShareWorking(false);
    }
  }

  async function revokeShare() {
    setShareWorking(true);
    setShareMessage(null);
    try {
      const next = await apiDelete<DashboardShareResponse>(`/dashboards/${id}/share`);
      setShareInfo(next);
      setShareMessage("Share link revoked.");
    } catch (nextError) {
      setShareMessage(
        nextError instanceof Error ? nextError.message : "Failed to revoke share link",
      );
    } finally {
      setShareWorking(false);
    }
  }

  async function copyShareLink() {
    if (!shareUrl) return;

    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareMessage("Share link copied.");
    } catch {
      setShareMessage("Clipboard access failed.");
    }
  }

  if (authLoading || (!data && !error)) {
    return (
      <div
        className="canvas"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--white-muted)",
          fontSize: 14,
          ...contentStyle,
        }}
      >
        Loading dashboard...
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="canvas"
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          color: "var(--white-muted)",
          fontSize: 14,
          ...contentStyle,
        }}
      >
        <p>Failed to load dashboard: {error}</p>
        <button
          className="rounded-lg border border-white/[0.08] bg-transparent px-4 py-2 text-[12px] text-white/50 cursor-pointer transition-colors hover:border-white/[0.15] hover:text-white/80"
          onClick={() => router.push("/dashboards")}
        >
          Back to dashboards
        </button>
      </div>
    );
  }

  return (
    <>
      <button
        onClick={() => router.push("/dashboards")}
        style={{
          position: "fixed",
          top: "calc(12px + env(safe-area-inset-top, 0px) + var(--visual-viewport-offset-top, 0px))",
          left: "calc(12px + env(safe-area-inset-left, 0px))",
          zIndex: 200,
          padding: "6px 14px",
          background: "rgba(var(--surface-rgb), 0.85)",
          backdropFilter: "blur(8px)",
          color: "var(--white-muted)",
          border: "1px solid rgba(255,255,255,.1)",
          borderRadius: 8,
          fontSize: 12,
          cursor: "pointer",
          ...chromeStyle,
        }}
      >
        &larr; Dashboards
      </button>

      <div style={contentStyle}>
        <Dashboard
          dashboardId={id}
          initialWidgets={data!.widgets}
          initialWidgetState={data!.widgetState}
          initialCanvasInk={data!.canvasInk || []}
          initialMemory={data!.memory}
          hidePromptBar={shareOpen}
          topRightControls={(
            <button
              type="button"
              onClick={() => {
                setShareOpen(true);
                setShareMessage(null);
                if (!shareInfo) {
                  void refreshShare();
                }
              }}
              className={`ink-toggle dashboard-share-trigger ${shareInfo?.enabled ? "dashboard-share-trigger-active" : ""}`}
              aria-label={shareInfo?.enabled ? "Manage shared dashboard" : "Share dashboard"}
              title={shareInfo?.enabled ? "Manage shared dashboard" : "Share dashboard"}
            >
              <svg
                className="dashboard-share-icon"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3v12" />
                <path d="m7 8 5-5 5 5" />
                <path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" />
              </svg>
            </button>
          )}
        />
      </div>

      {shareOpen ? (
        <div className="share-dialog" style={chromeStyle}>
          <button
            className="share-dialog-backdrop"
            onClick={() => setShareOpen(false)}
            aria-label="Close share dialog"
          />
          <div className="share-dialog-card">
            <div className="share-dialog-header">
              <div>
                <div className="share-dialog-title">Share dashboard</div>
                <div className="share-dialog-subtitle">
                  Anyone with the link can open a live read-only view.
                </div>
              </div>
              <button
                className="share-dialog-close"
                onClick={() => setShareOpen(false)}
                aria-label="Close share dialog"
              >
                &times;
              </button>
            </div>

            {shareLoading ? (
              <div className="share-dialog-loading">Loading share settings...</div>
            ) : shareInfo?.enabled && shareUrl ? (
              <>
                <label className="share-dialog-label" htmlFor="share-link-input">
                  Share link
                </label>
                <input
                  id="share-link-input"
                  className="share-dialog-input"
                  readOnly
                  value={shareUrl}
                />
                <div className="share-dialog-actions">
                  <button
                    className="share-dialog-action share-dialog-action-primary"
                    onClick={copyShareLink}
                    disabled={shareWorking}
                  >
                    Copy link
                  </button>
                  <button
                    className="share-dialog-action"
                    onClick={regenerateShare}
                    disabled={shareWorking}
                  >
                    {shareWorking ? "Working..." : "Regenerate"}
                  </button>
                  <button
                    className="share-dialog-action share-dialog-action-danger"
                    onClick={revokeShare}
                    disabled={shareWorking}
                  >
                    Revoke
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="share-dialog-empty">
                  Create a share link to publish a read-only version of this dashboard.
                </div>
                <div className="share-dialog-actions">
                  <button
                    className="share-dialog-action share-dialog-action-primary"
                    onClick={createShare}
                    disabled={shareWorking}
                  >
                    {shareWorking ? "Creating..." : "Create share link"}
                  </button>
                </div>
              </>
            )}

            {shareMessage ? (
              <div className="share-dialog-message">{shareMessage}</div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
