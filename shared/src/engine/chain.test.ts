import assert from "node:assert/strict";
import { test } from "node:test";
import { blankAgent, PRESET_AGENTS } from "../presets";
import { createResearchTools, withResearch } from "../research";
import { applyRunEvent } from "../client";
import type { Agent, ChatMessage, Provider, RunRequest } from "../types";
import type { FetchLike } from "./adapter";
import { chainAsk, chainIssue, chainRoles, chainSteps, chainTopic, checkedNotes, clarifyQuestions, dropUnknownLinks, isVague, readPlan } from "./chain";
import { runCrew } from "./run";

const names = (list: Agent[]) => list.map((a) => a.name);

test("chainRoles gives every step to someone", () => {
  const team = chainRoles({ agentIds: ["bit", "researcher", "skeptic"], synthesizerId: "judge" }, PRESET_AGENTS)!;
  assert.deepEqual([team.lead.id, names(team.readers), team.critic.id, team.writer.id], ["bit", ["Researcher"], "skeptic", "judge"]);
  const one = chainRoles({ agentIds: ["bit"] }, PRESET_AGENTS)!;
  assert.deepEqual([one.lead.id, one.readers[0].id, one.critic.id, one.writer.id], ["bit", "bit", "bit", "bit"]);
  assert.equal(chainRoles({ agentIds: ["gone"] }, PRESET_AGENTS), null);
  assert.equal(chainSteps({ agentIds: ["bit"] }, PRESET_AGENTS).length, 4);
  assert.match(chainIssue({ agentIds: ["skeptic", "judge"] }, PRESET_AGENTS)!, /look things up/);
  assert.equal(chainIssue({ agentIds: ["skeptic", "researcher"] }, PRESET_AGENTS), null);
});

test("chainAsk joins the answers to the request they belong to", () => {
  const asked = [{ role: "user" as const, text: "Research creatine" }, { role: "agent" as const, text: "Before I start…", asks: true }];
  assert.deepEqual(chainAsk([...asked, { role: "user", text: "Memory, for my dad" }]), { request: "Research creatine", answers: "Memory, for my dad" });
  for (const text of ["go ahead", "Skip this please", "Just go ahead.", "no", "you decide", "anything is fine"].filter((t) => t !== "Skip this please")) assert.equal(chainAsk([...asked, { role: "user", text }]).answers, "", text);
  assert.equal(chainAsk([...asked, { role: "user", text: "No, safety for older adults" }]).answers, "No, safety for older adults");
  assert.equal(chainAsk([...asked, { role: "user", text: "x" }, { role: "agent", text: "report" }, { role: "user", text: "Thanks" }]).answers, undefined);
});

test("chainTopic researches questions and leaves the rest to a normal reply", () => {
  const topic = (text: string) => chainTopic([{ role: "user", text }]);
  assert.equal(topic("Research creatine"), "creatine");
  assert.equal(topic("Can you look into heat pumps for old houses?"), "heat pumps for old houses");
  assert.equal(topic("Write a research review on sleep and memory"), "sleep and memory");
  assert.equal(topic("Does creatine help memory?"), "Does creatine help memory");
  assert.equal(topic("Thanks, that's great"), null);
  assert.equal(topic("Write a poem about autumn"), null);
  assert.equal(topic("Did Mom text me today?"), null);
  assert.ok(isVague("creatine") && isVague("intermittent fasting"));
  assert.ok(!isVague("creatine and memory") && !isVague("Does creatine help memory"));
});

test("readPlan understands the three replies, and falls back to the request", () => {
  assert.deepEqual(readPlan("ANSWER", "hi", true), { do: "answer" });
  assert.deepEqual(readPlan("ASK\n- For whom?\n- What budget?\n- Third?", "x", true), { do: "ask", questions: ["For whom?", "What budget?"] });
  assert.deepEqual(readPlan("ASK\n- For whom?", "x", false), { do: "plan", brief: "x", questions: ["x"] });
  assert.deepEqual(readPlan("PLAN\nBRIEF: Best pump.\n- Cost?\n- Noise?", "x", true), { do: "plan", brief: "Best pump.", questions: ["Cost?", "Noise?"] });
  assert.deepEqual(readPlan("Well, hmm", "x", true), { do: "plan", brief: "x", questions: ["x"] });
});

test("notes without a source are marked, and made-up links go", () => {
  assert.equal(checkedNotes("- A [s](https://a.org/1)\n- B\nUnsure: C"), "- A [s](https://a.org/1)\n- B (no source given)\nUnsure: C");
  assert.equal(dropUnknownLinks("Yes [A](https://a.org/1), no [B](https://b.org/x).", "- A [s](https://a.org/1)."), "Yes [A](https://a.org/1), no B.");
  assert.match(clarifyQuestions("creatine", "memory, muscle strength, side effects\n"), /For example: memory, muscle strength, side effects\.[\s\S]*go ahead/);
});

// ---- whole chains ----------------------------------------------------------------------

async function run(req: RunRequest, fetchImpl: FetchLike) {
  let messages: ChatMessage[] = [...req.history];
  const work = (id: string) => ({
    id: `https://openalex.org/${id}`,
    title: id === "W1" ? "Creatine and memory in older adults" : "Safety of creatine in adults",
    publication_year: 2023,
    cited_by_count: 5,
    doi: `https://doi.org/10.1/${id}`,
    authorships: [],
    abstract_inverted_index: Object.fromEntries(ABSTRACTS[id].split(" ").map((w, i) => [w, [i]])),
    open_access: { is_oa: false },
  });
  const papers: FetchLike = async (url) => {
    const one = String(url).match(/works\/(W\d+)/)?.[1];
    return new Response(JSON.stringify(one ? work(one) : { meta: { count: 2 }, results: ["W1", "W2"].map(work) }));
  };
  const tools = withResearch(undefined, createResearchTools({ fetch: papers, config: () => ({ search: "tavily" }), native: true }));
  await runCrew(req, (e) => (messages = applyRunEvent(messages, e)), new AbortController().signal, fetchImpl, { tools });
  return messages.slice(req.history.length);
}
const ABSTRACTS: Record<string, string> = {
  W1: "Creatine supplementation improved memory in 66 older adults compared with placebo in this trial of twelve weeks.",
  W2: "Creatine caused stomach complaints in 12 of 200 adults and no serious side effects were reported at usual doses.",
};
const reply = (content: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
const crew = (small: boolean, ...texts: (string | { asks: string })[]): RunRequest => ({
  agents: ["Lead", "Reader", "Critic", "Writer"].map((name) => ({ ...blankAgent(name), name, systemPrompt: `You are ${name}.`, provider: "p", model: "m", webSearch: false, connectors: name === "Reader" ? ["research"] : [] })),
  providers: [{ id: "p", name: "P", kind: "openai-compatible", baseUrl: "http://x/v1", apiKey: "k", ...(small && { supportsTools: false, grammar: true }) } as Provider],
  crew: { agentIds: ["Lead", "Reader", "Critic"], mode: "chain", depth: "quick", rounds: 1, synthesizerId: "Writer" },
  history: texts.map((t, i) => (typeof t === "string" ? { id: `m${i}`, role: "user" as const, text: t, createdAt: i } : { id: `m${i}`, role: "agent" as const, agentId: "Lead", agentName: "Lead", text: t.asks, asks: true, createdAt: i })),
});

/** What each helper of a capable crew says. */
function capable(seen: string[], over: Record<string, string> = {}): FetchLike {
  return async (_u, init) => {
    const all = (JSON.parse(init!.body!).messages as { content: string }[]).map((m) => m.content).join("\n");
    seen.push(all);
    const says = (key: string, usual: string) => reply(over[key] ?? usual);
    if (all.includes("You lead a small research crew")) return says("plan", "PLAN\nBRIEF: Whether creatine helps memory.\n- Does it work?\n- Is it safe?");
    if (all.includes("You are looking up one question")) return says("read", `- It improved memory in 66 adults [trial](https://doi.org/10.1/W${all.includes("Your question: Is it safe?") ? 2 : 1})\n- Rumour`);
    if (all.includes("You check the notes")) return says("gaps", "- What dose was used?");
    if (all.includes("You check an answer")) return says("check", '- "90%": the notes don\'t say this');
    if (all.includes("Write the corrected answer")) return says("fix", "It helped [trial](https://doi.org/10.1/W1), see [more](https://made.up/x).");
    if (all.includes("You write the final answer")) return says("write", "It helps 90% of people.");
    return says("chat", "Hello!");
  };
}

test("a chain plans, looks up, fills gaps once, writes and corrects", async () => {
  const seen: string[] = [];
  const out = await run(crew(false, "Does creatine help memory?"), capable(seen));
  assert.deepEqual(out.map((m) => m.error).filter(Boolean), []);
  assert.deepEqual(out.map((m) => m.agentName), ["Lead", "Reader", "Reader", "Critic", "Reader", "Writer"]);
  assert.match(out[0].text, /1\. Does it work\?\n2\. Is it safe\?/);
  assert.equal(out[1].text, "**Does it work?**\n\n2 findings from 1 source.");
  assert.match(out[1].thinking!, /66 adults/);
  assert.match(out[3].text, /Still open:\n- What dose/);
  assert.equal(out[5].text, "It helped [trial](https://doi.org/10.1/W1), see more.");
  // Readers see the brief and their question, not one another's notes.
  const reading = seen.filter((s) => s.includes("You are looking up one question"));
  assert.equal(reading.length, 3);
  assert.ok(reading.every((s) => !s.includes("66 adults")));
  assert.match(seen.find((s) => s.includes("You write the final answer"))!, /Rumour \(no source given\)/);
});

test("the lead asks once, and never when nobody is there", async () => {
  const unclear = { plan: "ASK\n- For whom?" };
  const first = await run(crew(false, "Research creatine"), capable([], unclear));
  assert.equal(first.length, 1);
  assert.ok(first[0].asks);
  assert.match(first[0].text, /1\. For whom\?/);
  const seen: string[] = [];
  const second = await run(crew(false, "Research creatine", { asks: "For whom?" }, "My dad"), capable(seen, { ...unclear, gaps: "NOTHING", check: "OK", write: "Yes." }));
  assert.match(seen[0], /request: Research creatine\nWhat they added when asked: My dad/);
  assert.doesNotMatch(seen[0], /\nASK\n/);
  assert.equal(second[second.length - 1].text, "Yes.");
  const alone = crew(false, "Research creatine");
  alone.crew.noQuestions = true;
  assert.ok((await run(alone, capable([], unclear))).length > 1);
});

test("small talk gets an ordinary reply from the lead", async () => {
  const out = await run(crew(false, "Thanks!"), capable([], { plan: "ANSWER" }));
  assert.deepEqual(out.map((m) => [m.agentName, m.text]), [["Lead", "Hello!"]]);
});

const smallModel = (seen: string[]): FetchLike => async (_u, init) => {
  const all = (JSON.parse(init!.body!).messages as { content: string }[]).map((m) => m.content).join("\n");
  seen.push(all);
  if (all.includes("You name what people want")) return reply("memory, strength, side effects\n");
  if (all.includes("You plan a research review")) return reply("Does creatine improve memory? | creatine memory\nHow does creatine work? | creatine brain mechanism");
  if (all.includes("You write questions for")) return reply(all.includes("risks, side effects") ? "Is creatine safe? | creatine safety side effects" : "Does creatine improve memory? | creatine memory");
  if (all.includes("You take notes")) {
    const safety = all.includes('Text from "Safety');
    return reply(all.includes(safety ? "Question: Is creatine safe?" : "Question: Does creatine improve memory?") ? ABSTRACTS[safety ? "W2" : "W1"] : "NOTHING");
  }
  if (all.includes("You write")) return reply([...all.matchAll(/^\[(\d+)\] (.*)\.$/gm)].map((m) => `${m[2]} [${m[1]}].`).join(" "));
  return reply("Hello!");
};

test("a chain of small models does the same in fixed steps", async () => {
  const seen: string[] = [];
  const out = await run(crew(true, "Does creatine help memory?"), smallModel(seen));
  assert.deepEqual(out.map((m) => m.error).filter(Boolean), []);
  assert.deepEqual(out.map((m) => m.agentName), ["Lead", "Reader", "Critic", "Reader", "Writer"]);
  assert.match(out[1].text, /^Read 2 sources and kept 1 note\./);
  assert.equal(out[2].text, "Still open:\n- Is creatine safe? *(missing so far: risks, side effects or drawbacks)*");
  assert.match(out[4].text, /## Is creatine safe\?\n\nCreatine caused stomach complaints/);
  // A source's questions come one after another and start with the same text, so it is read once.
  const about = seen.filter((s) => s.includes('Text from "Creatine and memory')).slice(0, 2);
  const upTo = (s: string) => s.slice(0, s.indexOf("Question:"));
  assert.equal(upTo(about[0]), upTo(about[1]));
  assert.equal(seen.indexOf(about[1]), seen.indexOf(about[0]) + 1);
});

test("small models ask about a bare topic first, then use the answer", async () => {
  const first = await run(crew(true, "Research creatine"), smallModel([]));
  assert.equal(first.length, 1);
  assert.ok(first[0].asks);
  assert.match(first[0].text, /memory, strength, side effects/);
  const seen: string[] = [];
  const second = await run(crew(true, "Research creatine", { asks: first[0].text }, "Memory, for my dad"), smallModel(seen));
  assert.match(seen[0], /Topic: creatine\nWhat matters to the user: Memory, for my dad/);
  assert.match(second[second.length - 1].text, /^# Creatine/);
  assert.deepEqual((await run(crew(true, "Thanks, that's great"), smallModel([]))).map((m) => m.text), ["Hello!"]);
});

test("one small agent can be the whole chain, in one message", async () => {
  const req = crew(true, "Does creatine help memory?");
  req.crew = { agentIds: ["Reader"], mode: "chain", rounds: 1, depth: "quick" };
  const out = await run(req, smallModel([]));
  assert.equal(out.length, 1);
  assert.match(out[0].text, /^# Does creatine help memory/);
});

test("thorough: the critic goes on by its criteria until nothing is missing", async () => {
  const seen: string[] = [];
  const req = crew(false, "Does creatine help memory?");
  delete req.crew.depth;
  let round = 0;
  const model = capable(seen);
  const out = await run(req, async (u, init) => {
    if (!init!.body!.includes("You check the notes")) return model(u, init);
    seen.push(init!.body!);
    return reply(["- What dose was used? (missing: amounts)", "- For how long? (missing: duration)", "NOTHING"][round++]);
  });
  assert.deepEqual(out.map((m) => m.agentName), ["Lead", "Reader", "Reader", "Critic", "Reader", "Critic", "Reader", "Critic", "Writer"]);
  assert.match(out[3].text, /What dose was used\? \(missing: amounts\)/);
  assert.equal(out[7].text, "I found no important gaps.");
  const checks = seen.filter((s) => s.includes("You check the notes"));
  assert.match(checks[0], /Contradiction[\s\S]*Coverage[\s\S]*Weak evidence/);
  assert.match(checks[1], /Already looked up[\s\S]*What dose was used/);
  assert.match(seen.find((s) => s.includes("You write the final answer"))!, /detailed report/);
});

test("thorough: small models read on until a round brings nothing new, then compare the sources", async () => {
  const seen: string[] = [];
  const req = crew(true, "Does creatine help memory?");
  delete req.crew.depth;
  const out = await run(req, smallModel(seen));
  assert.deepEqual(out.map((m) => m.error).filter(Boolean), []);
  const rounds = out.filter((m) => m.agentName === "Critic").length;
  assert.ok(rounds >= 1 && rounds <= 4, String(rounds));
  assert.ok(seen.some((s) => s.includes("Already noted:")));
  const report = out[out.length - 1].text;
  assert.match(report, /\*Based on 1 source[^*]*One source is thin evidence\.\*/);
  assert.match(report, /\| Source \| Type \| Studied \| Main finding \|\n\|---\|---\|---\|---\|\n\| \[1\] \| 2023, [^|]+ \| 66 older adults \|/);
});

test("requests go to the crew however they are worded", () => {
  const topic = (...texts: string[]) => chainTopic(texts.flatMap((text, i) => [...(i ? [{ role: "agent" as const, text: "It helps." }] : []), { role: "user" as const, text }]));
  assert.equal(topic("Tell me about creatine for older adults"), "creatine for older adults");
  assert.equal(topic("Effects of creatine on memory"), "Effects of creatine on memory");
  assert.equal(topic("Make me a workout plan for building muscle"), "workout plan for building muscle");
  assert.equal(topic("Write a report on creatine and memory"), "creatine and memory");
  assert.equal(topic("Use the helper chain to research NAD and sleep"), "NAD and sleep");
  for (const text of ["hi", "Text mom I am late", "Write an email to my landlord about the heating", "Make me a tracker app for my creatine", "Write a story about a dragon"]) assert.equal(topic(text), null, text);
  for (const text of ["research it", "Pass it on to the others", "use the whole crew please"]) assert.equal(topic("Tell me about creatine for older adults", text), "creatine for older adults", text);
  for (const text of ["make it shorter", "turn that into a plan", "thanks"]) assert.equal(topic("Tell me about creatine for older adults", text), null, text);
});

test("the last one checks when everyone can search", () => {
  const agents = PRESET_AGENTS.map((a) => (a.id === "skeptic" ? { ...a, webSearch: true } : a));
  const team = chainRoles({ agentIds: ["bit", "researcher", "skeptic"], synthesizerId: "bit" }, agents)!;
  assert.deepEqual([names(team.readers), team.critic.id, team.writer.id], [["Researcher"], "skeptic", "bit"]);
});

test("a request that isn't a question is passed on, and the lead says when it stays alone", async () => {
  const out = await run(crew(true, "Effects of creatine on memory"), smallModel([]));
  assert.deepEqual(out.map((m) => m.agentName), ["Lead", "Reader", "Critic", "Reader", "Writer"]);
  const email = await run(crew(true, "Write a story about a dragon"), smallModel([]));
  assert.match(email[0].text, /^Hello!\n\n\*I answered this on my own\. .*"research it"/);
  const large = await run(crew(false, "Plan my week of training"), capable([], { plan: "ANSWER" }));
  assert.match(large[0].text, /I answered this on my own/);
  assert.equal(large.length, 1);
});
