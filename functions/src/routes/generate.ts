import { Router } from "express";
import "../middleware/auth.js";
import { formatPreferencesForPrompt, getUserPreferences } from "../lib/preferences.js";
import { buildSystemPrompt } from "../lib/agent/systemPrompt.js";
import { transpileAndValidate } from "../lib/agent/transpile.js";
import { runAgentLoop, type AgentConversationMessage } from "../lib/agent/runtime.js";

const router = Router();
const STREAM_CHUNK_FLUSH_MS = 32;
const STREAM_CHUNK_MAX_BUFFER = 1024;

function normalizeMessages(input: unknown): AgentConversationMessage[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const messages: AgentConversationMessage[] = [];
  for (const item of input) {
    if (
      typeof item === "object" &&
      item !== null &&
      "role" in item &&
      "content" in item &&
      (item.role === "user" || item.role === "assistant") &&
      typeof item.content === "string"
    ) {
      messages.push({ role: item.role, content: item.content });
    }
  }
  return messages.length > 0 ? messages : undefined;
}

// ── Route ──────────────────────────────────────────────────────────

router.post("/", async (req, res) => {
  const { prompt, messages, dashboardContext, dashboardMemory, widgetId } = req.body;
  const initialMessages = normalizeMessages(messages);
  const { uid } = req.user!;

  if (!prompt || typeof prompt !== "string") {
    res.status(400).json({ error: "prompt is required" });
    return;
  }

  const preferences = await getUserPreferences(uid);
  const preferencesContext = formatPreferencesForPrompt(preferences);
  const systemPrompt = buildSystemPrompt(
    dashboardContext,
    dashboardMemory,
    prompt,
    widgetId || null,
    preferencesContext,
  );

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const abortController = new AbortController();
  let bufferedChunk = "";
  let flushTimer: NodeJS.Timeout | null = null;

  req.on("close", () => {
    if (!abortController.signal.aborted) {
      abortController.abort(new Error("Client disconnected"));
    }
  });

  function clearFlushTimer() {
    if (!flushTimer) return;
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  function writeEvent(data: Record<string, unknown>) {
    if (!abortController.signal.aborted) {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    }
  }

  function flushChunkBuffer() {
    if (!bufferedChunk) return;
    const text = bufferedChunk;
    bufferedChunk = "";
    clearFlushTimer();
    writeEvent({ type: "chunk", text });
  }

  function scheduleChunkFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushChunkBuffer();
    }, STREAM_CHUNK_FLUSH_MS);
    flushTimer.unref?.();
  }

  function send(data: Record<string, unknown>) {
    if (abortController.signal.aborted) {
      return;
    }

    if (data.type === "chunk" && typeof data.text === "string" && data.text.length > 0) {
      bufferedChunk += data.text;
      if (bufferedChunk.length >= STREAM_CHUNK_MAX_BUFFER) {
        flushChunkBuffer();
      } else {
        scheduleChunkFlush();
      }
      return;
    }

    flushChunkBuffer();
    writeEvent(data);
  }

  try {
    const widgetResult = await runAgentLoop({
      systemPrompt,
      userPrompt: prompt,
      initialMessages,
      send,
      signal: abortController.signal,
      uid,
    });

    if (!widgetResult) {
      // The agent loop already streamed an explanation and suggestions
      // to the user via the sad-path follow-up. Just signal completion.
      send({ type: "no_widget" });
      flushChunkBuffer();
      res.end();
      return;
    }

    if (!widgetResult.jsx) {
      send({ type: "error", error: "Widget code was empty" });
      flushChunkBuffer();
      res.end();
      return;
    }

    const result = transpileAndValidate(widgetResult.jsx);

    if (result.error) {
      send({ type: "error", error: result.error });
      flushChunkBuffer();
      res.end();
      return;
    }

    send({
      type: "result",
      code: result.code,
      title: widgetResult.title,
      description: widgetResult.description,
      width: widgetResult.width,
      height: widgetResult.height,
      widgetType: "react",
    });
  } catch (err) {
    if (!abortController.signal.aborted) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      send({ type: "error", error: msg });
    }
  } finally {
    clearFlushTimer();
    flushChunkBuffer();
  }

  res.end();
});

export default router;
