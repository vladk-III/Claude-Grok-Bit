// The simple version of the app, for people who don't want to choose models or
// services: what it sets up by itself, and the words it uses. It comes with the
// look that has characters, until the user asks for everything.
import type { Contact } from "./board";
import { needMb, offer, OPEN_MODELS, roomMb, versionsOf, type Device, type Offer } from "./models";
import { normalizeAgent, newId, PROVIDER_TEMPLATES } from "./presets";
import { createResearchTools, parseResearchConfig, type ResearchRunner } from "./research";
import type { FetchLike } from "./engine/adapter";
import type { Agent, Provider } from "./types";
import { providerNeedsKey } from "./wizard";

/** Kept on the device: "off" once the user wants the whole app in a look with characters. */
export const SIMPLE_KEY = "crewbit:simple";
/** Kept on the device: ids of the Things made by the setup here, by role. */
export const PALS_KEY = "crewbit:pals";

// ---- the model ----------------------------------------------------------------

/** Good all-round ones without a wait before the answer, best first. */
const PICKS = ["gemma-4-e4b", "gemma-4-e2b", "llama-3.2-3b", "lfm2.5-1.2b", "llama-3.2-1b", "gemma-3-1b"];
/** Storage left for everything else on the phone. */
const SPARE = 1e9;

export type Pick = { offer: Offer } | { problem: "memory" } | { problem: "storage"; needBytes: number; freeBytes: number };

/**
 * The model for this phone: the best one that fits its memory and storage and
 * answers smoothly, or else the quickest that fits. `not`: files that didn't work here.
 */
export function pickModel(device: Device, freeBytes: number | null, not: string[] = []): Pick {
  const all = PICKS.flatMap((id) => OPEN_MODELS.find((m) => m.id === id) ?? [])
    .map((m) => offer(m, versionsOf(m).includes("Q4_K_M") ? "Q4_K_M" : versionsOf(m)[0], device))
    .filter((o) => o.fits && !not.includes(o.file));
  if (!all.length) return { problem: "memory" };
  const stored = all.filter((o) => freeBytes === null || o.sizeBytes + SPARE <= freeBytes);
  if (!stored.length) {
    const small = all.reduce((a, b) => (b.sizeBytes < a.sizeBytes ? b : a));
    return { problem: "storage", needBytes: small.sizeBytes + SPARE, freeBytes: freeBytes! };
  }
  return { offer: stored.find((o) => o.pace === "smooth") ?? stored.reduce((a, b) => (b.tokensPerSecond > a.tokensPerSecond ? b : a)) };
}

/** Of the models already here, the best one that fits; nothing to download then. */
export function pickDownloaded<M extends { file: string; sizeBytes: number }>(have: M[], device: Device, not: string[] = []): M | null {
  const room = device.roomMb ?? roomMb(device.totalRamMb);
  const rank = (m: M) => {
    const i = PICKS.findIndex((id) => m.file.startsWith(OPEN_MODELS.find((o) => o.id === id)?.stem ?? "\n"));
    return i < 0 ? PICKS.length : i;
  };
  return have.filter((m) => !not.includes(m.file) && needMb(m.file, m.sizeBytes) <= room).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** The model for a browser, by what it can use. Chrome tells memory up to 8 GB; others don't. */
/** Without a graphics chip a browser manages about a word a second, so there is nothing to pick then. */
export const pickForBrowser = (gpu: boolean, memoryGb: number | undefined): string | null =>
  !gpu ? null : (memoryGb ?? 4) >= 8 ? "onnx-community/Qwen3-1.7B-ONNX" : "onnx-community/Llama-3.2-1B-Instruct-ONNX";

export const sizeText = (bytes: number) => (bytes >= 995e6 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);

/** "about 6 minutes left", once there's enough to go by. */
export function timeLeft(done: number, seconds: number): string | null {
  if (seconds < 5 || done < 0.005 || done >= 1) return null;
  const left = (seconds / done) * (1 - done);
  if (left < 50) return "less than a minute left";
  const m = Math.round(left / 60);
  if (m < 60) return `about ${m} ${m === 1 ? "minute" : "minutes"} left`;
  const h = Math.round(m / 60);
  return `about ${h} ${h === 1 ? "hour" : "hours"} left`;
}

// ---- words, the same in every app -----------------------------------------------------

export const WELCOME = {
  title: "Hi! We're your Things.",
  about: "Little AI helpers for everyday stuff: questions, messages, plans and looking things up.",
  simple: "Keep it simple",
  whole: "Show me everything",
  later: "You can switch any time in Settings.",
};
export const SETUP = {
  title: "Setting up your Things",
  hello: "Let's set up your Things",
  checking: "Checking this device…",
  about: (size: string) => `One tap and everything is done for you. They move in on this device, so what you ask stays here. It's one big download of ${size}, so use Wi-Fi.`,
  aboutHere: (size: string) => `One tap and everything is done for you. They move in on this device, so what you ask stays here. It's one big download of ${size}.`,
  haveIt: "What they need is here already. One tap and they're ready.",
  goOn: (here: string, all: string) => `${here} of ${all} is here already. Use Wi-Fi for the rest.`,
  go: "Set it up",
  resume: "Carry on",
  getting: "Your Things are moving in",
  wait: "You can use your phone for other things, or lock it. Just don't close Thingkin.",
  waitHere: "You can do other things, but keep this page open.",
  lost: "The internet is gone",
  lostAbout: "Nothing is lost. It carries on by itself when the internet is back.",
  lostHere: "It tries again by itself when the internet is back.",
  better: "On this phone the app works better: smarter Things that go on while the phone is locked.",
  getApp: "Get the app",
  waking: "Waking them up",
  web: "Trying the web search",
  done: "All set!",
  doneShort: "Your Things are ready. Say hello!",
  doneAbout: "Your Things are ready.",
  meet: "Meet them",
  stuck: "That didn't work",
  full: (need: string, free: string) => `There isn't enough room. Your Things need ${need}, and ${free} is free. Delete some videos or apps you don't use, then try again.`,
  noRoom: "There isn't enough room any more. Delete some videos or apps you don't use, then try again.",
  gone: "The download isn't there right now. Try again later.",
  wontStart: "Your Things couldn't start. Close other apps and try again. If that doesn't help, a smaller download may.",
  tooSmall: "This device doesn't have enough memory to run your Things. They can use Google's AI instead.",
  noModelsHere: "Your Things can't run on this device by themselves yet. They can use Google's AI instead.",
  wontStartHere: "Your Things couldn't start in this browser. Close other tabs and try again, or let them use Google's AI.",
  tooSlowHere: "This browser can't run your Things fast enough by itself. They can use Google's AI instead. On a computer, Chrome or Edge may manage without.",
  whole: "I know my way around. Show me everything",
  wholeAbout: "More Things, teams, models and all settings. To come back: Settings, then Look",
  looks: "The other looks come with the whole app. To get back here, choose Pals under Settings.",
  webOn: "Your Things look things up when they need to. Only what they search for goes to the search service.",
  webOff: "Your Things answer from what they know, which can be out of date.",
  privacy: "Your Things run on this device. Your chats stay here. Only a web search, or an account you connect, sends something out. AI can be wrong, so check what matters.",
  privacyOnline: "Some of your Things think online, so what you write to them goes to that service. Your chats are kept on this device. AI can be wrong, so check what matters.",
  space: (size: string) => `Your Things take up ${size}.`,
};

// ---- the Things -----------------------------------------------------------------

export interface PalRole {
  id: string;
  name: string;
  emoji: string;
  color: string;
  tagline: string;
  systemPrompt: string;
  web: boolean;
  /** Recipe skills it starts with (skills.ts). */
  skills: string[];
  /** Shown in an empty chat, to tap. */
  examples: string[];
}
const PLAIN = "Use plain everyday words and short sentences. Explain anything technical.";
export const PAL_ROLES: PalRole[] = [
  {
    id: "ask",
    name: "Buddy",
    emoji: "🙂",
    color: "#3b82f6",
    tagline: "Ask me anything",
    systemPrompt: `You are Buddy, a friendly helper for everyday questions. Answer directly, and ask one short question when you can't tell what is meant. ${PLAIN}`,
    web: true,
    skills: ["weather", "money"],
    examples: ["What can I cook with eggs, rice and spinach?", "Explain how a mortgage works", "Give me three ideas for a rainy Sunday"],
  },
  {
    id: "find",
    name: "Finder",
    emoji: "🔎",
    color: "#f97316",
    tagline: "I look things up on the web",
    systemPrompt: `You are Finder. Look things up on the web, answer with what you found, and say where it's from. Say so when you couldn't find it. ${PLAIN}`,
    web: true,
    skills: ["books"],
    examples: ["What's in the news today?", "How do I get a red wine stain out?", "Which vacuum cleaners are good right now?"],
  },
  {
    id: "write",
    name: "Scribble",
    emoji: "✍️",
    color: "#ec4899",
    tagline: "I write and fix texts",
    systemPrompt: `You are Scribble. You write and improve messages, letters and other texts. Give the finished text first, ready to copy, and keep the user's own tone. ${PLAIN}`,
    web: false,
    skills: ["dictionary"],
    examples: ["Write a kind message to cancel dinner", "Make this sound more polite: ", "Write a birthday wish for my sister"],
  },
  {
    id: "plan",
    name: "Planner",
    emoji: "🧭",
    color: "#10b981",
    tagline: "I break big things into small steps",
    systemPrompt: `You are Planner. Turn what the user wants to do into a short list of small steps in the right order, with times when that helps. Encourage without overdoing it. ${PLAIN}`,
    web: false,
    skills: ["weather", "recipes"],
    examples: ["Help me plan a birthday party for 10 people", "Make me a cleaning plan for this week", "I want to start walking more. How?"],
  },
];
const roleOf = (agent: Agent | undefined) => PAL_ROLES.find((r) => r.name === agent?.name && r.emoji === agent.emoji);
export const examplesFor = (who: Contact | null): string[] => (roleOf(who?.agent) ?? PAL_ROLES[0]).examples;

export type PalIds = Record<string, string>;
export function readPalIds(raw: string | null): PalIds {
  try {
    const ids = JSON.parse(raw ?? "{}") as unknown;
    return ids && typeof ids === "object" && !Array.isArray(ids) ? (ids as PalIds) : {};
  } catch {
    return {};
  }
}

/**
 * The ready-made Things on a model. Ones an earlier setup made here only get the
 * new model. Ids differ between devices, as each has a model of its own.
 */
export function makePals(agents: Agent[], ids: PalIds, provider: string, model: string): { pals: Agent[]; ids: PalIds } {
  const next: PalIds = {};
  const pals = PAL_ROLES.map((r) => {
    const old = agents.find((a) => a.id === ids[r.id]);
    const id = old?.id ?? newId("pal");
    next[r.id] = id;
    if (old) return { ...old, provider, model };
    return normalizeAgent({ id, name: r.name, emoji: r.emoji, color: r.color, tagline: r.tagline, systemPrompt: r.systemPrompt, effort: "low", webSearch: r.web, skills: r.skills, connectors: [], provider, model });
  });
  return { pals, ids: next };
}

/** Things that can answer now: their model is here, or their service has its key. */
export function readyAgents(s: { agents: Agent[]; providers: Provider[]; runMode: string }, downloaded: string[]): Agent[] {
  if (s.runMode === "server") return s.agents;
  return s.agents.filter((a) => {
    const p = s.providers.find((x) => x.id === a.provider);
    return !!p && (p.kind === "local" ? downloaded.includes(a.model) : !providerNeedsKey(p));
  });
}
/** Who to show: the ready Things, those of the setup first, and Kins with only ready ones. */
export function readyPeople(people: { crews: Contact[]; agents: Contact[] }, ready: Agent[]): Contact[] {
  const can = new Set(ready.map((a) => a.id));
  const shown = [...people.agents, ...people.crews].filter((c) => c.members.length > 0 && c.members.every((a) => can.has(a.id)));
  const place = (c: Contact) => {
    const i = PAL_ROLES.findIndex((r) => r === roleOf(c.agent));
    return i < 0 ? PAL_ROLES.length : i;
  };
  return shown.sort((a, b) => place(a) - place(b));
}

/** Web search for all of them at once. On again, it's for those made for it, or for every one when none is. */
export function withWeb(ready: Agent[], on: boolean): Agent[] {
  const made = ready.filter((a) => roleOf(a)?.web ?? true);
  return (on ? (made.length ? made : ready) : ready).filter((a) => a.webSearch !== on).map((a) => ({ ...a, webSearch: on }));
}

// ---- keys, when one helps -----------------------------------------------------------

export interface KeyGuide {
  title: string;
  why: string;
  url: string;
  open: string;
  steps: string[];
}
export const SEARCH_GUIDE: KeyGuide = {
  title: "Get more web searches",
  why: "Everyone without an account shares a few free searches an hour. With your own free account at Tavily, a search service, you get 1,000 a month. No card needed.",
  url: "https://app.tavily.com",
  open: "Open Tavily",
  steps: ["Open Tavily and sign up, for example with Google.", "Copy the key on the first page. It starts with “tvly-”.", "Come back here and paste it."],
};
export const ONLINE_GUIDE: KeyGuide = {
  title: "Use Google's AI instead",
  why: "Your Things then think at Google, not on this device. It's free up to a limit, and you need a Google account. Google gets what you write and may use it to improve its products, so leave out private things.",
  url: "https://aistudio.google.com/apikey",
  open: "Open Google AI Studio",
  steps: ["Open Google AI Studio and sign in.", "Tap “Create API key”, then copy the key.", "Come back here and paste it."],
};

/** A pasted key without what came along; null when it can't be one. */
export function cleanKey(text: string): string | null {
  const key = text.trim().replace(/^["'“”]+|["'“”]+$/g, "");
  return /^[\w.:-]{20,300}$/.test(key) ? key : null;
}

/** Google's flash models, newest first; the lighter ones of a version after it. */
export function flashModels(ids: string[]): string[] {
  const parts = (id: string) => /^(?:models\/)?gemini-(\d+(?:\.\d+)?)-flash(-lite)?$/.exec(id);
  return ids
    .filter(parts)
    .sort((a, b) => Number(parts(b)![1]) - Number(parts(a)![1]) || (parts(a)![2] ?? "").length - (parts(b)![2] ?? "").length);
}

/** Google's AI with a key, on the first model that answers: not all of them are free. */
export async function connectOnline(fetchImpl: FetchLike, key: string): Promise<{ provider: Provider; model: string }> {
  const t = PROVIDER_TEMPLATES.find((x) => x.id === "gemini")!;
  const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const offline = () => {
    throw new Error("Google can't be reached. Check your internet, then try again.");
  };
  const list = await fetchImpl(`${t.baseUrl}/models`, { headers }).catch(offline);
  if (!list.ok) throw new Error(list.status >= 500 ? "Google has a problem right now. Try again in a minute." : "Google doesn't know this key. Copy it again, the whole of it.");
  const ids = ((await list.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? [];
  for (const id of flashModels(ids).slice(0, 8)) {
    const model = id.replace(/^models\//, "");
    const res = await fetchImpl(`${t.baseUrl}/chat/completions`, { method: "POST", headers, body: JSON.stringify({ model, messages: [{ role: "user", content: "Say hi" }] }) }).catch(offline);
    if (res.ok) return { provider: { id: t.id, name: t.name, kind: t.kind, baseUrl: t.baseUrl, apiKey: key }, model };
  }
  throw new Error("The key works, but Google has no free answers for it right now. Try again later.");
}

// ---- web search -------------------------------------------------------------------------

export type WebCheck = "ok" | "limit" | "offline";
export const WEB_TEXT: Record<WebCheck, string> = {
  ok: "Web search works.",
  limit: "Web search works. The free searches of this hour are used up, so it starts a little later.",
  offline: "Web search didn't answer just now. Your Things try again when they need it.",
};
/** One real search. */
export async function checkWeb(research: ResearchRunner): Promise<WebCheck> {
  try {
    await research("web_search", { query: "weather today", max: 1 });
    return "ok";
  } catch (err) {
    return /allowance is used up|limit for this key/.test(err instanceof Error ? err.message : "") ? "limit" : "offline";
  }
}
/** Tries a key for the search service; throws, in plain words, when it isn't one. */
export async function checkSearchKey(fetchImpl: FetchLike, key: string): Promise<void> {
  const research = createResearchTools({ fetch: fetchImpl, config: () => ({ ...parseResearchConfig(null), search: "tavily", tavilyKey: key }), native: true });
  try {
    await research("web_search", { query: "weather today", max: 1 });
  } catch (err) {
    const why = err instanceof Error ? err.message : "";
    if (/rejected the key/.test(why)) throw new Error("Tavily doesn't know this key. Copy it again, the whole of it.");
    // Used up for this month, but a real one.
    if (!/limit for this key/.test(why)) throw new Error("Tavily can't be reached right now. Check your internet, then try again.");
  }
}
