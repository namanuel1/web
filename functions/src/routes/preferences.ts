import { Router } from "express";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import "../middleware/auth.js";
import { normalizePreferences } from "../lib/preferences.js";
import { validateString } from "../lib/validate.js";

const router = Router();
const db = () => getFirestore();

const MAX_PREFERENCES = 32;
const MAX_TITLE_LENGTH = 120;
const MAX_MARKDOWN_LENGTH = 50_000;
const MAX_KEY_NAME_LENGTH = 120;
const MAX_KEY_VALUE_LENGTH = 8_192;
const KEY_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

async function writePreferences(uid: string, email: string | null, preferences: ReturnType<typeof normalizePreferences>) {
  await db().collection("users").doc(uid).set(
    {
      email,
      preferences,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

router.get("/", async (req, res) => {
  const { uid } = req.user!;
  const doc = await db().collection("users").doc(uid).get();

  if (!doc.exists) {
    res.json({ preferences: [] });
    return;
  }

  const data = doc.data() ?? {};
  res.json({
    preferences: normalizePreferences(data.preferences),
  });
});

router.put("/", async (req, res) => {
  const { uid, email } = req.user!;
  const { preferences } = req.body ?? {};

  if (!Array.isArray(preferences)) {
    res.status(400).json({ error: "preferences must be an array" });
    return;
  }

  const normalized = normalizePreferences(preferences);
  if (normalized.length > MAX_PREFERENCES) {
    res.status(400).json({ error: `preferences can contain at most ${MAX_PREFERENCES} entries` });
    return;
  }

  for (const [index, preference] of normalized.entries()) {
    const titleErr = validateString(preference.title, `preferences[${index}].title`, MAX_TITLE_LENGTH);
    if (titleErr) {
      res.status(400).json({ error: titleErr });
      return;
    }

    const markdownErr = validateString(preference.markdown, `preferences[${index}].markdown`, MAX_MARKDOWN_LENGTH);
    if (markdownErr) {
      res.status(400).json({ error: markdownErr });
      return;
    }

    for (const [keyIndex, key] of preference.apiKeys.entries()) {
      const nameErr = validateString(key.name, `preferences[${index}].apiKeys[${keyIndex}].name`, MAX_KEY_NAME_LENGTH);
      if (nameErr) {
        res.status(400).json({ error: nameErr });
        return;
      }
      if (!KEY_NAME_PATTERN.test(key.name)) {
        res.status(400).json({
          error: `preferences[${index}].apiKeys[${keyIndex}].name must use only letters, numbers, underscores, or hyphens`,
        });
        return;
      }

      const valueErr = validateString(key.value, `preferences[${index}].apiKeys[${keyIndex}].value`, MAX_KEY_VALUE_LENGTH);
      if (valueErr) {
        res.status(400).json({ error: valueErr });
        return;
      }
    }
  }

  await writePreferences(uid, email, normalized);

  res.json({ preferences: normalized });
});

router.delete("/:preferenceId", async (req, res) => {
  const { uid, email } = req.user!;
  const preferenceId = typeof req.params.preferenceId === "string" ? req.params.preferenceId.trim() : "";

  if (!preferenceId) {
    res.status(400).json({ error: "preferenceId is required" });
    return;
  }

  const doc = await db().collection("users").doc(uid).get();
  if (!doc.exists) {
    res.json({ preferences: [] });
    return;
  }

  const data = doc.data() ?? {};
  const current = normalizePreferences(data.preferences);
  const next = current.filter((preference) => preference.id !== preferenceId);

  if (next.length === current.length) {
    res.json({ preferences: current });
    return;
  }

  await writePreferences(uid, email, next);
  res.json({ preferences: next });
});

export default router;
