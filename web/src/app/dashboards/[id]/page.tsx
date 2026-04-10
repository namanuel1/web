"use client";

import { useState, useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/auth-store";
import { apiGet } from "@/lib/api-client";
import Dashboard from "@/app/components/Dashboard";
import type { WidgetData } from "@/app/components/Widget";
import type { DashboardMemory } from "@/lib/dashboard-memory";
import { useDashboardTransition } from "@/app/dashboards/components/DashboardTransitionProvider";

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

export default function DashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { user, loading: authLoading } = useAuthStore();
  const { registerDashboardDestination, markDashboardReady, getDashboardEntryStage } = useDashboardTransition();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    registerDashboardDestination(id);
  }, [id, registerDashboardDestination]);

  useEffect(() => {
    if (authLoading || !user) return;

    apiGet<DashboardResponse>(`/dashboards/${id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [id, user, authLoading]);

  useEffect(() => {
    if (!data && !error) return;
    markDashboardReady(id);
  }, [data, error, id, markDashboardReady]);

  const entryStage = getDashboardEntryStage(id);
  const contentStyle = {
    opacity: entryStage === "hidden" ? 0 : 1,
    transform: entryStage === "hidden" ? "scale(1.03)" : "scale(1)",
    filter: entryStage === "hidden" ? "blur(18px)" : "blur(0px)",
    pointerEvents: entryStage === "hidden" ? "none" as const : "auto" as const,
    transition:
      "opacity 360ms cubic-bezier(0.22, 1, 0.36, 1), transform 700ms cubic-bezier(0.18, 0.84, 0.22, 1), filter 360ms ease",
  };

  if (authLoading || (!data && !error)) {
    return (
      <div className="canvas" style={{ display: "flex", alignItems: "center", justifyContent: "center", color: "var(--white-muted)", fontSize: 14, ...contentStyle }}>
        Loading dashboard...
      </div>
    );
  }

  if (error) {
    return (
      <div className="canvas" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, color: "var(--white-muted)", fontSize: 14, ...contentStyle }}>
        <p>Failed to load dashboard: {error}</p>
        <button className="rounded-lg border border-white/[0.08] bg-transparent px-4 py-2 text-[12px] text-white/50 cursor-pointer transition-colors hover:border-white/[0.15] hover:text-white/80" onClick={() => router.push("/dashboards")}>
          Back to dashboards
        </button>
      </div>
    );
  }

  return (
    <div style={contentStyle}>
      <button
        onClick={() => router.push("/dashboards")}
        style={{
          position: "fixed", top: 12, left: 12, zIndex: 200,
          padding: "6px 14px",
          background: "rgba(var(--surface-rgb), 0.85)", backdropFilter: "blur(8px)",
          color: "var(--white-muted)", border: "1px solid rgba(255,255,255,.1)",
          borderRadius: 8, fontSize: 12, cursor: "pointer",
        }}
      >
        &larr; Dashboards
      </button>
      <Dashboard
        dashboardId={id}
        initialWidgets={data!.widgets}
        initialWidgetState={data!.widgetState}
        initialCanvasInk={data!.canvasInk || []}
        initialMemory={data!.memory}
      />
    </div>
  );
}
