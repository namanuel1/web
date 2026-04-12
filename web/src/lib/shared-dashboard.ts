import { buildPublicApiUrl } from "./public-api";
import type { WidgetData } from "@/app/components/Widget";

export interface SharedCanvasInkStroke {
  id: string;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

export interface SharedDashboardResponse {
  id: string;
  name: string;
  widgets: WidgetData[];
  widgetState: Record<string, Record<string, unknown>>;
  canvasInk: SharedCanvasInkStroke[];
}

export async function fetchSharedDashboard(
  dashboardId: string,
  token: string,
): Promise<SharedDashboardResponse | null> {
  const res = await fetch(
    buildPublicApiUrl(`/public/shares/${dashboardId}/${token}`),
    { cache: "no-store" },
  );

  if (res.status === 404) {
    return null;
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }

  return res.json();
}

export function buildSharedDashboardDescription(
  dashboard: Pick<SharedDashboardResponse, "widgets" | "name">,
) {
  const widgetCount = dashboard.widgets.length;
  if (widgetCount === 0) {
    return `${dashboard.name} is a shared read-only dashboard.`;
  }

  return `${dashboard.name} is a shared read-only dashboard with ${widgetCount} widget${widgetCount === 1 ? "" : "s"}.`;
}
