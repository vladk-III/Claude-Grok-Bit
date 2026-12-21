// Runs a crew of agents against the shared conversation and emits events.
import { TOOL_SAFETY_PROMPT, toolsFor, type ToolHost } from "../connectors";
import { CLAUDE_MODELS, newId } from "../presets";
import type { Agent, ChatMessage, Provider, RunEvent, RunRequest } from "../types";
import {
  ProviderError,
  type FetchLike,
  type ToolCall,
  type ToolOutcome,
  type TurnInput,
  type TurnResult,
} from "./adapter";
import { anthropicTurn } from "./anthropic";
import { localTurn, type LocalRuntime } from "./local";
import { listOpenAIModels, openaiTurn } from "./openai";
import { buildSystemPrompt, buildTranscript } from "./transcript";

export type Emit = (event: RunEvent) => void;

/** What the device can do beyond calling APIs. Both are optional. */
export interface RunOptions {
  /** Connector tools (files, calendar, email, texts) on this device. */
  tools?: ToolHost;
  /** Runs downloaded models on this device. */
  local?: LocalRuntime;
}

/** Longest tool result handed back to a model, in characters. */
const MAX_TOOL_RESULT = 40_000;

export async function runCrew(
  req: RunRequest,
  emit: Emit,
  signal: AbortSignal,
  fetchImpl: FetchLike,
  options: RunOptions = {},
): Promise<void> {
  const byId = new Map(req.agents.map((a) => [a.id, a]));
  const providers = new Map(req.providers.map((p) => [p.id, p]));
  const members = req.crew.agentIds.map((id) => byId.get(id)).filter((a): a is Agent => !!a);
  const synthesizer = req.crew.synthesizerId ? byId.get(req.crew.synthesizerId) : undefined;
  const everyone = synthesizer && !members.includes(synthesizer) ? [...members, synthesizer] : members;
  const history = [...req.history];

  const runTurn = async (agent: Agent, view: ChatMessage[], role: "member" | "synthesizer") => {
    if (signal.aborted) return;
    history.push(
      await agentTurn(
        agent,
        providers.get(agent.provider),
        buildSystemPrompt(agent, everyone, req.crew.mode, role),
        view,
        emit,
        signal,
        fetchImpl,
        options,
      ),
    );
  };

  if (req.crew.mode === "parallel") {
    const snapshot = [...history];
    await Promise.all(members.map((a) => runTurn(a, snapshot, "member")));
  } else {
    const rounds = req.crew.mode === "roundtable" ? req.crew.rounds : 1;
    for (let r = 0; r < rounds; r++) {
      for (const agent of members) await runTurn(agent, history, "member");
    }
  }
  if (synthesizer) await runTurn(synthesizer, history, "synthesizer");
}

/** Stream one agent's reply, emitting events; returns the finished message. */
async function agentTurn(
  agent: Agent,
  provider: Provider | undefined,
  baseSystem: string,
  view: ChatMessage[],
  emit: Emit,
  signal: AbortSignal,
  fetchImpl: FetchLike,
  options: RunOptions,
): Promise<ChatMessage> {
  const turnId = newId("turn");
  const msg: ChatMessage = {
    id: turnId,
    role: "agent",
    agentId: agent.id,
    agentName: agent.name,
    model: agent.model,
    text: "",
    createdAt: Date.now(),
  };
  emit({ type: "turn_start", turnId, agentId: agent.id, agentName: agent.name, model: agent.model });

  // Small on-device models don't use tools reliably, so local agents get none.
  // "Search the web" is served by Claude's own search and fetch tools for Claude
  // agents, and by the web_search/web_read tools for everyone else.
  const connectorIds = [...(agent.connectors ?? []), ...(agent.webSearch && provider?.kind !== "anthropic" ? ["web"] : [])];
  const tools =
    provider?.kind === "local" || provider?.supportsTools === false ? [] : toolsFor(connectorIds, options.tools);
  const context = { conversation: view.map((m) => m.text).join("\n") };
  const system = tools.length > 0 ? `${baseSystem}\n\n## Tools\n${TOOL_SAFETY_PROMPT}` : baseSystem;

  const runTools = async (calls: ToolCall[]): Promise<ToolOutcome[]> =>
    Promise.all(
      calls.map(async (call) => {
        const spec = tools.find((t) => t.name === call.name);
        if (!spec) return { id: call.id, content: `Unknown tool: ${call.name}`, isError: true };
        // Inputs are unvalidated model output (and may be cut short when
        // streamed eagerly), so check them against the schema first.
        const parsed = spec.schema.safeParse(call.input);
        if (!parsed.success) {
          return {
            id: call.id,
            content: JSON.stringify({ INVALID_INPUT: call.input, problems: parsed.error.issues.map((i) => i.message) }),
            isError: true,
          };
        }
        const label = spec.label(parsed.data);
        try {
          const out = await options.tools!.run(call.name, parsed.data, context);
          emit({ type: "tool", turnId, label, ok: true });
          return { id: call.id, content: clip(out), isError: false };
        } catch (err) {
          emit({ type: "tool", turnId, label, ok: false });
          return { id: call.id, content: err instanceof Error ? err.message : String(err), isError: true };
        }
      }),
    );

  let result: TurnResult = { stopReason: null, inputTokens: 0, outputTokens: 0 };
  try {
    if (!provider) throw new ProviderError(`${agent.name} uses a provider that no longer exists - edit the agent.`);
    const input: TurnInput = {
      agent,
      provider,
      system,
      messages: buildTranscript(agent, view),
      fetch: fetchImpl,
      signal,
      onText: (text) => {
        msg.text += text;
        emit({ type: "text", turnId, text });
      },
      onThinking: (text) => emit({ type: "thinking", turnId, text }),
      onSearch: (query) => {
        msg.searches = [...(msg.searches ?? []), query];
        emit({ type: "search", turnId, query });
      },
      onServerTool: (label) => emit({ type: "tool", turnId, label, ok: true }),
      tools,
      runTools,
    };
    result =
      provider.kind === "anthropic"
        ? await anthropicTurn(input)
        : provider.kind === "local"
          ? await localTurn(input, options.local)
          : await openaiTurn(input);
    msg.text = msg.text.trimEnd();
    if (result.stopReason === "max_tokens") {
      emit({ type: "error", turnId, message: "Reply was cut off at the output limit." });
    }
  } catch (err) {
    if (!signal.aborted) {
      msg.error = err instanceof Error ? err.message : String(err);
      emit({ type: "error", turnId, message: msg.error });
    }
  }
  msg.inputTokens = result.inputTokens;
  msg.outputTokens = result.outputTokens;
  emit({ type: "turn_end", turnId, ...result });
  return msg;
}

/** Long tool output is cut with a visible note, so the model knows it's partial. */
function clip(text: string): string {
  if (text.length <= MAX_TOOL_RESULT) return text;
  return `${text.slice(0, MAX_TOOL_RESULT)}\n\n[Result cut at ${MAX_TOOL_RESULT} of ${text.length} characters. Narrow the request to see more.]`;
}

/** Models to offer for a provider. */
export async function listModels(fetchImpl: FetchLike, provider: Provider): Promise<string[]> {
  if (provider.kind === "anthropic") return CLAUDE_MODELS.map((m) => m.id);
  if (provider.kind === "local") return [];
  return listOpenAIModels(fetchImpl, provider);
}
