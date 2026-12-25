import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createResearchTools, type ResearchConfig, type ResearchRunner, withResearch } from "./research";
import { forgetPosts, xCost, xQuery } from "./xsearch";
import { postsShown, readPosts, showPosts, WHICH_POSTS, xAsk } from "./engine/xposts";
import { runCrew } from "./engine/run";
import { chainTopic } from "./engine/chain";
import type { LocalRuntime } from "./engine/local";
import type { Agent, RunEvent } from "./types";

beforeEach(forgetPosts);
const ask = (text: string) => xAsk([{ role: "user", text }]);

test("requests for posts on X are understood in code", () => {
  const cases: [string, string, number, number][] = [
    ["Find the top 10 posts on X about AI agents", "AI agents", 10, 7],
    ["top 5 tweets about home batteries today", "home batteries", 5, 1],
    ["What are people saying on X about the new iPhone?", "new iPhone", 10, 7],
    ["Search X for solid state batteries", "solid state batteries", 10, 7],
    ["show me the best twitter threads on creatine", "creatine", 10, 7],
    ["What's trending on X about Formula 1 and summarize it", "Formula 1", 10, 7],
    ["Make a list of the most popular posts on X related to local LLMs", "local LLMs", 10, 7],
    ["Latest posts from @nasa on X about the moon", "moon from:nasa", 10, 7],
  ];
  for (const [text, query, max, days] of cases) assert.deepEqual(ask(text), { query, max, days }, text);
});

test("other messages with an x in them are left alone", () => {
  for (const text of [
    "Write a tweet about my new bakery",
    "Post this on X",
    "Make a tweet about batteries",
    "Solve for x: 3x + 2 = 8",
    "What does the number of people on X-ray lists mean?",
    "Which points are on x axis when people plot this?",
    "Who owns Twitter now?",
    "Any new messages in my X DMs? Check my dms on X",
    "Tell me about creatine",
  ])
    assert.equal(ask(text), null, text);
});

test("follow-ups keep the kind of list", () => {
  const chat = (...lines: string[]) => lines.map((text, i) => ({ role: i % 2 ? ("agent" as const) : ("user" as const), text }));
  assert.deepEqual(xAsk(chat("top 5 posts on X about solar panels", "…", "what about heat pumps?")), { query: "heat pumps", max: 5, days: 7 });
  assert.equal(ask("Show me the top posts on X")!.query, "");
  assert.deepEqual(xAsk(chat("Show me the top 3 posts on X", WHICH_POSTS, "Home batteries")), { query: "Home batteries", max: 3, days: 7 });
  assert.equal(xAsk(chat("top 5 posts on X about solar panels", "…", "thanks!")), null);
});

test("queries are made safe for X", () => {
  assert.equal(xQuery("AI agents?"), "AI agents -is:retweet -is:reply");
  assert.equal(xQuery('“home battery" min_faves:100'), '"home battery" -is:retweet -is:reply');
  assert.equal(xQuery("solar OR wind"), "(solar OR wind) -is:retweet -is:reply");
  assert.equal(xQuery("moon from:nasa"), "moon from:nasa -is:retweet");
  assert.equal(xQuery('one "two'), "one two -is:retweet -is:reply");
});

const post = (id: string, text: string, likes: number, reposts = 0) => ({
  id, text, author_id: `u${id}`, created_at: "2026-12-24T10:00:00.000Z", public_metrics: { like_count: likes, retweet_count: reposts, reply_count: 1, quote_count: 0 },
});
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) }) as unknown as Response;
const tavily = { results: [{ title: "Ann on X", url: "https://x.com/ann/status/1", content: "Agents are great" }, { title: "Profile", url: "https://x.com/ann", content: "bio" }] };

function setup(cfg: Partial<ResearchConfig>, x: (url: URL) => Response) {
  const calls: URL[] = [];
  const bodies: string[] = [];
  let used: string | null = null;
  const run: ResearchRunner = createResearchTools({
    native: true,
    config: () => ({ search: "tavily", ...cfg }),
    xMeter: { get: () => used, set: (v) => void (used = v) },
    fetch: (async (url: string, init?: { body?: string }) => {
      const u = new URL(url);
      calls.push(u);
      if (u.hostname === "api.tavily.com") return bodies.push(init?.body ?? ""), reply(tavily);
      return x(u);
    }) as never,
  });
  return { run, calls, bodies, used: () => used };
}

test("with a token, posts are ranked by reactions and only the winners' names are bought", async () => {
  const posts = [post("1", "Quiet", 2), post("2", "Loved &amp; shared https://t.co/abc", 50, 100), post("3", "Liked", 120), post("4", "Liked", 90)];
  const { run, calls, used } = setup({ xToken: "t" }, (u) => (u.pathname === "/2/users" ? reply({ data: [{ id: "u2", username: "bob" }] }) : reply({ data: posts })));
  const out = await run("x_search", { query: "AI agents", max: 2 });
  const { posts: list, intro } = readPosts(out);
  assert.match(intro, /^Top posts on X about "AI agents"/);
  // "Liked" was posted twice and counts once.
  assert.deepEqual(list.map((p) => [p.text, p.url]), [["Loved & shared", "https://x.com/bob/status/2"], ["Liked", "https://x.com/i/status/3"]]);
  assert.equal(list[0].about, "@bob · 2026-12-24 · 50 likes · 100 reposts · 1 reply");
  assert.equal(calls[0].searchParams.get("max_results"), "30");
  assert.equal(calls[1].searchParams.get("ids"), "u2,u3");
  assert.match(used()!, / 1$/);
  // The same question again is answered from memory.
  await run("x_search", { query: "ai agents", max: 2 });
  assert.equal(calls.length, 2);
  assert.match(showPosts("AI agents", readPosts(out)), /^\*\*Top posts on X about AI agents\*\*\n\n1\. Loved & shared {2}\n {3}\*@bob/);
});

test("X's new field names are tried when the old ones are refused", async () => {
  const { run, calls } = setup({ xToken: "t" }, (u) => (u.searchParams.has("tweet.fields") ? reply({}, 400) : reply({ data: u.pathname === "/2/users" ? [] : [post("1", "Hi there", 2)] })));
  assert.match(await run("x_search", { query: "greetings" }), /Hi there/);
  assert.ok(calls[1].searchParams.get("post.fields")?.includes("note_post"));
});

test("without a token, or when X says no, a web search limited to x.com stands in and says so", async () => {
  const free = setup({}, () => assert.fail("X must not be asked") as never);
  const out = await free.run("x_search", { query: "AI agents" });
  assert.match(out, /no particular order.*add an X token/s);
  assert.deepEqual(readPosts(out).posts.map((p) => p.url), ["https://x.com/ann/status/1"]);
  assert.deepEqual(JSON.parse(free.bodies[0]).include_domains, ["x.com"]);
  for (const [status, says] of [[401, /rejected the token/], [402, /credits are used up/], [429, /limiting/]] as const) {
    forgetPosts();
    const { run } = setup({ xToken: "t" }, () => reply({}, status));
    assert.match(await run("x_search", { query: "AI agents" }), says);
  }
});

test("the daily limit holds, and an unreachable X isn't counted", async () => {
  const { run, calls } = setup({ xToken: "t", xPerDay: 1 }, (u) => reply({ data: u.pathname === "/2/users" ? [] : [post("1", "Hi", 2)] }));
  await run("x_search", { query: "one" });
  const before = calls.filter((c) => c.hostname === "api.x.com").length;
  assert.match(await run("x_search", { query: "two" }), /limit of 1 X searches a day/);
  assert.equal(calls.filter((c) => c.hostname === "api.x.com").length, before);
  const off = setup({ xToken: "t" }, () => { throw new TypeError("Failed to fetch"); });
  assert.match(await off.run("x_search", { query: "three" }), /couldn't be reached/);
  assert.match(off.used()!, / 0$/);
  assert.equal(xCost({}).toFixed(2), "0.25");
});

// ---- in a crew of small models

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, avatar: "", color: "", model: "m", provider: "local", systemPrompt: `You are ${id}.`, effort: "low", webSearch: true, ...extra }) as Agent;
async function crew(mode: string, agents: Agent[], text: string) {
  const prompts: string[] = [];
  const events: RunEvent[] = [];
  const local: LocalRuntime = {
    generate: async (o: { messages: { content: string }[]; onText?: (t: string) => void }) => {
      prompts.push(o.messages.map((m) => m.content).join("\n"));
      o.onText?.("They agree.");
      return { inputTokens: 1, outputTokens: 1 };
    },
  } as never;
  const searches: unknown[] = [];
  const tools = withResearch(undefined, async (name, input) => {
    assert.equal(name, "x_search");
    searches.push(input);
    return 'Top posts on X about "AI agents", by likes, reposts and replies:\nPicked from the 30.\n\n1. Agents rule\n   https://x.com/ann/status/1\n   @ann · 9 likes';
  });
  const request = { crew: { id: "c", name: "c", mode, agentIds: agents.map((a) => a.id), rounds: 1 }, agents, providers: [{ id: "local", name: "Local", kind: "local", baseUrl: "", models: [] }], history: [{ id: "u", role: "user", text, createdAt: 1 }] };
  await runCrew(request as never, (e) => events.push(e), new AbortController().signal, (async () => assert.fail("no network")) as never, { tools, local });
  const started = events.flatMap((e) => (e.type === "turn_start" ? [e] : []));
  const said = started.map((s) => [s.agentName, events.flatMap((e) => (e.type === "text" && e.turnId === s.turnId ? [e.text] : [])).join("")] as const);
  return { said, prompts, searches, errors: events.filter((e) => e.type === "error") };
}

test("the app writes the list, and the small model only sums it up", async () => {
  const r = await crew("parallel", [agent("Bit")], "Top 10 posts on X about AI agents");
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.searches, [{ query: "AI agents", max: 10, recent_days: 7 }]);
  assert.match(r.said[0][1], /1\. Agents rule {2}\n.*\[Open\]\(https:\/\/x\.com\/ann\/status\/1\)[\s\S]*They agree\.$/);
  assert.equal(r.prompts.length, 1);
});

test("in a round table the list is shown once", async () => {
  const r = await crew("roundtable", [agent("Bit"), agent("Skeptic")], "Top 10 posts on X about AI agents");
  assert.equal(r.searches.length, 1);
  assert.equal(r.said[1][1], "They agree.");
  assert.ok(postsShown([{ role: "user", text: "" }, { role: "agent", text: r.said[0][1] }]));
});

test("a helper chain hands posts on X to whoever searches", async () => {
  const r = await crew("chain", [agent("Bit"), agent("Researcher"), agent("Skeptic")], "Top 10 posts on X about AI agents");
  assert.deepEqual(r.said.map(([n]) => n), ["Bit", "Researcher"]);
  assert.match(r.said[1][1], /Agents rule/);
  assert.notEqual(chainTopic([{ role: "user", text: "Tell me about AI agents" }]), null);
});

test("without web search the agent says what to switch on", async () => {
  const r = await crew("parallel", [agent("Bit", { webSearch: false })], "Top 10 posts on X about AI agents");
  assert.match(r.said[0][1], /Search the web/);
  assert.equal(r.searches.length, 0);
});
