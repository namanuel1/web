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
    .get();
  const list = snap.docs.map((d) => ({
    id: d.id,
    name: d.data().name,
    widgetCount: (d.data().widgets || []).length,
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
    memory: normalizeDashboardMemory(data.memory),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  });
});

// Save widgets array
router.put("/:id", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;
  const { widgets } = req.body;

  const idErr = validateId(id, "dashboardId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }

  if (!Array.isArray(widgets)) {
    res.status(400).json({ error: "widgets must be an array" });
    return;
  }

  const result = await getOwnedDashboard(uid, id);
  if (!result) { res.status(404).json({ error: "Dashboard not found" }); return; }

  await result.ref.update({
    widgets,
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
