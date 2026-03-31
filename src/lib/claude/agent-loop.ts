import Anthropic from "@anthropic-ai/sdk";
import { getToolSchemas, executeTool } from "./tools";

const client = new Anthropic();

const MAX_TURNS = 10;

type SendFn = (data: Record<string, unknown>) => void;

/**
 * Runs an agentic tool loop:
 *  1. Send user prompt to Claude with all tools
 *  2. If Claude calls research tools → execute them, send results back
 *  3. Repeat until Claude calls create_widget or stops calling tools
 *  4. Return the create_widget result (or null)
 */
export async function runAgentLoop(
  systemPrompt: string,
  userPrompt: string,
  send: SendFn,
): Promise<{
  jsx: string;
  title: string;
  description: string;
  width: number;
  height: number;
} | null> {
  const tools = getToolSchemas();
  const messages: Anthropic.Messages.MessageParam[] = [
    { role: "user", content: userPrompt },
  ];

  let widgetResult: {
    jsx: string;
    title: string;
    description: string;
    width: number;
    height: number;
  } | null = null;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    // Stream the response
    const stream = client.messages.stream({
      model: "claude-sonnet-4-20250514",
      max_tokens: 8192,
      system: systemPrompt,
      tools,
      messages,
    });

    // Stream text chunks to client
    stream.on("text", (text) => {
      send({ type: "chunk", text });
    });

    const response = await stream.finalMessage();

    // Collect the assistant's full response for conversation history
    messages.push({ role: "assistant", content: response.content });

    // Find all tool use blocks
    const toolBlocks = response.content.filter(
      (b): b is Anthropic.Messages.ToolUseBlock => b.type === "tool_use"
    );

    // No tool calls — Claude is done
    if (toolBlocks.length === 0) {
      break;
    }

    // Execute each tool and collect results
    const toolResults: Anthropic.Messages.ToolResultBlockParam[] = [];

    for (const toolBlock of toolBlocks) {
      const input = toolBlock.input as Record<string, unknown>;

      if (toolBlock.name === "create_widget") {
        // This is the final tool — capture the widget
        widgetResult = {
          jsx: (input.jsx as string) || "",
          title: (input.title as string) || "Widget",
          description: (input.description as string) || userPrompt,
          width: (input.width as number) || 4,
          height: (input.height as number) || 4,
        };
        send({ type: "chunk", text: "\n\nBuilding widget..." });
        toolResults.push({
          type: "tool_result",
          tool_use_id: toolBlock.id,
          content: "Widget received. You can stop now.",
        });
      } else {
        // Research tool — execute and feed result back
        send({ type: "chunk", text: `\nSearching: ${toolBlock.name}...` });
        const result = await executeTool(toolBlock.name, input);
        toolResults.push({
          type: "tool_result",
          tool_use_id: toolBlock.id,
          content: result,
        });
      }
    }

    // If we got the widget, no need to continue the loop
    if (widgetResult) {
      break;
    }

    // Feed tool results back to Claude for the next turn
    messages.push({ role: "user", content: toolResults });
  }

  return widgetResult;
}
