import { Router } from "express";
import "../middleware/auth.js";
import { formatPreferencesForPrompt, getUserPreferences } from "../lib/preferences.js";
import { buildSystemPrompt } from "../lib/agent/systemPrompt.js";
import { transpileAndValidate } from "../lib/agent/transpile.js";
import { runAgentLoop, type AgentConversationMessage } from "../lib/agent/runtime.js";
import { logRequestError, logRequestStep, logRequestWarn } from "../lib/requestLog.js";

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
    logRequestWarn(req, "api_generate_validation_failed", {
      reason: "missing_prompt",
    });
    res.status(400).json({ error: "prompt is required" });
    return;
  }

  logRequestStep(req, "api_generate_started", {
    has_messages: Boolean(initialMessages),
    target_kind: widgetId ? "existing_widget" : "new_widget",
  });
  const preferences = await getUserPreferences(uid);
  logRequestStep(req, "api_generate_preferences_loaded", {
    preference_count: preferences.length,
  });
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
  let resultStatus = "started";

  req.on("close", () => {
    if (!abortController.signal.aborted) {
      resultStatus = "client_disconnected";
      logRequestWarn(req, "api_generate_client_disconnected");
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

    if (data.type !== "chunk") {
      logRequestStep(req, "api_generate_stream_event", {
        event_type: typeof data.type === "string" ? data.type : "unknown",
        tool_name: typeof data.tool === "string" ? data.tool : undefined,
      });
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
      resultStatus = "no_widget";
      logRequestWarn(req, "api_generate_no_widget");
      send({ type: "no_widget" });
      flushChunkBuffer();
      res.end();
      return;
    }

    if (!widgetResult.jsx) {
      resultStatus = "empty_widget_code";
      logRequestWarn(req, "api_generate_empty_widget_code");
      send({ type: "error", error: "Widget code was empty" });
      flushChunkBuffer();
      res.end();
      return;
    }

    const result = transpileAndValidate(widgetResult.jsx);

    if (result.error) {
      resultStatus = "transpile_error";
      logRequestWarn(req, "api_generate_transpile_failed");
      send({ type: "error", error: result.error });
      flushChunkBuffer();
      res.end();
      return;
    }

    resultStatus = "success";
    logRequestStep(req, "api_generate_completed", {
      widget_type: "react",
    });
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
      resultStatus = "failed";
      logRequestError(req, "api_generate_failed", err);
      const msg = err instanceof Error ? err.message : "Unknown error";
      send({ type: "error", error: msg });
    }
  } finally {
    logRequestStep(req, "api_generate_finished", {
      result_status: resultStatus,
    });
    clearFlushTimer();
    flushChunkBuffer();
  }

  res.end();
});

export default router;
