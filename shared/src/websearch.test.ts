import assert from "node:assert/strict";
import { test } from "node:test";
import type { FetchLike } from "./engine/adapter";
import { createResearchTools, parseResearchConfig, searchLimit, trySearch, type ResearchConfig } from "./research";
import { ownSearch, passagesOf, readFeed, siteAddress } from "./websearch";

// Answers as the services gave them on January 1, 2027, shortened.
const WIKI = { query: { pages: [{ title: "Club soda", index: 2, extract: "Club soda is a form of carbonated water." }, { title: "Stain removal", index: 1, extract: "Stain removal is the process of removing a mark such as red wine." }] } };
const NEWS = { articles: [{ url: "https://www.autoexpress.co.uk/opinion/1", title: "Keep the cheap electric cars coming", seendate: "20270101T113000Z", domain: "autoexpress.co.uk" }, { url: "https://x.example/2", title: "Something else", seendate: "20270101T134500Z", domain: "x.example" }] };
const FEED = `<?xml version="1.0"?><rss><channel><title>Bike news</title><item><title><![CDATA[New <b>bike</b> lanes &amp; paths]]></title><link>https://bikes.example/a</link><description>&lt;p&gt;Lanes open&lt;/p&gt;</description><pubDate>Fri, 01 Jan 2027 08:00:00 GMT</pubDate></item><item><title>Tyre test</title><link>/b</link></item></channel></rss>`;
const reply = (status: number, text: string) => ({ ok: status < 400, status, text: async () => text, json: async () => JSON.parse(text), body: null });
const net = (routes: [RegExp, unknown, number?][], calls: string[] = []): FetchLike => async (url) => {
  calls.push(url);
  const r = routes.find(([m]) => m.test(url));
  if (!r) throw new Error("no connection");
  return reply(r[2] ?? 200, typeof r[1] === "string" ? r[1] : JSON.stringify(r[1]));
};

test("the app's own search asks open sources and ranks what fits the question", async () => {
  const hits = await ownSearch(net([[/wikipedia/, WIKI], [/stackexchange/, { items: [{ question_id: 7, title: "How do I get a red wine stain out?", body: "Salt &amp; soda" }] }]]), { native: true }, "How do I get a red wine stain out of a shirt?", 5);
  assert.equal(hits[0].url, "https://lifehacks.stackexchange.com/q/7");
  assert.equal(hits[0].snippet, "Salt & soda");
  assert.equal(hits[1].url, "https://en.wikipedia.org/wiki/Stain_removal");
  assert.equal(hits.length, 2, "what doesn't fit is left out");
  const news = await ownSearch(net([[/wikipedia/, WIKI], [/gdelt/, NEWS]]), { native: true }, "latest news on electric cars", 5, 3650);
  assert.deepEqual(news.map((h) => [h.url, h.date]), [["https://www.autoexpress.co.uk/opinion/1", "2027-01-01"]]);
  await assert.rejects(ownSearch(net([]), { native: true }, "electric cars", 5), /None of the search sources answered/);
});

test("a try shows links the phone can draw", async () => {
  const text = await trySearch({ fetch: net([[/wikipedia/, { query: { pages: [{ title: "~Red~ [wine] (drink)", index: 1, extract: "Red *wine* is a drink." }] } }]]), native: false }, { search: "own" }, "red wine");
  assert.match(text, /^\[Red wine \(drink\) - Wikipedia\]\(https:\/\/en\.wikipedia\.org\/wiki\/[^()\s]+\)  \nen\.wikipedia\.org  \nRed wine is a drink\.$/);
});

test("the user's own sites and SearXNG", async () => {
  const page = `<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>`;
  const calls: string[] = [];
  const f = net([[/feed\.xml/, FEED], [/bikes\.example/, page], [/wikipedia/, { query: {} }], [/192\.168\.1\.5:8888/, { results: [{ url: "https://z.example/", title: "Bike lanes map", content: "All lanes", publishedDate: null }] }]], calls);
  const hits = await ownSearch(f, { native: true, sites: ["https://bikes.example/"], searx: "http://192.168.1.5:8888/" }, "bike lanes", 5);
  assert.deepEqual(hits.map((h) => h.url), ["https://z.example/", "https://bikes.example/a"]);
  assert.deepEqual([hits[1].title, hits[1].snippet, hits[1].date], ["New bike lanes & paths", "Lanes open", "2027-01-01"]);
  assert.ok(calls.includes("http://192.168.1.5:8888/search?q=bike%20lanes&format=json"));
  await assert.rejects(ownSearch(net([[/searx/, "", 403], [/wikipedia/, { query: {} }]]), { native: false, searx: "https://searx.example" }, "bike lanes", 5), /settings\.yml/);
  assert.equal(readFeed(FEED, "https://bikes.example/feed.xml")[1].url, "https://bikes.example/b");
  assert.equal(siteAddress("bbc.com/news"), "https://bbc.com/news");
  for (const no of ["", "router", "192.168.1.1", "file:///etc/passwd", "localhost:80"]) assert.equal(siteAddress(no), null, no);
});

test("own search falls back to Tavily only when allowed, and steps in when Tavily's allowance is used up", async () => {
  const run = (cfg: ResearchConfig, f: FetchLike) => createResearchTools({ fetch: f, config: () => cfg, native: true })("web_search", { query: "red wine stain removal" });
  const calls: string[] = [];
  const empty = net([[/wikipedia/, { query: {} }], [/lifehacks|stackexchange/, { items: [] }], [/tavily/, { results: [{ title: "T", url: "https://t.example" }] }]], calls);
  assert.match(await run({ search: "own" }, empty), /https:\/\/t\.example/);
  calls.length = 0;
  assert.match(await run({ search: "own", ownOnly: true }, empty), /No web results/);
  assert.ok(!calls.some((u) => u.includes("tavily")));
  assert.match(await run({ search: "tavily" }, net([[/tavily/, {}, 429], [/wikipedia/, WIKI], [/stackexchange/, { items: [] }]])), /Stain_removal/);
  assert.ok(searchLimit.at);
  searchLimit.set(null);
  assert.deepEqual(parseResearchConfig('{"search":"own","sites":["bbc.com","10.0.0.1"]}'), { search: "own", sites: ["https://bbc.com/"] });
});

test("every request says an app is asking, but names nobody", async () => {
  const seen: Record<string, string>[] = [];
  const fetchImpl = (async (_u: string, init?: RequestInit) => {
    seen.push(init?.headers as Record<string, string>);
    return new Response("{}");
  }) as unknown as Parameters<typeof ownSearch>[0];
  await ownSearch(fetchImpl, { native: true }, "latest electric cars", 5);
  assert.ok(seen.length >= 2);
  for (const h of seen) assert.match(h["User-Agent"], /^AssistantApp\/[\d.]+$/);
});

const PURILI = { results: [
  { title: "How to clean a cast iron pan", url: "https://pans.example/clean", description: "Cast iron tips" },
  { title: "Cast iron pan shop", url: "https://shop.example/pan", description: "Buy a cast iron pan to clean" },
  { title: "Cast iron pan, clean", url: "http://192.168.1.1/admin", description: "cast iron pan clean" },
] };
const PAGE = `<html><head><title>x</title><meta property="article:published_time" content="2026-11-02"></head><body><p>Welcome to our kitchen blog, where we talk about everything we love to cook.</p><h2>How do you clean a cast iron pan?</h2><p>Scrub it with coarse salt and hot water, dry it on the stove, then rub in a thin layer of oil.</p><p>${"Our story began long ago in a small town by the sea. ".repeat(12)}</p></body></html>`;

test("like a search company: finds pages on the whole web, opens them and takes out what answers the question", async () => {
  const calls: string[] = [];
  const f = net([[/puri\.li\/api\/search/, PURILI], [/pans\.example/, PAGE], [/shop\.example/, "", 404], [/puri\.li\/api\/context/, { content: "" }], [/wikipedia/, { query: {} }], [/stackexchange/, { items: [] }]], calls);
  const run = (cfg: ResearchConfig, native = true) => createResearchTools({ fetch: f, config: () => cfg, native })("web_search", { query: "how to clean a cast iron pan" });
  const out = await run({ search: "own" });
  assert.match(out, /1\. How to clean a cast iron pan\n   https:\/\/pans\.example\/clean\n   2026-11-02\n   .*coarse salt and hot water/);
  assert.match(out, /2\. Cast iron pan shop\n.*\n   Buy a cast iron pan/, "a page that can't be opened keeps its description");
  assert.doesNotMatch(out, /Our story/);
  assert.ok(!calls.some((u) => /192\.168|tavily/.test(u)), "never opens something at home, nor asks a search company");
  calls.length = 0;
  await run({ search: "own", ownOnly: true });
  assert.ok(!calls.some((u) => u.includes("puri.li")), "off for who turned search companies off");
  await run({ search: "own", ownOnly: true, wholeWeb: true });
  assert.ok(calls.some((u) => u.includes("puri.li/api/search")));
  calls.length = 0;
  await run({ search: "own" }, false);
  assert.ok(calls.some((u) => u.includes("puri.li/api/context")) && !calls.some((u) => u.includes("pans.example/clean") && !u.includes("puri.li")), "a browser asks for the stored text");
  assert.equal(passagesOf("Nothing here.", "cast iron"), "");
  assert.ok(passagesOf(PAGE.repeat(50), "clean cast iron pan").length <= 640);
});
