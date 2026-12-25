// Decides in code whether a message needs a lookup, and tidies the search words.
// Small models are bad at the yes/no question (Qwen3 1.7B searches for "hi"), so
// clear cases never reach the model; it only decides the ones in between.

export interface ChatLine {
  role: "user" | "agent";
  text: string;
}

export type SearchIntent = "search" | "none" | "unsure";

const NO_SEARCH = /\b(don'?t|do not|no need to|without) (web ?)?(search|look|google|brows)/i;
const EXPLICIT =
  /\b(web ?-?search|search (the )?(web|internet|online)|(do|run|try) (a |another |the )?search|search (for|up|again|it|that|this)|google (it|that|this|for)|look (it|that|this|them|him|her)? ?up\b|look (online|on the (web|internet))|check online|find (it |out )?online|browse the)/i;
const CURRENT =
  /\b(price|prices|stock|stocks|shares?|ticker|market cap|exchange rate|latest|newest|recent(ly)?|current(ly)?|today|tonight|tomorrow|yesterday|last night|right now|this (morning|week|weekend|month|season|year)|news|headlines|weather|forecast|scores?|standings|who won|who is winning|release date|when (is|does|will)|how much (is|does|are|do)|open now)\b/i;
/** Messages made only of these words are small talk. */
const SMALL_TALK = new Set(
  (
    "hi hii hiya hello hey heya yo sup good morning afternoon evening night thanks thank thx ty you so much very lot a for the your help that this it helps helped is was " +
    "ok okay cool great nice awesome perfect wow got makes sense lol haha hahaha bye goodbye see later never mind no nope yes yeah yep sure there everyone all again and that's it's works worked love i appreciate"
  ).split(" "),
);
export const isSmallTalk = (message: string) => {
  if (GREETING_QUESTION.test(message)) return true;
  const words = message.toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}']+/gu) ?? [];
  return !message.includes("?") && words.every((w) => SMALL_TALK.has(w));
};
const GREETING_QUESTION = /^\s*((hi|hello|hey)[,! ]*)?(there[,! ]*)?(how are you|how'?s it going|what'?s up|who are you|what can you do)\b.{0,25}$/i;
const WRITING =
  /^\s*(please |can you |could you |now )*(write|draft|compose|rewrite|rephrase|reword|proofread|edit|fix|correct|translate|shorten|expand|format|brainstorm|tell me a (joke|story)|make up|code|debug|refactor|explain (your|that|this))\b/i;
const OPINION = /\b(your (opinion|view|take|favou?rite)|what do you think|do you (like|prefer|agree)|would you rather)\b/i;
const YES = /^\s*(yes|yeah|yep|yup|sure|ok(ay)?|please( do)?|do (it|that)|go (ahead|for it)|try (it|that|again)|sounds good)\b.{0,50}$/i;
const NEW_QUESTION = /\?|^\s*(who|what|when|where|why|how|which|is|are|does|did|can|tell|explain|show|give)\b/i;
const OFFER = /\b(search|look (it |that |this )?up|look for|find (the )?(latest|current|more|updated)|check (online|the web))\b/i;

/** True when the user asks for a search in so many words. */
export function asksForSearch(message: string): boolean {
  return EXPLICIT.test(message) && !NO_SEARCH.test(message);
}

function ownIntent(message: string): SearchIntent {
  if (NO_SEARCH.test(message)) return "none";
  if (EXPLICIT.test(message)) return "search";
  if (isSmallTalk(message) || GREETING_QUESTION.test(message)) return "none";
  if (WRITING.test(message) || OPINION.test(message)) return "none";
  if (CURRENT.test(message)) return "search";
  return "unsure";
}

/** Whether the latest user message needs a lookup, reading short follow-ups in context. */
export function searchIntent(chat: ChatLine[]): SearchIntent {
  const last = chat.map((m) => m.role).lastIndexOf("user");
  if (last < 0) return "unsure";
  const message = chat[last].text.trim();
  // "Yeah, go ahead": yes to what the agent offered.
  const before = chat.slice(0, last);
  const reply = before.length > 0 && before[before.length - 1].role === "agent" ? withoutSources(before[before.length - 1].text) : "";
  if (YES.test(message) && !NO_SEARCH.test(message)) {
    if (OFFER.test(reply.slice(-400))) return "search";
    if (/\b(try|again)\b/i.test(message)) return searchIntent(before.filter((_, i) => i < before.length - (reply ? 1 : 0)));
  }
  const own = ownIntent(message);
  if (own !== "unsure" || message.length > 60) return own;
  // "It's another company": a correction to a question that needed a lookup.
  const earlier = before.filter((m) => m.role === "user").slice(-1)[0];
  const inherited = earlier ? ownIntent(earlier.text) : "unsure";
  if (inherited === "search") return "search";
  // "Another one please", after a joke or a poem.
  return inherited === "none" && message.length <= 40 && !NEW_QUESTION.test(message) ? "none" : "unsure";
}

/** What the user wants to know: "yes, try that" and "it's another company" lean on the message before. */
export function currentQuestion(chat: ChatLine[]): string {
  const users = chat.filter((m) => m.role === "user").map((m) => m.text.trim());
  const last = users.pop() ?? "";
  const isYes = YES.test(last) && !CURRENT.test(last);
  if (!isYes && (last.length > 60 || NEW_QUESTION.test(last) || ownIntent(last) !== "unsure")) return last;
  while (users.length > 0) {
    const earlier = users.pop()!;
    if (!YES.test(earlier)) return isYes ? earlier : `${earlier} (${last})`;
  }
  return last;
}

/** Drops the source list the app adds under a reply. */
export function withoutSources(text: string): string {
  return text.replace(/\n+\*\*Sources\*\*\n[\s\S]*$/, "").trimEnd();
}

/** The last few messages, short enough for a planning prompt. */
export function chatForPlanning(chat: ChatLine[], lines = 5): string {
  return chat
    .slice(-lines)
    .map((m) => {
      const flat = withoutSources(m.text).replace(/\s+/g, " ").trim();
      const max = m.role === "user" ? 300 : 160;
      return `${m.role === "user" ? "User" : "Assistant"}: ${flat.length > max ? `${flat.slice(0, max)}…` : flat}`;
    })
    .join("\n");
}

/** Removes repeats and years nobody mentioned from a model-written query. */
export function tidyQuery(query: string, chat: string, now = new Date()): string {
  const seen = new Set<string>();
  const words = query
    .replace(/^(please |do an? )?(web ?search|search)( the web)?( for)?:?\s+/i, "")
    .split(/\s+/)
    .filter((w) => {
      const key = w.toLowerCase().replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, "");
      if (!key) return false;
      if (/^(19|20)\d{2}$/.test(key) && Number(key) !== now.getFullYear() && !chat.includes(key)) return false;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return words.slice(0, 10).join(" ").replace(/[\s,;:.-]+$/, "").replace(/\s+(and|or|of|the|for|in|on)$/i, "");
}

/** True when two queries would bring back much the same results. */
export function sameSearch(a: string, b: string): boolean {
  const filler = /^((19|20)\d{2}|latest|recent|current|today|now|new|news|update|updates|price|prices|info|information)$/;
  const words = (q: string) => new Set((q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !filler.test(w)));
  const [x, y] = [words(a), words(b)];
  const shared = [...y].filter((w) => x.has(w)).length;
  return shared >= Math.min(x.size, y.size) * 0.8;
}

// ---- stock prices ------------------------------------------------------------------

const STOCK = /\b(stocks?|share price|shares (of|in)|ticker)\b/i;
const NOT_STOCK = /\b((in|out of|back in|low) stock|stock (photos?|images?|footage|market|markets|exchange|pot|broth|rom|android)|chicken stock|beef stock|vegetable stock)\b/i;
const STOCK_FLUFF = new Set(
  (
    "ehat hwat waht wht wat whta stock stocks share shares price prices ticker symbol quote value worth current currently latest today todays today's now right live recent " +
    "trading trades news update updates market cap trend trends performance chart the a an of for in on and is what whats what's how much " +
    "company inc search web websearch find get check look up me please do hey hi can you could tell show give it its it's yahoo finance google nasdaq nyse"
  ).split(" "),
);

/** The company or ticker when a query is about a stock, else null. */
export function stockSubject(query: string): string | null {
  if (!STOCK.test(query) || NOT_STOCK.test(query)) return null;
  const words = query
    .replace(/[?!,;:"“”()]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/\.$/, "").replace(/['’]s$/i, ""))
    .filter((w) => w && !STOCK_FLUFF.has(w.toLowerCase()) && !/^(19|20)\d{2}$/.test(w));
  return words.length > 0 && words.length <= 4 ? words.join(" ") : null;
}

/** True when the user only wants the number, so a quote alone answers it. */
export function wantsOnlyPrice(message: string): boolean {
  return (
    /\b(price|quote|trading at|worth|how much)\b/i.test(message) &&
    !/\b(news|why|history|forecast|predict|should|compare|versus|vs|latest|analysis)\b/i.test(message) &&
    !asksForSearch(message)
  );
}

// ---- dates ----------------------------------------------------------------------------

/** Reads a result's date line ("2026-11-27", "Fri, 27 Nov 2026 …", "3 days ago"). */
export function parseDate(text: string, now = new Date()): Date | null {
  const ago = text.match(/\b(\d+|an?) (minute|hour|day|week|month|year)s? ago\b/i);
  if (ago) {
    const n = /^\d/.test(ago[1]) ? Number(ago[1]) : 1;
    const ms = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 }[ago[2].toLowerCase()]!;
    return new Date(now.getTime() - n * ms);
  }
  const m = text.match(/\b\d{4}-\d{2}-\d{2}\b|\b(\d{1,2} )?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2},? )?\d{4}\b/i);
  if (!m) return null;
  const t = Date.parse(/^\d{4}-/.test(m[0]) ? `${m[0]}T12:00:00` : `${m[0].replace(/\./g, "")} 12:00`);
  return Number.isNaN(t) || t > now.getTime() + 2 * 864e5 ? null : new Date(t);
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const DAYS = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
export const shortDate = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
export const longToday = (d = new Date()) => `${DAYS[d.getDay()]}, ${shortDate(d)}`;

/** "Nov 27, 2026, 25 days old", so a small model doesn't have to do the maths. */
export function dateWithAge(d: Date, now = new Date()): string {
  const days = Math.round((now.getTime() - d.getTime()) / 864e5);
  const age = days <= 0 ? "today" : days === 1 ? "yesterday" : days < 60 ? `${days} days old` : days < 700 ? `${Math.round(days / 30)} months old` : `${Math.round(days / 365)} years old`;
  return `${shortDate(d)}, ${age}`;
}

// ---- replies --------------------------------------------------------------------------

/**
 * Passes a streamed reply on until the model starts its own "Sources" list; the
 * app adds a correct one. Call flush() at the end to release a held-back line.
 */
export function dropSourceList(onText: (t: string) => void) {
  let line = ""; // current line, held back while it could still become the heading
  let held = "";
  let stopped = false;
  const bare = (s: string) => s.toLowerCase().replace(/[*#_\s]/g, "");
  const isHeading = (s: string) => /^(sources|references)(:.*)?$/.test(bare(s));
  const couldBe = (s: string) => {
    const b = bare(s);
    return ["sources:", "references:"].some((h) => h.startsWith(b) || b.startsWith(h));
  };
  return {
    push(text: string) {
      for (const ch of text) {
        if (stopped) return;
        held += ch;
        if (ch === "\n") {
          if (isHeading(line)) {
            stopped = true;
            return;
          }
          // Blank lines wait too, so none are left dangling before a dropped list.
          if (line.trim()) {
            onText(held);
            held = "";
          }
          line = "";
          continue;
        }
        line += ch;
        if (!couldBe(line)) {
          onText(held);
          held = "";
        }
      }
    },
    flush() {
      if (!stopped && held.trim() && !isHeading(line)) onText(held);
      held = "";
    },
  };
}
