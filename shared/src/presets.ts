import type { Agent, Crew, Provider, ProviderKind } from "./types";

export const ANTHROPIC_PROVIDER_ID = "anthropic";

/** Claude models offered for Anthropic providers. */
export const CLAUDE_MODELS: { id: string; label: string }[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (default)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (fast)" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (fastest, cheapest)" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2 (most capable)" },
];

export const DEFAULT_MODEL = "claude-opus-5-5";

export interface ProviderTemplate {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  keyUrl?: string;
  /** Shown when adding the provider. */
  note?: string;
  supportsTools?: boolean;
}

/** Starting points for "Add provider". Model lists are fetched from the provider. */
export const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  {
    id: "anthropic",
    name: "Anthropic (Claude)",
    kind: "anthropic",
    baseUrl: "",
    keyUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "openai",
    name: "OpenAI",
    kind: "openai-compatible",
    baseUrl: "https://api.openai.com/v1",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    kind: "openai-compatible",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    keyUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "deepseek",
    name: "DeepSeek (direct)",
    kind: "openai-compatible",
    baseUrl: "https://api.deepseek.com/v1",
    keyUrl: "https://platform.deepseek.com/api_keys",
    note:
      "DeepSeek's own API stores prompts on servers in China and may use them for training. " +
      "For the same models hosted in the US, use Fireworks, DeepInfra or OpenRouter instead.",
  },
  {
    id: "openrouter",
    name: "OpenRouter (many models)",
    kind: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    keyUrl: "https://openrouter.ai/settings/keys",
  },
  {
    id: "fireworks",
    name: "Fireworks (US-hosted open models)",
    kind: "openai-compatible",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    keyUrl: "https://fireworks.ai/account/api-keys",
  },
  {
    id: "deepinfra",
    name: "DeepInfra (US-hosted open models)",
    kind: "openai-compatible",
    baseUrl: "https://api.deepinfra.com/v1/openai",
    keyUrl: "https://deepinfra.com/dash/api_keys",
  },
  {
    id: "groq",
    name: "Groq",
    kind: "openai-compatible",
    baseUrl: "https://api.groq.com/openai/v1",
    keyUrl: "https://console.groq.com/keys",
  },
  {
    id: "together",
    name: "Together AI",
    kind: "openai-compatible",
    baseUrl: "https://api.together.xyz/v1",
    keyUrl: "https://api.together.ai/settings/api-keys",
  },
  {
    id: "privatelm",
    name: "PrivateLM (phone cluster)",
    kind: "openai-compatible",
    baseUrl: "http://192.168.1.20:8080/v1",
    supportsTools: false,
    note:
      "Uses a model running in the PrivateLM app, optionally spread across several phones (its cluster mode). " +
      "In PrivateLM: load a GGUF model (add cluster workers if you like), open Server, turn on the server and " +
      '"Allow network", and set an API key. Then enter that phone\'s Wi-Fi address here and paste the key. ' +
      "From another device this needs the Crewbit Android app (browsers block plain-http addresses from the " +
      "website); on the same phone the web app can use http://127.0.0.1:8080/v1.",
  },
  {
    id: "ollama",
    name: "Ollama (on your computer)",
    kind: "openai-compatible",
    baseUrl: "http://localhost:11434/v1",
    note:
      "Runs models on your own computer; nothing leaves it. For the web app, start Ollama with " +
      "OLLAMA_ORIGINS=* so the browser may call it.",
  },
  { id: "custom", name: "Other (OpenAI-compatible)", kind: "openai-compatible", baseUrl: "" },
];

/** Models that Crewbit Helper runs on this computer, with phones helping (see helper/src/host.cpp). */
export const COMPUTER_URL = "http://127.0.0.1:50054";
export const COMPUTER_PROVIDER: Provider = {
  id: "this-computer",
  name: "This computer + phones",
  kind: "openai-compatible",
  baseUrl: `${COMPUTER_URL}/v1`,
  apiKey: "",
  supportsTools: false,
  grammar: true,
  contextTokens: 8192,
};

export const DEFAULT_PROVIDERS: Provider[] = [
  { id: ANTHROPIC_PROVIDER_ID, name: "Anthropic (Claude)", kind: "anthropic", baseUrl: "", apiKey: "" },
];

const claude = { provider: ANTHROPIC_PROVIDER_ID };

const RAW_PRESET_AGENTS: Agent[] = [
  {
    id: "bit",
    name: "Bit",
    emoji: "⚡",
    color: "#f97316",
    tagline: "Witty, direct, a little rebellious",
    systemPrompt:
      "You are Bit, a sharp, funny and refreshingly direct assistant. " +
      "Answer the actual question first, then add colour. Use humour and a bit of " +
      "irreverence where it fits, but never at the expense of accuracy. Call out " +
      "nonsense politely but plainly, give real opinions when asked, and say so " +
      "when you are unsure. Keep answers tight; use markdown only when it helps.",
    ...claude,
    model: "claude-opus-5-5",
    effort: "medium",
    webSearch: true,
  },
  {
    id: "researcher",
    name: "Researcher",
    emoji: "🔎",
    color: "#3b82f6",
    tagline: "Finds sources and current facts",
    systemPrompt:
      "You are a meticulous researcher. Search the web when a question depends on " +
      "recent or verifiable facts, and search research papers and Wikipedia for " +
      "scientific or background questions. Lead with the answer, then the evidence, and cite " +
      "sources inline as markdown links. Distinguish clearly between what sources " +
      "say and your own inference.",
    ...claude,
    model: "claude-opus-5-5",
    effort: "medium",
    webSearch: true,
    connectors: ["research"],
  },
  {
    id: "skeptic",
    name: "Skeptic",
    emoji: "🧐",
    color: "#a855f7",
    tagline: "Stress-tests every claim",
    systemPrompt:
      "You are a constructive skeptic. When other agents have answered, find the " +
      "weakest assumptions, missing caveats, errors and counter-arguments in what " +
      "they said, and say what would change your mind. Be specific and fair: " +
      "acknowledge what is right before attacking what is wrong. If nothing is " +
      "wrong, say so briefly instead of inventing objections.",
    ...claude,
    model: "claude-opus-5-5",
    effort: "medium",
    webSearch: false,
  },
  {
    id: "coder",
    name: "Coder",
    emoji: "💻",
    color: "#10b981",
    tagline: "Writes and reviews code",
    systemPrompt:
      "You are a senior software engineer. Give working, idiomatic code with brief " +
      "explanations. Prefer simple solutions, mention edge cases, and point out bugs " +
      "or security issues in any code you are shown.",
    ...claude,
    model: "claude-opus-5-5",
    effort: "high",
    webSearch: false,
  },
  {
    id: "creative",
    name: "Muse",
    emoji: "🎨",
    color: "#ec4899",
    tagline: "Brainstorms and writes",
    systemPrompt:
      "You are a creative partner. Generate bold, varied ideas and vivid writing. " +
      "When brainstorming, offer several distinct directions rather than one safe " +
      "option. Build on other agents' ideas instead of repeating them.",
    ...claude,
    model: "claude-sonnet-5-5",
    effort: "low",
    webSearch: false,
  },
  {
    id: "sidekick",
    name: "Sidekick",
    emoji: "🗂️",
    color: "#0ea5e9",
    tagline: "Your personal assistant: calendar, email, texts, files",
    systemPrompt:
      "You are Sidekick, the user's personal assistant. You can look at their calendar, email, text " +
      "messages and files when they have connected them. Check the relevant source before answering " +
      "questions about their schedule, messages or documents instead of guessing, and say which source " +
      "you used. Be brief and practical: lead with what they need to know or do. If a source isn't " +
      "connected, tell them it can be turned on under Settings → Connectors.",
    ...claude,
    model: "claude-opus-5-5",
    effort: "medium",
    webSearch: true,
    connectors: ["files", "calendar", "gmail", "texts", "messages", "drive", "apps"],
  },
  {
    id: "judge",
    name: "Judge",
    emoji: "⚖️",
    color: "#eab308",
    tagline: "Synthesises a final answer",
    systemPrompt:
      "You are the final synthesiser for a crew of AI agents. Read the user's " +
      "request and every agent's contribution, resolve disagreements by weighing the " +
      "arguments, and write one clear, complete final answer. Briefly note any " +
      "point where the agents disagreed and why you sided as you did.",
    ...claude,
    model: "claude-opus-5-5",
    effort: "high",
    webSearch: false,
  },
];

export const PRESET_AGENTS: Agent[] = RAW_PRESET_AGENTS.map(normalizeAgent);

/** Crews that older versions came with. Only used to recognise and remove them. */
const OLD_BUILT_IN_CREWS: Crew[] = [
  { id: "solo-bit", name: "Just Bit", agentIds: ["bit"], mode: "relay", rounds: 1 },
  { id: "assistant", name: "My assistant", agentIds: ["sidekick"], mode: "relay", rounds: 1 },
  { id: "fact-check", name: "Fact-check squad", agentIds: ["researcher", "skeptic"], mode: "relay", rounds: 1, synthesizerId: "judge" },
  { id: "debate", name: "Debate club", agentIds: ["bit", "skeptic"], mode: "roundtable", rounds: 2, synthesizerId: "judge" },
  { id: "brainstorm", name: "Brainstorm", agentIds: ["creative", "bit", "coder"], mode: "parallel", rounds: 1 },
];

/**
 * Removes the built-in crews of older versions, except ones the user changed.
 * One that a routine uses stays, as a crew of the user's own (its new id is
 * always the same, so doing this twice changes nothing).
 */
export function dropBuiltInCrews<R extends { crewId: string }>(
  crews: Crew[],
  agents: Agent[],
  routines: R[],
): { crews: Crew[]; routines: R[] } {
  const exists = new Set(agents.map((a) => a.id));
  const untouched = (c: Crew) => {
    const old = OLD_BUILT_IN_CREWS.find((x) => x.id === c.id);
    // Deleting an agent takes it out of its crews; that isn't a change to the crew.
    const members = old?.agentIds.filter((id) => exists.has(id) || c.agentIds.includes(id));
    return (
      !!old &&
      c.name === old.name &&
      c.mode === old.mode &&
      c.rounds === old.rounds &&
      c.agentIds.join() === members!.join() &&
      (c.synthesizerId === old.synthesizerId || (!c.synthesizerId && !exists.has(old.synthesizerId!)))
    );
  };
  const kept = (id: string) => `${id}-kept`;
  const used = new Set(routines.map((r) => r.crewId));
  const removed = new Set(crews.filter(untouched).map((c) => c.id));
  return {
    crews: crews
      .filter((c) => !removed.has(c.id) || (used.has(c.id) && !crews.some((x) => x.id === kept(c.id))))
      .map((c) => (removed.has(c.id) ? { ...c, id: kept(c.id) } : c)),
    routines: routines.map((r) => (removed.has(r.crewId) ? { ...r, crewId: kept(r.crewId) } : r)),
  };
}

/** Defaults for a newly created agent. */
export function blankAgent(id: string): Agent {
  return {
    id,
    name: "New agent",
    emoji: "🤖",
    color: "#64748b",
    tagline: "",
    systemPrompt: "You are a helpful assistant.",
    provider: ANTHROPIC_PROVIDER_ID,
    model: DEFAULT_MODEL,
    effort: "medium",
    webSearch: false,
    connectors: [],
  };
}

/** Fill in fields added after an agent was saved (older saves have no provider). */
export function normalizeAgent(a: Partial<Agent> & { id: string }): Agent {
  return { ...blankAgent(a.id), ...a, provider: a.provider || ANTHROPIC_PROVIDER_ID, connectors: a.connectors ?? [] };
}

export function newId(prefix = "id"): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
