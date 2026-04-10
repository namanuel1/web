import Anthropic from "@anthropic-ai/sdk";
import { getAiModel, getAiProvider } from "../aiProvider.js";
import { getAnthropicClient } from "../anthropic.js";
import {
  createOpenAIChatCompletion,
  type OpenAIChatMessage,
  type OpenAIChatToolCall,
  type OpenAIChatToolChoice,
} from "../openai.js";
import { withRetry } from "./retry.js";
import { getAnthropicTools, getOpenAITools, getToolByName } from "./tools.js";
import type {
  AgentConversationMessage,
  SendEvent,
  WidgetDraft,
} from "./types.js";

const MAX_TURNS = 20;
const MAX_NO_ACTION_REPAIRS = 2;
const ANTHROPIC_TOOLS = getAnthropicTools();
const OPENAI_TOOLS = getOpenAITools();

interface RunAgentLoopOptions {
  systemPrompt: string;
  userPrompt: string;
  initialMessages?: AgentConversationMessage[];
  send: SendEvent;
  signal: AbortSignal;
}

type ExecutableToolUse = {
  id: string;
  name: string;
  input: Record<string, unknown>;
};

type ExecutedToolResult = {
  id: string;
  content: string;
  isError?: boolean;
};

type ParsedOpenAIToolCall = {
  id: string;
  name: string;
  input: Record<string, unknown> | null;
  parseError?: string;
};

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function extractAnthropicAssistantText(content: Anthropic.Messages.Message["content"]): string {
  return content
    .filter((block): block is Anthropic.Messages.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

function extractOpenAIAssistantText(content: string | null | undefined): string {
  return typeof content === "string" ? content.trim() : "";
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

function parseOpenAIToolCalls(toolCalls: OpenAIChatToolCall[]): ParsedOpenAIToolCall[] {
  return toolCalls.map((toolCall) => {
    let input: Record<string, unknown> | null = null;
    let parseError: string | undefined;

    try {
      const parsed = JSON.parse(toolCall.function.arguments);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        parseError = `Tool ${toolCall.function.name} arguments must be a JSON object`;
      } else {
        input = parsed as Record<string, unknown>;
      }
    } catch {
      parseError = `Tool ${toolCall.function.name} arguments were not valid JSON`;
    }

    return {
      id: toolCall.id,
      name: toolCall.function.name,
      input,
      parseError,
    };
  });
}

function createOpenAIToolMessage(toolCallId: string, content: string): OpenAIChatMessage {
  return {
    role: "tool",
    tool_call_id: toolCallId,
    content,
  };
}

async function executeToolUses(
  toolUses: ExecutableToolUse[],
  send: SendEvent,
  signal: AbortSignal,
): Promise<ExecutedToolResult[]> {
  const executions = toolUses.map(async (toolUse) => {
    const tool = getToolByName(toolUse.name);
    if (!tool) {
      return {
        id: toolUse.id,
        content: JSON.stringify({ error: `Unknown tool: ${toolUse.name}` }),
        isError: true,
      };
    }

    const parsed = tool.validate(toolUse.input);
    if (!parsed.ok) {
      return {
        id: toolUse.id,
        content: JSON.stringify({ error: parsed.error }),
        isError: true,
      };
    }

    send({
      type: "tool_started",
      tool: toolUse.name,
      toolUseId: toolUse.id,
      readonly: tool.readonly,
      summary: summarizeToolUse(toolUse.name, parsed.value as Record<string, unknown>),
    });

    try {
      const result = await tool.execute(parsed.value, { signal, send });
      send({
        type: "tool_finished",
        tool: toolUse.name,
        toolUseId: toolUse.id,
        summary: summarizeToolUse(toolUse.name, parsed.value as Record<string, unknown>),
      });
      return {
        id: toolUse.id,
        content: result,
      };
    } catch (error) {
      const message = toErrorMessage(error);
      send({
        type: "tool_failed",
        tool: toolUse.name,
        toolUseId: toolUse.id,
        error: message,
        summary: summarizeToolUse(toolUse.name, parsed.value as Record<string, unknown>),
      });
      return {
        id: toolUse.id,
        content: JSON.stringify({ error: message }),
        isError: true,
      };
    }
  });

  return Promise.all(executions);
}

async function runAnthropicAgentLoop({
  systemPrompt,
  userPrompt,
  initialMessages,
  send,
  signal,
}: RunAgentLoopOptions): Promise<WidgetDraft | null> {
  const model = getAiModel("anthropic", "agent");
  const client = getAnthropicClient();
  const messages: Anthropic.Messages.MessageParam[] = initialMessages?.length
    ? initialMessages.map((message) => ({ role: message.role, content: message.content }))
    : [{ role: "user", content: userPrompt }];

  send({ type: "agent_started", model });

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
          model,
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
      const assistantText = extractAnthropicAssistantText(response.content);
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

    const parsedToolUses = toolBlocks.map((toolBlock) => ({
      id: toolBlock.id,
      name: toolBlock.name,
      input: toolBlock.input as Record<string, unknown>,
    }));
    const createWidgetBlocks = parsedToolUses.filter((toolBlock) => toolBlock.name === "create_widget");
    const askUserBlocks = parsedToolUses.filter((toolBlock) => toolBlock.name === "ask_user");
    const researchBlocks = parsedToolUses.filter(
      (toolBlock) => toolBlock.name !== "create_widget" && toolBlock.name !== "ask_user",
    );

    const toolResults: Anthropic.Messages.ToolResultBlockParam[] = [];

    if (researchBlocks.length > 0) {
      hasResearched = true;
      send({
        type: "research_phase_started",
        turn: turn + 1,
        toolCount: researchBlocks.length,
      });
      const results = await executeToolUses(researchBlocks, send, signal);
      toolResults.push(
        ...results.map((result) => ({
          type: "tool_result" as const,
          tool_use_id: result.id,
          content: result.content,
          is_error: result.isError,
        })),
      );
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
        const parsed = getToolByName("ask_user")?.validate(askUserBlocks[0]!.input);
        if (!parsed || !parsed.ok) {
          toolResults.push({
            type: "tool_result",
            tool_use_id: askUserBlocks[0]!.id,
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
        const parsed = getToolByName("create_widget")?.validate(createWidgetBlocks[0]!.input);
        if (!parsed || !parsed.ok) {
          toolResults.push({
            type: "tool_result",
            tool_use_id: createWidgetBlocks[0]!.id,
            content: JSON.stringify({ error: parsed?.error ?? "Invalid widget payload" }),
            is_error: true,
          });
        } else {
          widgetResult = parsed.value as WidgetDraft;
          send({ type: "artifact_ready", turn: turn + 1 });
          toolResults.push({
            type: "tool_result",
            tool_use_id: createWidgetBlocks[0]!.id,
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
            model,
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
        .filter((block): block is Anthropic.Messages.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("\n");

      send({ type: "suggestion", text: explanation });
    } catch {
      // Ignore follow-up failures.
    }
  }

  send({ type: "agent_finished", producedWidget: Boolean(widgetResult) });
  return widgetResult;
}

async function runOpenAIAgentLoop({
  systemPrompt,
  userPrompt,
  initialMessages,
  send,
  signal,
}: RunAgentLoopOptions): Promise<WidgetDraft | null> {
  const model = getAiModel("openai", "agent");
  const messages: OpenAIChatMessage[] = [
    { role: "system", content: systemPrompt },
    ...(initialMessages?.length
      ? initialMessages.map((message) => ({ role: message.role, content: message.content } as OpenAIChatMessage))
      : [{ role: "user", content: userPrompt } satisfies OpenAIChatMessage]),
  ];

  send({ type: "agent_started", model });

  let widgetResult: WidgetDraft | null = null;
  let hasResearched = false;
  let askedUser = false;
  let noActionRepairCount = 0;
  let pendingToolChoice: OpenAIChatToolChoice | undefined;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (signal.aborted) {
      throw signal.reason ?? new Error("Aborted");
    }

    send({ type: "agent_turn_started", turn: turn + 1 });
    const toolChoiceForTurn = pendingToolChoice ?? "auto";
    pendingToolChoice = undefined;

    const response = await withRetry(
      () =>
        createOpenAIChatCompletion(
          {
            model,
            messages,
            tools: OPENAI_TOOLS,
            tool_choice: toolChoiceForTurn,
            parallel_tool_calls: true,
          },
          signal,
        ),
      {
        label: "openai_turn",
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

    const assistantMessage = response.choices[0]?.message;
    if (!assistantMessage) {
      send({ type: "agent_turn_finished", turn: turn + 1, outcome: "no_message" });
      break;
    }

    messages.push({
      role: "assistant",
      content: assistantMessage.content ?? null,
      tool_calls: assistantMessage.tool_calls,
    });

    const toolCalls = assistantMessage.tool_calls ?? [];
    if (toolCalls.length === 0) {
      const assistantText = extractOpenAIAssistantText(assistantMessage.content);
      if (noActionRepairCount < MAX_NO_ACTION_REPAIRS && turn < MAX_TURNS - 1) {
        noActionRepairCount += 1;
        pendingToolChoice = "required";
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

    const parsedToolCalls = parseOpenAIToolCalls(toolCalls);
    const createWidgetCalls = parsedToolCalls.filter((toolCall) => toolCall.name === "create_widget");
    const askUserCalls = parsedToolCalls.filter((toolCall) => toolCall.name === "ask_user");
    const researchCalls = parsedToolCalls.filter(
      (toolCall) => toolCall.name !== "create_widget" && toolCall.name !== "ask_user",
    );

    const toolMessages: OpenAIChatMessage[] = [];

    if (researchCalls.length > 0) {
      hasResearched = true;
      send({
        type: "research_phase_started",
        turn: turn + 1,
        toolCount: researchCalls.length,
      });

      const executableCalls = researchCalls
        .filter((toolCall) => {
          if (!toolCall.parseError && toolCall.input) return true;
          toolMessages.push(
            createOpenAIToolMessage(
              toolCall.id,
              JSON.stringify({ error: toolCall.parseError ?? `Invalid tool input for ${toolCall.name}` }),
            ),
          );
          return false;
        })
        .map((toolCall) => ({
          id: toolCall.id,
          name: toolCall.name,
          input: toolCall.input!,
        }));

      if (executableCalls.length > 0) {
        const results = await executeToolUses(executableCalls, send, signal);
        toolMessages.push(
          ...results.map((result) => createOpenAIToolMessage(result.id, result.content)),
        );
      }

      send({
        type: "research_phase_finished",
        turn: turn + 1,
        toolCount: researchCalls.length,
      });
    }

    if (askUserCalls.length > 0) {
      if (researchCalls.length > 0 || createWidgetCalls.length > 0 || askUserCalls.length > 1) {
        for (const askUserCall of askUserCalls) {
          toolMessages.push(
            createOpenAIToolMessage(
              askUserCall.id,
              JSON.stringify({
                error: "ask_user must be called by itself and only once in a turn.",
              }),
            ),
          );
        }
      } else {
        const askUserCall = askUserCalls[0]!;
        if (askUserCall.parseError || !askUserCall.input) {
          toolMessages.push(
            createOpenAIToolMessage(
              askUserCall.id,
              JSON.stringify({ error: askUserCall.parseError ?? "Invalid ask_user payload" }),
            ),
          );
        } else {
          const parsed = getToolByName("ask_user")?.validate(askUserCall.input);
          if (!parsed || !parsed.ok) {
            toolMessages.push(
              createOpenAIToolMessage(
                askUserCall.id,
                JSON.stringify({ error: parsed?.error ?? "Invalid ask_user payload" }),
              ),
            );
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
    }

    if (createWidgetCalls.length > 0) {
      if (researchCalls.length > 0 || createWidgetCalls.length > 1) {
        for (const createWidgetCall of createWidgetCalls) {
          toolMessages.push(
            createOpenAIToolMessage(
              createWidgetCall.id,
              JSON.stringify({
                error: "create_widget must be called exactly once and only after research is complete.",
              }),
            ),
          );
        }
      } else {
        const createWidgetCall = createWidgetCalls[0]!;
        if (createWidgetCall.parseError || !createWidgetCall.input) {
          toolMessages.push(
            createOpenAIToolMessage(
              createWidgetCall.id,
              JSON.stringify({ error: createWidgetCall.parseError ?? "Invalid widget payload" }),
            ),
          );
        } else {
          const parsed = getToolByName("create_widget")?.validate(createWidgetCall.input);
          if (!parsed || !parsed.ok) {
            toolMessages.push(
              createOpenAIToolMessage(
                createWidgetCall.id,
                JSON.stringify({ error: parsed?.error ?? "Invalid widget payload" }),
              ),
            );
          } else {
            widgetResult = parsed.value as WidgetDraft;
            send({ type: "artifact_ready", turn: turn + 1 });
            toolMessages.push(
              createOpenAIToolMessage(createWidgetCall.id, "Widget received. You can stop now."),
            );
          }
        }
      }
    }

    if (widgetResult) {
      break;
    }

    if (toolMessages.length === 0) {
      send({ type: "agent_turn_finished", turn: turn + 1, outcome: "no_results" });
      break;
    }

    messages.push(...toolMessages);
    send({ type: "agent_turn_finished", turn: turn + 1, outcome: "tool_results" });
  }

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
        () =>
          createOpenAIChatCompletion(
            {
              model,
              messages,
            },
            signal,
          ),
        {
          label: "openai_sad_path",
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

      const explanation = extractOpenAIAssistantText(followUp.choices[0]?.message.content);
      if (explanation) {
        send({ type: "suggestion", text: explanation });
      }
    } catch {
      // Ignore follow-up failures.
    }
  }

  send({ type: "agent_finished", producedWidget: Boolean(widgetResult) });
  return widgetResult;
}

export async function runAgentLoop(options: RunAgentLoopOptions): Promise<WidgetDraft | null> {
  const provider = getAiProvider();

  if (provider === "openai") {
    return runOpenAIAgentLoop(options);
  }

  return runAnthropicAgentLoop(options);
}

export type { AgentConversationMessage };
