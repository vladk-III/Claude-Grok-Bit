// Models running on this device (the web app downloads them from Hugging Face
// and runs them with WebGPU). The engine only sees this small interface.
import { COMPUTER_PROVIDER, COMPUTER_URL } from "../presets";
import type { Agent, Provider } from "../types";
import { ProviderError, type FetchLike, type TurnInput, type TurnResult } from "./adapter";

export interface LocalMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LocalGenerateOptions {
  model: string;
  messages: LocalMessage[];
  signal: AbortSignal;
  onText(text: string): void;
  onThinking(text: string): void;
  /** Progress worth showing while there's no text yet, e.g. loading the model. */
  onStatus?(text: string): void;
  /** Longest reply, in tokens (default: the runtime's own). */
  maxTokens?: number;
  /** 0 for the most likely reply (used for short fixed-format answers). */
  temperature?: number;
  /**
   * GBNF grammar the reply must match. Runtimes that can't enforce one (the
   * web app) ignore it, so callers still parse the reply defensively.
   */
  grammar?: string;
}

export interface LocalRuntime {
  generate(options: LocalGenerateOptions): Promise<{ inputTokens: number; outputTokens: number }>;
  /** Context window in tokens (prompt + reply). Defaults to 4096. */
  contextTokens?: number;
  /** True when `grammar` is enforced. */
  grammar?: boolean;
  /** How many replies this model can work on at the same time: one per device that has its own copy. Defaults to 1. */
  atOnce?(model: string): Promise<number>;
  /** Whether a model that can see pictures is on this device. */
  canLook?(): Promise<boolean>;
  /** Has that model answer `prompt` about a JPEG picture (base64). */
  look?(options: { picture: string; system: string; prompt: string; signal: AbortSignal; onStatus?(text: string): void }): Promise<string>;
}

/** Whether a provider's models run on the user's own devices, which can only do so much at once. */
export const isAtHome = (p: Provider) => p.kind === "local" || p.id === COMPUTER_PROVIDER.id;

/** How many replies one of those models can work on at the same time. */
export async function copiesOf(provider: Provider | undefined, model: string, runtime?: LocalRuntime, fetchImpl: FetchLike = fetch): Promise<number> {
  try {
    if (provider?.kind === "local") return (await runtime?.atOnce?.(model)) ?? 1;
    if (provider?.id !== COMPUTER_PROVIDER.id) return 1;
    const status = JSON.parse(await (await fetchImpl(`${COMPUTER_URL}/api/status`, {})).text()) as { engine?: { atOnce?: number } };
    return Math.max(1, status.engine?.atOnce ?? 1);
  } catch {
    return 1;
  }
}

export const NO_RUNTIME =
  "On-device models run in the web app (including when it's installed on your phone) and the Android app. " +
  "Pick a cloud provider for this Thing here.";

/**
 * Thinking first takes a small device minutes, so a Thing set to little effort goes straight
 * to the answer. Only the Qwen3 family has a switch for it.
 */
export function straight(agent: Pick<Agent, "effort" | "model">, messages: readonly LocalMessage[]): LocalMessage[] {
  const skip = agent.effort === "low" && /qwen3(?!\.5)/i.test(agent.model);
  return messages.map(({ role, content }, i) => ({ role, content: skip && i === messages.length - 1 && role === "user" && !content.endsWith("/no_think") ? `${content} /no_think` : content }));
}

export async function localTurn(input: TurnInput, runtime: LocalRuntime | undefined): Promise<TurnResult> {
  if (!runtime) throw new ProviderError(NO_RUNTIME);
  const usage = await runtime.generate({
    model: input.agent.model,
    messages: [{ role: "system", content: input.system }, ...straight(input.agent, input.messages)],
    signal: input.signal,
    onText: input.onText,
    onThinking: input.onThinking,
    onStatus: input.onStatus,
  });
  return { stopReason: "end_turn", ...usage };
}

/**
 * Splits `<think>…</think>` reasoning (Qwen3 and similar) out of the reply so
 * it shows as the collapsible "Thinking" section.
 */
export function thinkSplitter(onText: (t: string) => void, onThinking: (t: string) => void) {
  let buf = "";
  let thinking = false;
  let started = false;
  return (chunk: string) => {
    buf += chunk;
    if (!started) {
      // Some models start with the end of thoughts they didn't have.
      const head = buf.trimStart();
      if (!head || (head.length < 8 && "</think>".startsWith(head))) return;
      started = true;
      if (head.startsWith("</think>")) buf = head.slice(8).trimStart();
    }
    for (;;) {
      const tag = thinking ? "</think>" : "<think>";
      const i = buf.indexOf(tag);
      if (i === -1) {
        // Hold back a possible partial tag at the end.
        const keep = Math.min(buf.length, tag.length - 1);
        let safe = buf.length - keep;
        while (safe < buf.length && !tag.startsWith(buf.slice(safe))) safe++;
        const out = buf.slice(0, safe);
        buf = buf.slice(safe);
        if (out) (thinking ? onThinking : onText)(out);
        return;
      }
      const out = buf.slice(0, i);
      if (out) (thinking ? onThinking : onText)(out);
      buf = buf.slice(i + tag.length);
      thinking = !thinking;
    }
  };
}
