import assert from "node:assert/strict";
import { test } from "node:test";
import { blankAgent } from "../presets";
import { createResearchTools, withResearch } from "../research";
import type { Agent, Provider, RunEvent, RunRequest } from "../types";
import type { FetchLike } from "./adapter";
import { compactTurns, relevantPassages } from "./compact";
import type { LocalGenerateOptions, LocalRuntime } from "./local";
import { runCrew } from "./run";
import { fallbackQuery, parseAction, parseResults, planGrammar, sourcesFooter, stepGrammar } from "./scout";

const noFetch: FetchLike = async () => {
  throw new Error("no network in tests");
};

test("parseAction reads loose replies from models without a grammar", () => {
  const kinds = ["web", "paper", "wiki"] as const;
  assert.deepEqual(parseAction("WEB: tesla q3 2026 deliveries", [...kinds]), { type: "search", kind: "web", query: "tesla q3 2026 deliveries" });
  assert.deepEqual(parseAction('<think>hmm</think>\n**Papers**: "sleep and memory".', [...kinds]), {
    type: "search",
    kind: "paper",
    query: "sleep and memory",
  });
  assert.deepEqual(parseAction("Sure! READ [2]", [...kinds]), null);
  assert.deepEqual(parseAction("Sure!\nREAD [2]", [...kinds]), { type: "read", n: 2 });
  assert.deepEqual(parseAction("none", [...kinds]), { type: "none" });
  assert.deepEqual(parseAction("Enough.", [...kinds]), { type: "enough" });
  // A kind the agent doesn't have becomes one it does.
  assert.deepEqual(parseAction("WIKI: Ada Lovelace", ["web"]), { type: "search", kind: "web", query: "Ada Lovelace" });
  assert.equal(parseAction("I think we should look this up", [...kinds]), null);
});

test("grammars only offer what the agent can do", () => {
  assert.equal(planGrammar(["web"], true), 'root ::= "WEB: " q | "NONE"\nq ::= [^\\n"]{2,90}\n');
  assert.equal(planGrammar(["paper", "wiki"], false), 'root ::= "PAPERS: " q | "WIKI: " q\nq ::= [^\\n"]{2,90}\n');
  assert.match(stepGrammar(["web"], [1, 3]), /^root ::= "ENOUGH" \| "WEB: " q \| "READ " \("1" \| "3"\)\n/);
  assert.doesNotMatch(stepGrammar(["web"], []), /READ/);
});

test("fallbackQuery turns a message into search words", () => {
  assert.equal(fallbackQuery("What is the latest news about the James Webb telescope?"), "news james webb telescope");
});

test("parseResults reads web, paper and Wikipedia result lists", () => {
  const web = parseResults('Web results for "x":\n\n1. Title A\n   https://a.com/x\n   2026-01-02\n   Snippet a\n\n2. Title B\n   https://b.org/\n   Snippet b', "web");
  assert.deepEqual(web.map((r) => [r.title, r.url]), [["Title A", "https://a.com/x"], ["Title B", "https://b.org/"]]);
  assert.match(web[0].snippet, /Snippet a/);
  const papers = parseResults(
    "2 papers match:\n\n1. Deep sleep (2020)\n   A. B · Nature · cited 5×\n   https://doi.org/10.1/x\n   id: W123\n   Abstract: Sleep helps.",
    "paper",
  );
  assert.equal(papers[0].id, "W123");
  assert.match(papers[0].snippet, /Sleep helps/);
});

test("relevantPassages keeps the parts that match the question", () => {
  const filler = "Unrelated filler sentence about gardening tools and weather. ".repeat(80);
  const page = `Intro to the company.\n\n${filler}In Q3 2026 Tesla delivered 512,000 vehicles, a record. ${filler}`;
  const out = relevantPassages(page, "tesla q3 deliveries", 900);
  assert.ok(out.length <= 900);
  assert.match(out, /512,000 vehicles/);
  assert.match(out, /^Intro to the company/);
});

test("compactTurns summarises old turns once and extends the summary later", async () => {
  const long = (n: number) => `Message ${n}: ${"words ".repeat(120)}`;
  const turns = Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), content: long(i) }));
  turns.push({ role: "user", content: "Latest question?" });
  const inputs: string[] = [];
  const summarize = async (text: string) => {
    inputs.push(text);
    return `S${inputs.length}`;
  };
  const a = await compactTurns(turns, 3000, summarize);
  assert.equal(a.compacted, true);
  assert.match(a.turns[0].content, /^\(Summary of the earlier conversation\)\nS1/);
  assert.equal(a.turns[a.turns.length - 1].content, "Latest question?");
  assert.ok(a.turns.reduce((n, t) => n + t.content.length, 0) <= 3000);
  assert.equal(a.turns[0].role, "user");

  // Same conversation again: cached, no new summary.
  await compactTurns(turns, 3000, summarize);
  assert.equal(inputs.length, 1);

  // Two more turns: the cached summary is extended rather than redone.
  const more = [...turns.slice(0, -1), { role: "user" as const, content: long(8) }, { role: "assistant" as const, content: long(9) }, { role: "user" as const, content: "Next?" }];
  const b = await compactTurns(more, 3000, summarize);
  assert.equal(inputs.length, 2);
  assert.match(inputs[1], /^Earlier summary:\nS1/);
  assert.match(b.turns[0].content, /S2/);

  // Fits already: untouched.
  const small = await compactTurns([{ role: "user", content: "hi" }], 3000, summarize);
  assert.equal(small.compacted, false);
});

test("sourcesFooter lists cited sources as links", () => {
  const sources = [
    { n: 1, kind: "web" as const, title: "A [x]", url: "https://a.com", snippet: "" },
    { n: 2, kind: "paper" as const, title: "B", id: "W9", snippet: "" },
  ];
  assert.equal(sourcesFooter(sources, "See [2]."), "\n\n**Sources**\n[2] [B](https://openalex.org/W9)");
  assert.equal(sourcesFooter(sources, "See [result 2]."), "\n\n**Sources**\n[2] [B](https://openalex.org/W9)");
  assert.match(sourcesFooter(sources, "No citations"), /\[1\] \[A x\]\(https:\/\/a\.com\)/);
});

// ---- end to end ---------------------------------------------------------------------------

/** A scripted on-device model: answers planning steps by grammar, then the final reply. */
function scriptedRuntime(script: (o: LocalGenerateOptions) => string, grammar = true) {
  const calls: LocalGenerateOptions[] = [];
  const runtime: LocalRuntime = {
    grammar,
    async generate(o) {
      calls.push(o);
      o.onText(script(o));
      return { inputTokens: 10, outputTokens: 5 };
    },
  };
  return { runtime, calls };
}

function researchHost(log: string[]) {
  return withResearch(undefined, async (name, input) => {
    log.push(`${name} ${JSON.stringify(input)}`);
    if (name === "web_search") {
      return 'Web results for "q":\n\n1. Tesla Q3 report\n   https://ir.tesla.com/q3\n   Tesla delivered 512,000 cars.\n\n2. Other\n   https://news.example.com/a\n   Something else.';
    }
    if (name === "web_read") return `Tesla Q3 report\nhttps://ir.tesla.com/q3\n\n${"Filler. ".repeat(500)}Deliveries reached 512,000 in Q3 2026.`;
    throw new Error(`unexpected ${name}`);
  });
}

const localProvider: Provider = { id: "local", name: "On this device", kind: "local", baseUrl: "", apiKey: "" };
const localAgent = (id: string, extra: Partial<Agent> = {}): Agent => ({
  ...blankAgent(id),
  name: id,
  provider: "local",
  model: "Llama-3.2-1B-Instruct-Q4_K_M.gguf",
  webSearch: true,
  ...extra,
});
const ask = (agents: Agent[], text = "How many cars did Tesla deliver in Q3 2026?"): RunRequest => ({
  agents,
  providers: [localProvider],
  crew: { agentIds: agents.map((a) => a.id), mode: "relay", rounds: 1 },
  history: [{ id: "u", role: "user", text, createdAt: 0 }],
});

test("a local agent searches, reads a page and cites it, step by step", async () => {
  const log: string[] = [];
  const { runtime, calls } = scriptedRuntime((o) => {
    if (o.grammar?.includes('"NONE"')) return "WEB: tesla q3 2026 deliveries";
    if (o.grammar?.includes("READ")) return log.some((l) => l.startsWith("web_read")) ? "ENOUGH" : "READ 1";
    if (o.grammar) return "ENOUGH";
    return "Tesla delivered 512,000 cars in Q3 2026 [1].";
  });
  const events: RunEvent[] = [];
  await runCrew(ask([localAgent("a")]), (e) => events.push(e), new AbortController().signal, noFetch, {
    tools: researchHost(log),
    local: runtime,
  });

  assert.deepEqual(log, ['web_search {"query":"tesla q3 2026 deliveries","max":5}', 'web_read {"url":"https://ir.tesla.com/q3"}']);
  const tools = events.filter((e) => e.type === "tool").map((e) => (e as { label: string }).label);
  assert.equal(tools.length, 2);
  const text = events.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join("");
  assert.match(text, /512,000 cars in Q3 2026 \[1\]\.\n\n\*\*Sources\*\*\n\[1\] \[Tesla Q3 report\]\(https:\/\/ir\.tesla\.com\/q3\)$/);

  // Planning steps are short, greedy and grammar-bound; the answer is not.
  const planning = calls.filter((c) => c.grammar);
  assert.equal(planning.length, 3);
  assert.ok(planning.every((c) => c.temperature === 0 && (c.maxTokens ?? 0) <= 40));
  const final = calls[calls.length - 1];
  assert.equal(final.grammar, undefined);
  assert.match(final.messages[0].content, /## Live search results\n\[1\] Tesla Q3 report \(ir\.tesla\.com\), date unknown\n[\s\S]*Deliveries reached 512,000 in Q3 2026\.\n\n\[2\] Other/);
  assert.ok(final.messages[0].content.length < 9000);
});

test("without a grammar, an unusable plan falls back to searching the user's words", async () => {
  const log: string[] = [];
  const { runtime } = scriptedRuntime((o) => (o.grammar ? "Let me think about that…" : "Answer [1]."), false);
  await runCrew(ask([localAgent("a")]), () => {}, new AbortController().signal, noFetch, { tools: researchHost(log), local: runtime });
  assert.equal(log[0], 'web_search {"query":"many cars tesla deliver q3 2026","max":5}');
  // Then it reads the best result once and answers.
  assert.equal(log[1], 'web_read {"url":"https://ir.tesla.com/q3"}');
  assert.equal(log.length, 2);
});

test("NONE skips research for small talk", async () => {
  const log: string[] = [];
  const { runtime, calls } = scriptedRuntime((o) => (o.grammar ? "NONE" : "Hi there!"));
  const events: RunEvent[] = [];
  await runCrew(ask([localAgent("a")], "hello, how are you doing today?"), (e) => events.push(e), new AbortController().signal, noFetch, {
    tools: researchHost(log),
    local: runtime,
  });
  assert.equal(log.length, 0);
  // Small talk is settled in code: the only call is the reply itself.
  assert.equal(calls.length, 1);
  const text = events.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join("");
  assert.equal(text, "Hi there!");
});

test("a blocked page falls back to the next result and keeps its preview", async () => {
  const log: string[] = [];
  const tools = withResearch(undefined, async (name, input) => {
    log.push(name === "web_read" ? (input as { url: string }).url : name);
    if (name === "web_search") return 'Web results for "q":\n\n1. Blocked\n   https://blocked.example/a\n   2026-12-01\n   Preview text.\n\n2. Open\n   https://open.example/b\n   Other.';
    if (/blocked/.test((input as { url: string }).url)) throw new Error("Tavily error 403");
    return "Open\nhttps://open.example/b\nPublished: 2026-12-10\n\nThe answer is 42.";
  });
  const { runtime, calls } = scriptedRuntime((o) =>
    o.grammar?.includes("ENOUGH") ? (log.length > 2 ? "ENOUGH" : "READ 1") : o.grammar ? "WEB: tesla deliveries" : "42 [2].\n\n**Sources**\n[1] made up",
  );
  const events: RunEvent[] = [];
  await runCrew(ask([localAgent("a")]), (e) => events.push(e), new AbortController().signal, noFetch, { tools, local: runtime });
  assert.deepEqual(log, ["web_search", "https://blocked.example/a", "https://open.example/b"]);
  const system = calls[calls.length - 1].messages[0].content;
  assert.match(system, /Preview text\./);
  assert.match(system, /open\.example\), Dec 10, 2026/);
  assert.doesNotMatch(system, /Tavily/);
  const text = events.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join("");
  assert.equal(text.match(/Sources/g)?.length, 1);
  assert.match(text, /\[2\] \[Open\]\(https:\/\/open\.example\/b\)$/);
});

test("a price question is answered from a live quote, without a web search", async () => {
  const log: string[] = [];
  const tools = withResearch(undefined, async (name, input) => {
    log.push(`${name} ${JSON.stringify(input)}`);
    return "Anthropic, PBC (ANT) stock price, NasdaqGS:\nPrice: 148.50 USD\nSource: https://finance.yahoo.com/quote/ANT";
  });
  const { runtime, calls } = scriptedRuntime((o) => (o.grammar ? "WEB: ant stock price" : "$148.50 [1]."));
  await runCrew(ask([localAgent("a", { model: "Qwen3-1.7B-Q4_K_M.gguf" })], "Find the stock price for ant stock"), () => {}, new AbortController().signal, noFetch, { tools, local: runtime });
  assert.deepEqual(log, ['stock_quote {"query":"ant"}']);
  assert.match(calls[1].messages[0].content, /Price: 148\.50 USD/);
  // Qwen3 must be allowed its empty think block, or it answers NONE to everything.
  assert.equal(calls[0].grammar, 'root ::= "<think>\\n\\n</think>\\n\\n" ("WEB: " q)\nq ::= [^\\n"]{2,90}\n');
});

test("asking for a search while it's off says how to turn it on", async () => {
  const { runtime, calls } = scriptedRuntime(() => "ok");
  await runCrew(ask([localAgent("a", { webSearch: false })], "do a web search for cats"), () => {}, new AbortController().signal, noFetch, { tools: researchHost([]), local: runtime });
  assert.match(calls[0].messages[0].content, /Team → a → Edit → Search the web/);
});

test("a scout goes first and the rest of the crew uses its sources", async () => {
  const log: string[] = [];
  const { runtime, calls } = scriptedRuntime((o) => {
    if (o.grammar?.includes("NONE")) throw new Error("scouts always search; others shouldn't plan");
    if (o.grammar?.startsWith('root ::= "WEB: "')) return "WEB: tesla q3 deliveries";
    if (o.grammar) return "ENOUGH";
    return o.messages[0].content.includes("Live search results") ? "Found it [1]." : "Building on the scout's findings.";
  });
  const scout = localAgent("scout", { scout: true });
  const writer = localAgent("writer");
  const events: RunEvent[] = [];
  // The writer is listed first, but the scout still answers first.
  await runCrew(ask([writer, scout]), (e) => events.push(e), new AbortController().signal, noFetch, { tools: researchHost(log), local: runtime });
  const order = events.filter((e) => e.type === "turn_start").map((e) => (e as { agentName: string }).agentName);
  assert.deepEqual(order, ["scout", "writer"]);
  assert.equal(log.filter((l) => l.startsWith("web_search")).length, 1);
  // The writer saw the scout's sources in its transcript.
  const writerFinal = calls[calls.length - 1];
  assert.match(JSON.stringify(writerFinal.messages), /\*\*Sources\*\*/);
});

test("long chats are compacted to fit a small model", async () => {
  const { runtime, calls } = scriptedRuntime((o) => (o.messages[0].content.startsWith("Summarize") ? "Earlier: they discussed gardening." : "ok"));
  const history = Array.from({ length: 30 }, (_, i) => ({
    id: `m${i}`,
    role: i % 2 ? ("agent" as const) : ("user" as const),
    agentId: i % 2 ? "a" : undefined,
    text: `Turn ${i}: ${"gardening chat ".repeat(60)}`,
    createdAt: i,
  }));
  history.push({ id: "last", role: "user", text: "So what should I plant?", createdAt: 99, agentId: undefined });
  const agent = localAgent("a", { webSearch: false });
  await runCrew({ ...ask([agent]), history }, () => {}, new AbortController().signal, noFetch, { local: runtime });
  assert.equal(calls.length, 2);
  const final = calls[1];
  const size = final.messages.reduce((n, m) => n + m.content.length, 0);
  assert.ok(size < 4096 * 3.2, `prompt is ${size} chars`);
  assert.match(final.messages[1].content, /Summary of the earlier conversation\)\nEarlier: they discussed gardening\./);
  assert.match(final.messages[final.messages.length - 1].content, /So what should I plant\?$/);
});

test("a stuck lookup doesn't stop the reply, and Stop ends one at once", { timeout: 5000 }, async () => {
  const silent = (() => new Promise(() => {})) as never;
  const { runtime } = scriptedRuntime((o) => (o.grammar ? "WEB: ant stock price" : "I couldn't look that up."));
  const request = { ...ask([localAgent("a")]), history: [{ id: "u", role: "user" as const, text: "Ehat is the price of ant stock?", createdAt: 1 }] };
  const host = (timeLimitMs: number) =>
    withResearch(undefined, createResearchTools({ fetch: silent, config: () => ({ search: "tavily" as const }), native: true, timeLimitMs }));

  const events: RunEvent[] = [];
  await runCrew(request, (e) => events.push(e), new AbortController().signal, noFetch, { tools: host(30), local: runtime });
  assert.ok(events.some((e) => e.type === "status" && e.text === "Checking the stock price of ant"));
  assert.match(events.map((e) => (e.type === "text" ? e.text : "")).join(""), /couldn't look/);

  const stopper = new AbortController();
  const stopped: RunEvent[] = [];
  await runCrew(
    request,
    (e) => {
      stopped.push(e);
      if (e.type === "status" && e.text.startsWith("Checking")) setTimeout(() => stopper.abort(), 10);
    },
    stopper.signal,
    noFetch,
    { tools: host(60_000), local: runtime },
  );
  assert.ok(!stopped.some((e) => e.type === "text"));
});
