import { Router } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { formatDashboardContextForPrompt } from "../lib/agent/dashboardContext.js";
import { getAnthropicClient } from "../lib/anthropic.js";

const router = Router();
const MODEL = "claude-sonnet-4-20250514";

router.post("/", async (req, res) => {
  const { prompt, currentText, dashboardContext } = req.body;

  if (!prompt || typeof prompt !== "string") {
    res.status(400).json({ error: "prompt is required" });
    return;
  }
  if (typeof currentText !== "string") {
    res.status(400).json({ error: "currentText is required" });
    return;
  }

  try {
    const client = getAnthropicClient();
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 1200,
      system:
        "You edit canvas text annotations for a dashboard builder.\n" +
        "Return only the rewritten text content. Do not add explanations, markdown, quotes, XML, or labels.\n" +
        "Preserve the user's intent, keep it concise, and make the text fit as an on-canvas note/title/annotation.\n\n" +
        "CURRENT DASHBOARD STATE:\n" +
        formatDashboardContextForPrompt(dashboardContext),
      messages: [
        {
          role: "user",
          content:
            `Current text annotation:\n${currentText}\n\n` +
            `User request:\n${prompt}\n\n` +
            "Return only the updated text annotation.",
        },
      ],
    });

    const text = response.content
      .filter((block): block is Anthropic.Messages.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("")
      .trim();

    if (!text) {
      res.status(502).json({ error: "Text edit returned empty content" });
      return;
    }

    res.json({ text });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Text edit failed" });
  }
});

export default router;
