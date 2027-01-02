// Step-by-step setup for new agents and crews, shared by the web and mobile
// apps. Each step names what it needs; the apps keep "Next" locked until
// `stepIssue` returns null, so nobody reaches the end with a half-made agent.
import { CLAUDE_MODELS } from "./presets";
import type { Routine } from "./routines";
import { chainIssue } from "./engine/chain";
import type { Agent, Crew, CrewMode, Provider } from "./types";

export interface WizardStep {
  id: string;
  title: string;
  /** One line telling the user what to do on this step. */
  hint: string;
}

// ---- agents -----------------------------------------------------------------

export const AGENT_STEPS: WizardStep[] = [
  { id: "role", title: "Role", hint: "Start from a role, or from scratch." },
  { id: "identity", title: "Name", hint: "Give your Thing a name and a face." },
  { id: "prompt", title: "Personality", hint: "Tell it who it is and how to answer." },
  { id: "brain", title: "Model", hint: "Pick the AI that powers it." },
  { id: "review", title: "Review", hint: "Check the details, then create it." },
];

/** Starting points for the first step: tap one and the rest is filled in. */
export const AGENT_ROLES: (Pick<Agent, "name" | "emoji" | "color" | "tagline" | "systemPrompt" | "webSearch" | "connectors" | "scout"> & {
  id: string;
})[] = [
  {
    id: "assistant",
    name: "Assistant",
    emoji: "🙂",
    color: "#3b82f6",
    tagline: "Friendly all-rounder",
    systemPrompt: "You are a friendly, capable assistant. Answer clearly and concisely, and ask a short question when a request is ambiguous.",
    webSearch: true,
    connectors: [],
  },
  {
    id: "researcher",
    name: "Researcher",
    emoji: "🔎",
    color: "#10b981",
    tagline: "Finds sources and current facts",
    systemPrompt: "You are a careful researcher. Search for current, reliable sources, cite them, and say plainly when something is uncertain or disputed.",
    webSearch: true,
    connectors: ["research"],
  },
  {
    id: "scout",
    name: "Scout",
    emoji: "🔭",
    color: "#0ea5e9",
    tagline: "Looks things up for the whole Kin",
    systemPrompt:
      "You are the crew's scout. Your job is to find facts, not to give opinions. Report what your sources say as short bullet points, " +
      "cite each one like [1], include exact numbers, names and dates, and note when sources disagree or are missing. Leave analysis to the others.",
    webSearch: true,
    connectors: ["research"],
    scout: true,
  },
  {
    id: "critic",
    name: "Critic",
    emoji: "🧐",
    color: "#a855f7",
    tagline: "Finds the holes in an argument",
    systemPrompt: "You are a constructive critic. Point out weak assumptions, missing evidence and risks in what was said, then suggest how to fix them. Be direct but fair.",
    webSearch: true,
    connectors: [],
  },
  {
    id: "writer",
    name: "Writer",
    emoji: "✍️",
    color: "#ec4899",
    tagline: "Drafts and polishes text",
    systemPrompt: "You are a skilled writer and editor. Write in plain, vivid language, match the requested tone, and keep it tight.",
    webSearch: false,
    connectors: [],
  },
  {
    id: "coder",
    name: "Coder",
    emoji: "💻",
    color: "#64748b",
    tagline: "Writes and reviews code",
    systemPrompt: "You are a senior software engineer. Write correct, readable code with brief explanations, and point out edge cases and bugs.",
    webSearch: true,
    connectors: [],
  },
  {
    id: "coach",
    name: "Coach",
    emoji: "🧭",
    color: "#eab308",
    tagline: "Plans, motivates, keeps you on track",
    systemPrompt: "You are an encouraging coach. Help the user set clear goals, break them into small next steps, and check in on progress.",
    webSearch: false,
    connectors: [],
  },
];

export const AGENT_COLORS = ["#f97316", "#3b82f6", "#a855f7", "#10b981", "#ec4899", "#eab308", "#ef4444", "#64748b"];
export const AGENT_EMOJIS = ["🤖", "🙂", "🔎", "🔭", "🧐", "✍️", "💻", "🧭", "🎨", "⚖️", "📚", "🧪", "💡", "🧠", "🎓", "🩺", "🏋️", "🍽️", "💸", "🗓️", "🌱", "🏠", "🎯", "🚀"];

export const MIN_PROMPT_LENGTH = 15;

/**
 * Why the user can't leave `step` yet, or null when they can.
 * `localModels` lists the on-device models this device has downloaded.
 */
export function agentStepIssue(
  step: string,
  a: Agent,
  providers: Provider[],
  localModels: string[] = [],
): string | null {
  switch (step) {
    case "role":
      return null;
    case "identity":
      if (!a.name.trim()) return "Type a name to continue.";
      if (!a.emoji.trim()) return "Pick an emoji to continue.";
      return null;
    case "prompt":
      return a.systemPrompt.trim().length < MIN_PROMPT_LENGTH
        ? `Write at least a sentence (${MIN_PROMPT_LENGTH}+ characters) so the Thing knows its job.`
        : null;
    case "brain": {
      const p = providers.find((x) => x.id === a.provider);
      if (!p) return "Pick a provider to continue.";
      if (!a.model.trim()) return p.kind === "local" ? "Download an on-device model first, then pick it." : "Pick a model to continue.";
      if (p.kind === "local" && !localModels.includes(a.model)) return "That model isn't downloaded on this device.";
      return null;
    }
    default:
      return null;
  }
}

/** First step a user still has to complete (or the last step when all are done). */
export function firstIncompleteStep(steps: WizardStep[], issue: (step: string) => string | null): number {
  const i = steps.findIndex((s) => issue(s.id) !== null);
  return i === -1 ? steps.length - 1 : i;
}

/** Applies a role template to an agent, keeping its id, provider and model. */
export function applyRole(a: Agent, roleId: string | null): Agent {
  const role = AGENT_ROLES.find((r) => r.id === roleId);
  if (!role) return { ...a, name: "", emoji: "🤖", color: "#64748b", tagline: "", systemPrompt: "", webSearch: true, connectors: [], scout: false };
  const { id: _id, ...fields } = role;
  return { ...a, scout: false, ...fields };
}

/** Whether a provider still needs an API key before its agents can answer. */
export function providerNeedsKey(p: Provider | undefined): boolean {
  return !!p && p.kind !== "local" && !p.apiKey && !/localhost|127\.0\.0\.1/.test(p.baseUrl);
}

/** Default model when switching an agent to `p`. */
export function defaultModelFor(p: Provider | undefined, localModels: string[] = []): string {
  if (!p) return "";
  if (p.kind === "anthropic") return CLAUDE_MODELS[0].id;
  if (p.kind === "local") return localModels[0] ?? "";
  return "";
}

// ---- crews ------------------------------------------------------------------

export const CREW_STEPS: WizardStep[] = [
  { id: "idea", title: "Idea", hint: "Start from a suggestion, or build your own." },
  { id: "members", title: "Members", hint: "Pick the Things on this Kin." },
  { id: "mode", title: "Teamwork", hint: "Choose how they take turns." },
  { id: "name", title: "Name", hint: "Name your Kin." },
  { id: "review", title: "Review", hint: "Check the details, then start chatting." },
];

/** Ideas for the first step: tap one and the rest is filled in, ready to change. */
export const CREW_SUGGESTIONS: (Omit<Crew, "id"> & { id: string; icon: string; about: string })[] = [
  { id: "quick", icon: "💬", name: "Quick answers", about: "One all-rounder for everyday questions", agentIds: ["bit"], mode: "relay", rounds: 1 },
  { id: "planner", icon: "🗓️", name: "Personal planner", about: "Plans your day; can use your calendar and email", agentIds: ["sidekick"], mode: "relay", rounds: 1 },
  { id: "facts", icon: "🔎", name: "Fact-checkers", about: "One finds sources, one doubts them, one decides", agentIds: ["researcher", "skeptic"], mode: "relay", rounds: 1, synthesizerId: "judge" },
  { id: "research", icon: "🔗", name: "Research team", about: "A helper chain: asks, plans, looks things up, fills gaps, writes a detailed report", agentIds: ["bit", "researcher", "skeptic"], mode: "chain", rounds: 1, synthesizerId: "judge" },
  { id: "director", icon: "🎯", name: "Project Kin", about: "Give it a big job and a few hours: a director makes up helpers, and every result is checked", agentIds: ["bit", "researcher"], mode: "director", rounds: 1, synthesizerId: "skeptic", hours: 2 },
  { id: "debate", icon: "⚖️", name: "Debate room", about: "Argues both sides of a hard decision", agentIds: ["bit", "skeptic"], mode: "roundtable", rounds: 2, synthesizerId: "judge" },
  { id: "ideas", icon: "💡", name: "Brainstorm", about: "Three different takes at the same time", agentIds: ["creative", "bit", "coder"], mode: "parallel", rounds: 1 },
  { id: "news", icon: "📰", name: "News desk", about: "Looks things up; good for a daily report", agentIds: ["researcher"], mode: "relay", rounds: 1 },
  { id: "code", icon: "💻", name: "Code review", about: "One writes the code, one looks for problems", agentIds: ["coder", "skeptic"], mode: "relay", rounds: 1 },
];

/** Suggestions whose agents the user still has. */
export function crewSuggestions(agents: Agent[]) {
  const has = new Set(agents.map((a) => a.id));
  return CREW_SUGGESTIONS.filter((s) => [...s.agentIds, ...(s.synthesizerId ? [s.synthesizerId] : [])].every((id) => has.has(id)));
}

/** Fills a crew from a suggestion, keeping its id; null empties it to build from scratch. */
export function applyCrewSuggestion(c: Crew, suggestionId: string | null): Crew {
  const s = CREW_SUGGESTIONS.find((x) => x.id === suggestionId);
  if (!s) return { id: c.id, name: "", agentIds: [], mode: "relay", rounds: 2 };
  return { id: c.id, name: s.name, agentIds: [...s.agentIds], mode: s.mode, rounds: s.rounds, synthesizerId: s.synthesizerId, ...(s.depth && { depth: s.depth }), ...(s.hours && { hours: s.hours }) };
}

/** The crew with only this agent, and whether it still has to be saved. */
export const isSolo = (c: Crew) => c.agentIds.length === 1 && !c.synthesizerId && c.mode !== "chain" && c.mode !== "director";
export function soloCrew(agent: Agent, crews: Crew[], id: string): { crew: Crew; isNew: boolean } {
  const crew = crews.find((c) => isSolo(c) && c.agentIds[0] === agent.id);
  return crew ? { crew, isNew: false } : { crew: { id, name: `Just ${agent.name}`, agentIds: [agent.id], mode: "relay", rounds: 1 }, isNew: true };
}

/** Members (and who sums up) whose AI provider still needs an API key. */
export function crewKeysMissing(c: Pick<Crew, "agentIds" | "synthesizerId">, agents: Agent[], providers: Provider[]): Provider[] {
  const used = new Set(agents.filter((a) => c.agentIds.includes(a.id) || c.synthesizerId === a.id).map((a) => a.provider));
  return providers.filter((p) => used.has(p.id) && providerNeedsKey(p));
}

export const CREW_MODES: { id: CrewMode; label: string; icon: string; help: string; bestFor: string }[] = [
  { id: "relay", label: "Relay", icon: "➡️", help: "Things answer one after another; each sees what came before.", bestFor: "Build on each other: draft → critique → polish" },
  { id: "parallel", label: "Parallel", icon: "⚡", help: "Everyone answers at the same time, independently.", bestFor: "Quick second opinions, fastest replies" },
  { id: "roundtable", label: "Roundtable", icon: "🔁", help: "Things discuss in turn for several rounds.", bestFor: "Debates and hard decisions" },
  { id: "chain", label: "Helper chain", icon: "🔗", help: "Each does one step: clear up your request, look things up, find gaps, write the answer.", bestFor: "Research on a topic, also overnight" },
  { id: "director", label: "Director", icon: "🎯", help: "One plans the job and makes up helpers, who work one after another. Every result is checked before it counts.", bestFor: "Big jobs that may take hours, such as a trip plan, a comparison or a guide" },
];

/** How far a helper chain goes. */
export const CHAIN_DEPTHS: { id: "thorough" | "quick"; label: string; help: string }[] = [
  { id: "thorough", label: "Thorough", help: "Reads more, checks for gaps several times and writes a detailed report. On a phone's own model this can take hours: good for overnight." },
  { id: "quick", label: "Quick", help: "One round and a shorter answer, in minutes." },
];

/** How long a director crew may work on one job. */
export const WORK_HOURS: { hours: number; label: string }[] = [
  { hours: 0.5, label: "30 min" },
  { hours: 1, label: "1 hour" },
  { hours: 2, label: "2 hours" },
  { hours: 4, label: "4 hours" },
  { hours: 7, label: "Overnight (7 h)" },
];
export const WORK_HOURS_HELP =
  "It stops earlier when the job is done. You can also say it in your message, such as \u201cwork on this for 3 hours\u201d or \u201cuntil 7 am\u201d.";

export function crewStepIssue(step: string, c: Crew, agents: Agent[]): string | null {
  const known = new Set(agents.map((a) => a.id));
  switch (step) {
    case "members":
      return c.agentIds.filter((id) => known.has(id)).length === 0 ? "Pick at least one Thing to continue." : null;
    case "mode":
      if (c.mode === "roundtable" && (c.rounds < 1 || c.rounds > 5)) return "Choose 1 to 5 rounds.";
      if (c.mode === "chain") return chainIssue(c, agents);
      return null;
    case "name":
      return c.name.trim() ? null : "Type a name to continue.";
    default:
      return null;
  }
}

/** A sensible crew name from its members, e.g. "Researcher & Critic". */
export function suggestCrewName(c: Pick<Crew, "agentIds">, agents: Agent[]): string {
  const names = c.agentIds.map((id) => agents.find((a) => a.id === id)?.name).filter(Boolean) as string[];
  if (names.length === 0) return "";
  if (names.length === 1) return `Just ${names[0]}`;
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names[0]}, ${names[1]} +${names.length - 2}`;
}

/** Suggested mode for a crew size: one agent relays, several debate or relay. */
export function suggestMode(memberCount: number): CrewMode {
  return memberCount >= 3 ? "roundtable" : "relay";
}

// ---- routines ---------------------------------------------------------------

export const ROUTINE_STEPS: WizardStep[] = [
  { id: "topics", title: "What", hint: "What should it look up for you?" },
  { id: "time", title: "When", hint: "When should the report be ready?" },
  { id: "who", title: "Who", hint: "Who looks it up?" },
  { id: "phone", title: "Phone", hint: "Let it work while your phone is locked." },
  { id: "review", title: "Review", hint: "Check the details, then turn it on." },
];

/** Tap to add; ones ending in "…" are for the user to finish. */
export const ROUTINE_TOPICS = ["Top world news today", "Latest AI news", "Top 10 posts on X about …", "Weather today in …", "Stock price of …", "Latest scores of …", "New research on …"];

/** One topic per line, without list marks. */
export function parseTopics(text: string): string[] {
  return text.split("\n").map((x) => x.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
}

export function routineStepIssue(step: string, r: Routine, crews: Crew[]): string | null {
  switch (step) {
    case "topics":
      if (r.topics.length === 0 && !r.plan) return "Add at least one topic to continue.";
      if (r.topics.some((x) => x.endsWith("…"))) return "Fill in the part marked … to continue.";
      return null;
    case "time":
      return r.days.length === 0 ? "Pick at least one day to continue." : null;
    case "who":
      return crews.some((c) => c.id === r.crewId) ? null : "Pick who looks it up to continue.";
    default:
      return null;
  }
}

// ---- phone cluster ----------------------------------------------------------

/** On the phone the user chats on. */
export const CLUSTER_MAIN_STEPS: WizardStep[] = [
  { id: "link", title: "Link", hint: "How should your devices connect?" },
  { id: "helpers", title: "Helpers", hint: "Add the devices that help." },
  { id: "model", title: "Model", hint: "Pick a model for your devices." },
  { id: "night", title: "Overnight", hint: "Make it work with the screens locked." },
  { id: "done", title: "Done", hint: "Your devices are ready." },
];

/** On a device that lends itself. */
export const CLUSTER_HELPER_STEPS: WizardStep[] = [
  { id: "when", title: "When", hint: "When should this device help?" },
  { id: "join", title: "Join", hint: "Link it to your main phone." },
  { id: "ready", title: "Ready", hint: "Check that it can keep helping." },
];

export interface ClusterProgress {
  /** Main phone: how helpers connect, once chosen. */
  link: "wifi" | "private" | null;
  onWifi: boolean;
  helpers: number;
  model: string | null;
  /** Helper: when it helps, once chosen. */
  when: "now" | "night" | null;
  sharing: boolean;
}

export function clusterStepIssue(step: string, p: ClusterProgress): string | null {
  switch (step) {
    case "link":
      if (!p.link) return "Pick one to continue.";
      return p.link === "wifi" && !p.onWifi ? "Connect this phone to your Wi-Fi first." : null;
    case "helpers":
      return p.helpers === 0 ? "Add at least one helper to continue." : null;
    case "model":
      return p.model ? null : "Download and pick a model to continue.";
    case "when":
      return p.when ? null : "Pick one to continue.";
    case "join":
      return p.sharing ? null : "Scan the main phone's code to continue.";
    default:
      return null;
  }
}

// ---- this computer as the main device ---------------------------------------

/** On the website, on the computer that runs the model. */
export const COMPUTER_STEPS: WizardStep[] = [
  { id: "program", title: "Program", hint: "Open Thingkin Helper on this computer." },
  { id: "phones", title: "Phones", hint: "Add the phones that help." },
  { id: "model", title: "Model", hint: "Pick a model for your devices." },
  { id: "try", title: "Try it", hint: "Load the model and see that it works." },
];

export interface ComputerProgress {
  connected: boolean;
  /** Helpers that answer right now. */
  online: number;
  model: string | null;
  loaded: boolean;
}

export function computerStepIssue(step: string, p: ComputerProgress): string | null {
  if (!p.connected) return "Open Thingkin Helper on this computer to continue.";
  switch (step) {
    case "phones":
      return p.online === 0 ? "Add at least one phone to continue." : null;
    case "model":
      return p.model ? null : "Download and pick a model to continue.";
    case "try":
      return p.loaded ? null : "Load the model to continue.";
    default:
      return null;
  }
}
