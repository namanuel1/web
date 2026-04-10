import { Router } from "express";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import "../middleware/auth.js"; // pulls in Express.Request augmentation
import { validateString, validateId } from "../lib/validate.js";

const router = Router();
const db = () => getFirestore();

const dashboards = () => db().collection("dashboards");

const EMPTY_DASHBOARD_MEMORY = {
  version: 1,
  goal: null,
  entities: [],
  sources: [],
  reusableConfigs: [],
  preferences: [],
  constraints: [],
  decisions: [],
  glossary: [],
  openQuestions: [],
  recentActivity: [],
};

type PreviewWidget = {
  id: string;
  title: string;
  description: string;
  type: "react" | "html" | "text";
  layout: { x: number; y: number; w: number; h: number };
};

function normalizeCanvasInk(input: unknown) {
  if (!Array.isArray(input)) return [];

  return input
    .map((stroke) => {
      if (!stroke || typeof stroke !== "object") return null;

      const candidate = stroke as Record<string, unknown>;
      const points = Array.isArray(candidate.points)
        ? candidate.points
            .map((point) => {
              if (!point || typeof point !== "object") return null;
              const rawPoint = point as Record<string, unknown>;
              const x = typeof rawPoint.x === "number" ? rawPoint.x : null;
              const y = typeof rawPoint.y === "number" ? rawPoint.y : null;
              if (x === null || y === null) return null;
              return { x, y };
            })
            .filter((point): point is { x: number; y: number } => point !== null)
        : [];

      if (points.length === 0) return null;

      return {
        id: typeof candidate.id === "string" ? candidate.id : `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        color: typeof candidate.color === "string" ? candidate.color : "#E1CA96",
        width: typeof candidate.width === "number" && Number.isFinite(candidate.width) ? candidate.width : 2.5,
        points: points.slice(0, 4000),
      };
    })
    .filter((stroke): stroke is { id: string; color: string; width: number; points: Array<{ x: number; y: number }> } => stroke !== null)
    .slice(0, 500);
}

function normalizeDashboardMemory(input: unknown) {
  if (!input || typeof input !== "object") {
    return { ...EMPTY_DASHBOARD_MEMORY };
  }

  const candidate = input as Record<string, unknown>;
  return {
    version: 1,
    goal: typeof candidate.goal === "string" ? candidate.goal : null,
    entities: Array.isArray(candidate.entities) ? candidate.entities.filter((item): item is string => typeof item === "string") : [],
    sources: Array.isArray(candidate.sources) ? candidate.sources.filter((item) => !!item && typeof item === "object") : [],
    reusableConfigs: Array.isArray(candidate.reusableConfigs) ? candidate.reusableConfigs.filter((item) => !!item && typeof item === "object") : [],
    preferences: Array.isArray(candidate.preferences) ? candidate.preferences.filter((item): item is string => typeof item === "string") : [],
    constraints: Array.isArray(candidate.constraints) ? candidate.constraints.filter((item): item is string => typeof item === "string") : [],
    decisions: Array.isArray(candidate.decisions) ? candidate.decisions.filter((item): item is string => typeof item === "string") : [],
    glossary: Array.isArray(candidate.glossary) ? candidate.glossary.filter((item) => !!item && typeof item === "object") : [],
    openQuestions: Array.isArray(candidate.openQuestions) ? candidate.openQuestions.filter((item): item is string => typeof item === "string") : [],
    recentActivity: Array.isArray(candidate.recentActivity) ? candidate.recentActivity.filter((item) => !!item && typeof item === "object").slice(0, 12) : [],
  };
}

function normalizePreviewWidgets(input: unknown): PreviewWidget[] {
  if (!Array.isArray(input)) return [];

  return input
    .map((item) => {
      if (!item || typeof item !== "object") return null;

      const candidate = item as Record<string, unknown>;
      const layoutCandidate =
        candidate.layout && typeof candidate.layout === "object"
          ? (candidate.layout as Record<string, unknown>)
          : null;

      if (!layoutCandidate) return null;

      const x = typeof layoutCandidate.x === "number" ? layoutCandidate.x : null;
      const y = typeof layoutCandidate.y === "number" ? layoutCandidate.y : null;
      const w = typeof layoutCandidate.w === "number" ? layoutCandidate.w : null;
      const h = typeof layoutCandidate.h === "number" ? layoutCandidate.h : null;

      if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) {
        return null;
      }

      const type =
        candidate.type === "html" || candidate.type === "text" || candidate.type === "react"
          ? candidate.type
          : "react";

      return {
        id: typeof candidate.id === "string" ? candidate.id : `preview_${x}_${y}_${w}_${h}`,
        title: typeof candidate.title === "string" && candidate.title.trim() ? candidate.title.trim() : "Untitled widget",
        description: typeof candidate.description === "string" ? candidate.description.trim() : "",
        type,
        layout: { x, y, w, h },
      };
    })
    .filter((item): item is PreviewWidget => item !== null)
    .sort((a, b) => {
      if (a.layout.y !== b.layout.y) return a.layout.y - b.layout.y;
      if (a.layout.x !== b.layout.x) return a.layout.x - b.layout.x;
      return b.layout.w * b.layout.h - a.layout.w * a.layout.h;
    })
    .slice(0, 12);
}

/** Fetch a dashboard and verify the caller owns it. */
async function getOwnedDashboard(uid: string, id: string) {
  const ref = dashboards().doc(id);
  const doc = await ref.get();
  if (!doc.exists || doc.data()!.ownerId !== uid) return null;
  return { ref, doc, data: doc.data()! };
}

// List dashboards
router.get("/", async (req, res) => {
  const { uid } = req.user!;
  const snap = await dashboards()
    .where("ownerId", "==", uid)
    .orderBy("updatedAt", "desc")
    .select("name", "widgets", "createdAt", "updatedAt")
    .get();
  const list = snap.docs.map((d) => ({
    id: d.id,
    name: d.data().name,
    widgetCount: (d.data().widgets || []).length,
    previewWidgets: normalizePreviewWidgets(d.data().widgets),
    createdAt: d.data().createdAt,
    updatedAt: d.data().updatedAt,
  }));
  res.json({ dashboards: list });
});

// Create dashboard
router.post("/", async (req, res) => {
  const { uid, email } = req.user!;
  const { name } = req.body;

  const err = validateString(name, "name", 200);
  if (err) { res.status(400).json({ error: err }); return; }

  // Ensure user doc exists
  const userRef = db().collection("users").doc(uid);
  await userRef.set(
    { email, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );

  const dashRef = dashboards().doc();
  const now = FieldValue.serverTimestamp();
  await dashRef.set({
    ownerId: uid,
    name,
    widgets: [],
    widgetState: {},
    canvasInk: [],
    memory: EMPTY_DASHBOARD_MEMORY,
    createdAt: now,
    updatedAt: now,
  });

  res.json({ id: dashRef.id, name });
});

// Load single dashboard
router.get("/:id", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;

  const err = validateId(id, "dashboardId");
  if (err) { res.status(400).json({ error: err }); return; }

  const result = await getOwnedDashboard(uid, id);
  if (!result) { res.status(404).json({ error: "Dashboard not found" }); return; }

  const { data } = result;
  res.json({
    id,
    name: data.name,
    widgets: data.widgets || [],
    widgetState: data.widgetState || {},
    canvasInk: normalizeCanvasInk(data.canvasInk),
    memory: normalizeDashboardMemory(data.memory),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  });
});

// Save dashboard layout state
router.put("/:id", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;
  const { widgets, canvasInk } = req.body as { widgets?: unknown; canvasInk?: unknown };

  const idErr = validateId(id, "dashboardId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }

  if (!Array.isArray(widgets)) {
    res.status(400).json({ error: "widgets must be an array" });
    return;
  }

  if (canvasInk !== undefined && !Array.isArray(canvasInk)) {
    res.status(400).json({ error: "canvasInk must be an array" });
    return;
  }

  const result = await getOwnedDashboard(uid, id);
  if (!result) { res.status(404).json({ error: "Dashboard not found" }); return; }

  await result.ref.update({
    widgets,
    canvasInk: normalizeCanvasInk(canvasInk ?? result.data.canvasInk),
    updatedAt: FieldValue.serverTimestamp(),
  });

  res.json({ ok: true });
});

// Save single widget state
router.put("/:id/widget-state/:widgetId", async (req, res) => {
  const { uid } = req.user!;
  const { id, widgetId } = req.params;
  const { state } = req.body;

  const idErr = validateId(id, "dashboardId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }
  const widErr = validateId(widgetId, "widgetId");
  if (widErr) { res.status(400).json({ error: widErr }); return; }

  if (state === undefined || state === null || typeof state !== "object") {
    res.status(400).json({ error: "state must be an object" });
    return;
  }

  const result = await getOwnedDashboard(uid, id);
  if (!result) { res.status(404).json({ error: "Dashboard not found" }); return; }

  await result.ref.update({
    [`widgetState.${widgetId}`]: state,
    updatedAt: FieldValue.serverTimestamp(),
  });

  res.json({ ok: true });
});

// Partial dashboard memory update
router.patch("/:id/memory", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;
  const { memoryPatch } = req.body;

  const idErr = validateId(id, "dashboardId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }

  if (!memoryPatch || typeof memoryPatch !== "object" || Array.isArray(memoryPatch)) {
    res.status(400).json({ error: "memoryPatch must be an object" });
    return;
  }

  const result = await getOwnedDashboard(uid, id);
  if (!result) { res.status(404).json({ error: "Dashboard not found" }); return; }

  const currentMemory = normalizeDashboardMemory(result.data.memory);
  const nextMemory = normalizeDashboardMemory({ ...currentMemory, ...memoryPatch });

  await result.ref.update({
    memory: nextMemory,
    updatedAt: FieldValue.serverTimestamp(),
  });

  res.json({ ok: true, memory: nextMemory });
});

// Append dashboard memory activity
router.post("/:id/memory/activity", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;
  const { activity } = req.body;

  const idErr = validateId(id, "dashboardId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }

  if (!activity || typeof activity !== "object" || Array.isArray(activity)) {
    res.status(400).json({ error: "activity must be an object" });
    return;
  }

  const result = await getOwnedDashboard(uid, id);
  if (!result) { res.status(404).json({ error: "Dashboard not found" }); return; }

  const currentMemory = normalizeDashboardMemory(result.data.memory);
  const recentActivity = [activity, ...currentMemory.recentActivity].slice(0, 12);
  const nextMemory = {
    ...currentMemory,
    recentActivity,
  };

  await result.ref.update({
    memory: nextMemory,
    updatedAt: FieldValue.serverTimestamp(),
  });

  res.json({ ok: true, memory: nextMemory });
});

// Rename dashboard
router.patch("/:id", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;
  const { name } = req.body;

  const idErr = validateId(id, "dashboardId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }
  const nameErr = validateString(name, "name", 200);
  if (nameErr) { res.status(400).json({ error: nameErr }); return; }

  const result = await getOwnedDashboard(uid, id);
  if (!result) { res.status(404).json({ error: "Dashboard not found" }); return; }

  await result.ref.update({ name, updatedAt: FieldValue.serverTimestamp() });
  res.json({ ok: true });
});

// Delete dashboard
router.delete("/:id", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;

  const idErr = validateId(id, "dashboardId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }

  const result = await getOwnedDashboard(uid, id);
  if (!result) { res.status(404).json({ error: "Dashboard not found" }); return; }

  await result.ref.delete();
  res.json({ ok: true });
});

export default router;
