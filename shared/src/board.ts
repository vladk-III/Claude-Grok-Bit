// The work board and the team list: what is waiting for the user, what is being
// worked on and what is done, read off the chats.
import { isSolo } from "./wizard";
import type { Agent, Conversation, Crew } from "./types";

/** What goes on right now, besides what is in the chats. */
export interface Live {
  conversations: Conversation[];
  crews: Crew[];
  agents: Agent[];
  /** The chat agents are writing in. */
  runningId: string | null;
  /** Chats whose turn comes next, in order. */
  queue: string[];
  approvals: { id: string; conversationId: string; agentName: string; title: string }[];
}

export type JobState = "needs" | "working" | "next" | "done" | "empty";
export interface Job {
  chat: Conversation;
  state: JobState;
  /** What goes on, in a few words. */
  line: string;
  /** Finished since the user last looked. */
  fresh: boolean;
}

const short = (text: string, n = 110) => {
  const line = text.replace(/```[\s\S]*?(```|$)/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*_`>|]+/g, "").replace(/\s+/g, " ").trim();
  return line.length > n ? `${line.slice(0, n - 1).trimEnd()}…` : line;
};

export function jobOf(chat: Conversation, live: Pick<Live, "runningId" | "queue" | "approvals">): Job {
  const last = chat.messages.at(-1);
  const fresh = chat.seen !== undefined && chat.messages.length > chat.seen && last?.role === "agent";
  const as = (state: JobState, line: string): Job => ({ chat, state, line, fresh: fresh && state === "done" });
  const ok = live.approvals.find((a) => a.conversationId === chat.id);
  if (ok) return as("needs", `${ok.agentName} asks: ${ok.title}`);
  if (live.runningId === chat.id) {
    const who = last?.role === "agent" ? last.agentName : undefined;
    return as("working", `${who ? `${who}: ` : ""}${(last?.role === "agent" ? last.text ? "Writing" : last.status : last?.status) ?? "Getting started"}`);
  }
  if (chat.waiting) {
    const at = live.queue.indexOf(chat.id);
    return at >= 0 ? as("next", at === 0 ? "Starts when the current job is done" : `Number ${at + 1} in line`) : as("needs", "Not started yet");
  }
  if (!last) return as("empty", "Nothing here yet");
  if (last.asks) return as("needs", short(last.text) || "Has a question for you");
  if (last.role === "user") return as("needs", "Stopped before an answer");
  if (last.error) return as("needs", `Didn't work: ${short(last.error)}`);
  if (!last.text && !last.appId && !last.added && !last.draft) return as("needs", "Stopped before an answer");
  return as("done", short(last.text) || "Done");
}

const isJob = (c: Conversation, crews: Crew[]) => (c.kind ? c.kind === "job" : crews.find((x) => x.id === c.crewId)?.mode === "director");
export interface Board {
  needs: Job[];
  working: Job[];
  next: Job[];
  done: Job[];
}
/** Jobs, and any chat that waits for the user or has an answer they haven't seen. */
export function boardOf(live: Live): Board {
  const b: Board = { needs: [], working: [], next: [], done: [] };
  for (const chat of live.conversations) {
    const j = jobOf(chat, live);
    if (j.state === "empty") continue;
    const job = isJob(chat, live.crews);
    const asked = live.approvals.some((a) => a.conversationId === chat.id) || !!chat.messages.at(-1)?.asks || !!chat.waiting;
    if (chat.away && j.state !== "working" && !live.approvals.some((a) => a.conversationId === chat.id)) continue;
    if (job || j.state === "working" || j.state === "next" || (j.state === "needs" && asked) || j.fresh) b[j.state].push(j);
  }
  const latest = (x: Job, y: Job) => y.chat.updatedAt - x.chat.updatedAt;
  b.needs.sort(latest);
  b.next.sort((x, y) => live.queue.indexOf(x.chat.id) - live.queue.indexOf(y.chat.id));
  b.done.sort((x, y) => Number(y.fresh) - Number(x.fresh) || latest(x, y));
  return b;
}

/** Someone to talk to: an agent, or a crew of several. */
export interface Contact {
  /** a:… or c:… */
  key: string;
  name: string;
  agent?: Agent;
  crew?: Crew;
  members: Agent[];
}
const ofAgent = (agent: Agent): Contact => ({ key: `a:${agent.id}`, name: agent.name, agent, members: [agent] });
const ofCrew = (crew: Crew, agents: Agent[]): Contact => ({ key: `c:${crew.id}`, name: crew.name, crew, members: [...new Set([...crew.agentIds, crew.synthesizerId])].flatMap((id) => agents.find((a) => a.id === id) ?? []) });
export function contacts(s: { agents: Agent[]; crews: Crew[] }): { crews: Contact[]; agents: Contact[] } {
  return { crews: s.crews.filter((c) => !isSolo(c)).map((c) => ofCrew(c, s.agents)), agents: s.agents.map(ofAgent) };
}
/** Who a crew stands for: its one agent, or itself. */
export function contactOf(crew: Crew | null | undefined, agents: Agent[]): Contact | null {
  if (!crew) return null;
  const agent = isSolo(crew) && agents.find((a) => a.id === crew.agentIds[0]);
  return agent ? ofAgent(agent) : ofCrew(crew, agents);
}
/** The chats and jobs with someone, latest first. */
export const chatsWith = (who: Contact, live: Pick<Live, "conversations" | "crews">) =>
  live.conversations
    .filter((c) => {
      if (!c.messages.length && !c.waiting) return false;
      if (who.crew) return c.crewId === who.crew.id;
      const crew = live.crews.find((x) => x.id === c.crewId);
      return !!crew && isSolo(crew) && crew.agentIds[0] === who.agent!.id;
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);

/** How someone is doing now, for the line under their name. */
export function lineOf(who: Contact, live: Live): { state: JobState; text: string; at?: number } {
  const jobs = chatsWith(who, live).map((c) => jobOf(c, live));
  const running = live.conversations.find((c) => c.id === live.runningId);
  const crew = running && live.crews.find((c) => c.id === running.crewId);
  const asks = who.agent && live.approvals.find((a) => a.agentName === who.name);
  if (asks) return { state: "needs", text: `Needs your OK: ${asks.title}` };
  const need = jobs.find((j) => j.state === "needs" && !j.chat.away);
  if (need) return { state: "needs", text: need.chat.messages.at(-1)?.asks ? `Waiting for your answer: ${need.chat.title}` : `${need.line}: ${need.chat.title}` };
  const busy = jobs.find((j) => j.state === "working");
  if (busy) return { state: "working", text: `Working on ${busy.chat.title}` };
  if (who.agent && crew && !isSolo(crew) && (crew.agentIds.includes(who.agent.id) || crew.synthesizerId === who.agent.id)) return { state: "working", text: `Busy with ${crew.name}` };
  if (jobs.some((j) => j.state === "next")) return { state: "next", text: "Next in line" };
  const done = jobs.find((j) => j.state === "done");
  if (done) return { state: "done", text: `${done.fresh ? "New answer" : "Finished"}: ${done.chat.title}`, at: done.chat.updatedAt };
  return { state: "empty", text: who.agent ? who.agent.tagline || "Free" : who.members.map((m) => m.name).join(", ") };
}

/** How long ago, in a few letters. */
export function ago(at: number, now = Date.now()): string {
  const m = Math.floor((now - at) / 60_000);
  if (m < 1) return "now";
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} h`;
  return m < 7 * 1440 ? `${Math.floor(m / 1440)} d` : new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Ways to begin, shown until there is work on the board and one tap away after that. */
export const STARTERS = ["Plan my week around what's due", "Research a topic and write it up with sources", "Compare a few options and recommend one", "Draft an email for me"];
