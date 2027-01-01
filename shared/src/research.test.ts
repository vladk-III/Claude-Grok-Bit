import assert from "node:assert/strict";
import { test } from "node:test";
import { runCrew } from "./engine/run";
import type { FetchLike } from "./engine/adapter";
import { blankAgent } from "./presets";
import {
  abstractOf,
  checkReadable,
  createResearchTools,
  htmlToText,
  parseResearchConfig,
  publishedDate,
  withResearch,
  workKey,
  type ResearchConfig,
} from "./research";
import type { Provider, RunRequest } from "./types";

interface Call {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

function fakeFetch(calls: Call[], reply: (url: string) => { status?: number; json?: unknown; text?: string }): FetchLike {
  return async (url, init) => {
    calls.push({ url, method: init?.method, headers: init?.headers, body: init?.body });
    const r = reply(url);
    const text = r.text ?? JSON.stringify(r.json ?? {});
    return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, text: async () => text, json: async () => JSON.parse(text), body: null };
  };
}

const tools = (fetch: FetchLike, cfg: ResearchConfig = { search: "tavily" }, native = false) =>
  createResearchTools({ fetch, config: () => cfg, native });

test("web_search uses keyless Tavily by default and formats results", async () => {
  const calls: Call[] = [];
  const run = tools(
    fakeFetch(calls, () => ({
      json: { results: [{ title: "Thingkin", url: "https://example.com/a", content: "A crew of agents." }] },
    })),
  );
  const out = await run("web_search", { query: "crewbit", recent_days: 3 });
  assert.equal(calls[0].url, "https://api.tavily.com/search");
  assert.equal(calls[0].headers!["X-Tavily-Access-Mode"], "keyless");
  assert.deepEqual(JSON.parse(calls[0].body!), { query: "crewbit", max_results: 6, search_depth: "basic", time_range: "week" });
  assert.match(out, /1\. Thingkin\n {3}https:\/\/example\.com\/a/);
});

test("web_search: Tavily with a key, Serper, and Brave only outside the browser", async () => {
  const calls: Call[] = [];
  await tools(fakeFetch(calls, () => ({ json: { results: [] } })), { search: "tavily", tavilyKey: "tvly-x" })("web_search", { query: "q" });
  assert.equal(calls[0].headers!.Authorization, "Bearer tvly-x");

  const out = await tools(
    fakeFetch(calls, () => ({ json: { organic: [{ title: "G", link: "https://g.example/x", snippet: "s" }], answerBox: { answer: "42" } } })),
    { search: "serper", serperKey: "k" },
  )("web_search", { query: "q" });
  assert.equal(calls[1].url, "https://google.serper.dev/search");
  assert.equal(calls[1].headers!["X-API-KEY"], "k");
  assert.match(out, /Quick answer: 42/);

  await assert.rejects(
    tools(fakeFetch(calls, () => ({ json: {} })), { search: "brave", braveKey: "b" })("web_search", { query: "q" }),
    /phone app/,
  );
});

test("keyless Tavily rate limit explains how to fix it", async () => {
  await assert.rejects(tools(fakeFetch([], () => ({ status: 429, text: "{}" })))("web_search", { query: "q" }), /free Tavily key/);
});

test("web_read only opens public links already seen", () => {
  const seen = new Set<string>();
  const ctx = { conversation: "Look at https://example.com/page." };
  assert.equal(checkReadable("https://example.com/page", ctx, seen), "https://example.com/page");
  assert.throws(() => checkReadable("https://evil.example/?d=secret", ctx, seen), /already appear/);
  assert.throws(() => checkReadable("http://192.168.1.1/admin", { conversation: "http://192.168.1.1/admin" }, seen), /private/);
  assert.throws(() => checkReadable("http://localhost:8080/", { conversation: "http://localhost:8080/" }, seen), /private/);
  assert.throws(() => checkReadable("file:///etc/passwd", ctx, seen), /http/);
});

test("web_read can open links from earlier search results; native reads pages directly", async () => {
  const calls: Call[] = [];
  const html = `<html><head><title>Hi &amp; bye</title></head><body><nav>menu</nav><main><h1>Title</h1><p>${"Real content. ".repeat(40)}</p><script>x()</script></main></body></html>`;
  const run = tools(
    fakeFetch(calls, (url) =>
      url.includes("tavily") ? { json: { results: [{ title: "P", url: "https://site.example/p", content: "c" }] } } : { text: html },
    ),
    { search: "tavily" },
    true,
  );
  await run("web_search", { query: "q" });
  const out = await run("web_read", { url: "https://site.example/p" });
  assert.equal(calls[1].url, "https://site.example/p");
  assert.match(out, /^Hi & bye\nhttps:\/\/site\.example\/p/);
  assert.match(out, /## Title/);
  assert.doesNotMatch(out, /menu|x\(\)/);
});

test("web_read in the browser goes through Tavily extract and pages long text", async () => {
  const calls: Call[] = [];
  const long = "x".repeat(25_000);
  const run = tools(fakeFetch(calls, () => ({ json: { results: [{ raw_content: long }] } })));
  const out = await run("web_read", { url: "https://a.example/doc.pdf" }, { conversation: "see https://a.example/doc.pdf" });
  assert.equal(calls[0].url, "https://api.tavily.com/extract");
  assert.match(out, /Call again with offset 20000/);
});

test("papers_search builds an OpenAlex query and rebuilds abstracts", async () => {
  const calls: Call[] = [];
  const run = tools(
    fakeFetch(calls, () => ({
      json: {
        meta: { count: 1 },
        results: [
          {
            id: "https://openalex.org/W1",
            title: "Phones as a cluster",
            publication_year: 2025,
            cited_by_count: 7,
            doi: "https://doi.org/10.1/x",
            authorships: [{ author: { display_name: "A. Author" } }],
            open_access: { is_oa: true, oa_url: "https://arxiv.org/pdf/1" },
            abstract_inverted_index: { Phones: [0], cooperate: [1] },
          },
        ],
      },
    })),
    { search: "tavily", openalexKey: "ok" },
  );
  const out = await run("papers_search", { query: "phone llm", from_year: 2024, open_access_only: true, sort: "citations" });
  const u = new URL(calls[0].url);
  assert.equal(u.pathname, "/works");
  assert.equal(u.searchParams.get("filter"), "from_publication_date:2024-01-01,is_oa:true");
  assert.equal(u.searchParams.get("sort"), "cited_by_count:desc");
  assert.equal(u.searchParams.get("api_key"), "ok");
  assert.match(out, /Phones as a cluster \(2025\)/);
  assert.match(out, /Abstract: Phones cooperate/);
  assert.match(out, /id: W1/);
});

test("paper ids, abstracts and config parsing", () => {
  assert.equal(workKey("https://openalex.org/W2741809807"), "W2741809807");
  assert.equal(workKey("https://doi.org/10.1038/nature12373"), "doi:10.1038/nature12373");
  assert.throws(() => workKey("hello"), /OpenAlex id/);
  assert.equal(abstractOf({ abstract_inverted_index: { world: [1], Hello: [0] } }), "Hello world");
  assert.equal(parseResearchConfig("{bad").search, "tavily");
  assert.equal(parseResearchConfig('{"search":"serper","serperKey":"k"}').serperKey, "k");
  assert.equal(htmlToText("<p>a&nbsp;b</p><p>c</p>").text, "a b\nc");
});

test("wikipedia_read returns the article with its link", async () => {
  const calls: Call[] = [];
  const run = tools(fakeFetch(calls, () => ({ json: { query: { pages: [{ title: "Mesh networking", extract: "A mesh network..." }] } } })));
  const out = await run("wikipedia_read", { title: "Mesh networking" });
  assert.match(calls[0].url, /^https:\/\/en\.wikipedia\.org\/w\/api\.php\?.*origin=\*/);
  assert.match(out, /Mesh networking\nhttps:\/\/en\.wikipedia\.org\/wiki\/Mesh_networking\n\nA mesh network/);
});

test("Search the web: tools for non-Claude agents, Claude's own search for Claude", async () => {
  const host = withResearch(undefined, async () => "ok");
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    bodies.push({ url, ...JSON.parse(init!.body!) });
    const text = `data: ${JSON.stringify({ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(text));
        c.close();
      },
    });
    return new Response(body, { status: 200 });
  };
  const provider: Provider = { id: "p", name: "Test", kind: "openai-compatible", baseUrl: "https://x/v1", apiKey: "k" };
  const agent = { ...blankAgent("a"), provider: "p", webSearch: true, connectors: ["research"] };
  const req: RunRequest = {
    agents: [agent],
    providers: [provider],
    crew: { agentIds: ["a"], mode: "relay", rounds: 1 },
    history: [{ id: "u", role: "user", text: "hi", createdAt: 0 }],
  };
  await runCrew(req, () => {}, new AbortController().signal, fetchImpl, { tools: host });
  const names = (bodies[0].tools as { function: { name: string } }[]).map((t) => t.function.name).sort();
  assert.deepEqual(names, ["paper_details", "papers_search", "stock_quote", "web_read", "web_search", "wikipedia_read", "wikipedia_search", "x_search"]);
});

test("stock_quote reads Yahoo Finance, or Finnhub with a key", async () => {
  const calls: Call[] = [];
  const yahoo = fakeFetch(calls, (url) =>
    url.includes("/search?")
      ? { json: { quotes: [{ symbol: "ANT", longname: "Anthropic, PBC", quoteType: "EQUITY" }, { symbol: "ANTD", longname: "Bear ETF", quoteType: "ETF" }] } }
      : {
          json: {
            chart: {
              result: [
                { meta: { currency: "USD", fullExchangeName: "NasdaqGS", longName: "Anthropic, PBC", regularMarketPrice: 148.5, regularMarketTime: 1797886801, chartPreviousClose: 155.07, regularMarketDayHigh: 150.709, regularMarketDayLow: 136.66, gmtoffset: -18000, timezone: "EST", currentTradingPeriod: { regular: { start: 1, end: 2 } } } },
              ],
            },
          },
        },
  );
  const out = await tools(yahoo, { search: "tavily" }, true)("stock_quote", { query: "ant" });
  assert.match(out, /^Anthropic, PBC \(ANT\) stock price, NasdaqGS:\nPrice: 148\.50 USD\nChange: down 4\.24%, or 6\.57 USD, from the previous close of 155\.07 USD/);
  assert.match(out, /As of: Mon, 21 Dec 2026 16:00 EST \(market closed now/);
  assert.match(out, /Other matches: ANTD \(Bear ETF\)\nSource: https:\/\/finance\.yahoo\.com\/quote\/ANT$/);

  // Browsers can't reach Yahoo, so the web app needs a key.
  await assert.rejects(tools(yahoo)("stock_quote", { query: "ant" }), /Finnhub key/);
  const finnhub = fakeFetch(calls, (url) => (url.includes("/search?") ? { json: { result: [{ symbol: "AAPL", description: "APPLE INC" }] } } : { json: { c: 342.01, pc: 337.76, h: 343, l: 336, t: 1797886801 } }));
  const f = await tools(finnhub, { search: "tavily", finnhubKey: "k" })("stock_quote", { query: "apple" });
  assert.match(f, /APPLE INC \(AAPL\) stock price:\nPrice: 342\.01 USD\nChange: up 1\.26%, or 4\.25 USD/);
  assert.match(f, /As of: Mon, 21 Dec 2026 21:00 UTC/);
});

test("publishedDate reads the date a page declares", () => {
  assert.equal(publishedDate('<meta property="article:published_time" content="2026-11-27T10:00:00Z">'), "2026-11-27");
  assert.equal(publishedDate('{"@type":"NewsArticle","datePublished":"2026-12-01T00:00:00Z"}'), "2026-12-01");
  assert.equal(publishedDate("<p>nothing</p>"), "");
});

test("a site that never answers fails after the time limit instead of hanging", async () => {
  let cancelled = 0;
  const silent = ((_url: string, init?: { signal?: AbortSignal }) =>
    new Promise(() => init?.signal?.addEventListener("abort", () => cancelled++))) as never;
  const run = createResearchTools({ fetch: silent, config: () => ({ search: "tavily" }), native: true, timeLimitMs: 30 });
  await assert.rejects(run("stock_quote", { query: "ant" }), /No answer after/);
  await assert.rejects(run("web_search", { query: "ant" }), /No answer after/);
  assert.equal(cancelled, 2);
});
