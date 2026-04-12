import { ImageResponse } from "next/og";
import {
  buildSharedDashboardDescription,
  fetchSharedDashboard,
} from "@/lib/shared-dashboard";

export const runtime = "nodejs";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function buildLayoutBlocks(
  widgets: Array<{ layout: { x: number; y: number; w: number; h: number } }>,
) {
  const sample = widgets.slice(0, 6);
  if (sample.length === 0) {
    return [];
  }

  const minX = Math.min(...sample.map((widget) => widget.layout.x));
  const minY = Math.min(...sample.map((widget) => widget.layout.y));
  const maxX = Math.max(...sample.map((widget) => widget.layout.x + widget.layout.w));
  const maxY = Math.max(...sample.map((widget) => widget.layout.y + widget.layout.h));
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);

  return sample.map((widget, index) => {
    const x = ((widget.layout.x - minX) / spanX) * 100;
    const y = ((widget.layout.y - minY) / spanY) * 100;
    const w = (widget.layout.w / spanX) * 100;
    const h = (widget.layout.h / spanY) * 100;

    return {
      left: `${clamp(x, 0, 82)}%`,
      top: `${clamp(y, 0, 76)}%`,
      width: `${clamp(w, 18, 54)}%`,
      height: `${clamp(h, 16, 40)}%`,
      opacity: 1 - index * 0.08,
    };
  });
}

function renderFallbackCard() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background:
            "linear-gradient(135deg, rgb(22, 28, 22), rgb(34, 41, 34) 58%, rgb(22, 28, 22))",
          color: "white",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            margin: 36,
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            borderRadius: 30,
            border: "1px solid rgba(255,255,255,0.08)",
            background: "rgba(255,255,255,0.03)",
            padding: "34px 38px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", fontSize: 22, fontWeight: 600, color: "rgb(225, 202, 150)" }}>
              Modelitt
            </div>
            <div
              style={{
                display: "flex",
                fontSize: 14,
                color: "rgba(255,255,255,0.6)",
                border: "1px solid rgba(255,255,255,0.08)",
                borderRadius: 999,
                padding: "8px 12px",
              }}
            >
              Shared Dashboard
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", fontSize: 54, fontWeight: 700, letterSpacing: -2 }}>
              Shared dashboard
            </div>
            <div style={{ display: "flex", fontSize: 24, color: "rgba(255,255,255,0.62)", maxWidth: 760 }}>
              Open the live read-only dashboard preview in Modelitt.
            </div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}

export default async function Image({
  params,
}: {
  params: Promise<{ dashboardId: string; token: string }>;
}) {
  const { dashboardId, token } = await params;
  const dashboard = await fetchSharedDashboard(dashboardId, token).catch(() => null);

  if (!dashboard) {
    return renderFallbackCard();
  }

  const blocks = buildLayoutBlocks(dashboard.widgets);
  const description = buildSharedDashboardDescription(dashboard);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background:
            "radial-gradient(circle at top left, rgba(225,202,150,0.18), transparent 28%), linear-gradient(135deg, rgb(22, 28, 22), rgb(43, 54, 43) 56%, rgb(22, 28, 22))",
          color: "white",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            margin: 32,
            flex: 1,
            display: "flex",
            gap: 28,
            borderRadius: 32,
            border: "1px solid rgba(255,255,255,0.08)",
            background: "rgba(255,255,255,0.03)",
            boxShadow: "0 24px 72px rgba(0,0,0,0.28)",
            padding: 34,
          }}
        >
          <div
            style={{
              flex: 1.2,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", fontSize: 22, fontWeight: 600, color: "rgb(225, 202, 150)" }}>
                  Modelitt
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 13,
                    letterSpacing: 1.2,
                    textTransform: "uppercase",
                    color: "rgba(255,255,255,0.68)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    borderRadius: 999,
                    padding: "8px 12px",
                  }}
                >
                  Read only
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div
                  style={{
                    display: "flex",
                    fontSize: 56,
                    lineHeight: 1,
                    fontWeight: 700,
                    letterSpacing: -2.2,
                    maxWidth: 560,
                  }}
                >
                  {dashboard.name}
                </div>
                <div
                  style={{
                    display: "flex",
                    fontSize: 23,
                    lineHeight: 1.3,
                    color: "rgba(255,255,255,0.62)",
                    maxWidth: 540,
                  }}
                >
                  {description}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: 12 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  borderRadius: 999,
                  border: "1px solid rgba(255,255,255,0.08)",
                  background: "rgba(255,255,255,0.04)",
                  padding: "10px 14px",
                  fontSize: 14,
                  color: "rgba(255,255,255,0.74)",
                }}
              >
                {dashboard.widgets.length} widget{dashboard.widgets.length === 1 ? "" : "s"}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  borderRadius: 999,
                  border: "1px solid rgba(225,202,150,0.16)",
                  background: "rgba(225,202,150,0.08)",
                  padding: "10px 14px",
                  fontSize: 14,
                  color: "rgb(225, 202, 150)",
                }}
              >
                Share link
              </div>
            </div>
          </div>

          <div
            style={{
              flex: 1,
              display: "flex",
              position: "relative",
              overflow: "hidden",
              borderRadius: 26,
              border: "1px solid rgba(255,255,255,0.08)",
              background:
                "linear-gradient(180deg, rgba(255,255,255,0.05), rgba(255,255,255,0.015))",
            }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                backgroundImage:
                  "radial-gradient(circle, rgba(225,202,150,0.08) 1px, transparent 1px)",
                backgroundSize: "18px 18px",
                opacity: 0.7,
              }}
            />

            {blocks.map((block, index) => (
              <div
                key={`block-${index}`}
                style={{
                  position: "absolute",
                  left: block.left,
                  top: block.top,
                  width: block.width,
                  height: block.height,
                  display: "flex",
                  borderRadius: 22,
                  border: "1px solid rgba(255,255,255,0.08)",
                  background:
                    index === 0
                      ? "linear-gradient(180deg, rgba(225,202,150,0.18), rgba(225,202,150,0.05))"
                      : "linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0.03))",
                  boxShadow: "0 12px 28px rgba(0,0,0,0.16)",
                  opacity: block.opacity,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    top: 12,
                    left: 12,
                    right: 12,
                    height: 12,
                    display: "flex",
                    borderRadius: 999,
                    background: "rgba(255,255,255,0.1)",
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    left: 12,
                    right: 12,
                    bottom: 14,
                    height: 42,
                    display: "flex",
                    borderRadius: 14,
                    background: "rgba(255,255,255,0.05)",
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    size,
  );
}
