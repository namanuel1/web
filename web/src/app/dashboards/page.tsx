"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { trackEvent, trackWorkspaceEngaged } from "@/lib/analytics/client";
import { bucketDashboardCount, bucketWidgetCount } from "@/lib/analytics/events";
import { useAuthStore } from "@/store/auth-store";
import { apiGet, apiPost, apiPatch, apiDelete } from "@/lib/api-client";
import { migrateLocalStorage } from "@/lib/migrate-local";

interface DashboardMeta {
  id: string;
  name: string;
  widgetCount: number;
  createdAt: unknown;
  updatedAt: unknown;
}

interface PreviewBlock {
  w: number;
  h: number;
  opacity: number;
}

function parseDateValue(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  if (value && typeof value === "object") {
    const candidate = value as {
      _seconds?: number;
      _nanoseconds?: number;
      seconds?: number;
      nanoseconds?: number;
      toDate?: () => Date;
    };

    if (typeof candidate.toDate === "function") {
      const date = candidate.toDate();
      return Number.isNaN(date.getTime()) ? null : date;
    }

    const seconds = candidate.seconds ?? candidate._seconds;
    const nanoseconds = candidate.nanoseconds ?? candidate._nanoseconds ?? 0;
    if (typeof seconds === "number") {
      const date = new Date(seconds * 1000 + nanoseconds / 1_000_000);
      return Number.isNaN(date.getTime()) ? null : date;
    }
  }

  return null;
}

function timeAgo(dateValue: unknown): string {
  const date = parseDateValue(dateValue);
  if (!date) return "Unknown";
  const diff = Date.now() - date.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function buildPreviewBlocks(count: number, id: string): PreviewBlock[] {
  let seed = 0;
  for (let i = 0; i < id.length; i++) seed = ((seed << 5) - seed + id.charCodeAt(i)) | 0;

  const nextRandom = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const shown = Math.min(count, 6);
  return Array.from({ length: shown }, () => ({
    w: 18 + Math.floor(nextRandom() * 28),
    h: 10 + Math.floor(nextRandom() * 16),
    opacity: 0.15 + nextRandom() * 0.25,
  }));
}

function MiniPreview({ count, id }: { count: number; id: string }) {
  if (count === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex flex-col items-center gap-1.5">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className="text-white/[0.06]">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="12" y1="8" x2="12" y2="16" />
            <line x1="8" y1="12" x2="16" y2="12" />
          </svg>
          <span className="text-[9px] font-medium tracking-wider uppercase text-white/[0.08]">Empty</span>
        </div>
      </div>
    );
  }

  const blocks = buildPreviewBlocks(count, id);

  return (
    <div className="flex h-full items-center justify-center gap-1.5 px-3">
      <div className="flex flex-wrap items-center justify-center gap-1">
        {blocks.map((b, i) => (
          <div
            key={i}
            className="rounded-[3px] bg-[#E1CA96] ring-1 ring-[#E1CA96]/[0.06]"
            style={{ width: b.w, height: b.h, opacity: b.opacity }}
          />
        ))}
      </div>
      {count > 6 && (
        <span className="ml-1 text-[9px] font-medium text-white/[0.12]">+{count - 6}</span>
      )}
    </div>
  );
}

export default function DashboardsPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuthStore();
  const [dashboards, setDashboards] = useState<DashboardMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const fetchDashboards = useCallback(async () => {
    try {
      const data = await apiGet<{ dashboards: DashboardMeta[] }>("/dashboards");
      setDashboards(data.dashboards);
      trackEvent("dashboard_list_view", {
        dashboard_count: data.dashboards.length,
        dashboard_count_bucket: bucketDashboardCount(data.dashboards.length),
      });
    } catch (e) {
      console.error("Failed to load dashboards:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && user) {
      migrateLocalStorage()
        .then((migratedId) => {
          if (migratedId) {
            trackEvent("dashboard_open", {
              source_surface: "local_storage_migration",
            });
            router.push(`/dashboards/${migratedId}`);
          }
          else fetchDashboards();
        })
        .catch(() => fetchDashboards());
    }
  }, [authLoading, user, fetchDashboards, router]);

  useEffect(() => {
    if (!menuId) return;
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuId(null);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [menuId]);

  async function handleCreate(sourceSurface: "dashboard_header_create" | "dashboard_empty_state_create" = "dashboard_header_create") {
    setCreating(true);
    try {
      const data = await apiPost<{ id: string; name: string }>("/dashboards", {
        name: "New Dashboard",
      });
      trackEvent("dashboard_create", { source_surface: sourceSurface });
      trackWorkspaceEngaged("dashboard_create");
      router.push(`/dashboards/${data.id}`);
    } catch (e) {
      console.error("Failed to create dashboard:", e);
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string, widgetCount: number) {
    setMenuId(null);
    if (!confirm("Delete this dashboard? This cannot be undone.")) return;
    try {
      await apiDelete(`/dashboards/${id}`);
      trackEvent("dashboard_delete", {
        widget_count_bucket: bucketWidgetCount(widgetCount),
      });
      setDashboards((prev) => prev.filter((d) => d.id !== id));
    } catch (e) {
      console.error("Failed to delete:", e);
    }
  }

  function startRename(id: string, currentName: string) {
    setMenuId(null);
    setRenamingId(id);
    setRenameValue(currentName);
  }

  async function finishRename(id: string) {
    if (renameValue.trim()) {
      try {
        await apiPatch(`/dashboards/${id}`, { name: renameValue.trim() });
        trackEvent("dashboard_rename");
        setDashboards((prev) =>
          prev.map((d) => (d.id === id ? { ...d, name: renameValue.trim() } : d)),
        );
      } catch (e) {
        console.error("Failed to rename:", e);
      }
    }
    setRenamingId(null);
  }

  if (authLoading || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ backgroundColor: "var(--black)" }}>
        <div className="flex items-center gap-3 text-[13px] text-white/25">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/[0.06] border-t-[#E1CA96]/40" />
          Loading dashboards
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative min-h-screen overflow-hidden"
      style={{
        backgroundColor: "var(--black)",
        backgroundImage:
          "linear-gradient(180deg, rgb(var(--surface-rgb)) 0%, rgba(var(--surface-rgb), 0.95) 18%, rgba(var(--surface-rgb), 0.72) 38%, rgba(var(--black-rgb), 0.92) 72%, rgb(var(--black-rgb)) 100%)",
      }}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[380px]"
        style={{
          background:
            "radial-gradient(circle at top, rgba(var(--surface-rgb), 0.22) 0%, rgba(var(--surface-rgb), 0.12) 34%, transparent 74%)",
        }}
      />
      {/* Header */}
      <header
        className="fixed top-0 left-0 right-0 z-50 flex h-14 items-center justify-between border-b border-white/[0.04] px-6 backdrop-blur-2xl"
        style={{ backgroundColor: "rgba(var(--black-rgb), 0.8)" }}
      >
        <span className="text-[22px] font-bold tracking-[-0.03em] text-[#E1CA96]" style={{ fontFamily: "var(--font-pacifico)" }}>Modelitt</span>
        <div className="flex items-center gap-2.5">
          <span className="hidden sm:block text-[12px] text-white/20">{user?.displayName || user?.email}</span>
          <button
            onClick={() => {
              trackEvent("settings_open", { source_surface: "dashboard_header_settings" });
              router.push("/dashboards/settings");
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.06] bg-transparent text-white/25 transition-all duration-200 hover:border-white/[0.12] hover:bg-white/[0.03] hover:text-white/50 cursor-pointer"
            title="Settings"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </header>

      {/* Content */}
      <div className="relative z-10 px-6 pt-[88px] pb-20">
        <div className="mx-auto max-w-[1400px]">

          {/* Title row */}
          <div className="mb-10 flex items-end justify-between gap-4">
            <div>
              <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-white">
                Dashboards
              </h1>
              <p className="mt-1.5 text-[13px] text-white/[0.18]">
                {dashboards.length === 0
                  ? "Create your first dashboard to get started"
                  : `${dashboards.length} dashboard${dashboards.length !== 1 ? "s" : ""}`}
              </p>
            </div>
            <button
              className="group flex items-center gap-2 rounded-[12px] bg-[#E1CA96] px-5 py-2.5 text-[13px] font-semibold text-[#111] shadow-[0_0_0_1px_rgba(225,202,150,0.2),0_1px_3px_rgba(0,0,0,0.3),0_0_20px_rgba(225,202,150,0.06)] transition-all duration-200 hover:brightness-[1.04] hover:shadow-[0_0_0_1px_rgba(225,202,150,0.3),0_4px_12px_rgba(0,0,0,0.35),0_0_32px_rgba(225,202,150,0.1)] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              onClick={() => void handleCreate("dashboard_header_create")}
              disabled={creating}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="transition-transform duration-200 group-hover:rotate-90">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              {creating ? "Creating..." : "New"}
            </button>
          </div>

          {dashboards.length === 0 ? (
            /* Empty state */
            <div className="mx-auto max-w-[400px] flex flex-col items-center rounded-3xl border border-dashed border-white/[0.05] bg-white/[0.01] py-20 px-8">
              <div className="relative mb-6">
                <div className="absolute -inset-4 rounded-full bg-[#E1CA96]/[0.04] blur-xl" />
                <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E1CA96]/[0.06] ring-1 ring-[#E1CA96]/[0.08]">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#E1CA96" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" className="opacity-50">
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <line x1="3" y1="9" x2="21" y2="9" />
                    <line x1="9" y1="21" x2="9" y2="9" />
                  </svg>
                </div>
              </div>
              <h2 className="mb-1.5 text-[15px] font-semibold text-white/60">No dashboards yet</h2>
              <p className="mb-8 text-center text-[13px] leading-relaxed text-white/20">
                Build AI-powered dashboards with<br />real-time data and custom widgets
              </p>
              <button
                className="flex items-center gap-2 rounded-xl bg-white/[0.05] px-6 py-3 text-[13px] font-medium text-white/40 ring-1 ring-white/[0.06] transition-all duration-200 hover:bg-white/[0.08] hover:text-white/60 hover:ring-white/[0.1] cursor-pointer"
                onClick={() => void handleCreate("dashboard_empty_state_create")}
                disabled={creating}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                Create your first dashboard
              </button>
            </div>
          ) : (
            /* Grid */
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {[...dashboards]
                .sort((a, b) => {
                  const updatedA = parseDateValue(a.updatedAt)?.getTime() ?? 0;
                  const updatedB = parseDateValue(b.updatedAt)?.getTime() ?? 0;
                  return updatedB - updatedA;
                })
                .map((d) => (
                <div
                  key={d.id}
                  className="group relative flex flex-col rounded-2xl border border-white/[0.05] transition-all duration-300 cursor-pointer hover:border-white/[0.1] hover:shadow-[0_12px_48px_-8px_rgba(0,0,0,0.4),0_0_0_1px_rgba(225,202,150,0.04)]"
                  style={{ backgroundColor: "rgba(var(--surface-rgb), 0.72)" }}
                  onClick={() => {
                    trackEvent("dashboard_open", {
                      source_surface: "dashboard_card",
                      widget_count_bucket: bucketWidgetCount(d.widgetCount),
                    });
                    router.push(`/dashboards/${d.id}`);
                  }}
                >
                  {/* Preview — overflows into info area via gradient */}
                  <div className="relative h-[130px]">
                    <div className="absolute inset-0 rounded-t-2xl overflow-hidden" style={{ backgroundColor: "rgba(var(--black-rgb), 0.55)" }}>
                      <MiniPreview count={d.widgetCount} id={d.id} />
                    </div>
                    <div
                      className="absolute bottom-0 left-0 right-0 h-[50px]"
                      style={{ background: "linear-gradient(to top, rgba(var(--surface-rgb), 0.72), transparent)" }}
                    />
                  </div>

                  {/* Info */}
                  <div className="relative -mt-2 flex flex-1 flex-col justify-between px-4 pb-4">
                    <div>
                      {renamingId === d.id ? (
                        <input
                          className="mb-1 w-full rounded-lg border border-[#E1CA96]/30 px-2.5 py-1.5 text-[14px] font-medium text-white outline-none ring-2 ring-[#E1CA96]/10"
                          style={{ backgroundColor: "var(--black)" }}
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={() => finishRename(d.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") finishRename(d.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          autoFocus
                        />
                      ) : (
                        <h3 className="mb-2 truncate text-[14px] font-medium leading-snug text-white/80 transition-colors duration-200 group-hover:text-white/95">
                          {d.name}
                        </h3>
                      )}
                      <div className="flex items-center gap-2 text-[11px] text-white/[0.16]">
                        <span className="flex items-center gap-1">
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="3" y="3" width="7" height="7" />
                            <rect x="14" y="3" width="7" height="7" />
                            <rect x="3" y="14" width="7" height="7" />
                            <rect x="14" y="14" width="7" height="7" />
                          </svg>
                          {d.widgetCount} widget{d.widgetCount !== 1 ? "s" : ""}
                        </span>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-1.5 text-[10px] font-medium text-white/[0.28]">
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                      {timeAgo(d.updatedAt)}
                    </div>
                  </div>

                  {/* Menu — hover only */}
                  <div
                    className="absolute top-2.5 right-2.5 opacity-0 transition-all duration-200 group-hover:opacity-100"
                    ref={menuId === d.id ? menuRef : null}
                  >
                    <button
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.06] text-white/25 backdrop-blur-sm transition-all duration-150 hover:border-white/[0.15] hover:text-white/60 cursor-pointer"
                      style={{ backgroundColor: "rgba(var(--surface-rgb), 0.9)" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuId(menuId === d.id ? null : d.id);
                      }}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                        <circle cx="12" cy="5" r="1.5" />
                        <circle cx="12" cy="12" r="1.5" />
                        <circle cx="12" cy="19" r="1.5" />
                      </svg>
                    </button>
                    {menuId === d.id && (
                      <div
                        className="absolute right-0 top-9 z-50 min-w-[140px] overflow-hidden rounded-xl border border-white/[0.08] p-1 shadow-[0_16px_48px_rgba(0,0,0,0.5),0_0_0_1px_rgba(0,0,0,0.2)]"
                        style={{ backgroundColor: "rgba(var(--surface-rgb), 0.96)" }}
                      >
                        <button
                          className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-[12px] text-white/45 bg-transparent border-none cursor-pointer transition-all duration-150 hover:bg-white/[0.04] hover:text-white/75"
                          onClick={(e) => {
                            e.stopPropagation();
                            startRename(d.id, d.name);
                          }}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                          </svg>
                          Rename
                        </button>
                        <div className="mx-2 my-0.5 h-px bg-white/[0.04]" />
                        <button
                          className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-[12px] text-red-400/50 bg-transparent border-none cursor-pointer transition-all duration-150 hover:bg-red-500/[0.06] hover:text-red-400"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(d.id, d.widgetCount);
                          }}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 6h18" />
                            <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                          </svg>
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
