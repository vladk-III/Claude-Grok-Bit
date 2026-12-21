// Models running on this device (the web app downloads them from Hugging Face
// and runs them with WebGPU). The engine only sees this small interface.
import { ProviderError, type TurnInput, type TurnResult } from "./adapter";

export interface LocalMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LocalRuntime {
  generate(options: {
    model: string;
    messages: LocalMessage[];
    signal: AbortSignal;
    onText(text: string): void;
    onThinking(text: string): void;
  }): Promise<{ inputTokens: number; outputTokens: number }>;
}

export async function localTurn(input: TurnInput, runtime: LocalRuntime | undefined): Promise<TurnResult> {
  if (!runtime) {
    throw new ProviderError(
      "On-device models run in the web app (including when it's installed on your phone). " +
        "Pick a cloud provider for this agent here.",
    );
  }
  const usage = await runtime.generate({
    model: input.agent.model,
    messages: [{ role: "system", content: input.system }, ...input.messages],
    signal: input.signal,
    onText: input.onText,
    onThinking: input.onThinking,
  });
  return { stopReason: "end_turn", ...usage };
}
