// Pictures in the chat. Online models that can see get the picture itself. For
// everyone else (small models, and crews that work step by step) a model that
// can see describes it first, on the user's own device where possible, and the
// agents work with that description.
import { isStepwise } from "../connectors";
import type { Agent, ChatMessage, Provider, RunEvent } from "../types";
import { ProviderError, type FetchLike } from "./adapter";
import type { LocalRuntime } from "./local";
import type { Generate } from "./scout";

/** Pictures by id: JPEG data, base64-encoded. */
export type PictureData = Record<string, string>;

/** Pictures sent along with a request at most; older ones are only mentioned. */
export const MAX_PICTURES = 10;

const BLIND = /deepseek|gpt-3\.5|gpt-oss|o[13]-mini|llama-?3[.-][13]|mixtral|coder|codestral/i;
const SIGHTED = /\bvl\b|-vl|vision|ocr/i;

/** Whether an agent is sent the picture itself. Models we don't know are tried. */
export function seesPictures(agent: Agent, provider: Provider | undefined): boolean {
  if (!provider || provider.kind === "local" || isStepwise(provider)) return false;
  return provider.kind === "anthropic" || SIGHTED.test(agent.model) || !BLIND.test(agent.model);
}

export const NO_READER =
  "Your Things can't see pictures yet. On the Android app, get the picture reader under Local AI. " +
  "On a computer, get it under This computer. Or use a Thing with an online model that can see, such as Claude.";

/** A new question about a picture sent before. */
const ABOUT_PICTURE = /\b(pictures?|photos?|images?|pics?|screenshots?|drawings?|sketch(es)?)\b/i;

export const LOOK = {
  system: "You write down what is in pictures, for someone who can't see them.",
  // Tried with a 2B model: asked to answer or to "include every detail", it skips prices.
  prompt: (question: string) =>
    `They want to know: ${question.slice(0, 500)}\n\n` +
    "First describe the picture: what it is, the things in it, their colors and places. Then, if it has text, write out all the text line by line, with every name, price and number.",
};

type Reader = (picture: string, question: string, onStatus: (text: string) => void) => Promise<string>;

export interface LookDeps {
  agents: Agent[];
  providers: Map<string, Provider>;
  pictures: PictureData;
  local?: LocalRuntime;
  fetch: FetchLike;
  signal: AbortSignal;
  emit(event: RunEvent): void;
  generatorFor(agent: Agent, onStatus: (text: string) => void): Generate;
}

/** Who can describe a picture: this device, a model the user runs elsewhere, or an online agent of this crew. */
async function findReader(deps: LookDeps): Promise<Reader | null> {
  const { local, agents, providers, signal } = deps;
  if (local?.look && (await local.canLook?.())) {
    return (picture, question, onStatus) => local.look!({ picture, system: LOOK.system, prompt: LOOK.prompt(question), signal, onStatus });
  }
  const ask =
    (agent: Agent): Reader =>
    async (picture, question, onStatus) =>
      (
        await deps.generatorFor(agent, onStatus)({
          system: LOOK.system,
          messages: [{ role: "user", content: LOOK.prompt(question), pictures: [picture] }],
          maxTokens: 600,
          temperature: 0.2,
        })
      ).text;
  for (const agent of agents) {
    const provider = providers.get(agent.provider);
    if (!provider || provider.kind !== "openai-compatible" || !isStepwise(provider)) continue;
    try {
      // Thingkin Helper says which of its models can see. An older one would silently ignore the picture.
      const res = await deps.fetch(`${provider.baseUrl.replace(/\/+$/, "")}/models`, {
        headers: provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {},
        signal,
      });
      const list = ((await res.json()) as { data?: { id: string; vision?: boolean }[] }).data ?? [];
      const seeing = list.filter((m) => m.vision === true);
      const model = (seeing.find((m) => m.id === agent.model) ?? seeing[0])?.id;
      if (model) return ask({ ...agent, model });
    } catch {
      /* not running: its own turn will say so */
    }
    if (SIGHTED.test(agent.model)) return ask(agent);
  }
  const online = agents.find((a) => seesPictures(a, providers.get(a.provider)));
  return online ? ask(online) : null;
}

/**
 * Adds descriptions (`seen`) to the messages with pictures that don't have one
 * yet. Returns null when the newest picture can't be looked at: the message
 * then shows why, and answering without it would only be guessing.
 */
export async function lookAtPictures(history: ChatMessage[], deps: LookDeps): Promise<ChatMessage[] | null> {
  const last = history.map((m) => m.role).lastIndexOf("user");
  const newest = history[last];
  if (!newest) return history;
  const here = (m: ChatMessage) => m.pictures?.filter((p) => deps.pictures[p.id]) ?? [];
  const withPictures = history.map((_, i) => i).filter((i) => history[i].role === "user" && history[i].pictures?.length);

  // What to look at, and for which question.
  const jobs = withPictures.slice(-3).filter((i) => !history[i].seen && (i === last || here(history[i]).length > 0)).map((i) => ({ at: i, from: i }));
  const before = withPictures.filter((i) => i < last).pop();
  if (!newest.pictures?.length && !newest.seen && before !== undefined && history[before].seen && here(history[before]).length > 0 && ABOUT_PICTURE.test(newest.text)) {
    jobs.push({ at: last, from: before });
  }
  if (jobs.length === 0) return history;

  const out = [...history];
  const reader = await findReader(deps);
  for (const { at, from } of jobs) {
    const id = history[at].id;
    const needed = at === last && at === from;
    try {
      const shown = here(history[from]);
      if (shown.length === 0) throw new ProviderError("This picture isn't on this device any more, so your Things can't look at it.");
      if (!reader) throw new ProviderError(NO_READER);
      const parts: string[] = [];
      for (const [n, p] of shown.entries()) {
        const of = shown.length > 1 ? ` ${n + 1} of ${shown.length}` : "";
        deps.emit({ type: "status", turnId: id, text: `Looking at the picture${of}` });
        const raw = await reader(deps.pictures[p.id], history[at].text, (text) => deps.emit({ type: "status", turnId: id, text }));
        const text = raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim();
        if (!text) throw new ProviderError("The picture couldn't be read. Try again, or send a clearer one.");
        parts.push(shown.length > 1 ? `Picture ${n + 1}: ${text}` : text);
      }
      const seen = parts.join("\n\n");
      out[at] = { ...out[at], seen };
      deps.emit({ type: "seen", turnId: id, text: seen });
    } catch (err) {
      if (deps.signal.aborted) return null;
      if (needed) {
        deps.emit({ type: "error", turnId: id, message: err instanceof Error ? err.message : String(err) });
        return null;
      }
      deps.emit({ type: "status", turnId: id, text: "" });
    }
  }
  return out;
}

/** A message as a model without eyes reads it. */
export function withSeen(m: ChatMessage): string {
  if (m.seen) return `${m.text}\n\n[${m.pictures?.length ? "The user attached a picture" : "The picture from before, looked at again for this question"}. What it shows, as reported by the app:]\n${m.seen}`;
  return m.pictures?.length ? `${m.text}\n\n[The user attached a picture here that you can't see.]` : m.text;
}
