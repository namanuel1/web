import { Router } from "express";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import "../middleware/auth.js"; // pulls in Express.Request augmentation
import { validateString, validateId } from "../lib/validate.js";

const router = Router();
const db = () => getFirestore();

function userDashboards(uid: string) {
  return db().collection("users").doc(uid).collection("dashboards");
}

// List dashboards
router.get("/", async (req, res) => {
  const { uid } = req.user!;
  const snap = await userDashboards(uid).orderBy("updatedAt", "desc").get();
  const dashboards = snap.docs.map((d) => ({
    id: d.id,
    name: d.data().name,
    widgetCount: (d.data().widgets || []).length,
    createdAt: d.data().createdAt,
    updatedAt: d.data().updatedAt,
  }));
  res.json({ dashboards });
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

  const dashRef = userDashboards(uid).doc();
  const now = FieldValue.serverTimestamp();
  await dashRef.set({
    name,
    widgets: [],
    widgetState: {},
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

  const doc = await userDashboards(uid).doc(id).get();
  if (!doc.exists) { res.status(404).json({ error: "Dashboard not found" }); return; }

  const data = doc.data()!;
  res.json({
    id: doc.id,
    name: data.name,
    widgets: data.widgets || [],
    widgetState: data.widgetState || {},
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

  const ref = userDashboards(uid).doc(id);
  const doc = await ref.get();
  if (!doc.exists) { res.status(404).json({ error: "Dashboard not found" }); return; }

  await ref.update({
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

  const ref = userDashboards(uid).doc(id);
  const doc = await ref.get();
  if (!doc.exists) { res.status(404).json({ error: "Dashboard not found" }); return; }

  await ref.update({
    [`widgetState.${widgetId}`]: state,
    updatedAt: FieldValue.serverTimestamp(),
  });

  res.json({ ok: true });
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

  const ref = userDashboards(uid).doc(id);
  const doc = await ref.get();
  if (!doc.exists) { res.status(404).json({ error: "Dashboard not found" }); return; }

  await ref.update({ name, updatedAt: FieldValue.serverTimestamp() });
  res.json({ ok: true });
});

// Delete dashboard
router.delete("/:id", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;

  const idErr = validateId(id, "dashboardId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }

  const ref = userDashboards(uid).doc(id);
  const doc = await ref.get();
  if (!doc.exists) { res.status(404).json({ error: "Dashboard not found" }); return; }

  await ref.delete();
  res.json({ ok: true });
});

export default router;
