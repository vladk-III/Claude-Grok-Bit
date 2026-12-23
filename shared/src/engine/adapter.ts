import type { ToolSpec } from "../connectors";
import type { Agent, Provider } from "../types";
import type { TranscriptTurn } from "./transcript";

/** Minimal fetch shape; satisfied by the browser's fetch, Node's fetch and expo/fetch. */
export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  json(): Promise<unknown>;
  body: ReadableStream<Uint8Array> | null;
}>;

export interface TurnInput {
  agent: Agent;
  provider: Provider;
  system: string;
  messages: TranscriptTurn[];
  fetch: FetchLike;
  signal: AbortSignal;
  onText(text: string): void;
  onThinking(text: string): void;
  onSearch(query: string): void;
  /** What's happening now, for display until the reply starts. */
  onStatus?(text: string): void;
  /** A server-side tool (other than search) ran, e.g. Claude fetching a page. */
  onServerTool?(label: string): void;
  /** Connector tools this agent may call (empty for none). */
  tools: ToolSpec[];
  /** Validate and run tool calls; results come back in the same order. */
  runTools(calls: ToolCall[]): Promise<ToolOutcome[]>;
  /** Longest reply in tokens (default: the provider's). */
  maxTokens?: number;
  /** Sampling temperature (default: the provider's). */
  temperature?: number;
  /** Grammar the reply has to follow, for providers that accept one. */
  grammar?: string;
}

export interface ToolCall {
  id: string;
  name: string;
  /** Parsed JSON input as the model produced it - unvalidated. */
  input: unknown;
}

export interface ToolOutcome {
  id: string;
  content: string;
  isError: boolean;
}

/** Upper bound on model round trips within one agent turn. */
export const MAX_TOOL_ROUNDS = 8;

export interface TurnResult {
  stopReason: string | null;
  inputTokens: number;
  outputTokens: number;
}

/** A friendly error for the chat; `message` is shown as-is. */
export class ProviderError extends Error {}
