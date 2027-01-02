// Web and research tools that need no personal data: web search, reading web
// pages, scholarly papers (OpenAlex) and Wikipedia. Pure HTTP, so one
// implementation serves the web app, the phone app and the server.
//
// Every service here was picked because it answers browser requests (CORS):
// Tavily, Serper, OpenAlex and Wikipedia. Brave doesn't, so it's offered only
// where there's no browser in the way (the phone app and the server).
import { wikiHeaders, hostOf, isLocalHost } from "./net";
import type { ConnectorId, ToolContext, ToolHost } from "./connectors";
import type { FetchLike } from "./engine/adapter";
import { ownSearch, siteAddress, storedPage, wholeWeb, type Hit, type OwnSearch } from "./websearch";
import { xSearch, type XInput, type XMeter } from "./xsearch";

export type SearchService = "tavily" | "own" | "serper" | "brave";

/** Device-local settings for these tools. Keys never leave the device or sync. */
export interface ResearchConfig {
  search: SearchService;
  tavilyKey?: string;
  serperKey?: string;
  braveKey?: string;
  /** For the app's own search (websearch.ts): sites to look at too, and the user's own SearXNG. */
  sites?: string[];
  searx?: string;
  /** Never ask a search company, not even when the app's own search finds nothing. */
  ownOnly?: boolean;
  /** Ask Purili, an independent index of the whole web. Unset: unless search companies are turned off. */
  wholeWeb?: boolean;
  /** Optional free OpenAlex key: a daily budget of its own instead of a shared one. */
  openalexKey?: string;
  /** Optional free Finnhub key for stock prices; needed in the browser, where Yahoo Finance can't be reached. */
  finnhubKey?: string;
  /** Optional X API bearer token, for posts ranked by likes (paid by the user; xsearch.ts). */
  xToken?: string;
  /** Posts compared per search, and searches allowed per day. */
  xCompare?: number;
  xPerDay?: number;
}

export const DEFAULT_RESEARCH_CONFIG: ResearchConfig = { search: "tavily" };
export const RESEARCH_CONFIG_KEY = "crewbit:research";

export const SEARCH_SERVICES: { id: SearchService; name: string; needsKey: boolean; browser: boolean; note: string }[] = [
  {
    id: "tavily",
    name: "Tavily",
    needsKey: false,
    browser: true,
    note: "Works without a key (a small shared hourly allowance). A free key gives 1,000 searches a month.",
  },
  {
    id: "own",
    name: "Thingkin Search",
    needsKey: false,
    browser: true,
    note: "Made for this app: it searches the whole web, news, Wikipedia and the sites you pick, opens the best pages and takes out the parts that answer your question, all on your device. No key and no account.",
  },
  { id: "serper", name: "Serper (Google results)", needsKey: true, browser: true, note: "2,500 free searches, then paid." },
  {
    id: "brave",
    name: "Brave Search",
    needsKey: true,
    browser: false,
    note: "Brave's own index. Phone app only: Brave blocks requests from web pages.",
  },
];

export function parseResearchConfig(raw: string | null | undefined): ResearchConfig {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<ResearchConfig>) : {};
    const search = SEARCH_SERVICES.some((s) => s.id === v.search) ? (v.search as SearchService) : "tavily";
    return { ...v, search, ...(v.sites && { sites: v.sites.map((s) => siteAddress(String(s))).filter((s): s is string => !!s).slice(0, 12) }) };
  } catch {
    return { ...DEFAULT_RESEARCH_CONFIG };
  }
}

export interface ResearchDeps {
  fetch: FetchLike;
  config(): ResearchConfig | Promise<ResearchConfig>;
  /** True outside a browser (phone app, server): can call services without CORS and fetch pages directly. */
  native: boolean;
  /** Longest wait for each tool, in ms (default: TIME_LIMITS). */
  timeLimitMs?: number;
  /** Where the number of X searches made today is kept. */
  xMeter?: XMeter;
}

/**
 * Longest wait per lookup. The phone's network layer has no limit of its own,
 * so a site that never answers would otherwise hang the reply for good.
 */
const TIME_LIMITS: Record<string, number> = { web_search: 27_000, stock_quote: 8_000, web_read: 20_000, x_search: 30_000 };
const TIME_LIMIT = 15_000;

/** Runs `work` with a fetch that is cancelled, and gives up, after `ms`. */
async function withTimeLimit<T>(fetchImpl: FetchLike, ms: number, work: (fetch: FetchLike) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`No answer after ${Math.round(ms / 1000)} seconds. The site or the internet connection may be slow.`));
      controller.abort();
    }, ms);
  });
  try {
    return await Promise.race([work((url, init) => fetchImpl(url, { ...init, signal: controller.signal })), limit]);
  } finally {
    clearTimeout(timer);
  }
}

export const RESEARCH_TOOL_NAMES = [
  "web_search",
  "web_read",
  "stock_quote",
  "x_search",
  "papers_search",
  "paper_details",
  "wikipedia_search",
  "wikipedia_read",
] as const;

const PAGE = 20_000;
const UA = "AssistantApp/1.0";

export type ResearchRunner = (name: string, input: unknown, context?: ToolContext) => Promise<string>;

/** Adds the web and research tools to a device's ToolHost (or makes a host of just them). */
export function withResearch(host: ToolHost | undefined, research: ResearchRunner): ToolHost {
  const names = new Set<string>(RESEARCH_TOOL_NAMES);
  return {
    available(): ConnectorId[] {
      return [...(host?.available() ?? []), "web", "x", "research"];
    },
    supports: (name) => names.has(name) || (host?.supports?.(name) ?? true),
    extraTools: () => host?.extraTools?.() ?? [],
    target: async (name, input) => host?.target?.(name, input),
    run(name, input, context) {
      if (names.has(name)) return research(name, input, context);
      if (!host) return Promise.reject(new Error(`${name} isn't available here.`));
      return host.run(name, input, context);
    },
  };
}

export function createResearchTools(allDeps: ResearchDeps): ResearchRunner {
  // Links returned by earlier tool results; web_read may open these too.
  const seen = new Set<string>();
  const remember = (text: string) => {
    for (const u of extractUrls(text)) seen.add(normalizeUrl(u));
    return text;
  };

  const run = async (deps: ResearchDeps, name: string, input: unknown, context?: ToolContext) => {
    const i = input as never;
    switch (name) {
      case "web_search":
        return remember(await webSearch(deps, i));
      case "web_read":
        return remember(await webRead(deps, i, context, seen));
      case "stock_quote":
        return remember(await stockQuote(deps, i));
      case "x_search":
        return remember(await xPosts(deps, i));
      case "papers_search":
        return remember(await papersSearch(deps, i));
      case "paper_details":
        return remember(await paperDetails(deps, i));
      case "wikipedia_search":
        return remember(await wikipediaSearch(deps, i));
      case "wikipedia_read":
        return remember(await wikipediaRead(deps, i));
      default:
        throw new Error(`Unknown tool ${name}`);
    }
  };
  return (name, input, context) =>
    withTimeLimit(allDeps.fetch, allDeps.timeLimitMs ?? TIME_LIMITS[name] ?? TIME_LIMIT, (fetch) =>
      run({ ...allDeps, fetch }, name, input, context),
    );
}

// ---- web search -------------------------------------------------------------

interface SearchInput {
  query: string;
  max?: number;
  recent_days?: number;
}

/** When searches were last refused because the allowance was used up; null when they work. For a screen to offer help. */
export const searchLimit = {
  at: null as number | null,
  listeners: new Set<() => void>(),
  subscribe(fn: () => void) {
    searchLimit.listeners.add(fn);
    return () => void searchLimit.listeners.delete(fn);
  },
  get: () => searchLimit.at,
  set(at: number | null) {
    searchLimit.at = at;
    searchLimit.listeners.forEach((fn) => fn());
  },
};

async function webSearch(deps: ResearchDeps, input: SearchInput): Promise<string> {
  const { hits, answer } = await findPages(deps, input, input.max ?? 6);
  if (hits.length === 0) return `No web results for "${input.query}".`;
  const lines = hits.map(
    (h, n) => `${n + 1}. ${h.title}\n   ${h.url}${h.date ? `\n   ${h.date}` : ""}\n   ${h.snippet.replace(/\s+/g, " ").trim().slice(0, 500)}`,
  );
  return `${answer ? `Quick answer: ${answer}\n\n` : ""}Web results for "${input.query}":\n\n${lines.join("\n\n")}`;
}

async function xPosts(deps: ResearchDeps, input: XInput): Promise<string> {
  const web = async (i: XInput) => (await findPages(deps, { query: i.query, recent_days: i.recent_days ?? 7 }, Math.min(20, (i.max ?? 10) * 2), "x.com")).hits;
  return xSearch({ fetch: deps.fetch, config: await deps.config(), meter: deps.xMeter, web }, input);
}

export const asksWholeWeb = (cfg: ResearchConfig): boolean => cfg.wholeWeb ?? !cfg.ownOnly;

/** What the app's own search may use, with these settings on this device. */
function ownWay(deps: Pick<ResearchDeps, "fetch" | "native">, cfg: ResearchConfig): OwnSearch {
  const web = asksWholeWeb(cfg);
  return {
    sites: cfg.sites,
    searx: cfg.searx,
    native: deps.native,
    web,
    read: async (url) => {
      const page = await openPage(deps, url);
      if (page) return { text: page.text, date: page.published || undefined };
      return web ? { text: await storedPage(deps.fetch, url) } : null;
    },
  };
}

/** One search with only the chosen service, as Markdown for a screen to show. */
export async function trySearch(deps: Pick<ResearchDeps, "fetch" | "native">, cfg: ResearchConfig, query: string, max = 5): Promise<string> {
  const only: ResearchConfig = { ...cfg, ownOnly: true, wholeWeb: asksWholeWeb(cfg) };
  const { hits } = await withTimeLimit(deps.fetch, TIME_LIMITS.web_search, (fetch) => findPages({ native: deps.native, fetch, config: () => only }, { query }, max));
  const plain = (s: string) => s.replace(/\s+/g, " ").replace(/[[\]*_`<>]/g, "");
  return hits.map((h) => `**[${plain(h.title)}](${h.url.replace(/[()\s]/g, encodeURIComponent)})**  \n${hostOf(h.url).replace(/^www\./, "")}${h.date ? `, ${h.date.slice(0, 10)}` : ""}  \n${plain(h.snippet).slice(0, 500)}`).join("\n\n") || "Nothing found.";
}

/** Results of the chosen search service, from the whole web or from one site. */
async function findPages(deps: ResearchDeps, input: SearchInput, max: number, site?: string): Promise<{ hits: Hit[]; answer?: string }> {
  const cfg = await deps.config();
  const query = site ? { ...input, query: `site:${site} ${input.query}` } : input;
  let hits: Hit[];
  let answer: string | undefined;
  if (cfg.search === "serper" && cfg.serperKey) {
    ({ hits, answer } = await serperSearch(deps.fetch, cfg.serperKey, query, max, !!site));
  } else if (cfg.search === "brave" && cfg.braveKey) {
    if (!deps.native) throw new Error("Brave Search only works in the phone app. Pick Tavily or Serper in Settings → Web & research.");
    hits = await braveSearch(deps.fetch, cfg.braveKey, query, max);
  } else if (site) {
    const own = cfg.search === "own" && asksWholeWeb(cfg) ? await wholeWeb(deps.fetch, input.query, site).catch(() => []) : [];
    hits = own.slice(0, max).map(({ title, url, snippet }) => ({ title, url, snippet }));
    if (!hits.length && cfg.search === "own" && cfg.ownOnly) throw new Error(`Thingkin Search found nothing inside ${site}.`);
    if (!hits.length) hits = await tavilySearch(deps.fetch, cfg.tavilyKey, input, max, site);
  } else {
    const own = () => ownSearch(deps.fetch, ownWay(deps, cfg), input.query, max, input.recent_days);
    const tavily = () => tavilySearch(deps.fetch, cfg.tavilyKey, input, max);
    if (cfg.search === "own") {
      hits = await own().catch((err) => {
        if (cfg.ownOnly) throw err;
        return [];
      });
      if (!hits.length && !cfg.ownOnly) hits = await tavily();
    } else {
      // Out of free searches: the app's own search is better than none.
      hits = await tavily().catch(async (err) => {
        const instead = searchLimit.at ? await own().catch(() => []) : [];
        if (!instead.length) throw err;
        return instead;
      });
    }
  }
  return { hits, answer };
}

function timeRange(days?: number): "day" | "week" | "month" | "year" | undefined {
  if (!days) return undefined;
  return days <= 1 ? "day" : days <= 7 ? "week" : days <= 31 ? "month" : "year";
}

async function tavilySearch(fetchImpl: FetchLike, key: string | undefined, input: SearchInput, max: number, site?: string): Promise<Hit[]> {
  const range = timeRange(input.recent_days);
  const res = await askTavily(fetchImpl, "search", key, {
    method: "POST",
    headers: tavilyHeaders(key),
    body: JSON.stringify({ query: input.query, max_results: max, search_depth: "basic", ...(range && { time_range: range }), ...(site && { include_domains: [site] }) }),
  });
  if (res.status === 429) searchLimit.set(Date.now());
  else if (res.ok && searchLimit.at) searchLimit.set(null);
  if (!res.ok) throw new Error(tavilyError(res.status, key, await res.text()));
  const data = (await res.json()) as { results?: { title?: string; url?: string; content?: string; published_date?: string }[] };
  return (data.results ?? [])
    .filter((r) => r.url)
    .map((r) => ({ title: r.title ?? r.url!, url: r.url!, snippet: r.content ?? "", date: r.published_date }));
}

/**
 * When the free allowance is used up, Tavily's answer lacks the header that lets a web page
 * read it, so in a browser it looks like no connection. If another service does answer,
 * that's what it was. A wrong key can be read fine.
 */
async function askTavily(fetchImpl: FetchLike, path: "search" | "extract", key: string | undefined, init: { method: string; headers: Record<string, string>; body: string }) {
  try {
    return await fetchImpl(`https://api.tavily.com/${path}`, init);
  } catch (err) {
    if (key || !(await fetchImpl("https://huggingface.co/api/models?limit=1").then((r) => r.ok, () => false))) throw err;
    if (path === "search") searchLimit.set(Date.now());
    throw new Error(tavilyError(429, key, ""));
  }
}

function tavilyHeaders(key: string | undefined): Record<string, string> {
  return {
    "Content-Type": "application/json",
    ...(key ? { Authorization: `Bearer ${key}` } : { "X-Tavily-Access-Mode": "keyless" }),
  };
}

function tavilyError(status: number, key: string | undefined, body: string): string {
  if (status === 429 && !key) {
    return "The free shared search allowance is used up for now. Add a free Tavily key (1,000 searches a month) in Settings → Web & research, or try again in an hour.";
  }
  if (status === 401 || status === 403) return "Tavily rejected the key. Check it in Settings → Web & research.";
  if (status === 429) return "Tavily's limit for this key is reached. Try again later or switch service in Settings → Web & research.";
  return `Tavily error ${status}: ${body.slice(0, 200)}`;
}

async function serperSearch(
  fetchImpl: FetchLike,
  key: string,
  input: SearchInput,
  max: number,
  pages = false,
): Promise<{ hits: Hit[]; answer?: string }> {
  const range = timeRange(input.recent_days);
  const news = !!input.recent_days && !pages;
  const res = await fetchImpl(`https://google.serper.dev/${news ? "news" : "search"}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-KEY": key },
    body: JSON.stringify({ q: input.query, num: max, ...(range && { tbs: `qdr:${range[0]}` }) }),
  });
  if (res.status === 401 || res.status === 403) throw new Error("Serper rejected the key. Check it in Settings → Web & research.");
  if (!res.ok) throw new Error(`Serper error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  type R = { title?: string; link?: string; snippet?: string; date?: string; source?: string };
  const data = (await res.json()) as { organic?: R[]; news?: R[]; answerBox?: { answer?: string; snippet?: string } };
  const rows = (news ? data.news : data.organic) ?? [];
  return {
    hits: rows
      .filter((r) => r.link)
      .slice(0, max)
      .map((r) => ({
        title: r.title ?? r.link!,
        url: r.link!,
        snippet: r.snippet ?? "",
        date: [r.source, r.date].filter(Boolean).join(" · ") || undefined,
      })),
    answer: data.answerBox?.answer ?? data.answerBox?.snippet,
  };
}

async function braveSearch(fetchImpl: FetchLike, key: string, input: SearchInput, max: number): Promise<Hit[]> {
  const range = timeRange(input.recent_days);
  const q = `q=${encodeURIComponent(input.query)}&count=${max}${range ? `&freshness=p${range[0]}` : ""}`;
  const res = await fetchImpl(`https://api.search.brave.com/res/v1/web/search?${q}`, {
    headers: { Accept: "application/json", "X-Subscription-Token": key },
  });
  if (res.status === 401 || res.status === 403 || res.status === 422) {
    throw new Error("Brave rejected the key. Check it in Settings → Web & research.");
  }
  if (!res.ok) throw new Error(`Brave error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { web?: { results?: { title?: string; url?: string; description?: string; age?: string }[] } };
  return (data.web?.results ?? [])
    .filter((r) => r.url)
    .map((r) => ({ title: r.title ?? r.url!, url: r.url!, snippet: stripTags(r.description ?? ""), date: r.age }));
}

// ---- reading pages ------------------------------------------------------------

/** A page as text, opened by this device itself (private, no rate limit). Null in a browser, and for PDFs and pages built by scripts. */
async function openPage(deps: Pick<ResearchDeps, "fetch" | "native">, url: string): Promise<{ title: string; text: string; published: string } | null> {
  if (!deps.native || !siteAddress(url)) return null;
  try {
    const res = await deps.fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,text/plain,*/*" } });
    // A public page may send the phone on to something on the home network.
    const landed = (res as { url?: string }).url;
    if (!res.ok || (landed && isLocalHost(hostOf(landed)))) return null;
    const raw = await res.text();
    if (raw.startsWith("%PDF") || raw.includes("\u0000")) return null;
    const page = /<html|<body|<head/i.test(raw.slice(0, 5000)) ? htmlToText(raw) : { title: "", text: raw };
    return page.text.length > 300 ? { ...page, published: publishedDate(raw) } : null;
  } catch {
    return null;
  }
}

async function webRead(
  deps: ResearchDeps,
  input: { url: string; offset?: number },
  context: ToolContext | undefined,
  seen: Set<string>,
): Promise<string> {
  const url = checkReadable(input.url, context, seen);
  const cfg = await deps.config();
  // Tavily reads what this device can't: PDFs and script-built pages.
  const page = await openPage(deps, url);
  const { title, published } = page ?? { title: "", published: "" };
  let text = page?.text ?? "";
  // Wikipedia has a door for programs, also from a browser.
  const article = url.match(/^https:\/\/(\w+)\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/);
  if (!text && article && cfg.search === "own") {
    return wikipediaRead(deps, { lang: article[1], title: decodeURIComponent(article[2]).replace(/_/g, " "), offset: input.offset });
  }
  if (!text && cfg.search === "own" && asksWholeWeb(cfg)) text = await storedPage(deps.fetch, url).catch(() => "");
  if (!text && cfg.search === "own" && cfg.ownOnly) throw new Error("That page couldn't be read directly.");
  if (!text) text = await tavilyExtract(deps.fetch, cfg.tavilyKey, url);
  return paginate(`${title ? `${title}\n` : ""}${url}${published ? `\nPublished: ${published}` : ""}`, text, input.offset ?? 0);
}

/** Only public http(s) links the conversation or an earlier tool result already contains. */
export function checkReadable(raw: string, context: ToolContext | undefined, seen: Set<string>): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("That isn't a valid link.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http and https links can be read.");
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isLocalHost(host) || host.includes(":")) {
    throw new Error("Links to private or local network addresses can't be read.");
  }
  const norm = normalizeUrl(u.href);
  const inConversation = context ? extractUrls(context.conversation).some((x) => normalizeUrl(x) === norm) : false;
  if (!inConversation && !seen.has(norm)) {
    throw new Error(
      "web_read can only open links that already appear in the conversation or in an earlier search result. " +
        "Search for the page first (web_search), or ask the user to paste the link.",
    );
  }
  return u.href;
}

async function tavilyExtract(fetchImpl: FetchLike, key: string | undefined, url: string): Promise<string> {
  const res = await askTavily(fetchImpl, "extract", key, {
    method: "POST",
    headers: tavilyHeaders(key),
    body: JSON.stringify({ urls: [url] }),
  });
  if (!res.ok) throw new Error(tavilyError(res.status, key, await res.text()));
  const data = (await res.json()) as { results?: { raw_content?: string }[]; failed_results?: { error?: string }[] };
  const text = data.results?.[0]?.raw_content?.trim();
  if (!text) throw new Error(`Couldn't read that page${data.failed_results?.[0]?.error ? `: ${data.failed_results[0].error}` : "."}`);
  return text;
}

/** The publication date a page declares about itself, as YYYY-MM-DD. */
export function publishedDate(html: string): string {
  const meta = html.match(/<meta[^>]+(?:article:published_time|datePublished|parsely-pub-date)[^>]*>/i)?.[0];
  const iso = (meta?.match(/content=["'](\d{4}-\d{2}-\d{2})/i) ?? html.match(/"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})/))?.[1];
  return iso ?? "";
}

// ---- stock prices --------------------------------------------------------------------

interface Quote {
  symbol: string;
  name: string;
  exchange?: string;
  currency?: string;
  price: number;
  previousClose?: number;
  low?: number;
  high?: number;
  /** Seconds since 1970, and the exchange's offset from UTC in seconds. */
  time: number;
  offset?: number;
  zone?: string;
  closed?: boolean;
  url: string;
  others: string[];
}

/** Finnhub with the user's free key; otherwise Yahoo Finance, which has no key but refuses browsers. */
async function stockQuote(deps: ResearchDeps, input: { query: string }): Promise<string> {
  const cfg = await deps.config();
  if (cfg.finnhubKey) return formatQuote(await finnhubQuote(deps.fetch, cfg.finnhubKey, input.query));
  if (!deps.native) throw new Error("Stock prices in the browser need a free Finnhub key (Settings → Web & research). Use web_search instead.");
  return formatQuote(await yahooQuote(deps.fetch, input.query));
}

async function getJson<T>(fetchImpl: FetchLike, url: string, service: string, headers?: Record<string, string>): Promise<T> {
  const res = await fetchImpl(url, { headers: { Accept: "application/json", ...headers } });
  if (res.status === 401 || res.status === 403) throw new Error(`${service} refused the request.`);
  if (res.status === 429) throw new Error(`${service} is limiting requests right now. Use web_search instead.`);
  if (!res.ok) throw new Error(`${service} error ${res.status}.`);
  return (await res.json()) as T;
}

async function yahooQuote(fetchImpl: FetchLike, query: string): Promise<Quote> {
  const base = "https://query1.finance.yahoo.com";
  const ua = { "User-Agent": UA };
  type Match = { symbol?: string; longname?: string; shortname?: string; quoteType?: string };
  const found = await getJson<{ quotes?: Match[] }>(fetchImpl, `${base}/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=6&newsCount=0`, "Yahoo Finance", ua);
  const matches = (found.quotes ?? []).filter((q) => q.symbol && /^(EQUITY|ETF|MUTUALFUND|INDEX|CRYPTOCURRENCY)$/.test(q.quoteType ?? ""));
  if (matches.length === 0) throw new Error(`No stock found for "${query}".`);
  const symbol = matches[0].symbol!;
  type Meta = {
    currency?: string;
    fullExchangeName?: string;
    longName?: string;
    shortName?: string;
    regularMarketPrice?: number;
    regularMarketTime?: number;
    chartPreviousClose?: number;
    regularMarketDayHigh?: number;
    regularMarketDayLow?: number;
    gmtoffset?: number;
    timezone?: string;
    currentTradingPeriod?: { regular?: { start?: number; end?: number } };
  };
  const chart = await getJson<{ chart?: { result?: { meta?: Meta }[] | null } }>(
    fetchImpl,
    `${base}/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`,
    "Yahoo Finance",
    ua,
  );
  const m = chart.chart?.result?.[0]?.meta;
  if (!m?.regularMarketPrice || !m.regularMarketTime) throw new Error(`No price available for ${symbol}.`);
  const session = m.currentTradingPeriod?.regular;
  const now = Date.now() / 1000;
  return {
    symbol,
    name: m.longName ?? m.shortName ?? matches[0].longname ?? symbol,
    exchange: m.fullExchangeName,
    currency: m.currency,
    price: m.regularMarketPrice,
    previousClose: m.chartPreviousClose,
    low: m.regularMarketDayLow,
    high: m.regularMarketDayHigh,
    time: m.regularMarketTime,
    offset: m.gmtoffset,
    zone: m.timezone,
    closed: session?.start && session.end ? now < session.start || now >= session.end : undefined,
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
    others: matches.slice(1, 4).map((q) => `${q.symbol} (${q.longname ?? q.shortname ?? q.quoteType})`),
  };
}

async function finnhubQuote(fetchImpl: FetchLike, key: string, query: string): Promise<Quote> {
  const base = "https://finnhub.io/api/v1";
  const token = `token=${encodeURIComponent(key)}`;
  type Match = { symbol: string; description?: string };
  const found = await getJson<{ result?: Match[] }>(fetchImpl, `${base}/search?q=${encodeURIComponent(query)}&exchange=US&${token}`, "Finnhub");
  const matches = found.result ?? [];
  if (matches.length === 0) throw new Error(`No stock found for "${query}".`);
  const { symbol, description } = matches[0];
  const q = await getJson<{ c?: number; h?: number; l?: number; pc?: number; t?: number }>(fetchImpl, `${base}/quote?symbol=${encodeURIComponent(symbol)}&${token}`, "Finnhub");
  if (!q.c || !q.t) throw new Error(`No price available for ${symbol}.`);
  return {
    symbol,
    name: description ?? symbol,
    currency: "USD",
    price: q.c,
    previousClose: q.pc,
    low: q.l,
    high: q.h,
    time: q.t,
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
    others: matches.slice(1, 4).map((m) => `${m.symbol} (${m.description ?? "?"})`),
  };
}

function formatQuote(q: Quote): string {
  const money = (n: number) => `${n.toFixed(Math.abs(n) < 1 ? 4 : 2)}${q.currency ? ` ${q.currency}` : ""}`;
  const at = new Date((q.time + (q.offset ?? 0)) * 1000).toUTCString().replace(/:\d{2} GMT$/, "");
  const lines = [`${q.name} (${q.symbol}) stock price${q.exchange ? `, ${q.exchange}` : ""}:`, `Price: ${money(q.price)}`];
  if (q.previousClose) {
    const d = q.price - q.previousClose;
    // Percent first and in words: small models mix up "-6.57 (-4.24%)".
    lines.push(
      `Change: ${d < 0 ? "down" : "up"} ${Math.abs((d / q.previousClose) * 100).toFixed(2)}%, or ${money(Math.abs(d))}, from the previous close of ${money(q.previousClose)}`,
    );
  }
  if (q.low && q.high) lines.push(`Day range: ${money(q.low)} to ${money(q.high)}`);
  lines.push(`As of: ${at} ${q.offset === undefined ? "UTC" : (q.zone ?? "local exchange time")}${q.closed ? " (market closed now; this is the last closing price)" : ""}`);
  if (q.others.length > 0) lines.push(`Other matches: ${q.others.join("; ")}`);
  lines.push(`Source: ${q.url}`);
  return lines.join("\n");
}

// ---- research papers (OpenAlex) -------------------------------------------------

interface Work {
  id: string;
  doi?: string | null;
  title?: string | null;
  publication_year?: number | null;
  type?: string | null;
  cited_by_count?: number;
  authorships?: { author?: { display_name?: string }; institutions?: { display_name?: string }[] }[];
  primary_location?: { source?: { display_name?: string } | null; landing_page_url?: string | null } | null;
  best_oa_location?: { pdf_url?: string | null; landing_page_url?: string | null } | null;
  open_access?: { is_oa?: boolean; oa_url?: string | null } | null;
  abstract_inverted_index?: Record<string, number[]> | null;
}

const WORK_FIELDS =
  "id,doi,title,publication_year,type,cited_by_count,authorships,primary_location,best_oa_location,open_access,abstract_inverted_index";

async function openalex<T>(deps: ResearchDeps, path: string, params: Record<string, string>): Promise<T> {
  const cfg = await deps.config();
  const q = Object.entries({ ...params, ...(cfg.openalexKey ? { api_key: cfg.openalexKey } : {}) })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  const res = await deps.fetch(`https://api.openalex.org/${path}?${q}`);
  if (res.status === 404) throw new Error("No paper found with that id.");
  if (res.status === 429 || res.status === 402) {
    throw new Error(
      cfg.openalexKey
        ? "OpenAlex's daily allowance for this key is used up. Try again tomorrow."
        : "The free shared OpenAlex allowance for this network is used up. Add a free OpenAlex key in Settings → Web & research.",
    );
  }
  if (!res.ok) throw new Error(`OpenAlex error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function papersSearch(
  deps: ResearchDeps,
  input: { query: string; from_year?: number; to_year?: number; open_access_only?: boolean; sort?: string; max?: number },
): Promise<string> {
  const filters = [
    input.from_year && `from_publication_date:${input.from_year}-01-01`,
    input.to_year && `to_publication_date:${input.to_year}-12-31`,
    input.open_access_only && "is_oa:true",
  ].filter(Boolean) as string[];
  const sort = input.sort === "citations" ? "cited_by_count:desc" : input.sort === "newest" ? "publication_date:desc" : "";
  const data = await openalex<{ results?: Work[]; meta?: { count?: number } }>(deps, "works", {
    search: input.query,
    per_page: String(input.max ?? 8),
    select: WORK_FIELDS,
    ...(filters.length > 0 && { filter: filters.join(",") }),
    ...(sort && { sort }),
  });
  const works = data.results ?? [];
  if (works.length === 0) return `No papers found for "${input.query}".`;
  const blocks = works.map((w, n) => {
    const abs = abstractOf(w);
    return `${n + 1}. ${describeWork(w)}${abs ? `\n   Abstract: ${clipText(abs, 500)}` : ""}`;
  });
  return `${data.meta?.count ?? works.length} papers match "${input.query}". Top ${works.length}:\n\n${blocks.join("\n\n")}`;
}

async function paperDetails(deps: ResearchDeps, input: { id: string }): Promise<string> {
  const w = await openalex<Work>(deps, `works/${workKey(input.id)}`, { select: WORK_FIELDS });
  const authors = (w.authorships ?? [])
    .slice(0, 25)
    .map((a) => {
      const inst = a.institutions?.map((i) => i.display_name).filter(Boolean)[0];
      return `${a.author?.display_name ?? "?"}${inst ? ` (${inst})` : ""}`;
    })
    .join("; ");
  const more = (w.authorships?.length ?? 0) > 25 ? ` and ${w.authorships!.length - 25} more` : "";
  const pdf = w.best_oa_location?.pdf_url ?? w.open_access?.oa_url;
  return [
    w.title ?? "(untitled)",
    `Year: ${w.publication_year ?? "?"} · Type: ${w.type ?? "?"} · Cited by ${w.cited_by_count ?? 0}`,
    `Venue: ${w.primary_location?.source?.display_name ?? "unknown"}`,
    `Authors: ${authors}${more}`,
    w.doi ? `DOI: ${w.doi}` : "",
    pdf ? `Free full text: ${pdf}` : "No free full text found.",
    `OpenAlex: ${w.id}`,
    "",
    `Abstract: ${abstractOf(w) || "(no abstract available)"}`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

function describeWork(w: Work): string {
  const names = (w.authorships ?? []).map((a) => a.author?.display_name).filter(Boolean) as string[];
  const authors = names.length > 3 ? `${names.slice(0, 3).join(", ")} et al.` : names.join(", ");
  const venue = w.primary_location?.source?.display_name;
  const link = w.best_oa_location?.pdf_url ?? w.open_access?.oa_url ?? w.doi ?? w.primary_location?.landing_page_url;
  return [
    `${w.title ?? "(untitled)"} (${w.publication_year ?? "n.d."})`,
    `   ${[authors, venue, `cited ${w.cited_by_count ?? 0}×`, w.open_access?.is_oa ? "open access" : ""].filter(Boolean).join(" · ")}`,
    link ? `   ${link}` : "",
    `   id: ${w.id.replace("https://openalex.org/", "")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** OpenAlex stores abstracts as word → positions; rebuild the text. */
export function abstractOf(w: Pick<Work, "abstract_inverted_index">): string {
  const idx = w.abstract_inverted_index;
  if (!idx) return "";
  const words: string[] = [];
  for (const [word, positions] of Object.entries(idx)) for (const p of positions) words[p] = word;
  return words.filter((x) => x !== undefined).join(" ");
}

/** Accepts W123, an openalex.org link, a DOI or a doi.org link. */
export function workKey(id: string): string {
  const s = id.trim();
  const w = s.match(/\b(W\d+)\b/i);
  if (w) return w[1].toUpperCase();
  const doi = s.match(/10\.\d{4,9}\/\S+/);
  if (doi) return `doi:${doi[0]}`;
  throw new Error("Pass an OpenAlex id (like W2741809807) or a DOI (like 10.1038/nature12373).");
}

// ---- Wikipedia --------------------------------------------------------------------

async function wiki<T>(deps: ResearchDeps, lang: string, params: Record<string, string>): Promise<T> {
  const q = Object.entries({ ...params, format: "json", formatversion: "2", origin: "*" })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  const res = await deps.fetch(`https://${lang}.wikipedia.org/w/api.php?${q}`, {
    headers: wikiHeaders(),
  });
  if (!res.ok) throw new Error(`Wikipedia error ${res.status}`);
  return (await res.json()) as T;
}

async function wikipediaSearch(deps: ResearchDeps, input: { query: string; lang?: string }): Promise<string> {
  const lang = input.lang ?? "en";
  const data = await wiki<{ query?: { search?: { title: string; snippet?: string }[] } }>(deps, lang, {
    action: "query",
    list: "search",
    srsearch: input.query,
    srlimit: "8",
  });
  const rows = data.query?.search ?? [];
  if (rows.length === 0) return `No Wikipedia articles found for "${input.query}".`;
  return rows
    .map((r, n) => `${n + 1}. ${r.title}\n   ${wikiUrl(lang, r.title)}\n   ${decodeEntities(stripTags(r.snippet ?? ""))}`)
    .join("\n\n");
}

async function wikipediaRead(deps: ResearchDeps, input: { title: string; lang?: string; offset?: number }): Promise<string> {
  const lang = input.lang ?? "en";
  const data = await wiki<{ query?: { pages?: { title: string; missing?: boolean; extract?: string }[] } }>(deps, lang, {
    action: "query",
    prop: "extracts",
    explaintext: "1",
    redirects: "1",
    titles: input.title,
  });
  const page = data.query?.pages?.[0];
  if (!page || page.missing || !page.extract) throw new Error(`No Wikipedia article titled "${input.title}". Use wikipedia_search first.`);
  return paginate(`${page.title}\n${wikiUrl(lang, page.title)}`, page.extract, input.offset ?? 0);
}

const wikiUrl = (lang: string, title: string) => `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

// ---- text helpers -------------------------------------------------------------------

function paginate(header: string, text: string, offset: number): string {
  if (offset >= text.length && text.length > 0) throw new Error(`Offset ${offset} is past the end (${text.length} characters).`);
  const chunk = text.slice(offset, offset + PAGE);
  const end = offset + chunk.length;
  const note =
    end < text.length ? `\n\n[Characters ${offset}-${end} of ${text.length}. Call again with offset ${end} to read more.]` : "";
  return `${header}\n\n${chunk}${note}`;
}

function clipText(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`;
}

export function extractUrls(text: string): string[] {
  return text.match(/https?:\/\/[^\s<>"'`)\]]+/g)?.map((u) => u.replace(/[.,;:!?]+$/, "")) ?? [];
}

function normalizeUrl(u: string): string {
  try {
    const x = new URL(u);
    x.hash = "";
    return x.href.replace(/\/$/, "");
  } catch {
    return u;
  }
}

function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, "");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+\d*);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16) || 32);
    if (k.startsWith("#")) return String.fromCodePoint(parseInt(k.slice(1), 10) || 32);
    return ENTITIES[k] ?? m;
  });
}

/** Readable text from an HTML page: drops scripts, styles and page chrome, keeps paragraphs and links' text. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = decodeEntities(stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "")).trim();
  let body = html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? html;
  body = body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe|template|aside)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<h[1-6]\b[^>]*>/gi, "\n\n## ")
    .replace(/<\/(p|div|section|article|h[1-6]|li|ul|ol|table|tr|blockquote|pre|figure)>/gi, "\n")
    .replace(/<(td|th)\b[^>]*>/gi, " | ");
  const text = decodeEntities(stripTags(body))
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter((l, i, all) => l !== "" || (all[i - 1] ?? "") !== "")
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, text };
}
