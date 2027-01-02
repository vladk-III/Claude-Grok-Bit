import assert from "node:assert/strict";
import { test } from "node:test";
import type { FetchLike } from "./engine/adapter";
import type { LocalGenerateOptions, LocalRuntime } from "./engine/local";
import { runCrew, type RunOptions } from "./engine/run";
import { blankAgent, normalizeAgent, PRESET_AGENTS } from "./presets";
import { blanksIn, canLearn, createSkills, friendFor, kindOf, lookInto, parseShelf, piecesOf, readBlanks, readSkill, recipeFor, recipeIssue, recipeNow, runRecipe, shareSkill, skillList, STARTER_SKILLS, withSkill, type Recipe } from "./skills";
import { makePals, PAL_ROLES } from "./simple";
import type { Agent, Provider, RunEvent, RunRequest } from "./types";

// Answers as the services gave them on January 1, 2027, shortened.
const ANSWERS: [RegExp, unknown][] = [
  [/geocoding-api/, { results: [{ name: "Paris", latitude: 48.85341, longitude: 2.3488, country: "France" }] }],
  [/api\.open-meteo/, { current: { temperature_2m: 4.4, weather_code: 1 }, daily: { time: ["2027-01-02", "2027-01-03"], weather_code: [80, 3], temperature_2m_max: [7.5, 6.5], temperature_2m_min: [2.7, 1.2], precipitation_probability_max: [43, 15] } }],
  [/frankfurter/, { amount: 20, base: "USD", date: "2026-12-31", rates: { EUR: 18.8947 } }],
  [/dictionaryapi/, [{ word: "serendipity", phonetic: "/x/", meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "A fortunate discovery." }], synonyms: ["chance", "luck"] }, { partOfSpeech: "verb", definitions: [{ definition: "None." }], synonyms: [] }] }]],
  [/nager/, [{ date: "2027-01-18", name: "Martin Luther King, Jr. Day", counties: null }, { date: "2027-03-26", name: "Good Friday", counties: ["US-CT", "US-DE"] }]],
  [/wikibooks/, { query: { search: [{ title: "Cookbook:Chickpea Curry (Masaledaar Chole)", snippet: 'Add the <span class="searchmatch">chickpeas</span> &amp; water' }] } }],
  [/stackexchange/, { items: [{ question_id: 15162, title: "How do I remove turmeric stains?", body: "try oxiclean\n" }] }],
  [/openlibrary/, { docs: [{ title: "Project Hail Mary", author_name: ["Andy Weir"], first_publish_year: 2021, key: "/works/OL21745884W", ratings_average: 4.548 }, { title: "Other", author_name: ["A"], key: "/works/2" }] }],
  [/algolia/, { hits: [{ title: "Show HN", url: "https://a.example/x", points: 80, created_at: "2026-12-30T18:42:53Z" }] }],
];
const service = (calls: string[] = []): FetchLike => async (url) => {
  calls.push(url);
  const body = JSON.stringify(ANSWERS.find(([r]) => r.test(url))?.[1] ?? {});
  return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body), body: null };
};
const starter = (id: string) => STARTER_SKILLS.find((r) => r.id === id)!;

test("every starter skill reads its service's answer", async () => {
  const out: Record<string, string> = {};
  const calls: string[] = [];
  for (const r of STARTER_SKILLS) {
    assert.equal(recipeIssue(r), null, r.id);
    out[r.id] = await runRecipe(service(calls), r, { ...Object.fromEntries(r.asks.map((a) => [a.id, a.example])) });
    assert.doesNotMatch(out[r.id], /undefined|NaN|\[object|[{}]/, r.id);
    assert.match(out[r.id], /\*Source: /);
  }
  assert.match(out.weather, /^Weather in Paris, France: now 4°C \(40°F\), mostly clear\n\n- .*Sat, Jan 2: rain showers, 3°C \(37°F\) to 8°C \(46°F\), chance of rain 43%/);
  assert.match(out.money, /^20 USD = \*\*18\.8947 EUR\*\* \(rate of Thu, Dec 31\)/);
  assert.match(out.dictionary, /- \*noun\*: A fortunate discovery\. Similar: chance, luck\n- \*verb\*: None\.\n/);
  assert.match(out.holidays, /Martin Luther King, Jr\. Day\n- Fri, Mar 26: Good Friday \(only in US-CT, US-DE\)/);
  assert.match(out.recipes, /\[Chickpea Curry \(Masaledaar Chole\)\]\(https:\/\/en\.wikibooks\.org\/wiki\/Cookbook%3AChickpea_Curry_%28Masaledaar_Chole%29\): Add the chickpeas & water/);
  assert.match(out.books, /\[Project Hail Mary\]\(https:\/\/openlibrary\.org\/works\/OL21745884W\) by Andy Weir, 2021, rated 4\.5 of 5\n- .*by A\n/);
  assert.ok(calls.some((u) => u.includes("latitude=48.85341&longitude=2.3488")));
  assert.ok(calls.some((u) => /numericFilters=points%3E50,created_at_i%3E\d+$/.test(u)));
});

const mine: Recipe = { id: "x", name: "Bus", icon: "🧩", about: "", kinds: [], words: ["bus"], asks: [{ id: "stop", name: "stop", example: "1" }], steps: [{ url: "https://bus.example/a?s={stop}&k={key}" }], show: "{t}", source: "", key: "secret" };

test("a skill can only ask public sites, and its blanks stay in their place", async () => {
  const bad = (url: string) => recipeIssue({ ...mine, steps: [{ url }] });
  for (const url of ["http://bus.example/", "https://192.168.1.1/", "https://localhost/x", "https://[::1]/", "https://{stop}.example/", "https://a@bus.example/", "https://2130706433/"]) assert.ok(bad(url), url);
  assert.match(bad("https://bus.example/{line}")!, /\{line\}/);
  assert.equal(bad("https://bus.example/{stop}"), null);
  const calls: string[] = [];
  const answer: FetchLike = async (url) => (calls.push(url), { ok: true, status: 200, text: async () => '{"t":"3 min"}', json: async () => ({}), body: null });
  assert.match(await runRecipe(answer, mine, { stop: "../9?x=1&y" }), /^3 min/);
  assert.equal(calls[0], "https://bus.example/a?s=..%2F9%3Fx%3D1%26y&k=secret");
});

test("sharing a skill leaves the key behind", () => {
  const sent = shareSkill({ ...mine, made: true });
  assert.doesNotMatch(sent, /secret/);
  const got = readSkill(`Try this!\n${sent}`);
  assert.equal(got.name, "Bus");
  assert.equal(got.key, undefined);
  assert.notEqual(got.id, "x");
  assert.throws(() => readSkill("hello"), /isn't a skill/);
  assert.throws(() => readSkill(sent.replace("https://bus.example", "https://10.0.0.1")), /private network/);
  assert.deepEqual(parseShelf("{broken").made, []);
  assert.equal(parseShelf(JSON.stringify({ made: [mine, { id: "bad" }] })).made.length, 1);
});

test("the message decides the skill", () => {
  const is = (text: string) => recipeNow([{ role: "user", text }], STARTER_SKILLS)?.recipe.id ?? null;
  assert.equal(is("Will it rain in Boston tomorrow?"), "weather");
  assert.equal(is("What's 20 USD in euros?"), "money");
  assert.equal(is("another word for happy"), "dictionary");
  assert.equal(is("Any good books about Rome?"), "books");
  assert.equal(is("How do I make pancakes?"), "recipes");
  for (const no of ["Write a poem about the weather", "hi", "Book a table for two", "Help me plan my week", "search the web for a pasta recipe"]) assert.equal(is(no), null, no);
  assert.equal(recipeFor("my umbrellas", STARTER_SKILLS), null);
});

test("kinds of Things, what they can learn, and their spots", () => {
  assert.deepEqual(PAL_ROLES.map((r) => kindOf(r)), ["helper", "finder", "writer", "planner"]);
  assert.deepEqual(PRESET_AGENTS.map((a) => [a.name, kindOf(a)]), [["Bit", "helper"], ["Researcher", "finder"], ["Skeptic", "finder"], ["Coder", "coder"], ["Muse", "writer"], ["Sidekick", "helper"], ["Judge", "helper"]]);
  const all = skillList(STARTER_SKILLS);
  const web = all.find((s) => s.id === "web")!;
  const local: Provider = { id: "l", name: "", kind: "local", baseUrl: "", apiKey: "" };
  const meals: Agent = { ...blankAgent("m"), name: "Meal planner" };
  assert.match(canLearn(meals, web, all, local).why!, /Not for a planner/);
  assert.equal(canLearn({ ...meals, webSearch: true }, web, all, local).ok, true, "what it has, it keeps");
  let a = meals;
  for (const id of ["weather", "recipes", "money"]) {
    const s = all.find((x) => x.id === id)!;
    assert.equal(canLearn(a, s, all, local).ok, true, id);
    a = withSkill(a, s, true);
  }
  const fourth = all.find((s) => s.id === "calendar")!;
  assert.equal(canLearn(a, fourth, all, local).why, "All 3 spots are taken");
  assert.equal(canLearn(a, fourth, all, { ...local, kind: "anthropic" }).full, true, "larger models too");
  for (const p of makePals([], {}, "l", "m").pals) for (const id of p.skills ?? []) assert.equal(canLearn({ ...p, skills: [] }, all.find((x) => x.id === id)!, all, local).ok, true, `${p.name} ${id}`);
  assert.deepEqual(withSkill(a, all.find((x) => x.id === "money")!, false).skills, ["weather", "recipes"]);
});

// ---- with a small model -------------------------------------------------------------

const LOCAL: Provider = { id: "local", name: "Phone", kind: "local", baseUrl: "", apiKey: "" };
const CLOUD: Provider = { id: "cloud", name: "Cloud", kind: "openai-compatible", baseUrl: "https://api.cloud.example/v1", apiKey: "k" };
function model(say: (r: LocalGenerateOptions) => string): { runtime: LocalRuntime; seen: LocalGenerateOptions[] } {
  const seen: LocalGenerateOptions[] = [];
  return {
    seen,
    runtime: {
      generate: async (r) => {
        seen.push(r);
        r.onText(say(r));
        return { inputTokens: 1, outputTokens: 1 };
      },
    } as LocalRuntime,
  };
}
const meal = normalizeAgent({ id: "meal", name: "Meal planner", provider: "local", model: "small.gguf", webSearch: false });
const finder = normalizeAgent({ id: "finder", name: "Finder", provider: "local", model: "small.gguf", webSearch: true });
async function chat(agent: Agent, text: string, options: RunOptions, friends: Agent[] = [], before: RunRequest["history"] = []) {
  const events: RunEvent[] = [];
  const texts = new Map<string, string>();
  await runCrew(
    { agents: [agent], friends, providers: [LOCAL, CLOUD], crew: { agentIds: [agent.id], mode: "relay", rounds: 1 }, history: [...before, { id: "u", role: "user", text, createdAt: 1 }] },
    (e) => {
      events.push(e);
      if (e.type === "text") texts.set(e.turnId, (texts.get(e.turnId) ?? "") + e.text);
    },
    new AbortController().signal,
    service(),
    options,
  );
  const turns = events.flatMap((e) => (e.type === "turn_start" ? [{ who: e.agentName, text: texts.get(e.turnId) ?? "" }] : []));
  return { events, turns };
}
const box = () => createSkills({ getItem: () => null, setItem: () => {} }, service());

test("a small model fills in the blank, the app shows the service's own figures", async () => {
  const m = model((r) => (r.grammar ? "Paris" : "Take an umbrella."));
  const { turns, events } = await chat({ ...meal, skills: ["weather"] }, "Will it rain in Paris tomorrow?", { local: m.runtime, skills: box() });
  assert.equal(turns.length, 1);
  assert.match(turns[0].text, /^Weather in Paris, France[\s\S]*Source: Open-Meteo\.com\*$/);
  assert.ok(events.some((e) => e.type === "tool" && e.ok && e.label === "Weather: Paris"));
});

test("a made-up place is never used: the app asks, and the answer goes on from there", async () => {
  const m = model((r) => (r.grammar ? "London" : "Fine."));
  const agent = { ...meal, skills: ["weather"] };
  const first = await chat(agent, "Will it rain during my run tomorrow?", { local: m.runtime, skills: box() });
  assert.equal(first.turns[0].text, "Which place? For example: Chicago.");
  const next = await chat(agent, "In Paris.", { local: m.runtime, skills: box() }, [], [
    { id: "1", role: "user", text: "Will it rain tomorrow?", createdAt: 0 },
    { id: "2", role: "agent", agentId: agent.id, text: first.turns[0].text, createdAt: 0 },
  ]);
  assert.match(next.turns[0].text, /Weather in Paris/);
  const skills = box();
  await skills.setUsual("weather", { place: "Paris" });
  assert.match((await chat(agent, "Will it rain tomorrow?", { local: m.runtime, skills })).turns[0].text, /Weather in Paris/, "the usual place");
});

test("a Thing without the skill asks a friend, who sees only the question", async () => {
  const m = model((r) => (r.grammar ? "NONE" : r.messages.some((x) => x.content.includes("just answered")) ? "So: pasta." : "Tomatoes are cheap this week."));
  const before: RunRequest["history"] = [{ id: "0", role: "user", text: "My secret diary says hello", createdAt: 0 }, { id: "1", role: "agent", agentId: "meal", text: "Noted.", createdAt: 0 }];
  const { turns } = await chat(meal, "What's the latest news on tomato prices?", { local: m.runtime, skills: box() }, [finder], before);
  assert.deepEqual(turns.map((t) => t.who), ["Meal planner", "Finder", "Meal planner"]);
  assert.equal(turns[0].text, "I'll ask Finder.");
  assert.equal(turns[2].text, "So: pasta.");
  const friend = m.seen.filter((r) => r.messages.some((x) => x.content.includes("tomato")) && !r.messages.some((x) => x.content.includes("just answered")));
  assert.ok(friend.length > 0);
  for (const r of friend) assert.doesNotMatch(JSON.stringify(r.messages), /secret diary/);
  // Switched off, it keeps to itself.
  assert.equal((await chat({ ...meal, friends: false }, "What's the latest news on tomato prices?", { local: m.runtime, skills: box() }, [finder])).turns.length, 1);
});

test("asking a friend online, or one who reads private data, needs the user's OK", async () => {
  const m = model(() => "I can't look that up.");
  const cloud = { ...finder, provider: "cloud", model: "big" };
  const asked: string[] = [];
  const no = { local: m.runtime, skills: box(), confirm: async (a: { title: string; detail: string }) => (asked.push(`${a.title} ${a.detail}`), false) };
  const { turns } = await chat(meal, "What's the latest news on tomato prices?", no, [cloud]);
  assert.match(asked[0], /^Ask Finder\? .*online service/);
  assert.deepEqual(turns.map((t) => t.who), ["Meal planner", "Meal planner"], "the friend never ran");
  // Nobody there to ask: it isn't done.
  assert.equal((await chat(meal, "What's the latest news on tomato prices?", { local: m.runtime, skills: box() }, [cloud])).turns.length, 2);
  const reader = { ...finder, name: "Mailer", webSearch: false, connectors: ["gmail"] };
  const tools = { available: () => ["gmail" as const], run: async () => "[]" };
  asked.length = 0;
  await chat(meal, "Did I get an email from Sam about my order?", { ...no, tools }, [reader]);
  assert.match(asked[0], /^Ask Mailer\? Mailer can read your own data/);
  assert.equal(friendFor(meal, { id: "web" }, [cloud, finder], [LOCAL, CLOUD])!.provider, "local");
});

test("with a skill nobody has, it points to the store instead of guessing", async () => {
  const m = model(() => "ok");
  await chat(meal, "Will it rain in Paris tomorrow?", { local: m.runtime, skills: box() });
  assert.match(m.seen.at(-1)!.messages[0].content, /free skill "Weather"/);
});

test("a model with tool calling gets the skill and its friends as tools", async () => {
  const bodies: { tools: { function: { name: string } }[]; messages: { role: string; content: string }[] }[] = [];
  const big = { ...meal, id: "big", provider: "cloud", model: "big", skills: ["weather"] };
  const fetchImpl: FetchLike = async (url, init) => {
    if (!url.includes("cloud.example")) return service()(url);
    const body = JSON.parse(init!.body!) as (typeof bodies)[number];
    bodies.push(body);
    const call = (name: string, args: object) => ({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${bodies.length}`, function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: "tool_calls" }] });
    const say = (content: string) => ({ choices: [{ delta: { content }, finish_reason: "stop" }] });
    const reply = bodies.length === 1 ? call("skill_weather", { place: "Paris" }) : bodies.length === 2 ? call("ask_friend", { friend: "Finder", question: "Is the Louvre open?" }) : bodies.length === 3 ? say("Yes, until six.") : say("Go in the morning.");
    return new Response(`data: ${JSON.stringify(reply)}\n\ndata: [DONE]\n\n`, { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  const events: RunEvent[] = [];
  const friend = { ...finder, provider: "cloud", model: "big" };
  await runCrew({ agents: [big], friends: [friend], providers: [CLOUD], crew: { agentIds: ["big"], mode: "relay", rounds: 1 }, history: [{ id: "u", role: "user", text: "Plan my day in Paris", createdAt: 1 }] }, (e) => events.push(e), new AbortController().signal, fetchImpl, { skills: box() });
  assert.deepEqual(bodies[0].tools.map((t) => t.function.name), ["skill_weather", "ask_friend"]);
  assert.match(bodies[1].messages.at(-1)!.content, /Weather in Paris/);
  assert.match(bodies[3].messages.at(-1)!.content, /Finder answered:\nYes, until six\./);
  assert.equal(JSON.stringify(bodies[2].messages).includes("Plan my day"), false);
  assert.deepEqual(events.flatMap((e) => (e.type === "tool" ? [e.label] : [])), ["Weather: Paris", "Asked Finder: Is the Louvre open?"]);
  assert.equal(events.filter((e) => e.type === "turn_start").length, 1);
});

test("making a skill: blanks from the address, and what the answer holds", () => {
  assert.deepEqual(blanksIn("https://a.example/{city}/x?d={day}&k={key}&e={city}").map((b) => b.id), ["city", "day"]);
  const seen = lookInto({ ok: true, meta: { n: 2 }, trains: [{ to: "Rome", at: { time: "9:00" }, stops: ["A", "B"] }, { to: "Pisa" }] });
  assert.equal(seen.list, "trains");
  assert.deepEqual(seen.parts.map((p) => [p.path, p.sample]), [["to", "Rome"], ["at.time", "9:00"], ["stops", "A, B"]]);
  assert.deepEqual(lookInto({ price: 3, a: { b: "x" } }), { parts: [{ path: "price", sample: "3" }, { path: "a.b", sample: "x" }] });
  assert.equal(lookInto([{ a: 1 }]).list, "");
  assert.deepEqual(lookInto([1, 2]).parts, [{ path: ".", sample: "1" }]);
});

test("numbers, currencies and countries are read by the app, not by a model", () => {
  const money = (t: string) => readBlanks(starter("money"), t);
  assert.deepEqual(money("Convert 1,200.50 GBP to yen"), { amount: "1200.50", from: "GBP", to: "JPY" });
  assert.deepEqual(money("How many euros is 20 Canadian dollars?"), { amount: "20", from: "CAD", to: "EUR" });
  assert.deepEqual(money("$45 in €"), { amount: "45", from: "USD", to: "EUR" });
  assert.deepEqual(money("exchange rate for the euro"), { from: "EUR" });
  const land = (t: string) => readBlanks(starter("holidays"), t).country;
  assert.equal(land("When is the next public holiday in Australia?"), "AU");
  assert.equal(land("bank holidays in the UK"), "GB");
  assert.equal(land("is it a public holiday? no idea"), undefined);
  assert.deepEqual(piecesOf("Will it rain in New York tomorrow?", starter("weather")), ["New", "New York", "York"]);
  assert.deepEqual(piecesOf("Do I need an umbrella today?", starter("weather")), []);
});
