// Who does well and who doesn't, from the user's thumbs, and what follows from it:
// letting an agent go, hiring a replacement that learns from its mistakes, bringing
// one back. Nobody is let go without the user.
import type { Agent, Crew, FormerAgent, Verdict } from "./types";

/** What can be wrong with an answer, and what the next agent is told about it. */
export const COMPLAINTS = [
  { id: "wrong", label: "Wrong facts", lesson: "Check facts before you state them, and say so when you aren't sure." },
  { id: "missed", label: "Missed the point", lesson: "Work out what the user really wants first, and answer exactly that." },
  { id: "long", label: "Too long", lesson: "Keep it short: the answer first, details only when they matter." },
  { id: "shallow", label: "Too shallow", lesson: "Go deeper: give specifics, numbers and examples, not general remarks." },
  { id: "ignored", label: "Ignored instructions", lesson: "Follow every instruction in the request, and go through them again before you answer." },
] as const;

const KEPT = 40;
const RECENT = 10;

/** new: too few opinions to tell. */
export type Level = "new" | "strong" | "steady" | "weak";
export interface Standing {
  level: Level;
  good: number;
  /** Opinions it is based on: the latest ten. */
  of: number;
}

function judge(verdicts: Verdict[]): Standing {
  const last = verdicts.slice(-RECENT);
  const good = last.filter((v) => v.good).length;
  const share = good / last.length;
  const level = last.length < 4 ? "new" : share <= 0.5 ? "weak" : last.length >= 5 && share >= 0.8 ? "strong" : "steady";
  return { level, good, of: last.length };
}
export const standing = (a: Agent) => judge((a.record ?? []).filter((v) => v.at > (a.spared ?? 0)));
/** How a crew does: opinions on what its members wrote in it, also those who left. */
export const crewStanding = (crew: Crew, agents: Agent[]) =>
  judge(agents.flatMap((a) => (a.record ?? []).filter((v) => v.crew === crew.id)).sort((a, b) => a.at - b.at));
export const standingText = (s: Standing) => (s.of === 0 ? "No ratings yet" : `${s.good} of ${s.of} answers good`);

const ORDER: Record<Level, number> = { strong: 0, steady: 1, new: 1, weak: 2 };
/** The best first and the weakest last; the rest stay in the order they had. */
export const bestFirst = <T>(list: T[], of: (x: T) => Standing) => [...list].sort((a, b) => ORDER[of(a).level] - ORDER[of(b).level]);

/** The agent with an opinion added, changed, or (null) taken back. */
export function withVerdict(a: Agent, msg: string, v: Omit<Verdict, "msg"> | null): Agent {
  const others = (a.record ?? []).filter((x) => x.msg !== msg);
  return { ...a, record: (v ? [...others, { ...v, msg }] : others).sort((x, y) => x.at - y.at).slice(-KEPT) };
}

export interface Staff {
  agents: Agent[];
  crews: Crew[];
  former: FormerAgent[];
}

/** The crews an agent is in; its own chat isn't one. */
export const placesOf = (id: string, crews: Crew[]) => crews.filter((c) => c.agentIds.includes(id) || c.synthesizerId === id);

/** Takes an agent off the team. `next` takes over all its places and chats. */
export function letGo<S extends Staff>(s: S, id: string, next?: Agent): S {
  const agent = s.agents.find((a) => a.id === id);
  if (!agent) return s;
  const places = placesOf(id, s.crews).map((crew) => ({ crew, at: crew.agentIds.indexOf(id), sumsUp: crew.synthesizerId === id }));
  const crews = s.crews.flatMap((c): Crew[] => {
    if (!places.some((p) => p.crew === c)) return [c];
    const agentIds = next ? c.agentIds.map((x) => (x === id ? next.id : x)) : c.agentIds.filter((x) => x !== id);
    if (agentIds.length === 0) return [];
    const { synthesizerId, ...rest } = c;
    const last = synthesizerId === id ? next?.id : synthesizerId;
    // "Just Scout" goes by the new name.
    const name = next && c.name === `Just ${agent.name}` ? `Just ${next.name}` : c.name;
    return [{ ...rest, name, agentIds, ...(last && { synthesizerId: last }) }];
  });
  const gone = { at: Date.now(), places, ...(next && { replacedBy: next.id }) };
  return {
    ...s,
    crews,
    agents: s.agents.flatMap((a) => (a.id === id ? (next ? [next] : []) : [a])),
    former: [{ ...agent, gone }, ...s.former.filter((f) => f.id !== id)].slice(0, 30),
  };
}

/** Back on the team, in the places it had, unless a replacement sits there. */
export function bringBack<S extends Staff>(s: S, id: string): S {
  const f = s.former.find((x) => x.id === id);
  if (!f) return s;
  const { gone, ...agent } = f;
  let crews = s.crews;
  if (!gone.replacedBy || !s.agents.some((a) => a.id === gone.replacedBy)) {
    for (const p of gone.places) {
      const now = crews.find((c) => c.id === p.crew.id);
      if (!now) {
        // Went with it, as nobody else was in it.
        if (p.crew.agentIds.every((x) => x === id)) crews = [...crews, p.crew];
        continue;
      }
      const agentIds = p.at >= 0 && !now.agentIds.includes(id) ? [...now.agentIds.slice(0, p.at), id, ...now.agentIds.slice(p.at)] : now.agentIds;
      crews = crews.map((c) => (c === now ? { ...now, agentIds, ...(p.sumsUp && !now.synthesizerId && { synthesizerId: id }) } : c));
    }
  }
  return { ...s, crews, agents: [...s.agents, { ...agent, spared: Date.now() }], former: s.former.filter((x) => x.id !== id) };
}

/** Things and Kins, by id. */
export interface Picked {
  agents: string[];
  crews: string[];
}
/** Deletes Things and Kins at once. Kins go on without the Things that went, unless nobody is left in them. */
export const removeAll = <S extends Staff>(s: S, ids: Picked): S => ids.agents.reduce((x, id) => letGo(x, id), { ...s, crews: s.crews.filter((c) => !ids.crews.includes(c.id)) });

/** Undoes that. `was` is the team from before; what was changed in the others since then stays. */
export function putBack<S extends Staff>(s: S, was: Staff, ids: Picked): S {
  const fill = <T extends { id: string }>(now: T[], before: T[], own: (x: T) => boolean) => [
    ...before.flatMap((x) => (own(x) ? [x] : now.filter((n) => n.id === x.id))),
    ...now.filter((n) => !before.some((x) => x.id === n.id)),
  ];
  const touched = (c: Crew) => ids.crews.includes(c.id) || ids.agents.some((id) => c.agentIds.includes(id) || c.synthesizerId === id);
  return { ...s, agents: fill(s.agents, was.agents, (a) => ids.agents.includes(a.id)), crews: fill(s.crews, was.crews, touched), former: s.former.filter((f) => !ids.agents.includes(f.id)) };
}

/** What to say after deleting, with the routines that have nobody left. */
export function goneText(was: Staff & { routines?: { name: string; crewId: string }[] }, ids: Picked): string {
  const names = [...was.agents.filter((a) => ids.agents.includes(a.id)), ...was.crews.filter((c) => ids.crews.includes(c.id))].map((x) => x.name);
  const left = removeAll(was, ids).crews.map((c) => c.id);
  const stops = (was.routines ?? []).filter((r) => was.crews.some((c) => c.id === r.crewId) && !left.includes(r.crewId)).map((r) => r.name);
  return `Deleted ${names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(" and ")}.${stops.length ? ` Nobody is left for ${stops.join(", ")}.` : ""}`;
}

const LESSONS = "What those before you got wrong, so do better:";

/** Someone new for the same job: told what went wrong, and on the model of the best agent if that one does clearly better. */
export function replacement(old: Agent, agents: Agent[], id: string): { agent: Agent; changes: string[] } {
  const base = old.name.replace(/ \d+$/, "");
  let n = (old.gen ?? 1) + 1;
  while (agents.some((a) => a.name === `${base} ${n}`)) n++;
  const [prompt, before = ""] = old.systemPrompt.split(LESSONS);
  const said = (old.record ?? []).filter((v) => !v.good && v.at > (old.spared ?? 0)).map((v) => v.why);
  const lessons = COMPLAINTS.filter((c) => said.includes(c.id)).sort((a, b) => said.filter((x) => x === b.id).length - said.filter((x) => x === a.id).length);
  const known = before.split("\n").map((l) => l.replace(/^- /, "").trim()).filter(Boolean);
  const all = [...new Set([...known, ...lessons.map((l) => l.lesson)])];
  const best = agents
    .filter((a) => a.id !== old.id && standing(a).level === "strong" && a.model)
    .sort((a, b) => standing(b).good / standing(b).of - standing(a).good / standing(a).of || standing(b).of - standing(a).of)[0];
  const borrows = !!best && (best.model !== old.model || best.provider !== old.provider);
  const { record: _r, spared: _s, ...kept } = old;
  return {
    agent: {
      ...kept,
      id,
      name: `${base} ${n}`,
      gen: n,
      systemPrompt: all.length ? `${prompt.trim()}\n\n${LESSONS}\n${all.map((l) => `- ${l}`).join("\n")}` : prompt.trim(),
      ...(borrows && { provider: best.provider, model: best.model, effort: best.effort }),
    },
    changes: [
      `Keeps ${old.name}'s job, tools and chats`,
      ...(lessons.length ? lessons.map((l) => `Told: “${l.lesson}”`) : ["Starts with a clean record"]),
      ...(borrows ? [`Runs on ${best.model}, like ${best.name}, your best-rated Thing`] : []),
    ],
  };
}
