"use client";

import { use, useEffect, useState } from "react";
import Dashboard from "@/app/components/Dashboard";
import type { WidgetData } from "@/app/components/Widget";
import { buildPublicApiUrl, publicApiGet } from "@/lib/public-api";

interface CanvasInkStroke {
  id: string;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

interface SharedDashboardResponse {
  id: string;
  name: string;
  widgets: WidgetData[];
  widgetState: Record<string, Record<string, unknown>>;
  canvasInk: CanvasInkStroke[];
}

export default function SharedDashboardPage({
  params,
}: {
  params: Promise<{ dashboardId: string; token: string }>;
}) {
  const { dashboardId, token } = use(params);
  const [data, setData] = useState<SharedDashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    publicApiGet<SharedDashboardResponse>(`/public/shares/${dashboardId}/${token}`)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setError(null);
        }
      })
      .catch((nextError) => {
        if (!cancelled) {
          setError(
            nextError instanceof Error
              ? nextError.message
              : "Failed to load shared dashboard",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dashboardId, token]);

  if (!data && !error) {
    return (
      <div
        className="canvas"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--white-muted)",
          fontSize: 14,
        }}
      >
        Loading shared dashboard...
      </div>
    );
  }

  if (error) {
    return (
      <div className="canvas shared-dashboard-empty">
        <div className="shared-dashboard-empty-card">
          <div className="shared-dashboard-empty-title">Share unavailable</div>
          <div className="shared-dashboard-empty-copy">{error}</div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="shared-readonly-badge">Read only</div>
      <Dashboard
        dashboardId={dashboardId}
        initialWidgets={data!.widgets}
        initialWidgetState={data!.widgetState}
        initialCanvasInk={data!.canvasInk}
        readOnly
        widgetProxyBaseUrl={buildPublicApiUrl(`/public/shares/${dashboardId}/${token}/proxy`)}
        widgetStorageNamespace={`${dashboardId}:${token}`}
      />
    </>
  );
}
