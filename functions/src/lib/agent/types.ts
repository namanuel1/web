export type SendEvent = (event: Record<string, unknown>) => void;

export interface ToolExecutionContext {
  signal: AbortSignal;
  send: SendEvent;
  uid: string;
}

export interface JsonSchema {
  type: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: Array<string | number | boolean | null>;
  additionalProperties?: boolean;
}

export interface JsonObjectSchema extends JsonSchema {
  type: "object";
  properties: Record<string, JsonSchema>;
}

export type ToolValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export interface AgentToolDefinition<TInput extends object> {
  name: string;
  description: string;
  inputSchema: JsonObjectSchema;
  readonly: boolean;
  timeoutMs: number;
  maxResultChars: number;
  validate(input: Record<string, unknown>): ToolValidationResult<TInput>;
  execute(input: TInput, context: ToolExecutionContext): Promise<string>;
}

export interface AgentConversationMessage {
  role: "user" | "assistant";
  content: string;
}

export interface WidgetDraft {
  jsx: string;
  title: string;
  description: string;
  width: number;
  height: number;
}
