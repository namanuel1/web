"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/auth-store";
import { apiGet, apiPost, apiPatch, apiDelete } from "@/lib/api-client";
import { migrateLocalStorage } from "@/lib/migrate-local";

interface DashboardMeta {
  id: string;
  name: string;
  widgetCount: number;
  createdAt: string;
  updatedAt: string;
}

export default function DashboardsPage() {
  const router = useRouter();
  const { user, loading: authLoading, logout } = useAuthStore();
  const [dashboards, setDashboards] = useState<DashboardMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const fetchDashboards = useCallback(async () => {
    try {
      const data = await apiGet<{ dashboards: DashboardMeta[] }>("/dashboards");
      setDashboards(data.dashboards);
    } catch (e) {
      console.error("Failed to load dashboards:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && user) {
      // Try one-time localStorage migration, then fetch
      migrateLocalStorage()
        .then((migratedId) => {
          if (migratedId) router.push(`/dashboards/${migratedId}`);
          else fetchDashboards();
        })
        .catch(() => fetchDashboards());
    }
  }, [authLoading, user, fetchDashboards, router]);

  async function handleCreate() {
    setCreating(true);
    try {
      const data = await apiPost<{ id: string; name: string }>("/dashboards", {
        name: "New Dashboard",
      });
      router.push(`/dashboards/${data.id}`);
    } catch (e) {
      console.error("Failed to create dashboard:", e);
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    if (!confirm("Delete this dashboard? This cannot be undone.")) return;
    try {
      await apiDelete(`/dashboards/${id}`);
      setDashboards((prev) => prev.filter((d) => d.id !== id));
    } catch (e) {
      console.error("Failed to delete:", e);
    }
  }

  function startRename(e: React.MouseEvent, id: string, currentName: string) {
    e.stopPropagation();
    setRenamingId(id);
    setRenameValue(currentName);
  }

  async function finishRename(id: string) {
    if (renameValue.trim()) {
      try {
        await apiPatch(`/dashboards/${id}`, { name: renameValue.trim() });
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
      <div className="dash-page">
        <div className="dash-loading">Loading...</div>
      </div>
    );
  }

  return (
    <>
      <header className="app-header">
        <span className="app-header-logo">Canvas</span>
        <div className="app-header-user">
          <span className="app-header-email">
            {user?.displayName || user?.email}
          </span>
          <button className="app-header-logout" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>

      <div className="dash-page">
        <div className="dash-container">
          <div className="dash-header">
            <h1 className="dash-title">Your Dashboards</h1>
            <button
              className="dash-new-btn"
              onClick={handleCreate}
              disabled={creating}
            >
              {creating ? "Creating..." : "+ New Dashboard"}
            </button>
          </div>

          {dashboards.length === 0 ? (
            <div className="dash-empty">
              <p>No dashboards yet. Create one to get started.</p>
            </div>
          ) : (
            <div className="dash-grid">
              {dashboards.map((d) => (
                <div
                  key={d.id}
                  className="dash-card"
                  onClick={() => router.push(`/dashboards/${d.id}`)}
                >
                  {renamingId === d.id ? (
                    <input
                      className="dash-rename-input"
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
                    <div className="dash-card-name">{d.name}</div>
                  )}
                  <div className="dash-card-meta">
                    {d.widgetCount} widget{d.widgetCount !== 1 ? "s" : ""}
                  </div>
                  <div className="dash-card-actions">
                    <button
                      className="dash-card-action"
                      onClick={(e) => startRename(e, d.id, d.name)}
                    >
                      Rename
                    </button>
                    <button
                      className="dash-card-action dash-card-action-del"
                      onClick={(e) => handleDelete(e, d.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
