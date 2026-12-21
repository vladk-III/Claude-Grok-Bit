// Step-by-step setup for new agents and crews, shared by the web and mobile
// apps. Each step names what it needs; the apps keep "Next" locked until
// `stepIssue` returns null, so nobody reaches the end with a half-made agent.
import { CLAUDE_MODELS } from "./presets";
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
  { id: "identity", title: "Name", hint: "Give your agent a name and a face." },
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
    tagline: "Looks things up for the whole crew",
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
export const AGENT_EMOJIS = ["🤖", "🙂", "🔎", "🔭", "🧐", "✍️", "💻", "🧭", "🎨", "⚖️", "📚", "🧪", "💡"];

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
        ? `Write at least a sentence (${MIN_PROMPT_LENGTH}+ characters) so the agent knows its job.`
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
  { id: "members", title: "Members", hint: "Pick the agents on this crew." },
  { id: "mode", title: "Teamwork", hint: "Choose how they take turns." },
  { id: "name", title: "Name", hint: "Name your crew." },
  { id: "review", title: "Review", hint: "Check the details, then start chatting." },
];

export const CREW_MODES: { id: CrewMode; label: string; icon: string; help: string; bestFor: string }[] = [
  { id: "relay", label: "Relay", icon: "➡️", help: "Agents answer one after another; each sees what came before.", bestFor: "Build on each other: draft → critique → polish" },
  { id: "parallel", label: "Parallel", icon: "⚡", help: "Everyone answers at the same time, independently.", bestFor: "Quick second opinions, fastest replies" },
  { id: "roundtable", label: "Roundtable", icon: "🔁", help: "Agents discuss in turn for several rounds.", bestFor: "Debates and hard decisions" },
];

export function crewStepIssue(step: string, c: Crew, agents: Agent[]): string | null {
  const known = new Set(agents.map((a) => a.id));
  switch (step) {
    case "members":
      return c.agentIds.filter((id) => known.has(id)).length === 0 ? "Pick at least one agent to continue." : null;
    case "mode":
      if (c.mode === "roundtable" && (c.rounds < 1 || c.rounds > 5)) return "Choose 1 to 5 rounds.";
      return null;
    case "name":
      return c.name.trim() ? null : "Type a name to continue.";
    default:
      return null;
  }
}

/** A sensible crew name from its members, e.g. "Researcher & Critic". */
export function suggestCrewName(c: Crew, agents: Agent[]): string {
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
