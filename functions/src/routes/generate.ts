import { Router } from "express";
import "../middleware/auth.js";
import { buildSystemPrompt } from "../lib/agent/systemPrompt.js";
import { transpileAndValidate } from "../lib/agent/transpile.js";
import { runAgentLoop } from "../lib/agent/runtime.js";
import type Anthropic from "@anthropic-ai/sdk";

const router = Router();

function normalizeMessages(input: unknown): Anthropic.Messages.MessageParam[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const messages: Anthropic.Messages.MessageParam[] = [];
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

  if (!prompt || typeof prompt !== "string") {
    res.status(400).json({ error: "prompt is required" });
    return;
  }

  const systemPrompt = buildSystemPrompt(dashboardContext, dashboardMemory, prompt, widgetId || null);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const abortController = new AbortController();
  req.on("close", () => {
    if (!abortController.signal.aborted) {
      abortController.abort(new Error("Client disconnected"));
    }
  });

  function send(data: Record<string, unknown>) {
    if (!abortController.signal.aborted) {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    }
  }

  try {
    const widgetResult = await runAgentLoop({
      systemPrompt,
      userPrompt: prompt,
      initialMessages,
      send,
      signal: abortController.signal,
    });

    if (!widgetResult) {
      // The agent loop already streamed an explanation and suggestions
      // to the user via the sad-path follow-up. Just signal completion.
      send({ type: "no_widget" });
      res.end();
      return;
    }

    if (!widgetResult.jsx) {
      send({ type: "error", error: "Widget code was empty" });
      res.end();
      return;
    }

    const result = transpileAndValidate(widgetResult.jsx);

    if (result.error) {
      send({ type: "error", error: result.error });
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
  }

  res.end();
});

export default router;
