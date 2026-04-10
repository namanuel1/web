import type { JsonSchema } from "./agent/types.js";

const OPENAI_API_BASE = (process.env.OPENAI_API_BASE || "https://api.openai.com/v1").replace(/\/+$/, "");

export interface OpenAIChatTool {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: JsonSchema;
    strict?: boolean;
  };
}

export interface OpenAIChatToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export type OpenAIChatMessage =
  | {
      role: "system" | "user" | "assistant";
      content: string | null;
      tool_calls?: OpenAIChatToolCall[];
    }
  | {
      role: "tool";
      tool_call_id: string;
      content: string;
    };

export type OpenAIChatToolChoice =
  | "auto"
  | "required"
  | "none"
  | {
      type: "function";
      function: {
        name: string;
      };
    };

interface OpenAIChatCompletionRequest {
  model: string;
  messages: OpenAIChatMessage[];
  tools?: OpenAIChatTool[];
  tool_choice?: OpenAIChatToolChoice;
  parallel_tool_calls?: boolean;
}

export interface OpenAIChatCompletionResponse {
  choices: Array<{
    message: {
      role: "assistant";
      content: string | null;
      tool_calls?: OpenAIChatToolCall[];
    };
    finish_reason?: string | null;
  }>;
}

export class OpenAIRequestError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "OpenAIRequestError";
    this.status = status;
  }
}

function getOpenAIApiKey(): string {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY not configured");
  }
  return apiKey;
}

export async function createOpenAIChatCompletion(
  body: OpenAIChatCompletionRequest,
  signal?: AbortSignal,
): Promise<OpenAIChatCompletionResponse> {
  const apiKey = getOpenAIApiKey();
  const response = await fetch(`${OPENAI_API_BASE}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const message = typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof (data as { error?: { message?: unknown } }).error?.message === "string"
      ? (data as { error: { message: string } }).error.message
      : `OpenAI request failed: ${response.status} ${response.statusText}`;
    throw new OpenAIRequestError(message, response.status);
  }

  return response.json() as Promise<OpenAIChatCompletionResponse>;
}
