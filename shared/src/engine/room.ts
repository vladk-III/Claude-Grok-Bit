// How much a model can read at once, and how much of that a chat takes up.
import { isStepwise } from "../connectors";
import { memoryPrompt } from "../memory";
import type { Agent, ChatMessage, Crew, Memory, Provider } from "../types";
import { charsFor } from "./compact";
import type { LocalRuntime } from "./local";
import { MAX_PICTURES, seesPictures, withSeen } from "./look";
import { buildSystemPrompt } from "./transcript";

/** Context assumed for small models (prompt + reply), and the reply's share. */
const SMALL_CONTEXT_TOKENS = 4096;
const SMALL_ANSWER_TOKENS = 1024;

/** What fits a prompt for this provider's models, in characters, and what is left for the reply. */
export function roomFor(provider: Provider | undefined, local: Pick<LocalRuntime, "contextTokens"> | undefined) {
  const known = provider?.kind === "local" ? local?.contextTokens : provider?.contextTokens;
  const contextTokens = known ?? (isStepwise(provider) ? SMALL_CONTEXT_TOKENS : 4 * SMALL_CONTEXT_TOKENS);
  const answerTokens = Math.min(contextTokens > SMALL_CONTEXT_TOKENS ? 2 * SMALL_ANSWER_TOKENS : SMALL_ANSWER_TOKENS, Math.floor(contextTokens / 4));
  return { contextTokens, answerTokens, budget: charsFor(contextTokens - answerTokens) - 200 };
}

/** Rough size of a picture for the models that get it directly. */
const PICTURE_TOKENS = 1300;

export interface ContextUse {
  /** The agent with the least room. */
  agent: string;
  used: number;
  size: number;
  /** Share still free, 0 to 1. */
  left: number;
  /** The app sums up older messages when it's full, so the chat can go on. */
  sumsUp: boolean;
  /** The model's real size isn't known. */
  guessed: boolean;
}

/** What an online model reads at once. Only Claude's sizes are known here. */
function windowOf(agent: Agent, provider: Provider | undefined): { size: number; guessed: boolean } {
  if (provider?.contextTokens) return { size: provider.contextTokens, guessed: false };
  if (provider?.kind === "anthropic") return { size: /haiku-4/.test(agent.model) ? 200_000 : 1_000_000, guessed: false };
  return { size: provider?.id === "ollama" ? 4096 : 128_000, guessed: true };
}

/** How full the chat is for the crew's agent with the least room; null without agents. */
export function contextUse(input: {
  agents: Agent[];
  mode: Crew["mode"];
  providers: Provider[];
  local?: Pick<LocalRuntime, "contextTokens">;
  messages: ChatMessage[];
  memories?: Memory[];
}): ContextUse | null {
  const asked = input.messages.filter((m) => m.role === "user").pop()?.text ?? "";
  const plain = input.messages.reduce((n, m) => n + (m.text ? withSeen(m).length + 16 : 0), 0);
  const direct = input.messages.reduce((n, m) => n + (m.text ? m.text.length + 16 : 0), 0);
  const pictures = Math.min(MAX_PICTURES, input.messages.reduce((n, m) => n + (m.pictures?.length ?? 0), 0));
  let least: ContextUse | null = null;
  for (const agent of input.agents) {
    const provider = input.providers.find((p) => p.id === agent.provider);
    const small = isStepwise(provider);
    const sees = pictures > 0 && seesPictures(agent, provider);
    const system = buildSystemPrompt(agent, input.agents, input.mode, "member").length + memoryPrompt(input.memories, asked, small ? 1000 : 6000).length;
    const room = roomFor(provider, input.local);
    const { size, guessed } = small ? { size: Math.floor(room.budget / charsPerToken), guessed: false } : windowOf(agent, provider);
    const chars = system + (sees ? direct : plain);
    const used = Math.min(size, Math.ceil(chars / charsPerToken) + (sees ? pictures * PICTURE_TOKENS : 0));
    const left = 1 - used / size;
    if (!least || left < least.left) least = { agent: agent.name, used, size, left, sumsUp: small, guessed };
  }
  return least;
}
const charsPerToken = charsFor(1000) / 1000;

const rough = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000).toLocaleString("en")}K` : (Math.round(n / 100) * 100).toLocaleString("en"));

/** The figure next to the bar, and what it means. */
export function contextText(c: ContextUse): { percent: number; label: string; detail: string; low: boolean } {
  const percent = c.left <= 0 ? 0 : Math.max(1, Math.round(c.left * 100));
  const detail =
    `${c.agent} has the least room: this chat takes up about ${rough(c.used)} of the ${rough(c.size)} tokens it can read at once (a token is about ¾ of a word).` +
    (c.guessed ? " The size of this model isn't known here, so this is a guess." : "") +
    (c.sumsUp
      ? " When it's full, the app sums up older messages by itself, so small details from early on can get lost. A new chat starts with an empty memory."
      : " When it's full, the model can't answer any more. Start a new chat before that.");
  return { percent, label: `${percent}% of context left`, detail, low: c.left < 0.2 };
}
