import { apiGet, apiPost, apiPut } from "./api-client";

const STORAGE_KEY = "canvas-widgets";
const MIGRATED_KEY = "canvas-migrated";

interface DashboardMeta {
  id: string;
  name: string;
  widgetCount: number;
}

/**
 * One-time migration: if the user has widgets in localStorage and no dashboards
 * in Firestore, create a "My Dashboard" and move the widgets there.
 * Returns the new dashboard ID if migration happened, null otherwise.
 */
export async function migrateLocalStorage(): Promise<string | null> {
  // Already migrated?
  if (localStorage.getItem(MIGRATED_KEY)) return null;

  // Any local data?
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;

  let widgets;
  try {
    widgets = JSON.parse(raw);
    if (!Array.isArray(widgets) || widgets.length === 0) return null;
  } catch {
    return null;
  }

  // Check if user already has dashboards
  try {
    const data = await apiGet<{ dashboards: DashboardMeta[] }>("/dashboards");
    if (data.dashboards.length > 0) {
      // User already has dashboards — skip migration, mark done
      localStorage.setItem(MIGRATED_KEY, "1");
      return null;
    }
  } catch {
    return null; // Can't reach API — skip
  }

  // Create a dashboard and save widgets
  try {
    const created = await apiPost<{ id: string }>("/dashboards", {
      name: "My Dashboard",
    });

    await apiPut(`/dashboards/${created.id}`, { widgets });

    // Migrate widget state blobs
    const widgetState: Record<string, Record<string, unknown>> = {};
    for (const w of widgets) {
      const wsRaw = localStorage.getItem(`ws:${w.id}`);
      if (wsRaw) {
        try {
          widgetState[w.id] = JSON.parse(wsRaw);
        } catch { /* skip */ }
      }
    }

    // Save widget state if any
    for (const [widgetId, state] of Object.entries(widgetState)) {
      await apiPut(`/dashboards/${created.id}/widget-state/${widgetId}`, { state });
    }

    // Clean up localStorage
    localStorage.removeItem(STORAGE_KEY);
    for (const w of widgets) {
      localStorage.removeItem(`ws:${w.id}`);
    }
    localStorage.setItem(MIGRATED_KEY, "1");

    return created.id;
  } catch (e) {
    console.error("Migration failed:", e);
    return null;
  }
}
