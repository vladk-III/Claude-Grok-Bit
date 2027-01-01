// Any OpenAI-compatible `/chat/completions` API: OpenAI, DeepSeek, Gemini,
// OpenRouter, Fireworks, DeepInfra, Groq, Together, Ollama, ...
import { wholeCharacters } from "./compact";
import { inputJsonSchema } from "../connectors";
import { clearOldResults } from "./trim";
import { COMPUTER_PROVIDER } from "../presets";
import { keyInTheOpen } from "../net";
import type { Provider } from "../types";
import { MAX_TOOL_ROUNDS, ProviderError, type FetchLike, type TurnInput, type TurnResult } from "./adapter";
import { sseData } from "./sse";

interface ToolCallDelta {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}
interface ChunkChoice {
  delta?: {
    content?: string | null;
    reasoning_content?: string | null;
    reasoning?: string | null;
    tool_calls?: ToolCallDelta[];
  };
  finish_reason?: string | null;
}
/** A chat message in the OpenAI wire format. */
type WireMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[] }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
    }
  | { role: "tool"; tool_call_id: string; content: string };
interface Chunk {
  choices?: ChunkChoice[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: string };
}

function endpoint(provider: Provider, path: string): string {
  if (!provider.baseUrl) throw new ProviderError(`Set the API URL for ${provider.name} in Settings → Providers.`);
  const open = provider.apiKey && keyInTheOpen(provider.baseUrl);
  if (open) throw new ProviderError(open);
  return provider.baseUrl.replace(/\/+$/, "") + path;
}

function headers(provider: Provider): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (provider.apiKey) h.Authorization = `Bearer ${provider.apiKey}`;
  return h;
}

async function request(fetchImpl: FetchLike, provider: Provider, url: string, init: Parameters<FetchLike>[1]) {
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchImpl(url, init);
  } catch (err) {
    if (init?.signal?.aborted) throw err;
    if (provider.id === COMPUTER_PROVIDER.id) {
      throw new ProviderError("Thingkin Helper isn't answering on this computer. Open it, then send your message again.");
    }
    throw new ProviderError(
      `Couldn't reach ${provider.name}. Check the URL and your connection. In the web app, some ` +
        "providers block requests from browsers - if so, use the mobile app or a Thingkin server.",
    );
  }
  if (!res.ok) {
    let detail = "";
    try {
      const raw = await res.text();
      try {
        const j = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
        detail = (typeof j.error === "string" ? j.error : j.error?.message) ?? j.message ?? raw;
      } catch {
        detail = raw;
      }
    } catch {
      /* no body */
    }
    const hint = res.status === 401 || res.status === 403 ? " (Check the API key in Settings → Providers.)" : "";
    throw new ProviderError(`${provider.name} error ${res.status}: ${detail.slice(0, 300)}${hint}`);
  }
  return res;
}

export async function openaiTurn(input: TurnInput): Promise<TurnResult> {
  const { provider, signal } = input;
  const tools = input.tools.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: inputJsonSchema(t) },
  }));
  const messages: WireMessage[] = [
    { role: "system", content: input.system },
    ...input.messages.map((m): WireMessage =>
      m.role === "user" && m.pictures
        ? {
            role: "user",
            content: [...m.pictures.map((data) => ({ type: "image_url" as const, image_url: { url: `data:image/jpeg;base64,${data}` } })), { type: "text", text: m.content }],
          }
        : { role: m.role, content: m.content },
    ),
  ];
  const withPictures = input.messages.some((m) => m.pictures);
  const result: TurnResult = { stopReason: null, inputTokens: 0, outputTokens: 0 };

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const res = await request(input.fetch, provider, endpoint(provider, "/chat/completions"), {
      method: "POST",
      headers: headers(provider),
      signal,
      body: JSON.stringify({
        model: input.agent.model,
        stream: true,
        messages,
        ...(tools.length > 0 && { tools }),
        ...(input.maxTokens && { max_tokens: input.maxTokens }),
        ...(input.temperature !== undefined && { temperature: input.temperature }),
        ...(input.grammar && provider.grammar && { grammar: input.grammar }),
      }, (_key, value: unknown) => (typeof value === "string" ? wholeCharacters(value) : value)),
    });
    if (!res.body) throw new ProviderError(`${provider.name} returned no stream.`);

    let text = "";
    const calls: { id: string; name: string; args: string }[] = [];
    for await (const data of sseData(res.body)) {
      if (data === "[DONE]") break;
      let chunk: Chunk;
      try {
        chunk = JSON.parse(data) as Chunk;
      } catch {
        continue;
      }
      if (chunk.error) throw new ProviderError(`${provider.name}: ${chunk.error.message ?? "stream error"}`);
      const choice = chunk.choices?.[0];
      const reasoning = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning;
      if (reasoning) input.onThinking(reasoning);
      if (choice?.delta?.content) {
        text += choice.delta.content;
        input.onText(choice.delta.content);
      }
      // Tool calls arrive in fragments keyed by index.
      for (const d of choice?.delta?.tool_calls ?? []) {
        const i = d.index ?? calls.length;
        calls[i] ??= { id: "", name: "", args: "" };
        if (d.id) calls[i].id = d.id;
        if (d.function?.name) calls[i].name += d.function.name;
        if (d.function?.arguments) calls[i].args += d.function.arguments;
      }
      if (choice?.finish_reason) result.stopReason = choice.finish_reason;
      if (chunk.usage) {
        result.inputTokens += chunk.usage.prompt_tokens ?? 0;
        result.outputTokens += chunk.usage.completion_tokens ?? 0;
      }
    }
    if (result.stopReason === "length") result.stopReason = "max_tokens";

    const pending = calls.filter(Boolean);
    // Arguments cut off by the length limit may still parse; never run them.
    if (pending.length === 0 || result.stopReason === "max_tokens") break;

    const withIds = pending.map((c, i) => ({ ...c, id: c.id || `call_${round}_${i}` }));
    const outcomes = await input.runTools(
      withIds.map((c) => {
        let parsed: unknown;
        try {
          parsed = c.args ? JSON.parse(c.args) : {};
        } catch {
          parsed = { INVALID_JSON: c.args };
        }
        return { id: c.id, name: c.name, input: parsed };
      }),
    );
    messages.push({
      role: "assistant",
      content: text || null,
      tool_calls: withIds.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: c.name, arguments: c.args || "{}" },
      })),
    });
    const newest = messages.length;
    for (const o of outcomes) messages.push({ role: "tool", tool_call_id: o.id, content: o.content });
    clearOldResults(messages, newest);
    input.onText("\n\n");
  }
  return result;
}

/** Model ids the provider offers, from its `/models` endpoint. */
export async function listOpenAIModels(fetchImpl: FetchLike, provider: Provider): Promise<string[]> {
  const res = await request(fetchImpl, provider, endpoint(provider, "/models"), { headers: headers(provider) });
  const body = (await res.json()) as { data?: { id: string }[] };
  return (body.data ?? []).map((m) => m.id.replace(/^models\//, "")).sort();
}
