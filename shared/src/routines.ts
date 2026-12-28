// Routines: questions the crew looks up by itself at a set time, put together
// into one report. Platform code decides when to run them; this file knows the
// schedule, runs one, and hands the report over through a small inbox.
import { applyRunEvent, runOnServer, type ServerSettings } from "./client";
import type { FetchLike } from "./engine/adapter";
import { runCrew, type RunOptions } from "./engine/run";
import { DEFAULT_HOURS, LONGEST_MISSION } from "./engine/mission";
import { withoutSources } from "./engine/intent";
import { newId } from "./presets";
import { staysHome } from "./memory";
import { planDay, type DayPlan, type PlanDeps } from "./plan";
import type { Agent, ChatMessage, Conversation, Crew, Memory, Provider, RunEvent, RunRequest } from "./types";

export interface Routine {
  id: string;
  name: string;
  /** Each is looked up on its own, then all are combined. */
  topics: string[];
  /** Starts with the user's day: tasks, calendar, and what is to do from new messages. */
  plan?: boolean;
  crewId: string;
  /** When the report should be ready: minutes after midnight, local time. */
  minutes: number;
  /** Days of the week it runs, 0 (Sunday) to 6. */
  days: number[];
  enabled: boolean;
  /** Last change to the schedule; earlier times don't count as missed. */
  updatedAt: number;
}

/** What happened the last time a routine ran on this device. */
export interface RoutineRun {
  /** The report time this run was for. */
  dueAt: number;
  startedAt: number;
  finishedAt?: number;
  attempts: number;
  conversationId?: string;
  /** New messages up to here have been gone through for tasks. */
  readTo?: number;
  /** How long the last complete run took. */
  durationMs?: number;
  error?: string;
}

export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const DAY_MS = 24 * 3600 * 1000;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function newRoutine(crewId: string, now = Date.now()): Routine {
  return { id: newId("routine"), name: "Morning report", topics: [], crewId, minutes: 7 * 60, days: EVERY_DAY, enabled: true, updatedAt: now };
}

// ---- schedule ---------------------------------------------------------------

function dueOn(r: Routine, base: Date, dayOffset: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, Math.floor(r.minutes / 60), r.minutes % 60);
}

/** The next report time after `now`, or null when it never runs. */
export function nextDue(r: Routine, now = new Date()): Date | null {
  for (let d = 0; d <= 7; d++) {
    const at = dueOn(r, now, d);
    if (at > now && r.days.includes(at.getDay())) return at;
  }
  return null;
}

/** The latest report time that has passed, or null. */
export function lastDue(r: Routine, now = new Date()): Date | null {
  for (let d = 0; d <= 7; d++) {
    const at = dueOn(r, now, -d);
    if (at <= now && r.days.includes(at.getDay())) return at;
  }
  return null;
}

const MAX_ATTEMPTS = 3;

/** The report time to make up for (phone was off, app was stopped), or null. */
export function missedDue(r: Routine, run: RoutineRun | undefined, now = new Date()): number | null {
  const due = r.enabled ? lastDue(r, now)?.getTime() : undefined;
  if (!due || due <= r.updatedAt || now.getTime() - due > DAY_MS) return null;
  if (run && run.dueAt >= due && (run.finishedAt || run.attempts >= MAX_ATTEMPTS)) return null;
  return due;
}

/** Agents may work for eight hours at a time (AgentService.kt). */
const LONGEST_LEAD = 7.5 * 60;

/** All topics of a director crew have to fit in the time agents may work. */
const hoursPerTopic = (r: Pick<Routine, "topics">, crew: Pick<Crew, "hours">) => Math.min(crew.hours ?? DEFAULT_HOURS, LONGEST_MISSION / Math.max(1, r.topics.length));

/** Minutes to start before the report time, from how long it took last time. */
export function leadMinutes(r: Routine, run?: RoutineRun, crew?: Pick<Crew, "mode" | "depth" | "hours">): number {
  // A director crew knows how long it takes: the time it was given, and a little to finish.
  if (crew?.mode === "director") return Math.min(LONGEST_LEAD, Math.ceil(hoursPerTopic(r, crew) * 60 * r.topics.length) + 15);
  const thorough = crew?.mode === "chain" && crew.depth !== "quick";
  // Nobody knows yet how long thorough research takes on this phone: start well ahead the first time.
  if (thorough && !run?.durationMs) return Math.min(LONGEST_LEAD, 120 * Math.max(1, r.topics.length));
  if (run?.durationMs) return Math.min(thorough ? LONGEST_LEAD : 120, Math.max(5, Math.ceil((run.durationMs * 1.5) / 60_000) + 3));
  return Math.min(60, 10 + 5 * r.topics.length);
}

export function clockTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export function describeDays(days: number[]): string {
  const d = [...new Set(days)].sort();
  if (d.length === 7) return "Every day";
  if (d.join() === "1,2,3,4,5") return "Weekdays";
  if (d.join() === "0,6") return "Weekends";
  return d.map((x) => DAY_NAMES[x]).join(", ") || "Never";
}

// ---- running one --------------------------------------------------------------

/** What a routine needs from the app's saved state. */
export interface RoutineData {
  agents: Agent[];
  crews: Crew[];
  providers: Provider[];
  runMode: "direct" | "server";
  server: ServerSettings;
  memories?: Memory[];
  memoryPrefs?: { online?: boolean };
}

export interface RoutineDeps {
  fetch: FetchLike;
  runOptions?: RunOptions;
  signal: AbortSignal;
  onStatus?(text: string): void;
  /** What planning the day works with; only used when the routine does that. */
  plan?: PlanDeps;
  /** Wait before trying failed topics again; the phone may just have woken up. */
  retryDelayMs?: number;
}

const TOPIC_PROMPT =
  "You are preparing one part of the user's scheduled report. Nobody is there to answer you, so don't ask questions or offer more help. " +
  "Report what you found in a few short bullet points, with the numbers and dates. If something couldn't be found, say so.";
const COMBINE_PROMPT =
  "You write the summary at the top of the user's scheduled report. Use only the findings below; don't add facts. " +
  "Reply with 3 to 5 short bullet points: the most important facts first, with their numbers and dates.";
/** Findings handed to the summary, in characters: fits a 4K-token model. */
const FINDINGS_BUDGET = 6000;

/** Each topic numbers its own sources, so "[1]" means nothing outside it. */
const dropCitations = (text: string) => text.replace(/ ?\[\d+(?:, ?\d+)*\](?!\()/g, "");

/** One line about what's happening, for a notification; null for events that don't change it. */
export function progressText(event: RunEvent, agentName = ""): string | null {
  if (event.type === "turn_start") return `${event.agentName} is working`;
  if (event.type === "status") return agentName ? `${agentName}: ${event.text}` : event.text;
  if (event.type === "search") return `Searching for "${event.query}"`;
  return null;
}

/** Looks up every topic and returns the report as a new chat. Throws when nothing could be found or it was stopped. */
export async function runRoutine(routine: Routine, data: RoutineData, deps: RoutineDeps): Promise<Conversation> {
  const crew = data.crews.find((c) => c.id === routine.crewId);
  const byId = new Map(data.agents.map((a) => [a.id, a]));
  const members = (crew?.agentIds ?? []).map((id) => byId.get(id)).filter((a): a is Agent => !!a);
  if (!crew || members.length === 0) throw new Error("This routine's crew no longer exists. Edit the routine and pick another.");
  const synthesizer = crew.synthesizerId ? byId.get(crew.synthesizerId) : undefined;
  // What the user had remembered only goes to online models if they allowed it.
  const everyone = synthesizer ? [...members, synthesizer] : members;
  const home = staysHome(everyone, data.providers, data.runMode === "server" ? data.server.url : undefined);
  const memories = home || data.memoryPrefs?.online ? data.memories : undefined;
  const topics = routine.topics.map((t) => t.trim()).filter(Boolean);
  const planning = routine.plan && deps.plan;
  if (topics.length === 0 && !planning) throw new Error("This routine has nothing to look up. Edit it and add a topic.");

  const ask = async (agents: Agent[], runCrewAs: RunRequest["crew"], text: string, status: string): Promise<ChatMessage[]> => {
    const user: ChatMessage = { id: newId("msg"), role: "user", text, createdAt: Date.now() };
    const used = new Set(agents.map((a) => a.provider));
    const request: RunRequest = { agents, providers: data.providers.filter((p) => used.has(p.id)), crew: runCrewAs, history: [user], memories };
    let messages: ChatMessage[] = [];
    let failure = "";
    const onEvent = (e: RunEvent) => {
      if (e.type === "error" && !e.turnId) failure = e.message;
      messages = applyRunEvent(messages, e);
      const p = progressText(e);
      if (p) deps.onStatus?.(`${status}: ${p}`);
    };
    if (data.runMode === "server") await runOnServer(deps.fetch, data.server, request, onEvent, deps.signal);
    else await runCrew(request, onEvent, deps.signal, deps.fetch, deps.runOptions);
    if (deps.signal.aborted) throw new Error("Stopped.");
    if (failure) throw new Error(failure);
    return messages;
  };

  // Someone always searches first; the rest build on what they found.
  const hasScout = members.some((a) => a.scout);
  const forTopic = (a: Agent, i: number): Agent => ({
    ...a,
    systemPrompt: `${a.systemPrompt}\n\n${TOPIC_PROMPT}`,
    ...(!hasScout && i === 0 && { scout: true, webSearch: true }),
  });
  // A director gives its own orders.
  const directed = crew.mode === "director";
  const topicAgents = directed ? [...new Set(everyone)] : members.map(forTopic);
  if (!directed && synthesizer && !members.includes(synthesizer)) topicAgents.push({ ...synthesizer, systemPrompt: `${synthesizer.systemPrompt}\n\n${TOPIC_PROMPT}` });

  const lookUp = async (topic: string, i: number): Promise<{ text: string; complete: boolean; error?: string }> => {
    const label = topics.length > 1 ? `${i + 1} of ${topics.length}, ${topic.slice(0, 40)}` : topic.slice(0, 40);
    try {
      const messages = await ask(topicAgents, { ...crew, ...(directed && { hours: hoursPerTopic(routine, crew) }), noQuestions: true }, topic, label);
      const answers = messages.filter((m) => m.text.trim());
      const everyone = crew.mode === "parallel" && !synthesizer && answers.length > 1;
      const text = everyone ? answers.map((m) => `**${m.agentName}:** ${m.text.trim()}`).join("\n\n") : (answers[answers.length - 1]?.text.trim() ?? "");
      const lookups = messages.flatMap((m) => m.tools ?? []);
      return {
        text,
        // Every lookup failing usually means the internet wasn't there yet.
        complete: !!text && !(lookups.length > 0 && lookups.every((l) => !l.ok)),
        error: messages.map((m) => m.error).find(Boolean),
      };
    } catch (err) {
      if (deps.signal.aborted) throw err;
      return { text: "", complete: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  let day: DayPlan | undefined;
  if (planning) {
    // The reader is one of those who may see messages. It gets no tools and nothing else to do.
    const reader = members.find((a) => a.connectors?.some((c) => ["gmail", "texts", "messages"].includes(c))) ?? members[0];
    day = await planDay(
      members,
      { ...planning, mayRead: home || !!reader.connectors?.includes("built") },
      async (rules, request = "List what I have to do.") => {
        const agent: Agent = { ...reader, webSearch: false, scout: false, connectors: [], systemPrompt: rules };
        const out = await ask([agent], { agentIds: [agent.id], mode: "relay", rounds: 1, noQuestions: true }, request, "Planning your day");
        const last = out[out.length - 1];
        if (!last?.text && last?.error) throw new Error(last.error);
        return last?.text ?? "";
      },
      deps.onStatus,
    );
  }

  const results: Awaited<ReturnType<typeof lookUp>>[] = [];
  for (const [i, topic] of topics.entries()) results.push(await lookUp(topic, i));
  if (results.some((r) => !r.complete)) {
    deps.onStatus?.("Trying again in a moment");
    await pause(deps.retryDelayMs ?? 20_000, deps.signal);
    for (const [i, topic] of topics.entries()) {
      if (results[i].complete) continue;
      const again = await lookUp(topic, i);
      if (again.text) results[i] = again;
    }
  }
  if (!day && results.every((r) => !r.text)) throw new Error(results.map((r) => r.error).find(Boolean) ?? "Nothing could be looked up.");

  // The model writes the key points; the findings and their links are added as they are.
  const found = topics.map((topic, i) => ({ topic, text: dropCitations(withoutSources(results[i].text)) })).filter((f) => f.text);
  let summary = "";
  const writer = synthesizer ?? members[members.length - 1];
  if (found.length > 1) {
    const each = Math.floor(FINDINGS_BUDGET / found.length);
    const findings = found.map((f) => `### ${f.topic}\n${f.text.slice(0, each)}`).join("\n\n");
    const agent: Agent = { ...writer, webSearch: false, scout: false, connectors: [], systemPrompt: `${COMBINE_PROMPT}\n\n## Findings\n${findings}` };
    try {
      const out = await ask([agent], { agentIds: [agent.id], mode: "relay", rounds: 1 }, "Write the key points.", "Putting the report together");
      summary = dropCitations(out[out.length - 1]?.text ?? "").trim();
    } catch (err) {
      if (deps.signal.aborted) throw err;
      // The findings below still make a report.
    }
  }
  const sections = topics.map((topic, i) => {
    const r = results[i];
    return `## ${topic}\n${r.text || `Couldn't look this up: ${r.error ?? "no answer"}`}`;
  });
  const now = Date.now();
  return {
    id: newId("chat"),
    title: `${routine.name} · ${new Date(now).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
    crewId: crew.id,
    messages: [
      { id: newId("msg"), role: "user", text: `${routine.name}:\n${[...(day ? ["Plan my day"] : []), ...topics].map((t) => `- ${t}`).join("\n")}`, createdAt: now },
      {
        id: newId("turn"),
        role: "agent",
        agentId: writer.id,
        agentName: writer.name,
        model: writer.model,
        ...(day?.added.length && { added: day.added }),
        ...(day?.draft && { draft: day.draft }),
        text: [...(day ? [day.text] : []), ...(summary ? [`## Key points\n${summary}`] : []), ...sections].join("\n\n"),
        createdAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new Error("Stopped."));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}

/** A short plain-text excerpt of a reply, for a notification. */
export function excerpt(markdown: string, max = 160): string {
  const plain = dropCitations(withoutSources(markdown))
    .replace(/^#+ .*$/gm, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>]/g, "")
    .replace(/^\s*- /gm, "• ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

// ---- device storage ------------------------------------------------------------

interface Storage {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
}

// Chats finished while the app's screens weren't there to receive them. The app
// adds them to its own state, and only then clears them from here.
const INBOX_KEY = "crewbit:inbox";
const RUNS_KEY = "crewbit:routine-runs";

async function readJson<T>(storage: Storage, key: string, fallback: T): Promise<T> {
  try {
    const raw = await storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Read-change-write steps run one at a time, so none is lost. */
let chain: Promise<unknown> = Promise.resolve();
function change<T>(storage: Storage, key: string, fallback: T, fn: (v: T) => T): Promise<void> {
  const step = async () => {
    await storage.setItem(key, JSON.stringify(fn(await readJson(storage, key, fallback))));
  };
  const next = chain.then(step, step);
  chain = next.catch(() => {});
  return next;
}

export const readInbox = (s: Storage) => readJson<Conversation[]>(s, INBOX_KEY, []);
export const addToInbox = (s: Storage, conv: Conversation) =>
  change<Conversation[]>(s, INBOX_KEY, [], (v) => [...v.filter((c) => c.id !== conv.id), conv]);
export const removeFromInbox = (s: Storage, ids: string[]) =>
  change<Conversation[]>(s, INBOX_KEY, [], (v) => v.filter((c) => !ids.includes(c.id)));

export type RoutineRuns = Record<string, RoutineRun>;
export const readRuns = (s: Storage) => readJson<RoutineRuns>(s, RUNS_KEY, {});
export const patchRun = (s: Storage, id: string, fn: (run: RoutineRun | undefined) => RoutineRun) =>
  change<RoutineRuns>(s, RUNS_KEY, {}, (v) => ({ ...v, [id]: fn(v[id]) }));
