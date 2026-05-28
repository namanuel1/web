import { Router } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { getAiModel, getAiProvider } from "../lib/aiProvider.js";
import { getAnthropicClient } from "../lib/anthropic.js";
import { logRequestError, logRequestStep, logRequestWarn } from "../lib/requestLog.js";
import type { DashboardContextPayload } from "../lib/agent/dashboardContext.js";
import { formatDashboardContextForPrompt } from "../lib/agent/dashboardContext.js";
import { createOpenAIChatCompletion, type OpenAIChatTool } from "../lib/openai.js";

const router = Router();

type ResolveAction =
  | "create_new"
  | "edit_widget"
  | "edit_text"
  | "edit_text_layout"
  | "ask_click";

type ResolveResponse =
  | { action: "create_new" }
  | { action: "ask_click"; reason: string }
  | { action: "edit_widget" | "edit_text" | "edit_text_layout"; targetId: string };

const OPENAI_RESOLVE_TOOL: OpenAIChatTool = {
  type: "function",
  function: {
    name: "resolve_request",
    description: "Resolve the user's dashboard request into a single action.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["create_new", "edit_widget", "edit_text", "edit_text_layout", "ask_click"],
          description: "The action the user wants to take.",
        },
        targetId: {
          type: "string",
          description: "Canvas element id for edit actions.",
        },
        reason: {
          type: "string",
          description: "Short explanation when the action is ask_click.",
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
};

function isDashboardContextPayload(input: unknown): input is DashboardContextPayload {
  return !!input && typeof input === "object" && Array.isArray((input as DashboardContextPayload).items);
}

function extractTextContent(response: Anthropic.Messages.Message): string {
  return response.content
    .filter((block): block is Anthropic.Messages.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();
}

function stripCodeFence(text: string): string {
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : text;
}

function extractOpenAIToolArgs(response: Awaited<ReturnType<typeof createOpenAIChatCompletion>>): unknown {
  const toolCall = response.choices[0]?.message.tool_calls?.[0];
  if (!toolCall) {
    throw new Error("Request resolver did not return a tool call");
  }

  try {
    return JSON.parse(toolCall.function.arguments);
  } catch {
    throw new Error("Request resolver returned invalid tool arguments");
  }
}

function formatElementCandidates(context: DashboardContextPayload): string {
  if (context.items.length === 0) {
    return "No existing elements.";
  }

  return context.items.map((item) => [
    `[${item.id}]`,
    item.kind,
    item.widgetType || "unknown",
    `region=${item.region}`,
    item.title ? `title="${item.title}"` : null,
    item.description ? `description="${item.description}"` : null,
    item.textRole ? `textRole=${item.textRole}` : null,
    item.textContent ? `text="${item.textContent}"` : null,
  ].filter(Boolean).join(" ")).join("\n");
}

function normalizeResponse(
  parsed: unknown,
  context: DashboardContextPayload,
): ResolveResponse {
  if (!parsed || typeof parsed !== "object") {
    return {
      action: "ask_click",
      reason: "I couldn't confidently tell what you wanted to change. Click the element you mean, or ask me to create a new one.",
    };
  }

  const action = typeof (parsed as { action?: unknown }).action === "string"
    ? ((parsed as { action: string }).action as ResolveAction)
    : null;
  const targetId = typeof (parsed as { targetId?: unknown }).targetId === "string"
    ? (parsed as { targetId: string }).targetId
    : null;
  const reason = typeof (parsed as { reason?: unknown }).reason === "string"
    ? (parsed as { reason: string }).reason.trim()
    : "";

  if (!action || !["create_new", "edit_widget", "edit_text", "edit_text_layout", "ask_click"].includes(action)) {
    return {
      action: "ask_click",
      reason: "I couldn't confidently tell what you wanted to change. Click the element you mean, or ask me to create a new one.",
    };
  }

  if (action === "create_new") {
    return { action };
  }

  if (action === "ask_click") {
    return {
      action,
      reason: reason || "I couldn't confidently tell which canvas element you meant. Click it and try again, or say 'create a new one'.",
    };
  }

  if (!targetId) {
    return {
      action: "ask_click",
      reason: "I couldn't confidently tell which canvas element you meant. Click it and try again, or say 'create a new one'.",
    };
  }

  const target = context.items.find((item) => item.id === targetId);
  if (!target) {
    return {
      action: "ask_click",
      reason: "I couldn't match that request to a current canvas element. Click it and try again, or say 'create a new one'.",
    };
  }

  if (action === "edit_widget" && target.kind !== "widget") {
    return {
      action: "ask_click",
      reason: "That request points to a text annotation, not a widget. Click the exact element you want, or tell me to rewrite the note instead.",
    };
  }

  if ((action === "edit_text" || action === "edit_text_layout") && target.kind !== "text_annotation") {
    return {
      action: "ask_click",
      reason: "That request points to a widget, not a text annotation. Click the exact element you want, or describe the widget more specifically.",
    };
  }

  return { action, targetId };
}

router.post("/", async (req, res) => {
  const { prompt, dashboardContext, selectedId } = req.body;

  if (!prompt || typeof prompt !== "string") {
    logRequestWarn(req, "api_resolve_validation_failed", {
      reason: "missing_prompt",
    });
    res.status(400).json({ error: "prompt is required" });
    return;
  }

  if (!isDashboardContextPayload(dashboardContext)) {
    logRequestWarn(req, "api_resolve_validation_failed", {
      reason: "missing_dashboard_context",
    });
    res.status(400).json({ error: "dashboardContext is required" });
    return;
  }

  try {
    const provider = getAiProvider();
    logRequestStep(req, "api_resolve_started", {
      provider,
      context_item_count: dashboardContext.items.length,
      selected_context: typeof selectedId === "string" && Boolean(selectedId.trim()),
    });
    const systemPrompt =
      "You are an intent resolver for a dashboard canvas builder.\n" +
      "Your only job is to decide what the user wants to do with the current dashboard context.\n\n" +
      "Allowed actions:\n" +
      '- {"action":"create_new"}\n' +
      '- {"action":"edit_widget","targetId":"..."}\n' +
      '- {"action":"edit_text","targetId":"..."}\n' +
      '- {"action":"edit_text_layout","targetId":"..."}\n' +
      '- {"action":"ask_click","reason":"..."}\n\n' +
      "Rules:\n" +
      "- Use the user's wording first, then use canvas context to resolve references.\n" +
      "- Treat a selected element as a hint, not a command. Do not override explicit language just because something is selected.\n" +
      "- If the user clearly wants a new widget, return create_new.\n" +
      "- If the user clearly refers to an existing widget, return edit_widget.\n" +
      "- If the user clearly refers to an existing text annotation and wants wording changed, return edit_text.\n" +
      "- If the user clearly refers to an existing text annotation and wants position or box size changed, return edit_text_layout.\n" +
      "- If there is ambiguity, weak evidence, or multiple plausible targets, return ask_click.\n" +
      "- Never invent a targetId. It must match one of the provided element ids exactly.\n\n" +
      "Current dashboard state:\n" +
      formatDashboardContextForPrompt(dashboardContext);
    const userPrompt =
      `User request:\n${prompt}\n\n` +
      `Selected element hint: ${typeof selectedId === "string" && selectedId.trim() ? selectedId.trim() : "none"}\n\n` +
      "Candidate elements:\n" +
      formatElementCandidates(dashboardContext);

    let parsed: unknown = null;

    if (provider === "openai") {
      const response = await createOpenAIChatCompletion({
        model: getAiModel("openai", "intent_resolver"),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        tools: [OPENAI_RESOLVE_TOOL],
        tool_choice: {
          type: "function",
          function: { name: "resolve_request" },
        },
        parallel_tool_calls: false,
      });

      parsed = extractOpenAIToolArgs(response);
    } else {
      const client = getAnthropicClient();
      const response = await client.messages.create({
        model: getAiModel("anthropic", "intent_resolver"),
        max_tokens: 250,
        system: `${systemPrompt}\n\nReturn JSON only. No markdown, no prose, no code fences.`,
        messages: [
          {
            role: "user",
            content: userPrompt,
          },
        ],
      });

      const raw = stripCodeFence(extractTextContent(response));
      try {
        parsed = JSON.parse(raw);
      } catch {
        logRequestWarn(req, "api_resolve_invalid_json", {
          provider,
        });
        res.status(502).json({ error: "Request resolver returned invalid JSON" });
        return;
      }
    }

    const normalized = normalizeResponse(parsed, dashboardContext);
    logRequestStep(req, "api_resolve_completed", {
      provider,
      action: normalized.action,
    });
    res.json(normalized);
  } catch (error) {
    logRequestError(req, "api_resolve_failed", error);
    res.status(500).json({ error: error instanceof Error ? error.message : "Request resolution failed" });
  }
});

export default router;
