import type { Metadata } from "next";
import SharedDashboardClient from "./SharedDashboardClient";
import { getAbsoluteUrl } from "@/lib/app-url";
import {
  buildSharedDashboardDescription,
  fetchSharedDashboard,
} from "@/lib/shared-dashboard";

export const dynamic = "force-dynamic";

interface SharedDashboardPageProps {
  params: Promise<{ dashboardId: string; token: string }>;
}

export async function generateMetadata({
  params,
}: SharedDashboardPageProps): Promise<Metadata> {
  const { dashboardId, token } = await params;
  const dashboard = await fetchSharedDashboard(dashboardId, token).catch(() => null);

  if (!dashboard) {
    return {
      title: "Shared Dashboard Unavailable",
      description: "This shared dashboard could not be loaded.",
    };
  }

  const title = `${dashboard.name} | Shared Dashboard`;
  const description = buildSharedDashboardDescription(dashboard);
  const imageUrl = await getAbsoluteUrl(`/share/${dashboardId}/${token}/opengraph-image`);
  const shareUrl = await getAbsoluteUrl(`/share/${dashboardId}/${token}`);

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      url: shareUrl,
      images: [
        {
          url: imageUrl,
          width: 1200,
          height: 630,
          alt: `${dashboard.name} shared dashboard preview`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [imageUrl],
    },
  };
}

export default async function SharedDashboardPage({
  params,
}: SharedDashboardPageProps) {
  const { dashboardId, token } = await params;
  const data = await fetchSharedDashboard(dashboardId, token).catch(() => null);

  if (!data) {
    return (
      <div className="canvas shared-dashboard-empty">
        <div className="shared-dashboard-empty-card">
          <div className="shared-dashboard-empty-title">Share unavailable</div>
          <div className="shared-dashboard-empty-copy">
            This shared dashboard could not be loaded.
          </div>
        </div>
      </div>
    );
  }

  return (
    <SharedDashboardClient
      dashboardId={dashboardId}
      token={token}
      data={data}
    />
  );
}
