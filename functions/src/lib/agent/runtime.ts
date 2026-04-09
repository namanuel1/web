import Anthropic from "@anthropic-ai/sdk";
import { getAnthropicClient } from "../anthropic.js";
import { withRetry } from "./retry.js";
import { getAnthropicTools, getToolByName } from "./tools.js";
import type { SendEvent, WidgetDraft } from "./types.js";

const MAX_TURNS = 20;
const MAX_NO_ACTION_REPAIRS = 2;
const MODEL = "claude-opus-4-6";
const ANTHROPIC_TOOLS = getAnthropicTools();

interface RunAgentLoopOptions {
  systemPrompt: string;
  userPrompt: string;
  initialMessages?: Anthropic.Messages.MessageParam[];
  send: SendEvent;
  signal: AbortSignal;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function extractAssistantText(content: Anthropic.Messages.Message["content"]): string {
  return content
    .filter((block): block is Anthropic.Messages.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

function summarizeToolUse(name: string, input: Record<string, unknown>): string | null {
  if (name === "web_search") {
    const query = typeof input.query === "string" ? input.query.trim() : "";
    return query ? `Searching the web for: ${query}` : "Searching the web...";
  }

  if (name === "fetch_url") {
    const rawUrl = typeof input.url === "string" ? input.url.trim() : "";
    if (!rawUrl) return "Checking a source...";
    try {
      const url = new URL(rawUrl);
      const path = url.pathname === "/" ? "" : url.pathname;
      return `Checking source: ${url.hostname}${path}`;
    } catch {
      return "Checking a source...";
    }
  }

  return null;
}

function buildNoActionRepairPrompt(assistantText: string, hasResearched: boolean): string {
  const summary = assistantText
    ? `Previous assistant text (context only): "${assistantText.replace(/\s+/g, " ").slice(0, 240)}"\n\n`
    : "";

  if (!hasResearched) {
    return (
      summary +
      "Your previous turn did not take a real action.\n" +
      "Do not describe a plan. On this turn, you must take the next concrete step with a tool.\n" +
      "If current information or source discovery is needed, call web_search now.\n" +
      "If you already know a promising URL, call fetch_url now.\n" +
      "If one critical ambiguity truly blocks progress, call ask_user.\n" +
      "Do not output plan-only text."
    );
  }

  return (
    summary +
    "Your previous turn did not take a real action.\n" +
    "Do not describe a plan. On this turn, take the next concrete step with a tool.\n" +
    "If you still need one more verification step, call web_search or fetch_url now.\n" +
    "If you are ready, call create_widget now.\n" +
    "If one critical ambiguity truly blocks completion, call ask_user.\n" +
    "Do not output plan-only text."
  );
}

async function executeResearchTools(
  toolBlocks: Anthropic.Messages.ToolUseBlock[],
  send: SendEvent,
  signal: AbortSignal,
): Promise<Anthropic.Messages.ToolResultBlockParam[]> {
  const executions = toolBlocks.map(async (toolBlock) => {
    const tool = getToolByName(toolBlock.name);
    if (!tool) {
      return {
        type: "tool_result" as const,
        tool_use_id: toolBlock.id,
        content: JSON.stringify({ error: `Unknown tool: ${toolBlock.name}` }),
        is_error: true,
      };
    }

    const parsed = tool.validate(toolBlock.input as Record<string, unknown>);
    if (!parsed.ok) {
      return {
        type: "tool_result" as const,
        tool_use_id: toolBlock.id,
        content: JSON.stringify({ error: parsed.error }),
        is_error: true,
      };
    }

    send({
      type: "tool_started",
      tool: toolBlock.name,
      toolUseId: toolBlock.id,
      readonly: tool.readonly,
      summary: summarizeToolUse(toolBlock.name, parsed.value as Record<string, unknown>),
    });

    try {
      const result = await tool.execute(parsed.value, { signal, send });
      send({
        type: "tool_finished",
        tool: toolBlock.name,
        toolUseId: toolBlock.id,
        summary: summarizeToolUse(toolBlock.name, parsed.value as Record<string, unknown>),
      });
      return {
        type: "tool_result" as const,
        tool_use_id: toolBlock.id,
        content: result,
      };
    } catch (error) {
      const message = toErrorMessage(error);
      send({
        type: "tool_failed",
        tool: toolBlock.name,
        toolUseId: toolBlock.id,
        error: message,
        summary: summarizeToolUse(toolBlock.name, parsed.value as Record<string, unknown>),
      });
      return {
        type: "tool_result" as const,
        tool_use_id: toolBlock.id,
        content: JSON.stringify({ error: message }),
        is_error: true,
      };
    }
  });

  return Promise.all(executions);
}

export async function runAgentLoop({
  systemPrompt,
  userPrompt,
  initialMessages,
  send,
  signal,
}: RunAgentLoopOptions): Promise<WidgetDraft | null> {
  const client = getAnthropicClient();
  const messages: Anthropic.Messages.MessageParam[] = initialMessages?.length
    ? [...initialMessages]
    : [{ role: "user", content: userPrompt }];

  send({ type: "agent_started", model: MODEL });

  let widgetResult: WidgetDraft | null = null;
  let hasResearched = false;
  let askedUser = false;
  let noActionRepairCount = 0;
  let pendingToolChoice: Anthropic.Messages.ToolChoice | undefined;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (signal.aborted) {
      throw signal.reason ?? new Error("Aborted");
    }

    send({ type: "agent_turn_started", turn: turn + 1 });
    const toolChoiceForTurn = pendingToolChoice;
    pendingToolChoice = undefined;

    const response = await withRetry(
      async () => {
        const stream = client.messages.stream({
          model: MODEL,
          max_tokens: 8192,
          system: systemPrompt,
          tools: ANTHROPIC_TOOLS,
          tool_choice: toolChoiceForTurn,
          messages,
        }, { signal });

        return stream.finalMessage();
      },
      {
        label: "anthropic_turn",
        signal,
        onRetry: (attempt, error, delayMs) => {
          send({
            type: "retrying",
            scope: "model",
            attempt,
            delayMs,
            error: toErrorMessage(error),
          });
        },
      },
    );

    messages.push({ role: "assistant", content: response.content });

    const toolBlocks = response.content.filter(
      (block): block is Anthropic.Messages.ToolUseBlock => block.type === "tool_use",
    );
    if (toolBlocks.length === 0) {
      const assistantText = extractAssistantText(response.content);
      if (noActionRepairCount < MAX_NO_ACTION_REPAIRS && turn < MAX_TURNS - 1) {
        noActionRepairCount += 1;
        pendingToolChoice = { type: "any" };
        messages.push({
          role: "user",
          content: buildNoActionRepairPrompt(assistantText, hasResearched),
        });
        send({ type: "agent_turn_finished", turn: turn + 1, outcome: "repair_no_action" });
        continue;
      }
      send({ type: "agent_turn_finished", turn: turn + 1, outcome: "no_tools" });
      break;
    }
    noActionRepairCount = 0;

    const createWidgetBlocks = toolBlocks.filter((toolBlock) => toolBlock.name === "create_widget");
    const askUserBlocks = toolBlocks.filter((toolBlock) => toolBlock.name === "ask_user");
    const researchBlocks = toolBlocks.filter((toolBlock) => toolBlock.name !== "create_widget" && toolBlock.name !== "ask_user");

    const toolResults: Anthropic.Messages.ToolResultBlockParam[] = [];

    if (researchBlocks.length > 0) {
      hasResearched = true;
      send({
        type: "research_phase_started",
        turn: turn + 1,
        toolCount: researchBlocks.length,
      });
      toolResults.push(...await executeResearchTools(researchBlocks, send, signal));
      send({
        type: "research_phase_finished",
        turn: turn + 1,
        toolCount: researchBlocks.length,
      });
    }

    if (askUserBlocks.length > 0) {
      if (researchBlocks.length > 0 || createWidgetBlocks.length > 0 || askUserBlocks.length > 1) {
        for (const askUserBlock of askUserBlocks) {
          toolResults.push({
            type: "tool_result",
            tool_use_id: askUserBlock.id,
            content: JSON.stringify({
              error: "ask_user must be called by itself and only once in a turn.",
            }),
            is_error: true,
          });
        }
      } else {
        const parsed = getToolByName("ask_user")?.validate(
          askUserBlocks[0].input as Record<string, unknown>,
        );
        if (!parsed || !parsed.ok) {
          toolResults.push({
            type: "tool_result",
            tool_use_id: askUserBlocks[0].id,
            content: JSON.stringify({ error: parsed?.error ?? "Invalid ask_user payload" }),
            is_error: true,
          });
        } else {
          const askUserInput = parsed.value as { question: string; context?: string };
          askedUser = true;
          send({
            type: "ask_user",
            question: askUserInput.question,
            context: askUserInput.context ?? null,
          });
          send({ type: "agent_turn_finished", turn: turn + 1, outcome: "ask_user" });
          break;
        }
      }
    }

    if (createWidgetBlocks.length > 0) {
      if (researchBlocks.length > 0 || createWidgetBlocks.length > 1) {
        for (const createWidgetBlock of createWidgetBlocks) {
          toolResults.push({
            type: "tool_result",
            tool_use_id: createWidgetBlock.id,
            content: JSON.stringify({
              error: "create_widget must be called exactly once and only after research is complete.",
            }),
            is_error: true,
          });
        }
      } else {
        const parsed = getToolByName("create_widget")?.validate(
          createWidgetBlocks[0].input as Record<string, unknown>,
        );
        if (!parsed || !parsed.ok) {
          toolResults.push({
            type: "tool_result",
            tool_use_id: createWidgetBlocks[0].id,
            content: JSON.stringify({ error: parsed?.error ?? "Invalid widget payload" }),
            is_error: true,
          });
        } else {
          widgetResult = parsed.value as WidgetDraft;
          send({ type: "artifact_ready", turn: turn + 1 });
          toolResults.push({
            type: "tool_result",
            tool_use_id: createWidgetBlocks[0].id,
            content: "Widget received. You can stop now.",
          });
        }
      }
    }

    if (widgetResult) {
      break;
    }

    if (toolResults.length === 0) {
      send({ type: "agent_turn_finished", turn: turn + 1, outcome: "no_results" });
      break;
    }

    messages.push({ role: "user", content: toolResults });
    send({ type: "agent_turn_finished", turn: turn + 1, outcome: "tool_results" });
  }

  // Sad path: no widget was produced after exhausting research.
  // Do one final model call to explain what went wrong and offer alternatives,
  // streamed into the same chat so the user sees a helpful response.
  if (!widgetResult && !askedUser) {
    send({ type: "agent_turn_started", turn: MAX_TURNS + 1 });
    messages.push({
      role: "user",
      content:
        (hasResearched
          ? "You were unable to build the requested widget. In a short, friendly response:\n" +
            "1. Explain specifically why you couldn't build it (what data source or API was unavailable, what went wrong).\n" +
            "2. Suggest 2-3 alternative widgets you COULD build that would be relevant and helpful to what the user was trying to accomplish.\n"
          : "You did not produce a widget. In a short, friendly response:\n" +
            "1. Explain what information, source, or decision was still missing.\n" +
            "2. State the concrete next search, verification step, or clarification that would unblock the widget.\n") +
        "Do NOT call any tools. Just respond with text.",
    });

    try {
      const followUp = await withRetry(
        async () => {
          const stream = client.messages.stream({
            model: MODEL,
            max_tokens: 1024,
            system: systemPrompt,
            messages,
          }, { signal });

          return stream.finalMessage();
        },
        {
          label: "anthropic_sad_path",
          signal,
          onRetry: (attempt, error, delayMs) => {
            send({
              type: "retrying",
              scope: "model",
              attempt,
              delayMs,
              error: toErrorMessage(error),
            });
          },
        },
      );

      const explanation = followUp.content
        .filter((b): b is Anthropic.Messages.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");

      send({ type: "suggestion", text: explanation });
    } catch {
      // If even the follow-up fails, don't crash — the user already saw the streamed chunks.
    }
  }

  send({ type: "agent_finished", producedWidget: Boolean(widgetResult) });
  return widgetResult;
}
