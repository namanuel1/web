import type Anthropic from "@anthropic-ai/sdk";

export type SendEvent = (event: Record<string, unknown>) => void;

export interface ToolExecutionContext {
  signal: AbortSignal;
  send: SendEvent;
}

export type ToolValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export interface AgentToolDefinition<TInput extends object> {
  name: string;
  description: string;
  inputSchema: Anthropic.Messages.Tool["input_schema"];
  readonly: boolean;
  timeoutMs: number;
  maxResultChars: number;
  validate(input: Record<string, unknown>): ToolValidationResult<TInput>;
  execute(input: TInput, context: ToolExecutionContext): Promise<string>;
}

export interface WidgetDraft {
  jsx: string;
  title: string;
  description: string;
  width: number;
  height: number;
}
