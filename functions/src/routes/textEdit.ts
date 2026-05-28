import { Router } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { formatDashboardContextForPrompt } from "../lib/agent/dashboardContext.js";
import { getAiModel, getAiProvider } from "../lib/aiProvider.js";
import { getAnthropicClient } from "../lib/anthropic.js";
import { createOpenAIChatCompletion, type OpenAIChatTool } from "../lib/openai.js";
import { logRequestError, logRequestStep, logRequestWarn } from "../lib/requestLog.js";

const router = Router();

const OPENAI_TEXT_EDIT_TOOL: OpenAIChatTool = {
  type: "function",
  function: {
    name: "rewrite_text_annotation",
    description: "Return the updated text annotation content.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "The rewritten text annotation.",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
};

function extractOpenAIText(response: Awaited<ReturnType<typeof createOpenAIChatCompletion>>): string {
  const toolCall = response.choices[0]?.message.tool_calls?.[0];
  if (!toolCall) {
    throw new Error("Text edit did not return a tool call");
  }

  try {
    const parsed = JSON.parse(toolCall.function.arguments);
    return typeof parsed?.text === "string" ? parsed.text.trim() : "";
  } catch {
    throw new Error("Text edit returned invalid tool arguments");
  }
}

router.post("/", async (req, res) => {
  const { prompt, currentText, dashboardContext } = req.body;

  if (!prompt || typeof prompt !== "string") {
    logRequestWarn(req, "api_text_edit_validation_failed", {
      reason: "missing_prompt",
    });
    res.status(400).json({ error: "prompt is required" });
    return;
  }
  if (typeof currentText !== "string") {
    logRequestWarn(req, "api_text_edit_validation_failed", {
      reason: "missing_current_text",
    });
    res.status(400).json({ error: "currentText is required" });
    return;
  }

  try {
    const provider = getAiProvider();
    logRequestStep(req, "api_text_edit_started", {
      provider,
    });
    const systemPrompt =
      "You edit canvas text annotations for a dashboard builder.\n" +
      "Preserve the user's intent, keep it concise, and make the text fit as an on-canvas note/title/annotation.\n\n" +
      "CURRENT DASHBOARD STATE:\n" +
      formatDashboardContextForPrompt(dashboardContext);
    const userPrompt =
      `Current text annotation:\n${currentText}\n\n` +
      `User request:\n${prompt}\n\n` +
      "Return only the updated text annotation.";

    let text = "";

    if (provider === "openai") {
      const response = await createOpenAIChatCompletion({
        model: getAiModel("openai", "text_edit"),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        tools: [OPENAI_TEXT_EDIT_TOOL],
        tool_choice: {
          type: "function",
          function: { name: "rewrite_text_annotation" },
        },
        parallel_tool_calls: false,
      });
      text = extractOpenAIText(response);
    } else {
      const client = getAnthropicClient();
      const response = await client.messages.create({
        model: getAiModel("anthropic", "text_edit"),
        max_tokens: 1200,
        system:
          `${systemPrompt}\n\n` +
          "Return only the rewritten text content. Do not add explanations, markdown, quotes, XML, or labels.",
        messages: [
          {
            role: "user",
            content: userPrompt,
          },
        ],
      });

      text = response.content
        .filter((block): block is Anthropic.Messages.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("")
        .trim();
    }

    if (!text) {
      logRequestWarn(req, "api_text_edit_empty_response", {
        provider,
      });
      res.status(502).json({ error: "Text edit returned empty content" });
      return;
    }

    logRequestStep(req, "api_text_edit_completed", {
      provider,
    });
    res.json({ text });
  } catch (error) {
    logRequestError(req, "api_text_edit_failed", error);
    res.status(500).json({ error: error instanceof Error ? error.message : "Text edit failed" });
  }
});

export default router;
