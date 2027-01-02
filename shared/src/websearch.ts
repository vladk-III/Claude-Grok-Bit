// The app's own web search. No phone can hold an index of the whole web, so this
// asks several open sources at once, each through the door it offers for
// programs, and ranks what comes back on the device:
//   Wikipedia, news articles (GDELT), question-and-answer sites (Stack Exchange),
//   technology news (Hacker News), Purili's index of the whole web, the sites
//   the user picked, and, if they run one, their own SearXNG.
// Then it does what a search company does for its customers: opens the best pages,
// takes the passages that answer the question, and ranks again by what they say.
// It never reads Google's or Bing's result pages: their rules forbid it.
import type { FetchLike } from "./engine/adapter";
import { appHeaders, decodeEntities, wikiHeaders, hostOf, isLocalHost } from "./net";

export interface Hit {
  title: string;
  url: string;
  snippet: string;
  date?: string;
  /** How well it fits the question, 0 to 1. */
  score?: number;
}

interface Found extends Hit {
  /** Added to how well the words match: how far to trust this source for this question. */
  bonus: number;
  /** Smallest part of the question's words that must appear. */
  need: number;
}

export interface OwnSearch {
  /** Sites or feeds the user picked. */
  sites?: string[];
  /** Address of the user's own SearXNG. */
  searx?: string;
  /** False in a browser, which can't open other sites. */
  native: boolean;
  /** Ask Purili, an independent index of the whole web (puri.li): no key, no profiles, for personal use. */
  web?: boolean;
  /** Opens a page that was found. Without it, results keep the few words their source gave. */
  read?(url: string): Promise<{ text: string; date?: string } | null>;
}

const FILLER = new Set(
  (
    "a an and are as at be been by can could did do does for from get had has have how i in is it its latest me my of on or please recent should tell than that the their them there these they " +
    "this to today was we were what what's whats when where which who whose why will with would you your about news right now current currently good best any some into out"
  ).split(" "),
);
const wordsOf = (text: string) => text.toLowerCase().replace(/[’']s\b/g, "").match(/[\p{L}\p{N}][\p{L}\p{N}.+#-]*[\p{L}\p{N}+#]|[\p{L}\p{N}]/gu) ?? [];
const keyWords = (query: string) => {
  const all = [...new Set(wordsOf(query))];
  const kept = all.filter((w) => !FILLER.has(w));
  return kept.length ? kept : all;
};
/** "cars" and "car", "baked" and "baking" count as the same word. */
const stem = (w: string) => (w.length > 4 ? w.replace(/(ies|ing|ed|es|s|e|y)$/, "") : w);

const NEWS = /\b(news|headlines?|latest|recent(ly)?|today|tonight|yesterday|this (morning|week|month)|election|breaking|happened|announce[ds]?)\b/i;
const TECH = /\b(ai|llms?|gpus?|cpus?|software|apps?|phones?|android|iphone|ios|computers?|laptops?|programming|code|coding|startups?|open.?source|linux|windows|browsers?|servers?|internet|data|crypto|robots?|chips?|security|privacy|hack(ed|ers?)?|github)\b/i;
const ASK_SITES: [RegExp, string, string][] = [
  [/\b(python|javascript|typescript|java|kotlin|swift|c\+\+|c#|rust|sql|css|html|regex|compiler|function|exception|stack trace|npm|git|docker|react)\b/i, "stackoverflow", "stackoverflow.com"],
  [/\b(stains?|clean(ing)?|smells?|declutter|laundry)\b/i, "lifehacks", "lifehacks.stackexchange.com"],
  [/\b(cook(ing)?|recipes?|bak(e|ing)|oven|dough|sauce|meat|chicken|rice|eggs?|freeze|fridge|ingredients?|spices?)\b/i, "cooking", "cooking.stackexchange.com"],
  [/\b(leak(s|ing)?|paint(ing)?|drill|drywall|plumbing|faucet|toilet|tiles?|insulation|outlet|breaker|gutter|screws?)\b/i, "diy", "diy.stackexchange.com"],
  [/\b(car|engine|brakes?|tires?|tyres?|oil change|transmission)\b/i, "mechanics", "mechanics.stackexchange.com"],
  [/\b(visa|flight|airport|layover|passport|luggage)\b/i, "travel", "travel.stackexchange.com"],
  [/\b(tax(es)?|mortgage|invest(ing|ment)?|401k|ira|loan|credit (card|score)|budget)\b/i, "money", "money.stackexchange.com"],
  [/\b(plants?|garden(ing)?|lawn|soil|tomatoes|prune|compost)\b/i, "gardening", "gardening.stackexchange.com"],
  [/\b(dogs?|cats?|puppy|kitten|aquarium)\b/i, "pets", "pets.stackexchange.com"],
];

const plain = (html: string) =>
  decodeEntities(html.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
const day = (v: string | number | undefined) => {
  const d = v === undefined ? NaN : new Date(v).getTime();
  return Number.isNaN(d) ? undefined : new Date(d).toISOString().slice(0, 10);
};
const query = (params: Record<string, string | number>) => Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

async function json<T>(fetchImpl: FetchLike, url: string, headers?: Record<string, string>): Promise<T> {
  const res = await fetchImpl(url, { headers: { Accept: "application/json", ...appHeaders(), ...headers } });
  if (!res.ok) throw new Error(`${hostOf(url)} answered ${res.status}`);
  return JSON.parse(await res.text()) as T;
}

async function wikipedia(fetchImpl: FetchLike, words: string[]): Promise<Found[]> {
  const data = await json<{ query?: { pages?: { title: string; index: number; extract?: string }[] } }>(
    fetchImpl,
    `https://en.wikipedia.org/w/api.php?${query({ action: "query", generator: "search", gsrsearch: words.join(" "), gsrlimit: 5, prop: "extracts", exintro: 1, explaintext: 1, exchars: 500, exlimit: "max", format: "json", formatversion: 2, origin: "*" })}`,
    wikiHeaders(),
  );
  // An article about exactly what was asked counts for more than one that only touches it.
  const asked = new Set(words.map(stem));
  const about = (title: string) => keyWords(title).every((w) => asked.has(stem(w)));
  return (data.query?.pages ?? [])
    .sort((a, b) => a.index - b.index)
    .map((p) => ({ title: `${p.title} - Wikipedia`, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`, snippet: plain(p.extract ?? ""), bonus: about(p.title) ? 0.45 : 0.25, need: 0.5 }));
}

// GDELT asks for at most one request every five seconds.
let newsAt = 0;
async function news(fetchImpl: FetchLike, words: string[], days: number): Promise<Found[]> {
  const wait = newsAt + 5500 - Date.now();
  newsAt = Math.max(Date.now(), newsAt + 5500);
  if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait, 6000)));
  const asked = words.filter((w) => w.length > 2).map((w) => w.replace(/[^\p{L}\p{N}]/gu, " ")).slice(0, 5);
  if (!asked.length) return [];
  const data = await json<{ articles?: { url?: string; title?: string; seendate?: string; domain?: string }[] }>(
    fetchImpl,
    `https://api.gdeltproject.org/api/v2/doc/doc?${query({ query: `${asked.join(" ")} sourcelang:english`, mode: "artlist", format: "json", maxrecords: 12, timespan: `${Math.min(days, 90)}d`, sort: "hybridrel" })}`,
  );
  return (data.articles ?? [])
    .filter((a) => a.url && a.title)
    .map((a) => {
      const t = a.seendate?.match(/^(\d{4})(\d\d)(\d\d)/);
      return { title: plain(a.title!).replace(/ ([%,.:;!?])/g, "$1"), url: a.url!, snippet: `News article from ${a.domain ?? hostOf(a.url!)}`, date: t ? `${t[1]}-${t[2]}-${t[3]}` : undefined, bonus: 0.35, need: 0.5 };
    });
}

async function answers(fetchImpl: FetchLike, words: string[], site: string, host: string): Promise<Found[]> {
  const data = await json<{ items?: { question_id: number; title: string; excerpt?: string; body?: string; last_activity_date?: number }[] }>(
    fetchImpl,
    `https://api.stackexchange.com/2.3/search/excerpts?${query({ order: "desc", sort: "relevance", q: words.slice(0, 6).join(" "), site, pagesize: 5 })}`,
  );
  return (data.items ?? []).map((i) => ({ title: `${plain(i.title)} - ${host}`, url: `https://${host}/q/${i.question_id}`, snippet: plain(i.body ?? i.excerpt ?? "").slice(0, 500), bonus: 0.15, need: 0.5, date: i.last_activity_date ? day(i.last_activity_date * 1000) : undefined }));
}

async function techNews(fetchImpl: FetchLike, words: string[], days?: number): Promise<Found[]> {
  const since: Record<string, string> = days ? { numericFilters: `created_at_i>${Math.floor(Date.now() / 1000) - days * 86400}` } : {};
  const data = await json<{ hits?: { title?: string; url?: string; objectID: string; story_text?: string; created_at?: string }[] }>(
    fetchImpl,
    `https://hn.algolia.com/api/v1/search?${query({ query: words.join(" "), tags: "story", hitsPerPage: 6, ...since })}`,
  );
  return (data.hits ?? []).filter((h) => h.title).map((h) => ({ title: plain(h.title!), url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, snippet: plain(h.story_text ?? "").slice(0, 500) || "Shared on Hacker News", date: day(h.created_at), bonus: 0.1, need: 0.6 }));
}

async function searxng(fetchImpl: FetchLike, address: string, text: string, days?: number): Promise<Found[]> {
  const range: Record<string, string> = !days ? {} : { time_range: days <= 1 ? "day" : days <= 31 ? "month" : "year" };
  const base = address.replace(/\/+(search\/?)?$/, "");
  const res = await fetchImpl(`${base}/search?${query({ q: text, format: "json", ...range })}`, { headers: { Accept: "application/json" } });
  if (res.status === 403) throw new Error("Your SearXNG refused. In its settings.yml, add json under search: formats: and restart it.");
  if (!res.ok) throw new Error(`Your SearXNG answered ${res.status}.`);
  const data = JSON.parse(await res.text()) as { results?: { url?: string; title?: string; content?: string; publishedDate?: string | null }[] };
  return (data.results ?? []).filter((r) => r.url).slice(0, 12).map((r, i) => ({ title: plain(r.title ?? r.url!), url: r.url!, snippet: plain(r.content ?? "").slice(0, 500), date: day(r.publishedDate ?? undefined), bonus: 1 - i * 0.05, need: 0 }));
}

/** Purili's index of the whole web, or its pages of one site. */
export async function wholeWeb(fetchImpl: FetchLike, text: string, site?: string): Promise<Found[]> {
  const found = await onePage(fetchImpl, text, site);
  if (found.length > 2) return found;
  // It wants every word to be there, so ask again with one word less: "who wrote the novel Piranesi" is "novel piranesi".
  const words = keyWords(text);
  if (words.length < 3) return found;
  const wider = await Promise.all([words.slice(1), words.slice(0, -1)].map((w) => onePage(fetchImpl, w.join(" "), site).catch(() => [])));
  const seen = new Set(found.map((h) => h.url));
  return [...found, ...wider[0].flatMap((h, i) => [h, wider[1][i]]).concat(wider[1].slice(wider[0].length))].filter((h, i) => h && (i < found.length || (!seen.has(h.url) && !!seen.add(h.url))));
}

async function onePage(fetchImpl: FetchLike, text: string, site?: string): Promise<Found[]> {
  const data = await json<{ results?: { title?: string; url?: string; description?: string }[] }>(fetchImpl, `https://puri.li/api/search?${query({ q: `${site ? `site:${site} ` : ""}${text}`.slice(0, 400) })}`);
  return (data.results ?? [])
    .filter((r) => r.url && siteAddress(r.url))
    .slice(0, 10)
    .map((r, i) => ({ title: plain(r.title || r.url!), url: r.url!, snippet: plain(r.description ?? ""), bonus: 0.5 - i * 0.04, need: site ? 0 : 0.4 }));
}

/** The text Purili kept of a page, for where the page itself can't be opened. */
export async function storedPage(fetchImpl: FetchLike, url: string): Promise<string> {
  const data = await json<{ content?: string }>(fetchImpl, `https://puri.li/api/context?${query({ url })}`);
  return data.content?.trim() ?? "";
}

/** The parts of a page that say most about the question, in the page's order. */
export function passagesOf(text: string, question: string, max = 640): string {
  const words = [...new Set(keyWords(question).map(stem))];
  const amount = /\b(how (long|many|much|tall|high|far|old|big|heavy|often|fast|hot|cold|deep)|what (temperature|year|time|price|size|date)|when|cost|price|capacity|deduction)\b/i.test(question);
  const todo = /\bhow (to|do|can|should)\b/i.test(question);
  const pieces: string[] = [];
  const had = new Set<string>();
  const add = (p: string) => {
    const key = p.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (key && !had.has(key) && had.add(key)) pieces.push(p);
  };
  for (const line of text.split(/\n+/)) {
    let piece = "";
    for (const s of line.replace(/^[#•|\s]+/, "").split(/(?<=[.!?])\s+/)) {
      if (piece && piece.length + s.length > 230) {
        add(piece);
        piece = "";
      }
      piece += `${piece ? " " : ""}${s.slice(0, 400)}`;
    }
    if (piece) add(piece);
  }
  const has = pieces.slice(0, 600).map((p) => {
    const in_ = new Set(wordsOf(p).map(stem));
    return words.filter((w) => in_.has(w));
  });
  // A word found everywhere on the page says little about where the answer is.
  const often = new Map(words.map((w) => [w, has.filter((h) => h.includes(w)).length]));
  const worth = has.map((h, i) => {
    const p = pieces[i];
    const said = h.reduce((n, w) => n + 1 / (1 + Math.log(often.get(w)!)), 0);
    // A heading repeats the question; what answers it is a sentence, a number or a step.
    const sentence = /[.!:]/.test(p) ? 1 : p.length < 40 ? 0.3 : 0.6;
    return said * sentence * (/\?\s*$/.test(p) ? 0.5 : 1) * (amount && /\d/.test(p) ? 1.6 : 1) * (todo && /^(\d+[.)]|step|first|then|next|use|mix|apply|press|blot|add|open|turn|put|pour|rinse|hold)\b/i.test(p) ? 1.5 : 1);
  });
  const order = worth.map((w, i) => ({ w, i })).filter((x) => x.w > 0).sort((a, b) => b.w - a.w || a.i - b.i);
  const picked: number[] = [];
  let room = max;
  for (const { i } of order) {
    // The line after a heading or a question is where the answer starts.
    for (const k of pieces[i].length < 110 && !/[.!]$/.test(pieces[i]) && pieces[i + 1] ? [i, i + 1] : [i]) {
      if (picked.includes(k) || (picked.length && pieces[k].length + 3 > room)) continue;
      picked.push(k);
      room -= pieces[k].length + 3;
    }
    if (room < 80) break;
  }
  return picked.sort((a, b) => a - b).map((i) => pieces[i]).join(" … ").slice(0, max);
}

// ---- the user's own sites ---------------------------------------------------------

/** "bbc.com/news" as a full address, or null when it isn't one on the internet. */
export function siteAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    return !/^https?:$/.test(u.protocol) || isLocalHost(hostOf(u.href)) || u.username || u.password ? null : u.href;
  } catch {
    return null;
  }
}

/** The entries of an RSS or Atom feed, or the headlines linked on a page. */
export function readFeed(text: string, base: string): Hit[] {
  const full = (href: string) => {
    try {
      const u = new URL(plain(href), base);
      return /^https?:$/.test(u.protocol) ? u.href : "";
    } catch {
      return "";
    }
  };
  const tag = (x: string, names: string) => x.match(new RegExp(`<(?:${names})\\b[^>]*>([\\s\\S]*?)</(?:${names})>`, "i"))?.[1] ?? "";
  const items = text.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi);
  if (items) {
    return items
      .slice(0, 200)
      .map((x) => ({
        title: plain(tag(x, "title")),
        url: full(x.match(/<link\b(?![^>]*rel=["'](?!alternate))[^>]*href=["']([^"']+)/i)?.[1] ?? tag(x, "link")),
        snippet: plain(plain(tag(x, "description|summary|content"))).slice(0, 500),
        date: day(plain(tag(x, "pubDate|published|updated|dc:date"))),
      }))
      .filter((h) => h.title && h.url);
  }
  const host = hostOf(base);
  const links = [...text.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)].slice(0, 600);
  return links.map((l) => ({ title: plain(l[2]), url: full(l[1]), snippet: "" })).filter((h) => h.title.split(" ").length >= 4 && hostOf(h.url) === host);
}

const kept = new Map<string, { at: number; hits: Hit[] }>();
async function fromSite(fetchImpl: FetchLike, site: string): Promise<Hit[]> {
  const had = kept.get(site);
  if (had && Date.now() - had.at < 15 * 60_000) return had.hits;
  const get = async (url: string) => {
    const res = await fetchImpl(url, { headers: { Accept: "application/rss+xml, application/atom+xml, text/html, */*" } });
    const landed = (res as { url?: string }).url;
    if (!res.ok || (landed && isLocalHost(hostOf(landed)))) throw new Error(`${hostOf(url)} answered ${res.status}`);
    return res.text();
  };
  let text = await get(site);
  let from = site;
  const feed = /<(rss|feed|rdf:RDF)\b/i.test(text.slice(0, 2000)) ? null : text.match(/<link\b[^>]*type=["']application\/(?:rss|atom)\+xml["'][^>]*>/i)?.[0].match(/href=["']([^"']+)/i)?.[1];
  if (feed) {
    const url = siteAddress(new URL(plain(feed), site).href);
    const better = url ? await get(url).catch(() => null) : null;
    if (better) [text, from] = [better, url!];
  }
  const hits = readFeed(text, from);
  kept.set(site, { at: Date.now(), hits });
  return hits;
}

// ---- all together -----------------------------------------------------------------

/** How much of the question is in a result, 0 to 1; words in the title count most. */
function match(words: string[], hit: Hit): { part: number; score: number } {
  const title = new Set(wordsOf(hit.title).map(stem));
  const body = new Set(wordsOf(`${hit.title} ${hit.snippet}`).map(stem));
  const stems = words.map(stem);
  const inBody = stems.filter((w) => body.has(w)).length / stems.length;
  return { part: inBody, score: inBody + 0.5 * (stems.filter((w) => title.has(w)).length / stems.length) };
}

/** How many pages are opened for one search. */
const READ = 5;

/** Searches the open sources at the same time. Fails only when every one of them did. */
export async function ownSearch(fetchImpl: FetchLike, how: OwnSearch, text: string, max: number, recentDays?: number): Promise<Hit[]> {
  const words = keyWords(text).slice(0, 10);
  if (!words.length) return [];
  const fresh = !!recentDays || NEWS.test(text);
  const asks: Promise<Found[]>[] = [wikipedia(fetchImpl, words)];
  if (how.web) asks.push(wholeWeb(fetchImpl, text));
  if (fresh) asks.push(news(fetchImpl, words, recentDays ?? 14));
  if (TECH.test(text)) asks.push(techNews(fetchImpl, words, recentDays ?? (fresh ? 30 : undefined)));
  const site = ASK_SITES.find(([topic]) => topic.test(text));
  if (site && !fresh) asks.push(answers(fetchImpl, words, site[1], site[2]));
  if (how.searx) asks.push(searxng(fetchImpl, how.searx, text, recentDays));
  if (how.native) for (const s of how.sites ?? []) asks.push(fromSite(fetchImpl, s).then((all) => all.map((h) => ({ ...h, bonus: 0.45, need: 0.5 }))));

  // One slow source doesn't hold up the others.
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("too slow")), 11_000));
  late.catch(() => {});
  const all = await Promise.allSettled(asks.map((a) => Promise.race([a, late])));
  let found = all.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  if (all.every((r) => r.status === "rejected")) {
    // The news can still know something when the encyclopedia doesn't answer.
    const more = fresh ? null : await Promise.race([news(fetchImpl, words, 90), new Promise<null>((r) => setTimeout(() => r(null), 11_000))]).catch(() => null);
    const why = [...new Set(all.map((r) => (r.status === "rejected" ? String((r.reason as Error)?.message ?? r.reason) : "")))].join("; ").slice(0, 200);
    if (!more) throw new Error(`None of the search sources answered (${why}). Check the internet connection.`);
    found = more;
  }
  const oldest = recentDays ? Date.now() - (recentDays + 1) * 86_400_000 : 0;
  const rank = (all: Found[]) =>
    all
      .map((h, i) => ({ h, ...match(words, h), i }))
      .filter((x) => x.part >= x.h.need && !(x.h.date && Date.parse(x.h.date) < oldest))
      // An encyclopedia rarely has this week's news.
      .map((x) => ({ ...x, total: x.score + x.h.bonus - (fresh && !x.h.date ? 0.5 : 0) }))
      .sort((a, b) => b.total - a.total || a.i - b.i)
      .map(({ h, total }) => ({ ...h, score: Math.round(Math.max(0, Math.min(1, total / 2.5)) * 100) / 100 }));
  const seen = new Set<string>();
  const perSite = new Map<string, number>();
  let best = rank(found)
    .filter((h) => {
      // Two pages of a site at most, unless the user picked it.
      const n = (perSite.get(hostOf(h.url)) ?? 0) + 1;
      perSite.set(hostOf(h.url), n);
      if (n > 2 && !how.sites?.some((s) => hostOf(s) === hostOf(h.url))) return false;
      const key = `${h.title.toLowerCase()}`;
      const url = h.url.replace(/^https?:\/\/(www\.)?|[#?].*$|\/$/g, "");
      if (seen.has(key) || seen.has(url)) return false;
      seen.add(key).add(url);
      return true;
    });
  // Say why the user's own server gave nothing, rather than hide it.
  const mine = how.searx ? all[asks.length - 1 - (how.native ? (how.sites ?? []).length : 0)] : null;
  if (!best.length && mine?.status === "rejected") throw mine.reason;
  if (how.read) {
    const read = how.read;
    const opened = await Promise.all(
      best.slice(0, READ).map(async (h) => {
        const page = await Promise.race([read(h.url), new Promise<null>((r) => setTimeout(() => r(null), 7_000))]).catch(() => null);
        const said = page ? passagesOf(page.text, text) : "";
        // A page that no longer has what was found keeps the words it was found by.
        const better = said && match(words, { ...h, snippet: said }).part >= match(words, h).part;
        return { ...h, ...(better && { snippet: said, bonus: h.bonus + 0.2 }), ...(page?.date && !h.date && { date: page.date }) };
      }),
    );
    best = rank([...opened, ...best.slice(READ)]);
  }
  return best.slice(0, max).map(({ bonus: _b, need: _n, ...h }) => h);
}
