import { runAgentLoop } from "@/lib/claude/agent-loop";
import { verifyAuth, unauthorized } from "@/lib/api-auth";
import { isRateLimited } from "@/lib/rate-limit";
import { buildSystemPrompt } from "@/lib/claude/system-prompt";
import { transpileAndValidate } from "@/lib/claude/transpile";
import type Anthropic from "@anthropic-ai/sdk";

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

export async function POST(request: Request) {
  // Require authentication
  const user = await verifyAuth(request);
  if (!user) return unauthorized();

  // Rate limit: 20 generations per minute per user
  if (isRateLimited(`generate:${user.uid}`, 20, 60_000)) {
    return Response.json({ error: "Rate limit exceeded. Please wait before generating more widgets." }, { status: 429 });
  }

  const { prompt, messages, dashboardContext, dashboardMemory, widgetId } = await request.json();
  const initialMessages = normalizeMessages(messages);

  const systemPrompt = buildSystemPrompt(dashboardContext, dashboardMemory, prompt, widgetId);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      function send(data: Record<string, unknown>) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      }

      try {
        const widgetResult = await runAgentLoop(systemPrompt, prompt, send, initialMessages, request.signal);

        if (!widgetResult) {
          // The agent loop already streamed an explanation and suggestions
          // to the user via the sad-path follow-up. Just signal completion.
          send({ type: "no_widget" });
          controller.close();
          return;
        }

        if (!widgetResult.jsx) {
          send({ type: "error", error: "Widget code was empty" });
          controller.close();
          return;
        }

        const result = transpileAndValidate(widgetResult.jsx);

        if (result.error) {
          send({ type: "error", error: result.error });
          controller.close();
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
        const msg = err instanceof Error ? err.message : "Unknown error";
        send({ type: "error", error: msg });
      }

      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
