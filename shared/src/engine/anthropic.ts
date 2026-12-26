// Claude via the Anthropic SDK.
import Anthropic from "@anthropic-ai/sdk";
import { inputJsonSchema } from "../connectors";
import { MAX_TOOL_ROUNDS, ProviderError, type TurnInput, type TurnResult } from "./adapter";

// Models that take adaptive thinking + effort.
const ADAPTIVE_MODELS = new Set([
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
  "claude-fable-5-2",
  "claude-fable-5-1",
]);
// Models with server-side refusal fallbacks (Claude Haiku 5.5 has none).
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-fable-5-1"]);
// Models older than Claude 4.6 need the basic web search tool.
const BASIC_WEB_SEARCH_MODELS = new Set(["claude-haiku-4-5"]);

const clients = new Map<string, Anthropic>();

function clientFor(input: TurnInput): Anthropic {
  const key = input.provider.apiKey;
  let client = clients.get(key);
  if (!client) {
    client = new Anthropic({
      // Blank key: the SDK falls back to ANTHROPIC_API_KEY (server only).
      ...(key ? { apiKey: key } : {}),
      // The web and mobile apps call the API directly with the user's own key.
      dangerouslyAllowBrowser: true,
      fetch: input.fetch as unknown as typeof globalThis.fetch,
    });
    clients.set(key, client);
  }
  return client;
}

export async function anthropicTurn(input: TurnInput): Promise<TurnResult> {
  const { agent, signal } = input;
  const tools: Anthropic.Beta.BetaToolUnion[] = input.tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: inputJsonSchema(t) as Anthropic.Beta.BetaTool.InputSchema,
    // Stream tool inputs as generated; we validate them ourselves before running.
    eager_input_streaming: true,
  }));
  if (agent.webSearch) {
    // Search plus fetch, so Claude can read the pages it finds (fetch only opens
    // links already in the conversation).
    const basic = BASIC_WEB_SEARCH_MODELS.has(agent.model);
    tools.push(
      basic
        ? { type: "web_search_20250305", name: "web_search", max_uses: 5 }
        : { type: "web_search_20260318", name: "web_search", max_uses: 5 },
      basic
        ? { type: "web_fetch_20250910", name: "web_fetch", max_uses: 5, max_content_tokens: 30000 }
        : { type: "web_fetch_20260318", name: "web_fetch", max_uses: 5, max_content_tokens: 30000 },
    );
  }
  const params: Anthropic.Beta.MessageCreateParamsNonStreaming = {
    model: agent.model,
    max_tokens: 32000,
    system: input.system,
    messages: input.messages.map((m) => ({
      role: m.role,
      content: m.pictures
        ? [
            ...m.pictures.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } })),
            { type: "text" as const, text: m.content },
          ]
        : m.content,
    })),
    // Cache the system prompt + history prefix across turns.
    cache_control: { type: "ephemeral" },
    ...(ADAPTIVE_MODELS.has(agent.model) && {
      thinking: { type: "adaptive", display: "summarized" },
      output_config: { effort: agent.effort },
    }),
    ...(FALLBACK_MODELS.has(agent.model) && {
      // On a safety decline, let the API retry on Anthropic's recommended model.
      fallbacks: "default",
    }),
    ...(tools.length > 0 && { tools }),
    // Old tool results are cleared by the API: Claude's thinking is tied to the
    // conversation as it was sent, so the app mustn't change earlier messages itself.
    ...(input.tools.length > 0 && {
      context_management: {
        edits: [
          {
            type: "clear_tool_uses_20250919",
            trigger: { type: "input_tokens", value: 25_000 },
            keep: { type: "tool_uses", value: 3 },
            clear_at_least: { type: "input_tokens", value: 5_000 },
          },
        ],
      },
    }),
  };
  const setBetas = () => {
    params.betas = [
      ...(params.fallbacks ? (["server-side-fallback-2026-07-01"] as const) : []),
      ...(params.context_management ? (["context-management-2025-06-27"] as const) : []),
    ];
    if (params.betas.length === 0) delete params.betas;
  };
  setBetas();

  let client: Anthropic;
  try {
    client = clientFor(input);
  } catch {
    throw new ProviderError(`Add your API key for ${input.provider.name} in Settings → Providers.`);
  }

  const result: TurnResult = { stopReason: null, inputTokens: 0, outputTokens: 0 };
  let jsonRetries = 0;
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    let final: Anthropic.Beta.BetaMessage;
    try {
      const stream = client.beta.messages.stream(params, { signal });
      stream.on("contentBlock", (block) => {
        if (block.type === "server_tool_use" && block.name === "web_search") {
          const query = String((block.input as { query?: unknown }).query ?? "");
          if (query) input.onSearch(query);
        } else if (block.type === "server_tool_use" && block.name === "web_fetch") {
          const url = String((block.input as { url?: unknown }).url ?? "");
          let host = url;
          try {
            host = new URL(url).hostname.replace(/^www\./, "");
          } catch {
            /* keep the raw text */
          }
          input.onServerTool?.(`Read ${host || "a web page"}`);
        }
      });
      for await (const event of stream) {
        if (event.type !== "content_block_delta") continue;
        if (event.delta.type === "text_delta") input.onText(event.delta.text);
        else if (event.delta.type === "thinking_delta") input.onThinking(event.delta.thinking);
      }
      final = await stream.finalMessage();
      jsonRetries = 0;
    } catch (err) {
      // Clearing only saves room: a model or account without it goes on as before.
      if (err instanceof Anthropic.BadRequestError && params.context_management && /context.?management|clear_tool_uses/i.test(err.message)) {
        delete params.context_management;
        setBetas();
        round--;
        continue;
      }
      // With eager input streaming, a tool input that isn't valid JSON rejects
      // the stream (not as an APIError). Re-issue that round a couple of times;
      // API errors are reported as they are.
      if (!(err instanceof Anthropic.APIError) && !signal.aborted && jsonRetries++ < 2) {
        round--;
        continue;
      }
      throw new ProviderError(describeAnthropicError(err, input.provider.name));
    }
    result.inputTokens +=
      final.usage.input_tokens + (final.usage.cache_read_input_tokens ?? 0) + (final.usage.cache_creation_input_tokens ?? 0);
    result.outputTokens += final.usage.output_tokens;
    result.stopReason = final.stop_reason;

    if (final.stop_reason === "refusal") {
      throw new ProviderError("This request was declined by the model's safety system.");
    }
    // A long server-tool turn (web search) can pause; resume it as-is.
    if (final.stop_reason === "pause_turn") {
      params.messages = [...params.messages, { role: "assistant", content: final.content }];
      continue;
    }
    const calls = final.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (calls.length === 0) break;
    // A tool input cut off at max_tokens can still look valid; never run it.
    if (final.stop_reason === "max_tokens") break;

    const outcomes = await input.runTools(calls.map((c) => ({ id: c.id, name: c.name, input: c.input })));
    params.messages = [
      ...params.messages,
      { role: "assistant", content: final.content },
      {
        role: "user",
        // All results go back in one message, in the order of the calls.
        content: outcomes.map((o) => ({
          type: "tool_result" as const,
          tool_use_id: o.id,
          content: o.content,
          ...(o.isError && { is_error: true }),
        })),
      },
    ];
    // Visual break between text written before and after the tool calls.
    input.onText("\n\n");
  }
  return result;
}

function describeAnthropicError(err: unknown, name: string): string {
  if (err instanceof Anthropic.AuthenticationError) return `${name} rejected the API key - check Settings → Providers.`;
  if (err instanceof Anthropic.PermissionDeniedError) return `${name}: this key can't use that model (${err.message}).`;
  if (err instanceof Anthropic.NotFoundError) return `${name}: model not found (${err.message}).`;
  if (err instanceof Anthropic.RateLimitError) return `${name} rate limit hit - try again shortly.`;
  if (err instanceof Anthropic.BadRequestError) return `${name}: ${err.message}`;
  if (err instanceof Anthropic.APIConnectionError) return `Couldn't reach ${name}. Check your connection.`;
  if (err instanceof Anthropic.APIError) return `${name} error ${err.status ?? ""}: ${err.message}`;
  if (err instanceof Error && /authentication method/i.test(err.message)) {
    return `Add your API key for ${name} in Settings → Providers.`;
  }
  return err instanceof Error ? err.message : String(err);
}
