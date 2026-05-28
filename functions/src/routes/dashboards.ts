import { Router } from "express";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import "../middleware/auth.js"; // pulls in Express.Request augmentation
import { logRequestStep, logRequestWarn } from "../lib/requestLog.js";
import { validateString, validateId } from "../lib/validate.js";
import {
  EMPTY_DASHBOARD_MEMORY,
  generateDashboardShareToken,
  normalizeCanvasInk,
  normalizeDashboardMemory,
  normalizeDashboardShare,
  normalizePreviewWidgets,
} from "../lib/dashboards.js";

const router = Router();
const db = () => getFirestore();

const dashboards = () => db().collection("dashboards");

/** Fetch a dashboard and verify the caller owns it. */
async function getOwnedDashboard(uid: string, id: string) {
  const ref = dashboards().doc(id);
  const doc = await ref.get();
  if (!doc.exists || doc.data()!.ownerId !== uid) return null;
  return { ref, doc, data: doc.data()! };
}

function buildShareResponse(dashboardId: string, share: { enabled: boolean; token: string | null }) {
  const sharePath =
    share.enabled && share.token
      ? `/share/${dashboardId}/${share.token}`
      : null;

  return {
    enabled: share.enabled,
    sharePath,
  };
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
  logRequestStep(req, "api_dashboard_list_loaded", {
    dashboard_count: list.length,
  });
  res.json({ dashboards: list });
});

// Create dashboard
router.post("/", async (req, res) => {
  const { uid, email } = req.user!;
  const { name } = req.body;
  logRequestStep(req, "api_dashboard_create_started");

  const err = validateString(name, "name", 200);
  if (err) {
    logRequestWarn(req, "api_dashboard_create_validation_failed");
    res.status(400).json({ error: err });
    return;
  }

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

  logRequestStep(req, "api_dashboard_create_completed");
  res.json({ id: dashRef.id, name });
});

// Load single dashboard
router.get("/:id", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;

  const err = validateId(id, "dashboardId");
  if (err) { res.status(400).json({ error: err }); return; }

  const result = await getOwnedDashboard(uid, id);
  if (!result) {
    logRequestWarn(req, "api_dashboard_load_not_found");
    res.status(404).json({ error: "Dashboard not found" });
    return;
  }

  const { data } = result;
  logRequestStep(req, "api_dashboard_load_completed", {
    widget_count: Array.isArray(data.widgets) ? data.widgets.length : 0,
  });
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

// Get share state
router.get("/:id/share", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;

  const err = validateId(id, "dashboardId");
  if (err) {
    res.status(400).json({ error: err });
    return;
  }

  const result = await getOwnedDashboard(uid, id);
  if (!result) {
    res.status(404).json({ error: "Dashboard not found" });
    return;
  }

  const share = normalizeDashboardShare(result.data.share);
  res.json(buildShareResponse(id, share));
});

// Create or restore a share link
router.post("/:id/share", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;

  const err = validateId(id, "dashboardId");
  if (err) {
    res.status(400).json({ error: err });
    return;
  }

  const result = await getOwnedDashboard(uid, id);
  if (!result) {
    res.status(404).json({ error: "Dashboard not found" });
    return;
  }

  const existingShare = normalizeDashboardShare(result.data.share);
  if (existingShare.enabled && existingShare.token) {
    res.json(buildShareResponse(id, existingShare));
    return;
  }

  const nextShare = {
    enabled: true,
    token: generateDashboardShareToken(),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    revokedAt: null,
  };

  await result.ref.update({
    share: nextShare,
    updatedAt: FieldValue.serverTimestamp(),
  });

  res.json(buildShareResponse(id, { enabled: true, token: nextShare.token }));
});

// Regenerate a share link
router.post("/:id/share/regenerate", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;

  const err = validateId(id, "dashboardId");
  if (err) {
    res.status(400).json({ error: err });
    return;
  }

  const result = await getOwnedDashboard(uid, id);
  if (!result) {
    res.status(404).json({ error: "Dashboard not found" });
    return;
  }

  const existingShare = normalizeDashboardShare(result.data.share);
  const nextShare = {
    enabled: true,
    token: generateDashboardShareToken(),
    createdAt: existingShare.enabled && existingShare.token
      ? (result.data.share?.createdAt ?? FieldValue.serverTimestamp())
      : FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    revokedAt: null,
  };

  await result.ref.update({
    share: nextShare,
    updatedAt: FieldValue.serverTimestamp(),
  });

  res.json(buildShareResponse(id, { enabled: true, token: nextShare.token }));
});

// Revoke a share link
router.delete("/:id/share", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;

  const err = validateId(id, "dashboardId");
  if (err) {
    res.status(400).json({ error: err });
    return;
  }

  const result = await getOwnedDashboard(uid, id);
  if (!result) {
    res.status(404).json({ error: "Dashboard not found" });
    return;
  }

  await result.ref.update({
    share: {
      enabled: false,
      token: null,
      createdAt: result.data.share?.createdAt ?? null,
      updatedAt: FieldValue.serverTimestamp(),
      revokedAt: FieldValue.serverTimestamp(),
    },
    updatedAt: FieldValue.serverTimestamp(),
  });

  res.json(buildShareResponse(id, { enabled: false, token: null }));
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
