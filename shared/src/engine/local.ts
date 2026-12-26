// Models running on this device (the web app downloads them from Hugging Face
// and runs them with WebGPU). The engine only sees this small interface.
import { ProviderError, type TurnInput, type TurnResult } from "./adapter";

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
  /** Whether a model that can see pictures is on this device. */
  canLook?(): Promise<boolean>;
  /** Has that model answer `prompt` about a JPEG picture (base64). */
  look?(options: { picture: string; system: string; prompt: string; signal: AbortSignal; onStatus?(text: string): void }): Promise<string>;
}

export const NO_RUNTIME =
  "On-device models run in the web app (including when it's installed on your phone) and the Android app. " +
  "Pick a cloud provider for this agent here.";

export async function localTurn(input: TurnInput, runtime: LocalRuntime | undefined): Promise<TurnResult> {
  if (!runtime) throw new ProviderError(NO_RUNTIME);
  const usage = await runtime.generate({
    model: input.agent.model,
    messages: [{ role: "system", content: input.system }, ...input.messages.map(({ role, content }) => ({ role, content }))],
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
  return (chunk: string) => {
    buf += chunk;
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
