import assert from "node:assert/strict";
import { wholeCharacters } from "./compact";
import { test } from "node:test";
import { applyRunEvent } from "../client";
import { blankAgent } from "../presets";
import { createResearchTools, withResearch } from "../research";
import type { ChatMessage, Provider, RunRequest } from "../types";
import type { FetchLike } from "./adapter";
import { adoptSources, missionAsk, missionRoles, plainFaults, readOrder, readParts, readTasks, readTime, readVerdict, runMission, strangeFigures, type MissionInput, type Worked } from "./mission";
import { runCrew } from "./run";

const agent = (name: string, webSearch = false) => ({ ...blankAgent(name), name, webSearch, provider: "p", model: "m" });
const TEAM = [agent("Boss"), agent("Finder", true), agent("Doubter")];

test("reads how long to work, and leaves durations in the job alone", () => {
  const at = new Date(2026, 0, 5, 21, 0);
  assert.deepEqual(readTime("Plan a trip to Lisbon. Work on this for 3 hours.", at), { hours: 3, rest: "Plan a trip to Lisbon." });
  assert.deepEqual(readTime("Compare e-bikes, work on it for half an hour", at), { hours: 0.5, rest: "Compare e-bikes" });
  assert.equal(readTime("Write a guide. Take up to 90 minutes", at).hours, 1.5);
  assert.equal(readTime("Write a guide and work until 7 am", at).hours, 7); // ten hours is more than a phone allows
  assert.equal(readTime("Write a guide. Keep going until 2", at).hours, 5);
  assert.equal(readTime("Write a guide, work overnight", at).hours, 7);
  for (const job of ["Plan a 3 hour workshop on bread", "I work 8 hours a day: plan my week", "Where can I spend 2 hours in Rome?"]) assert.deepEqual(readTime(job, at), { rest: job });
});

test("tells a job from small talk and from going on", () => {
  const chat = (text: string) => [{ role: "user" as const, text }];
  assert.equal(missionAsk(chat("Hi there"), false).do, "answer");
  assert.deepEqual(missionAsk(chat("Plan a week of dinners"), false), { do: "start", goal: "Plan a week of dinners" });
  assert.deepEqual(missionAsk(chat("Continue for 2 hours"), true), { do: "continue", hours: 2 });
  assert.equal(missionAsk(chat("continue"), true).do, "continue");
  assert.equal(missionAsk(chat("What does part two mean?"), true).do, "unsure");
});

test("the first directs, the chosen one checks, one agent can do it all", () => {
  const ids = (r: ReturnType<typeof missionRoles>) => [r!.director.name, r!.workers.map((w) => w.name).join(), r!.checker.name];
  assert.deepEqual(ids(missionRoles({ agentIds: ["Boss", "Finder"], synthesizerId: "Doubter" }, TEAM)), ["Boss", "Finder", "Doubter"]);
  assert.deepEqual(ids(missionRoles({ agentIds: ["Boss", "Finder", "Doubter"] }, TEAM)), ["Boss", "Finder", "Doubter"]);
  assert.deepEqual(ids(missionRoles({ agentIds: ["Boss"] }, TEAM)), ["Boss", "Boss", "Boss"]);
});

test("reads the director's and checker's lines", () => {
  assert.deepEqual(readParts("- Introduction\n1. Flights and trains\n- **Where to stay**\n- Flights and trains.\nSo, that's it", 5), ["Flights and trains", "Where to stay"]);
  const tasks = readTasks("- FIND | Fare finder | Look up train fares from Porto to Lisbon\n- WORK | Planner | x\n- FIND | Other | Look up the train fares from Porto to Lisbon", { find: true }, [], 5);
  assert.deepEqual(tasks.map((t) => [t.kind, t.helper]), [["find", "Fare finder"]]);
  assert.equal(readTasks("FIND | A | Look up train fares", { find: false }, [], 5)[0].kind, "work");
  assert.equal(readVerdict("PASS"), null);
  assert.equal(readVerdict("FIX: The fares have no dates."), "The fares have no dates.");
  const may = { redo: true, split: true };
  assert.deepEqual(readOrder("REDO | Give a date for each fare", "r", may), { do: "redo", how: "Give a date for each fare" });
  assert.equal(readOrder("SPLIT | Look up train fares | Look up bus fares", "r", may).do, "split");
  assert.equal(readOrder("DROP | not needed", "r", may).do, "drop");
  assert.deepEqual(readOrder("hmm", "No dates", may), { do: "redo", how: "No dates" });
  assert.equal(readOrder("REDO | again", "r", { redo: false, split: false }).do, "drop");
});

test("finds plain faults and made-up figures without a model", () => {
  assert.match(plainFaults("I'm sorry, but I can't browse the web for that information.", {})!, /can't do the task/);
  assert.match(plainFaults("I will first look at the prices and then compare the hotels in the centre.", {})!, /what will be done/);
  assert.match(plainFaults("A long enough result about hotels near the river.", { find: true, lookedUp: 2, sources: 0 })!, /no sources/);
  assert.match(plainFaults(Array(8).fill("The hotel near the river is a good choice for you.").join(" "), {})!, /repeats/);
  assert.equal(plainFaults("Hotel Sol costs 90 euros a night and is ten minutes from the station.", { find: true, lookedUp: 1, sources: 1 }), null);
  assert.deepEqual(strangeFigures("It costs 1,200 euros for 3 nights, 45% off [22].", "Price: 1200 euros"), ["45"]);
});

test("source numbers hold for the whole job", () => {
  const all = [{ title: "Old", url: "https://a.x/1" }];
  const r = adoptSources("Fares are 20 euros [1]. Buses 9 [2, 7].\n\n**Sources**\n[1] [New](https://b.x/2)  \n[2] [Old](https://a.x/1)", all);
  assert.equal(r.text, "Fares are 20 euros [2]. Buses 9 [1].");
  assert.equal(all.length, 2);
});

// ---- whole jobs, with a clock that jumps ahead --------------------------------------

function job(over: Partial<MissionInput> & { answers?: (prompt: string, n: number) => string | undefined; result?: (job: string, n: number, system: string) => Partial<Worked>; stepMs?: number } = {}) {
  let clock = 0;
  const seen: string[] = [];
  const chat: { who: string; text: string }[] = [];
  const kept = new Map<string, string>();
  const orders: string[] = [];
  let says = 0;
  let works = 0;
  const pauses: number[] = [];
  const input: MissionInput = {
    roles: missionRoles({ agentIds: ["Boss", "Finder"], synthesizerId: "Doubter" }, TEAM)!,
    goal: "Plan a weekend in Lisbon for two",
    hours: 1,
    start: "m1",
    storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) },
    signal: new AbortController().signal,
    maxCalls: Infinity,
    small: () => true,
    room: () => 9000,
    now: () => clock,
    wait: async (ms) => void ((clock += ms), pauses.push(ms)),
    open: (a, name) => {
      const m = { who: name ?? a.name, text: "" };
      chat.push(m);
      return { text: (t) => void (m.text += t), thinking: () => {}, status: () => {}, end: () => {} };
    },
    say: async (_a, _d, r) => {
      clock += over.stepMs ?? 60_000;
      const p = `${r.system}\n${r.prompt}`;
      seen.push(p);
      const own = over.answers?.(p, says++);
      if (own !== undefined) return own;
      if (p.includes("Which parts must")) return "- Trains to Lisbon\n- Hotels near the river\n";
      if (p.includes("Now plan part")) return p.includes('"Trains') ? "- FIND | Fare finder | Look up train fares from Porto to Lisbon\n" : "- FIND | Hotel scout | Look up hotels near the river with prices\n";
      if (p.includes("Does the result do")) return "PASS";
      if (p.includes("You write one part")) return `The ${p.includes('Write part 1') ? "train costs 25 euros and takes three hours" : "Hotel Sol costs 90 euros a night by the river"} [${p.includes("Write part 1") ? 1 : 2}].`;
      if (p.includes("top of a finished")) return "Take the train for 25 euros and stay at Hotel Sol. It saves 70% overall.";
      return "NOTHING";
    },
    work: async (_a, _d, t) => {
      clock += over.stepMs ?? 60_000;
      orders.push(t.job);
      const own = over.result?.(t.job, works++, t.system);
      const train = /train/i.test(t.job);
      return {
        text: train ? "The train costs 25 euros and takes three hours [1].\n\n**Sources**\n[1] [Rail](https://rail.x/a)" : "Hotel Sol costs 90 euros a night by the river [1].\n\n**Sources**\n[1] [Sol](https://sol.x/b)",
        ok: 1,
        failed: 0,
        left: [],
        ...own,
      };
    },
    ...over,
  };
  return { input, seen, chat, orders, pauses, kept, last: () => chat[chat.length - 1].text };
}

test("a job is planned, done one helper at a time, checked and put together", async () => {
  const j = job();
  const s = await runMission(j.input);
  assert.deepEqual(j.chat.map((m) => m.who), ["Boss", "Boss", "Fare finder", "Writer", "Boss", "Hotel scout", "Writer", "Doubter", "Doubter", "Doubter", "Boss"]);
  assert.match(j.chat[2].text, /Done, and Doubter passed it/);
  const out = j.last();
  assert.match(out, /^Take the train for 25 euros and stay at Hotel Sol\.\n/); // the made-up 70% is gone
  assert.match(out, /## Trains to Lisbon\n\nThe train costs 25 euros and takes three hours \[1\]/);
  assert.match(out, /Hotel Sol costs 90 euros a night by the river \[2\]/);
  assert.match(out, /\*\*Sources\*\*\n\[1\] \[Rail\]\(https:\/\/rail\.x\/a\) {2}\n\[2\] \[Sol\]/);
  assert.ok(s.finished);
  assert.ok(Math.max(...j.seen.map((x) => x.length)) < 9000);
});

test("work that is sent back goes to the director, who gives a new order", async () => {
  const j = job({
    answers: (p, _n) => (p.includes("Does the result do") && /train fares/.test(p) && !/return/.test(p) ? "FIX: The return fare is missing." : p.includes("sent back") ? "REDO | Also give the return fare" : undefined),
    result: (t, _n, system) => (/train/.test(t) && /Do it differently this time: Also give the return fare/.test(system) ? { text: "The train costs 25 euros each way, 50 with return [1].\n\n**Sources**\n[1] [Rail](https://rail.x/a)" } : {}),
  });
  const s = await runMission(j.input);
  assert.match(j.chat[2].text, /Sent back: The return fare is missing\.\nBoss: Also give the return fare\n\nDone at try 2/);
  assert.equal(s.sentBack, 1);
});

test("nothing is tried forever: a helper that repeats itself is dropped or split", async () => {
  const j = job({ answers: (p) => (p.includes("Does the result do") ? "FIX: The prices are not from this year." : p.includes("sent back") ? "REDO | Find newer prices" : undefined) });
  const s = await runMission(j.input);
  assert.equal(j.orders.filter((o) => /train fares/.test(o)).length, 2);
  assert.equal(s.parts[0].tasks[0].state, "weak");
  assert.match(j.last(), /\*\*Still open\*\*\n- \*\*Trains to Lisbon:\*\* .*not from this year/);
  const k = job({ small: () => false, answers: (p) => (p.includes("Does the result do") && p.includes("Look up train fares from Porto") ? "FIX: Only one way is there." : p.includes("sent back") ? "SPLIT | Look up fares going there | Look up fares coming home" : undefined) });
  const t = await runMission(k.input);
  assert.deepEqual(t.parts[0].tasks.map((x) => x.state), ["dropped", "done", "done"]);
});

test("with time left it improves the parts, and it stops when the time is up", async () => {
  let asked = 0;
  const j = job({
    answers: (p) => {
      if (p.includes("weakest point")) return `MISSING: Something about topic${++asked} is not there.`;
      if (p.includes("still missing or wrong")) return `- FIND | Extra helper | Look up detail${asked} about theme${asked} and place${asked}\n`;
      if (p.includes("You write one part")) return `Version ${"abcdefghijkl"[asked]} says something quite${asked} new${asked} about fresh${asked} matters${asked} here [1].`;
      return undefined;
    },
  });
  const s = await runMission(j.input);
  assert.ok(s.parts.every((p) => p.rounds === 3)); // no endless polishing
  const short = job({ hours: 0.1, answers: (p) => (p.includes("Which parts must") ? "- Trains to Lisbon\n- Hotels near the river\n- Food and wine places\n- Walks and views\n" : undefined) });
  const t = await runMission(short.input);
  assert.ok(!t.finished);
  assert.match(short.last(), /isn't written yet[\s\S]*The time is up\. Say \*\*continue\*\*/);
  assert.ok(t.workedMs <= 0.1 * 3600_000 * 1.5);
  // And going on picks up what's left, without doing anything twice.
  const more = job({ state: structuredClone(t), hours: 1 });
  const u = await runMission(more.input);
  assert.match(more.chat[0].text, /going on where we were/);
  assert.ok(u.parts.every((p) => p.text));
  assert.ok(!more.orders.some((o) => short.orders.slice(0, 1).includes(o)));
});

test("waits when the internet is away, and keeps what needs the user's OK", async () => {
  const j = job({ result: (_t, n) => (n < 2 ? { text: "", ok: 0, failed: 2 } : n === 2 ? { left: ["Send an email to the hotel"] } : {}) });
  const s = await runMission(j.input);
  assert.deepEqual(j.pauses.slice(0, 2), [60_000, 300_000]);
  assert.equal(s.parts[0].tasks[0].tries, 1);
  assert.match(j.last(), /\*\*Waiting for your OK\*\*\n- Send an email to the hotel/);
});

test("figures that weren't in anything a helper read are left out", async () => {
  const j = job({ result: (t) => (/train/.test(t) ? { read: "Porto to Lisbon: 25 euros, three hours.", text: "The train costs 25 euros and takes three hours [1]. It is 85% cheaper than flying [1].\n\n**Sources**\n[1] [Rail](https://rail.x/a)" } : { read: "No prices.", text: "Rooms by the river cost 340 to 480 euros a night there [1].\n\n**Sources**\n[1] [Sol](https://sol.x/b)" }) });
  const s = await runMission(j.input);
  assert.equal(s.parts[0].tasks[0].result, "The train costs 25 euros and takes three hours [1].");
  assert.match(s.parts[1].tasks[0].report!, /figures that aren't in the sources, such as 340, 480/);
});

test("figures the director or a small helper thought up don't count as known", async () => {
  const j = job({
    answers: (p) => (p.includes("Now plan part 1") ? "- WORK | Planner | Draft a budget with 700 euros for the train\n- FIND | Fare finder | Look up train fares from Porto to Lisbon\n" : p.includes("Write part 1") ? "The train costs 25 euros one way [1]. Set aside 700 euros for it." : undefined),
    result: (t) => (/budget/.test(t) ? { text: "Set aside 700 euros for the train. Buy the tickets a week before you leave." } : { read: "25 euros 90 euros three hours" }),
  });
  const s = await runMission(j.input);
  assert.match(j.orders[0], /fares/); // looked up first
  assert.equal(s.parts[0].tasks[1].result, "Buy the tickets a week before you leave.");
  assert.equal(s.parts[0].text, "The train costs 25 euros one way [1].");
});

test("finding nothing isn't reported as impossible", async () => {
  const j = job({ hours: 0.5, answers: (p) => (/summary/i.test(p) && !p.includes("Write part") ? "The trip is not feasible." : undefined), result: () => ({ read: "", text: "Nothing about this trip was found in any of the places searched." }) });
  await runMission(j.input);
  assert.match(j.last(), /^\*\*The searches found nothing usable/);
  assert.doesNotMatch(j.last(), /not feasible/);
});

test("a part that rests on no source says so", async () => {
  const j = job({ answers: (p) => (p.includes("Write part 2") ? "Stay close to the river, where most sights are in walking distance." : undefined) });
  await runMission(j.input);
  assert.match(j.last(), /## Hotels near the river\n\n\*This part names no source/);
});

test("a part full of trouble doesn't use up the others' time", async () => {
  const j = job({ hours: 1, stepMs: 120_000, answers: (p) => (p.includes("Does the result do") && /train/i.test(p) ? "FIX: Only one way is there." : p.includes("sent back") && /SPLIT/.test(p) ? "SPLIT | Look up fares going there by train | Look up trains coming home on Sunday" : undefined) });
  const s = await runMission(j.input);
  assert.ok(s.parts.every((p) => p.text));
  assert.ok(j.orders.findIndex((o) => /hotels/.test(o)) <= 5);
});

test("stopping keeps what is done", async () => {
  const c = new AbortController();
  const j = job({ signal: c.signal, result: (_t, n) => (n === 1 && c.abort(), {}) });
  const s = await runMission(j.input);
  assert.ok(s.parts[0].text && !s.parts[1].text);
  assert.match(j.kept.get("crewbit:missions")!, /25 euros/);
});

// ---- through the whole engine ---------------------------------------------------------

const PAPER = "Creatine supplementation improved memory in 66 older adults compared with placebo in this trial of twelve weeks.";
const papers: FetchLike = async (url) => {
  const work = { id: "https://openalex.org/W1", title: "Creatine and memory in older adults", publication_year: 2023, cited_by_count: 5, doi: "https://doi.org/10.1/W1", authorships: [], abstract_inverted_index: Object.fromEntries(PAPER.split(" ").map((w, i) => [w, [i]])), open_access: { is_oa: false } };
  return new Response(JSON.stringify(/works\/W/.test(String(url)) ? work : { meta: { count: 1 }, results: [work] }));
};
const reply = (content: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);

async function crew(history: ChatMessage[], says: (all: string) => string, storage: Map<string, string>, small = true) {
  const req: RunRequest = {
    agents: [agent("Boss"), { ...agent("Finder"), connectors: ["research"] }, agent("Doubter")],
    providers: [{ id: "p", name: "P", kind: "openai-compatible", baseUrl: "http://x/v1", apiKey: "k", ...(small && { supportsTools: false, grammar: true }) } as Provider],
    crew: { agentIds: ["Boss", "Finder"], synthesizerId: "Doubter", mode: "director", rounds: 1, hours: 1 },
    history,
  };
  let messages = history;
  const model: FetchLike = async (_u, init) => reply(says((JSON.parse(init!.body!).messages as { content: string }[]).map((m) => m.content).join("\n")));
  const tools = withResearch(undefined, createResearchTools({ fetch: papers, config: () => ({ search: "tavily" }), native: true }));
  await runCrew(req, (e) => (messages = applyRunEvent(messages, e)), new AbortController().signal, model, { tools, storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v) } });
  return messages.slice(history.length);
}

test("a small-model crew does a job with real lookups, then answers a question about it", async () => {
  const kept = new Map<string, string>();
  const says = (all: string) => {
    if (all.includes("Which parts must")) return "- What creatine does for memory\n";
    if (all.includes("Now plan part")) return "- FIND | Memory reader | Look up trials of creatine and memory in older adults\n";
    if (all.includes("Does the result do")) return "PASS";
    if (all.includes("You write one part")) return "It improved memory in 66 older adults over twelve weeks [1].";
    if (all.includes("top of a finished")) return "Creatine improved memory in 66 older adults.";
    if (all.includes("Reply with one word")) return "REPLY";
    if (all.includes("weakest point") || all.includes("no part yet")) return "NOTHING";
    if (/PAPERS: <query>/.test(all)) return "PAPERS: creatine memory older adults";
    if (all.includes("You are Memory reader")) return "Memory improved in 66 older adults compared with placebo [1].";
    return "Sixty-six people took part.";
  };
  const first: ChatMessage[] = [{ id: "m1", role: "user", text: "Write a guide to creatine and memory for my dad. Work on this for 1 hour.", createdAt: 1 }];
  const out = await crew(first, says, kept);
  assert.deepEqual(out.map((m) => m.error).filter(Boolean), []);
  assert.deepEqual(out.map((m) => m.agentName).slice(0, 4), ["Boss", "Boss", "Memory reader", "Writer"]);
  assert.ok(out[2].tools!.some((t) => t.ok));
  assert.match(out[out.length - 1].text, /66 older adults over twelve weeks \[1\][\s\S]*\*\*Sources\*\*\n\[1\] \[Creatine and memory/);
  const after = await crew([...first, ...out, { id: "m2", role: "user", text: "How many people took part in that trial?", createdAt: 9 }], says, kept);
  assert.equal(after.length, 1);
  assert.match(after[0].text, /Sixty-six/);
});

test("an unclear job is asked about once, before the work starts", async () => {
  const out = await crew([{ id: "m1", role: "user", text: "Lisbon trip", createdAt: 1 }], () => "", new Map());
  assert.equal(out.length, 1);
  assert.ok(out[0].asks);
});

test("half an emoji left by cutting a text is dropped, whole ones stay", () => {
  assert.equal(wholeCharacters("ab📈".slice(0, 3)), "ab");
  assert.equal(wholeCharacters("📈 up".slice(1)), " up");
  assert.equal(wholeCharacters("📈 up é"), "📈 up é");
});
