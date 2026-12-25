// Posts on X. With the user's own X API token the app reads recent posts that
// match, ranks them by how much people reacted, and looks up only the winners'
// names: X charges for every post and every account it returns. Without a token,
// or when X can't be reached, a web search limited to x.com stands in for it.
import { keywords } from "./engine/compact";
import type { FetchLike } from "./engine/adapter";
import type { ResearchConfig } from "./research";

/** US dollars, from docs.x.com (December 2026). X bills a post once per day, however often it is read. */
export const X_PRICE = { post: 0.005, user: 0.01 };
export const X_COMPARE = [10, 30, 50, 100];
export const X_PER_DAY = [5, 10, 20, 50];
export const X_DEFAULTS = { compare: 30, perDay: 10 };

/** The most one search for ten posts can cost. */
export const xCost = (cfg: Pick<ResearchConfig, "xCompare">) => (cfg.xCompare ?? X_DEFAULTS.compare) * X_PRICE.post + 10 * X_PRICE.user;

/** How to get a token, for the settings on the web and the phone. */
export const X_STEPS = [
  "Open console.x.com, sign in with your X account and create an app.",
  "Buy a small amount of credits there, and set a spending limit.",
  "Open the app's keys and copy the Bearer Token.",
  "Paste it below. It stays on this device.",
];
export const X_KEY = "crewbit:x-usage";

export interface XInput {
  query: string;
  max?: number;
  recent_days?: number;
}

/** Counts paid searches per day, on the device. */
export interface XMeter {
  get(): Promise<string | null> | string | null;
  set(value: string): Promise<void> | void;
}

interface Post {
  id: string;
  text: string;
  created_at?: string;
  author_id?: string;
  note_tweet?: { text?: string };
  note_post?: { text?: string };
  public_metrics?: Record<string, number>;
}

const cache = new Map<string, { at: number; out: string }>();
/** For tests. */
export const forgetPosts = () => cache.clear();

/** Search words X understands: no engagement operators (X switched them off for searches), quotes in pairs. */
export function xQuery(raw: string): string {
  let q = raw
    .replace(/\b(min|max)_\w+:\S+/gi, " ")
    .replace(/[“”]/g, '"')
    .replace(/[?!;,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 380);
  if ((q.match(/"/g) ?? []).length % 2) q = q.replace(/"/g, "");
  if (/\bOR\b/.test(q)) q = `(${q.replace(/^\(|\)$/g, "")})`;
  return [q, "-is:retweet", !/\bfrom:/i.test(q) && "-is:reply"].filter(Boolean).join(" ");
}

const metric = (p: Post, ...names: string[]) => names.map((n) => p.public_metrics?.[n]).find((v) => typeof v === "number") ?? 0;
const likes = (p: Post) => metric(p, "like_count");
const reposts = (p: Post) => metric(p, "retweet_count", "repost_count") + metric(p, "quote_count");
const replies = (p: Post) => metric(p, "reply_count");
/** Passing something on says more than a like. */
export const reactions = (p: Post) => likes(p) + 2 * reposts(p) + replies(p);

const oneLine = (s: string) =>
  s
    .replace(/https:\/\/t\.co\/\w+/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Why X can't be used now; the web search takes over. */
class Unavailable extends Error {}

class BadRequest extends Unavailable {
  constructor() {
    super("X didn't understand the search.");
  }
}

/** The posts, ranked. Throws `Unavailable` when something else should be tried. */
async function fromX(fetchImpl: FetchLike, cfg: ResearchConfig, input: XInput, meter: XMeter | undefined, now: Date): Promise<string> {
  const max = input.max ?? 10;
  const compare = Math.min(100, Math.max(10, cfg.xCompare ?? X_DEFAULTS.compare));
  const limit = cfg.xPerDay ?? X_DEFAULTS.perDay;
  const day = now.toISOString().slice(0, 10);
  const [on, used] = ((await meter?.get()) ?? "").split(" ");
  const today = on === day ? Number(used) || 0 : 0;
  if (today >= limit) throw new Unavailable(`Your limit of ${limit} X searches a day is reached (Settings → Web & research).`);

  const get = async (path: string, params: Record<string, string>) => {
    let res: Response;
    try {
      res = (await fetchImpl(`https://api.x.com/2/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${cfg.xToken}` } })) as Response;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") throw err;
      await meter?.set(`${day} ${today}`);
      throw new Unavailable("X couldn't be reached from here. In a browser that can be normal: use the phone app for ranked posts.");
    }
    if (res.status === 401) throw new Unavailable("X rejected the token. Check it in Settings → Web & research.");
    if (res.status === 402) throw new Unavailable("Your X credits are used up. Add some at console.x.com.");
    if (res.status === 403) throw new Unavailable("X doesn't allow this token to search. Check your app at console.x.com.");
    if (res.status === 429) throw new Unavailable("X is limiting requests right now.");
    if (res.status === 400) throw new BadRequest();
    if (!res.ok) throw new Unavailable(`X answered with error ${res.status}.`);
    return (await res.json()) as { data?: unknown };
  };
  // X wants the start inside its last seven days, so stay a little within.
  const days = Math.min(input.recent_days ?? 7, 7);
  const since = days < 7 ? new Date(now.getTime() - days * 864e5).toISOString().replace(/\.\d+Z$/, "Z") : undefined;
  const ask = async (query: string, fields: [string, string]) =>
    ((
      await get("tweets/search/recent", {
        query: xQuery(query),
        max_results: String(compare),
        sort_order: "relevancy",
        [fields[0]]: `created_at,public_metrics,author_id,${fields[1]}`,
        ...(since && { start_time: since }),
      })
    ).data ?? []) as Post[];
  // X is renaming "tweet" to "post" in its API; its own pages use both. A refused request costs nothing.
  const search = (query: string) =>
    ask(query, ["tweet.fields", "note_tweet"]).catch((err) => {
      if (err instanceof BadRequest) return ask(query, ["post.fields", "note_post"]);
      throw err;
    });

  await meter?.set(`${day} ${today + 1}`);
  let posts = await search(input.query);
  // X wants every word in the post. An empty answer costs nothing, so try the main ones.
  const main = keywords(input.query);
  if (posts.length === 0 && main.length > 2 && !/[:"]|\bOR\b/.test(input.query)) posts = await search(main.slice(0, 2).join(" "));
  if (posts.length === 0) return `No posts on X about "${input.query}" in the last ${days === 1 ? "day" : `${days} days`}.`;

  // The same text posted by many accounts counts once.
  const seen = new Set<string>();
  const best = [...posts]
    .sort((a, b) => reactions(b) - reactions(a))
    .filter((p) => {
      const key = oneLine(p.text).toLowerCase().slice(0, 80);
      return seen.has(key) ? false : !!seen.add(key);
    })
    .slice(0, max);
  const names = new Map<string, string>();
  const ids = [...new Set(best.map((p) => p.author_id).filter((id): id is string => !!id))];
  if (ids.length > 0) {
    try {
      for (const u of ((await get("users", { ids: ids.join(",") })).data ?? []) as { id: string; username?: string }[]) if (u.username) names.set(u.id, u.username);
    } catch {
      /* the list is useful without names */
    }
  }
  const lines = best.map((p, i) => {
    const name = p.author_id && names.get(p.author_id);
    const about = [name && `@${name}`, p.created_at?.slice(0, 10), count(likes(p), "like"), count(reposts(p), "repost"), count(replies(p), "reply", "replies")];
    return `${i + 1}. ${oneLine((p.note_tweet ?? p.note_post)?.text ?? p.text).slice(0, 600)}\n   https://x.com/${name ?? "i"}/status/${p.id}\n   ${about.filter(Boolean).join(" · ")}`;
  });
  return (
    `Top posts on X about "${input.query}", by likes, reposts and replies:\n` +
    `Picked from the ${posts.length} most relevant posts of the last ${days === 1 ? "day" : `${days} days`}.\n\n${lines.join("\n\n")}`
  );
}

export interface XHit {
  title: string;
  url: string;
  snippet: string;
  date?: string;
}

export interface XDeps {
  fetch: FetchLike;
  config: ResearchConfig;
  meter?: XMeter;
  /** A web search that only returns pages on x.com. */
  web(input: XInput): Promise<XHit[]>;
  now?: Date;
}

export async function xSearch(deps: XDeps, input: XInput): Promise<string> {
  const now = deps.now ?? new Date();
  const key = JSON.stringify([input.query.toLowerCase(), input.max ?? 10, input.recent_days ?? 7, !!deps.config.xToken]);
  const before = cache.get(key);
  // Several agents of a crew may ask for the same.
  if (before && now.getTime() - before.at < 30 * 60_000) return before.out;
  let why = "For a ranking by likes, add an X token under Settings → Web & research.";
  let out: string | undefined;
  if (deps.config.xToken) {
    try {
      out = await fromX(deps.fetch, deps.config, input, deps.meter, now);
    } catch (err) {
      if (!(err instanceof Unavailable)) throw err;
      why = err.message;
    }
  }
  if (out === undefined) {
    const pages = await deps.web(input).catch((err) => {
      if (!deps.config.xToken) throw err;
      throw new Error(`${why} ${err instanceof Error ? err.message : String(err)}`);
    });
    const hits = pages.filter((h) => /^https?:\/\/(www\.|mobile\.)?(x|twitter)\.com\/\w+\/status\/\d+/i.test(h.url)).slice(0, input.max ?? 10);
    if (hits.length === 0) return `No posts on X about "${input.query}" were found with a web search. ${why}`;
    const lines = hits.map((h, i) => {
      const name = h.url.match(/\.com\/(\w+)\/status/i)?.[1];
      return `${i + 1}. ${oneLine(h.snippet || h.title).slice(0, 600)}\n   ${h.url}\n   ${[name && name !== "i" && `@${name}`, h.date].filter(Boolean).join(" · ") || "date unknown"}`;
    });
    out = `Posts on X about "${input.query}":\nFound with a web search, in no particular order and possibly not the newest: it doesn't show likes. ${why}\n\n${lines.join("\n\n")}`;
  }
  cache.set(key, { at: now.getTime(), out });
  return out;
}
