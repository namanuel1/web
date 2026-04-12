"use client";

import Dashboard from "@/app/components/Dashboard";
import { buildPublicApiUrl } from "@/lib/public-api";
import type { SharedDashboardResponse } from "@/lib/shared-dashboard";

interface SharedDashboardClientProps {
  dashboardId: string;
  token: string;
  data: SharedDashboardResponse;
}

export default function SharedDashboardClient({
  dashboardId,
  token,
  data,
}: SharedDashboardClientProps) {
  return (
    <>
      <div className="shared-readonly-badge">Read only</div>
      <Dashboard
        dashboardId={dashboardId}
        initialWidgets={data.widgets}
        initialWidgetState={data.widgetState}
        initialCanvasInk={data.canvasInk}
        readOnly
        widgetProxyBaseUrl={buildPublicApiUrl(`/public/shares/${dashboardId}/${token}/proxy`)}
        widgetStorageNamespace={`${dashboardId}:${token}`}
      />
    </>
  );
}
