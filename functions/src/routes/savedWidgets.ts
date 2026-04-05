import { Router } from "express";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import "../middleware/auth.js";
import { validateId, validateString } from "../lib/validate.js";

const router = Router();
const db = () => getFirestore();

const savedWidgets = () => db().collection("savedWidgets");

async function getOwnedSavedWidget(uid: string, id: string) {
  const ref = savedWidgets().doc(id);
  const doc = await ref.get();
  if (!doc.exists || doc.data()!.ownerId !== uid) return null;
  return { ref, doc, data: doc.data()! };
}

router.get("/", async (req, res) => {
  const { uid } = req.user!;
  const snap = await savedWidgets()
    .where("ownerId", "==", uid)
    .get();

  const items = snap.docs.map((doc) => ({
    id: doc.id,
    title: doc.data().title || "Saved widget",
    description: doc.data().description || "",
    type: doc.data().type || "react",
    code: doc.data().code || "",
    html: doc.data().html || "",
    defaultSize: doc.data().defaultSize || null,
    defaultState: doc.data().defaultState || {},
    sourceDashboardId: doc.data().sourceDashboardId || null,
    sourceWidgetId: doc.data().sourceWidgetId || null,
    createdAt: doc.data().createdAt,
    updatedAt: doc.data().updatedAt,
  })).sort((a, b) => {
    const aTime = a.updatedAt?.toMillis?.() ?? 0;
    const bTime = b.updatedAt?.toMillis?.() ?? 0;
    return bTime - aTime;
  });

  res.json({ savedWidgets: items });
});

router.post("/", async (req, res) => {
  const { uid } = req.user!;
  const {
    title,
    description = "",
    type = "react",
    code = "",
    html = "",
    defaultSize = null,
    defaultState = {},
    sourceDashboardId = null,
    sourceWidgetId = null,
  } = req.body ?? {};

  const titleErr = validateString(title, "title", 200);
  if (titleErr) { res.status(400).json({ error: titleErr }); return; }
  const descriptionErr = validateString(description, "description", 2000);
  if (descriptionErr) { res.status(400).json({ error: descriptionErr }); return; }
  const typeErr = validateString(type, "type", 32);
  if (typeErr) { res.status(400).json({ error: typeErr }); return; }
  const codeErr = validateString(code, "code", 500000);
  if (codeErr) { res.status(400).json({ error: codeErr }); return; }
  const htmlErr = validateString(html, "html", 500000);
  if (htmlErr) { res.status(400).json({ error: htmlErr }); return; }

  if (defaultSize !== null) {
    if (
      typeof defaultSize !== "object" ||
      typeof defaultSize.w !== "number" ||
      typeof defaultSize.h !== "number"
    ) {
      res.status(400).json({ error: "defaultSize must be null or an object with numeric w and h" });
      return;
    }
  }

  if (defaultState === null || typeof defaultState !== "object" || Array.isArray(defaultState)) {
    res.status(400).json({ error: "defaultState must be an object" });
    return;
  }

  if (sourceDashboardId !== null) {
    const dashboardIdErr = validateId(sourceDashboardId, "sourceDashboardId");
    if (dashboardIdErr) { res.status(400).json({ error: dashboardIdErr }); return; }
  }

  if (sourceWidgetId !== null) {
    const widgetIdErr = validateId(sourceWidgetId, "sourceWidgetId");
    if (widgetIdErr) { res.status(400).json({ error: widgetIdErr }); return; }
  }

  const ref = savedWidgets().doc();
  const now = FieldValue.serverTimestamp();

  await ref.set({
    ownerId: uid,
    title,
    description,
    type,
    code,
    html,
    defaultSize,
    defaultState,
    sourceDashboardId,
    sourceWidgetId,
    createdAt: now,
    updatedAt: now,
  });

  res.json({ id: ref.id });
});

router.patch("/:id", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;
  const {
    title,
    description,
    type,
    code,
    html,
    defaultSize,
    defaultState,
  } = req.body ?? {};

  const idErr = validateId(id, "savedWidgetId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }

  const result = await getOwnedSavedWidget(uid, id);
  if (!result) { res.status(404).json({ error: "Saved widget not found" }); return; }

  const updates: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (title !== undefined) {
    const err = validateString(title, "title", 200);
    if (err) { res.status(400).json({ error: err }); return; }
    updates.title = title;
  }
  if (description !== undefined) {
    const err = validateString(description, "description", 2000);
    if (err) { res.status(400).json({ error: err }); return; }
    updates.description = description;
  }
  if (type !== undefined) {
    const err = validateString(type, "type", 32);
    if (err) { res.status(400).json({ error: err }); return; }
    updates.type = type;
  }
  if (code !== undefined) {
    const err = validateString(code, "code", 500000);
    if (err) { res.status(400).json({ error: err }); return; }
    updates.code = code;
  }
  if (html !== undefined) {
    const err = validateString(html, "html", 500000);
    if (err) { res.status(400).json({ error: err }); return; }
    updates.html = html;
  }
  if (defaultSize !== undefined) {
    if (
      defaultSize !== null &&
      (
        typeof defaultSize !== "object" ||
        typeof defaultSize.w !== "number" ||
        typeof defaultSize.h !== "number"
      )
    ) {
      res.status(400).json({ error: "defaultSize must be null or an object with numeric w and h" });
      return;
    }
    updates.defaultSize = defaultSize;
  }
  if (defaultState !== undefined) {
    if (defaultState === null || typeof defaultState !== "object" || Array.isArray(defaultState)) {
      res.status(400).json({ error: "defaultState must be an object" });
      return;
    }
    updates.defaultState = defaultState;
  }

  await result.ref.update(updates);
  res.json({ ok: true });
});

router.delete("/:id", async (req, res) => {
  const { uid } = req.user!;
  const { id } = req.params;

  const idErr = validateId(id, "savedWidgetId");
  if (idErr) { res.status(400).json({ error: idErr }); return; }

  const result = await getOwnedSavedWidget(uid, id);
  if (!result) { res.status(404).json({ error: "Saved widget not found" }); return; }

  await result.ref.delete();
  res.json({ ok: true });
});

export default router;
