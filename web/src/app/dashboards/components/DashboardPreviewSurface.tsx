"use client";

export interface DashboardPreviewWidget {
  id: string;
  title: string;
  description: string;
  type: "react" | "html" | "text";
  layout: { x: number; y: number; w: number; h: number };
}

function clampPercentage(value: number) {
  return Math.min(100, Math.max(0, value));
}

export default function DashboardPreviewSurface({
  count,
  widgets,
  immersive = false,
}: {
  count: number;
  widgets: DashboardPreviewWidget[];
  immersive?: boolean;
}) {
  if (count === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex flex-col items-center gap-1.5">
          <svg
            width={immersive ? "34" : "20"}
            height={immersive ? "34" : "20"}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={immersive ? "text-white/[0.12]" : "text-white/[0.06]"}
          >
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="12" y1="8" x2="12" y2="16" />
            <line x1="8" y1="12" x2="16" y2="12" />
          </svg>
          <span
            className={
              immersive
                ? "text-[12px] font-medium tracking-[0.28em] uppercase text-white/[0.16]"
                : "text-[9px] font-medium tracking-wider uppercase text-white/[0.08]"
            }
          >
            Empty
          </span>
        </div>
      </div>
    );
  }

  if (!widgets.length) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex flex-col items-center gap-2 text-center">
          <div
            className={
              immersive
                ? "rounded-full border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-[11px] font-medium uppercase tracking-[0.24em] text-white/[0.28]"
                : "rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[9px] font-medium uppercase tracking-[0.18em] text-white/[0.18]"
            }
          >
            Preview pending
          </div>
          <span className={immersive ? "text-[13px] text-white/[0.2]" : "text-[10px] text-white/[0.12]"}>
            {count} widgets inside
          </span>
        </div>
      </div>
    );
  }

  const bounds = widgets.reduce(
    (acc, widget) => ({
      minX: Math.min(acc.minX, widget.layout.x),
      minY: Math.min(acc.minY, widget.layout.y),
      maxX: Math.max(acc.maxX, widget.layout.x + widget.layout.w),
      maxY: Math.max(acc.maxY, widget.layout.y + widget.layout.h),
    }),
    {
      minX: widgets[0].layout.x,
      minY: widgets[0].layout.y,
      maxX: widgets[0].layout.x + widgets[0].layout.w,
      maxY: widgets[0].layout.y + widgets[0].layout.h,
    },
  );

  const frameWidth = Math.max(bounds.maxX - bounds.minX, 1);
  const frameHeight = Math.max(bounds.maxY - bounds.minY, 1);
  const padX = immersive
    ? Math.max(148, Math.round(frameWidth * 0.24))
    : Math.max(56, Math.round(frameWidth * 0.18));
  const padY = immersive
    ? Math.max(124, Math.round(frameHeight * 0.24))
    : Math.max(46, Math.round(frameHeight * 0.2));
  const totalWidth = frameWidth + padX * 2;
  const totalHeight = frameHeight + padY * 2;

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div
        className="absolute inset-0"
        style={{
          background: immersive
            ? "radial-gradient(circle at 50% 16%, rgba(225,202,150,0.16), transparent 46%), linear-gradient(180deg, rgba(19,26,19,0.94), rgba(7,11,8,0.98))"
            : "linear-gradient(180deg, rgba(37, 47, 37, 0.98), rgba(30, 39, 30, 0.98))",
        }}
      />
      <div
        className="absolute"
        style={{
          inset: 0,
          overflow: "hidden",
          borderRadius: "0px",
          border: "none",
          backgroundColor: "transparent",
          boxShadow: "none",
        }}
      >
        <div
          className="absolute inset-0"
          style={{
            opacity: immersive ? 0.54 : 0.28,
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.028) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.024) 1px, transparent 1px)",
            backgroundSize: immersive ? "34px 34px" : "24px 24px",
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background: immersive
              ? "radial-gradient(circle at 50% 20%, rgba(225,202,150,0.12), transparent 48%)"
              : "linear-gradient(180deg, rgba(255,255,255,0.018), transparent 40%), radial-gradient(circle at 50% -10%, rgba(225,202,150,0.08), transparent 56%)",
          }}
        />

        {widgets.map((widget) => {
          const left = clampPercentage(((widget.layout.x - bounds.minX + padX) / totalWidth) * 100);
          const top = clampPercentage(((widget.layout.y - bounds.minY + padY) / totalHeight) * 100);
          const width = clampPercentage((widget.layout.w / totalWidth) * 100);
          const height = clampPercentage((widget.layout.h / totalHeight) * 100);

          return (
            <div
              key={widget.id}
              className="absolute overflow-hidden border"
              style={{
                left: `${left}%`,
                top: `${top}%`,
                width: `${width}%`,
                height: `${height}%`,
                minWidth: immersive ? "64px" : "22px",
                minHeight: immersive ? "44px" : "16px",
                borderRadius: immersive ? "18px" : "10px",
                background: immersive
                  ? "linear-gradient(180deg, rgba(22,28,22,0.78), rgba(14,19,15,0.62))"
                  : "linear-gradient(180deg, rgba(22,28,22,0.62), rgba(22,28,22,0.46))",
                borderColor: immersive ? "rgba(248,242,232,0.06)" : "rgba(248,242,232,0.08)",
                boxShadow: immersive
                  ? "inset 0 1px 0 rgba(255,255,255,0.05), 0 18px 36px rgba(0,0,0,0.16)"
                  : "inset 0 1px 0 rgba(255,255,255,0.04)",
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
