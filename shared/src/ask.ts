// Questions about the user's own numbers: "how much did I spend on food this month?", "how
// often did I run in December?", "when did I last change the oil?". Counted and added up here,
// exactly and at once: small models are bad at sums, and none is needed. When a question
// isn't clearly about something the user keeps, there is no answer and others may try.
import { agenda } from "./agenda";
import { notesOf } from "./apps/keep";
import { accountOf, accounts, totalNow } from "./apps/account";
import { cash, ledgerOf, ledgers, standing } from "./apps/ledger";
import { isNumeric, localDate, type AppField, type AppTable, type MiniApp, type Row } from "./apps/spec";
import type { MiniAppStore } from "./apps/store";
import { peopleAsked } from "./people";
import { nameOf, titleOf } from "./apps/tasks";
import type { DayEvent } from "./apps/today";
import { isLate, todoOf } from "./apps/todo";
import { clockHere, formatNumber, marksHere, timeText } from "./apps/widget";

export interface Answer {
  /** The answer in a few words. */
  head: string;
  /** Where it comes from: the same time before, the biggest entries. */
  lines: string[];
  app?: string;
}
export const answerText = (a: Answer) => `**${a.head}**${a.lines.length ? `\n\n${a.lines.map((l) => `- ${l}`).join("\n")}` : ""}`;

// ---- time -----------------------------------------------------------------------------

const MONTHS = "january february march april may june july august september october november december".split(" ");
const COUNTS = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");
const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monday = (d: Date) => plus(d, -((d.getDay() + 6) % 7));
interface Span {
  /** Both days belong to it. */
  from: string;
  to: string;
  say: string;
  /** The time before it, as much of it as has passed of this one. */
  before?: { from: string; to: string; say: string };
}

/** The time a question is about, and the question without it. */
export function spanIn(text: string, now: Date): { span: Span | null; rest: string } {
  const day = plus(now, 0);
  const s = (from: Date, to: Date, say: string, before?: [Date, Date, string]): Span => ({ from: localDate(from), to: localDate(to), say, ...(before && { before: { from: localDate(before[0]), to: localDate(before[1]), say: before[2] } }) });
  const start = { week: monday(day), month: new Date(day.getFullYear(), day.getMonth(), 1), year: new Date(day.getFullYear(), 0, 1) };
  const back = (unit: string, from: Date, n: number) => (unit === "week" ? plus(from, -7 * n) : unit === "month" ? new Date(from.getFullYear(), from.getMonth() - n, 1) : new Date(from.getFullYear() - n, 0, 1));
  const rules: [RegExp, (m: RegExpMatchArray) => Span | null][] = [
    [/\b(?:so far )?(?:today|tonight|this (?:morning|afternoon|evening))\b/i, () => s(day, day, "today")],
    [/\byesterday\b|\blast night\b/i, () => s(plus(day, -1), plus(day, -1), "yesterday")],
    [/\btomorrow\b/i, () => s(plus(day, 1), plus(day, 1), "tomorrow")],
    [/\bnext week\b/i, () => s(plus(start.week, 7), plus(start.week, 13), "next week")],
    [
      /\b(?:so far )?(?:this|the current) (week|month|year)\b/i,
      ([, u]) => {
        const unit = u.toLowerCase() as "week" | "month" | "year";
        const from = start[unit];
        const was = back(unit, from, 1);
        const gone = Math.round((day.getTime() - from.getTime()) / 864e5);
        const end = plus(was, gone);
        return s(from, plus(back(unit, from, -1), -1), `this ${unit}`, [was, end < from ? end : plus(from, -1), `by this point last ${unit}`]);
      },
    ],
    [/\b(?:in )?(?:the )?(?:last|past|previous) (week|month|year)\b/i, ([m, u]) => {
      const unit = u.toLowerCase() as "week" | "month" | "year";
      // "In the past week" is the last seven days.
      if (/\bpast\b/i.test(m)) {
        const n = { week: 7, month: 30, year: 365 }[unit];
        return s(plus(day, 1 - n), day, `in the past ${unit}`, [plus(day, 1 - 2 * n), plus(day, -n), `the ${unit} before`]);
      }
      const from = back(unit, start[unit], 1);
      return s(from, plus(start[unit], -1), `last ${unit}`, [back(unit, from, 1), plus(from, -1), `the ${unit} before`]);
    }],
    [new RegExp(`\\b(?:in |over |during )?(?:the )?(?:last|past) (\\d{1,3}|${COUNTS.slice(1).join("|")}|few|couple of) (day|week|month|year)s\\b`, "i"), ([, c, u]) => {
      const n = /^\d/.test(c) ? Number(c) : COUNTS.indexOf(c.toLowerCase()) > 0 ? COUNTS.indexOf(c.toLowerCase()) : /few/i.test(c) ? 3 : 2;
      if (!n) return null;
      const unit = u.toLowerCase();
      const go = (from: Date, k: number) => (unit === "day" ? plus(from, -k) : unit === "week" ? plus(from, -7 * k) : unit === "month" ? new Date(from.getFullYear(), from.getMonth() - k, from.getDate()) : new Date(from.getFullYear() - k, from.getMonth(), from.getDate()));
      const from = plus(go(day, n), 1);
      return s(from, day, `in the last ${n} ${unit}${n === 1 ? "" : "s"}`, [plus(go(plus(from, -1), n), 1), plus(from, -1), `the ${n} ${unit}${n === 1 ? "" : "s"} before`]);
    }],
    [new RegExp(`\\b(?:in|during|for|since) (${MONTHS.map((m) => `${m.slice(0, 3)}(?:${m.slice(3)})?`).join("|")})\\b(?: (?:of )?(\\d{4}))?`, "i"), ([m, name, y]) => {
      const month = MONTHS.findIndex((x) => x.startsWith(name.toLowerCase().slice(0, 3)));
      const year = y ? Number(y) : month > day.getMonth() ? day.getFullYear() - 1 : day.getFullYear();
      const from = new Date(year, month, 1);
      const say = `${MONTHS[month][0].toUpperCase()}${MONTHS[month].slice(1)}${year === day.getFullYear() ? "" : ` ${year}`}`;
      return /^since/i.test(m) ? s(from, day, `since ${say}`) : s(from, new Date(year, month + 1, 0), `in ${say}`);
    }],
    [/\bin (20\d{2})\b/i, ([, y]) => s(new Date(Number(y), 0, 1), new Date(Number(y), 11, 31), `in ${y}`)],
  ];
  for (const [re, make] of rules) {
    const m = text.match(re);
    const span = m && make(m);
    if (m && span) return { span, rest: `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}`.replace(/\s+/g, " ").trim() };
  }
  return { span: null, rest: text };
}

// ---- words ----------------------------------------------------------------------------

const IRREGULAR: Record<string, string> = { ran: "run", swam: "swim", slept: "sleep", drank: "drink", rode: "ride", ate: "eat", bought: "buy", went: "go", did: "do", wrote: "write", biked: "bike", cycled: "cycle", people: "person" };
const stem = (word: string) => {
  const w = word.toLowerCase().replace(/['’]s$/, "");
  if (IRREGULAR[w]) return IRREGULAR[w];
  let s = w.length > 4 ? w.replace(/(?:ies)$/, "y").replace(/(?:ings?|ed|es|s)$/, "") : w.length > 3 ? w.replace(/s$/, "") : w;
  if (s.length < 3) s = w;
  if (s.length > 3 && s[s.length - 1] === s[s.length - 2]) s = s.slice(0, -1);
  return s.length > 3 ? s.replace(/e$/, "") : s;
};
const stems = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? []).map(stem);
/** Words of the question, not of what it is about. */
const ASIDE = new Set(
  "how much many often far long what whats when whens where which who did do does have has had having was were is are am be been ive i we my our me us you the a an of on in at for to from with and or it its that this these those there so total totals sum amount money altogether overall all in ever already usually normally time times last latest recent recently since ago next upcoming left still currently now per day days week weeks month months year years average get got go going make made spend spent spending pay paid cost costs buy bought tell show say please can could give exactly about around just really most more less than entry entries record recorded log logged logs write wrote written keep kept add added number count again up out by"
    .split(" ")
    .flatMap((w) => [w, stem(w)]),
);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const ME = /\b(?:i|i've|i'm|we|we've|me|my|our)\b/i;
/** About what will or should be, or about the world: not in the user's entries. */
const NOT = /\b(?:should|could i|can i|will|would|might|need(?:ed)? to|do i need|supposed|recommend\w*|suggest\w*|is it (?:ok|good|bad|healthy|safe)|explain|why|write|draft|translate|build|create|remind me to|search|online|google|web|internet)\b/i;

type Kind = "sum" | "count" | "average" | "most" | "least" | "last" | "next" | "groups";
interface Ask {
  kind: Kind;
  /** About money. */
  money: boolean;
  /** What is measured: kilometres, minutes. */
  unit?: RegExp;
  per?: "day" | "week" | "month";
  /** Of a task list: what is open, done or overdue. */
  state?: "open" | "done" | "late" | "due";
  unpaid?: boolean;
  terms: string[];
  words: string[];
  span: Span | null;
}

const FAR = /\b(?:dist\w*|km|kms|kilomet\w*|miles?|mi|met(?:er|re)s?)\b/i;
const LONG = /\b(?:minutes?|mins?|hours?|hrs?|duration)\b/i;

export function readAsk(message: string, now = new Date()): Ask | null {
  const text = message.replace(/\s+/g, " ").trim().replace(/[?!.\s]+$/, "").replace(/^(?:(?:hey|hi|ok|okay|so|and|please|crewbit)[, ]+|(?:can|could) you (?:please )?(?:tell|show) me |tell me |show me |do you know )+/i, "");
  if (text.length < 8 || text.length > 160 || NOT.test(text) || /[.!?] \S/.test(text)) return null;
  const { span, rest } = spanIn(text, now);
  if (!ME.test(text) && !/^total\b/i.test(text)) return null;
  const money = /\b(?:spen[dt]|spending|expenses?|paid|pay|cost(?:s|ed)?|earn(?:ed)?|money|owed?|unpaid|expensive|cheap\w*)\b/i.test(rest);
  const per = rest.match(/\b(?:per|a|each|every) (day|week|month)\b/i)?.[1].toLowerCase() as Ask["per"];
  let kind: Kind | null = null;
  if (/^(?:what|where) (?:do|did|have|am) i (?:usually )?(?:spen[dt]|spending) (?:the )?(?:most|my money|money)|where (?:does|did|is) (?:all )?my money\b|\bspending by\b|break ?down (?:of )?my (?:spending|expenses)/i.test(rest)) kind = "groups";
  else if (/\b(?:biggest|highest|largest|longest|heaviest|farthest|furthest|most expensive|best)\b/i.test(rest)) kind = "most";
  else if (/\b(?:smallest|lowest|shortest|lightest|cheapest)\b/i.test(rest)) kind = "least";
  else if (/^when (?:did (?:i|we)|(?:was|were) (?:the last time|my last|our last|i last)|have i last)\b|^how long (?:ago|since|(?:is|has) it been since)\b|^(?:the )?last time i\b/i.test(rest)) kind = "last";
  else if (/^when(?:'s| is| are| do i have) (?:my|our|the)?/i.test(rest)) kind = "next";
  else if (per || /\b(?:on average|average)\b/i.test(rest)) kind = "average";
  else if (/\bhow (?:many|often)\b|^(?:number|count) of\b/i.test(rest)) kind = "count";
  else if (/\bhow (?:much|far|long)\b|^what (?:did|have|do) (?:i|we) spen[dt]\b|\btotal\b|^what(?:'s| is| was| are| were) my (?:.{0,20} )?(?:spending|expenses)\b/i.test(rest)) kind = "sum";
  if (!kind) return null;
  const state = /\b(?:overdue|late)\b/i.test(rest) ? "late" : /\b(?:finish\w*|complet\w*|done|get done|got done|tick\w*|check(?:ed)? off)\b/i.test(rest) ? "done" : /\bdue\b/i.test(rest) ? "due" : /\b(?:open|left|to do|remaining|waiting|pending)\b/i.test(rest) ? "open" : undefined;
  const about = rest
    .replace(/\b(?:overdue|late|finish\w*|complet\w*|done|tick(?:ed)?|check(?:ed)? off|due|open|remaining|waiting|pending|expenses?|biggest|highest|largest|longest|heaviest|farthest|furthest|expensive|best|smallest|lowest|shortest|lightest|cheapest|average|earn(?:ed)?|unpaid|owed?|outstanding|break ?down)\b/gi, " ")
    .match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? [];
  const words = about.filter((w) => !ASIDE.has(w.toLowerCase().replace(/['’]/g, "")) && !ASIDE.has(stem(w)));
  return {
    kind,
    money,
    ...(/\bhow far\b|\b(?:farthest|furthest)\b/i.test(rest) ? { unit: FAR } : /\bhow long did\b|\blongest\b|\bhow long have\b|\bhow much time\b/i.test(rest) ? { unit: LONG } : {}),
    ...(per && { per }),
    ...(state && { state }),
    ...(/\b(?:owed?|unpaid|outstanding|(?:not|n't) paid)\b/i.test(rest) && { unpaid: true }),
    terms: [...new Set(words.map(stem))],
    words,
    span,
  };
}

// ---- the answer -----------------------------------------------------------------------

interface Place {
  app: MiniApp;
  t: AppTable;
  rows: Row[];
  /** Words that must be in an entry; the others name the app or a field. */
  filter: string[];
  missing: string[];
  field?: AppField;
  score: number;
}
const inRow = (t: AppTable, r: Row) => new Set(t.fields.flatMap((f) => (f.type === "text" || f.type === "choice" || f.type === "long" ? stems(String(r[f.name] ?? "")) : f.type === "yesno" && r[f.name] ? stems(f.name) : [])));
const has = (set: Set<string>, term: string) => set.has(term) || (term.length > 3 && [...set].some((w) => w.startsWith(term)));
const SPENDING = /\b(?:spend\w*|spent|expens\w*|budget\w*|costs?|money|purchases?)\b/i;
const INCOME = /\b(?:jobs?|clients?|income|sales?|invoices?)\b/i;

/** The one list a question is about, or null when none fits. */
function placeFor(ask: Ask, store: MiniAppStore, message: string): Place | null {
  const all: Place[] = [];
  for (const app of store.list())
    for (const t of app.tables) {
      if (notesOf(app, t)) continue;
      const rows = store.dataOf(app.id).rows[t.name] ?? [];
      const todo = todoOf(t);
      const moneyField = t.fields.find((f) => f.type === "money");
      const names = new Set(stems(`${app.name} ${t.name}`));
      const fields = new Set(t.fields.flatMap((f) => stems(f.name)));
      const words = rows.map((r) => inRow(t, r));
      const options = new Set(t.fields.flatMap((f) => (f.options ?? []).flatMap(stems)));
      let score = 0;
      const filter: string[] = [];
      const missing: string[] = [];
      let field: AppField | undefined;
      for (const term of ask.terms) {
        const numeric = t.fields.find((f) => isNumeric(f) && f.type !== "money" && stems(f.name).some((w) => w === term));
        if (numeric && !ask.money) (field = numeric), (score += 3);
        else if (words.some((w) => has(w, term)) || options.has(term)) filter.push(term), (score += options.has(term) ? 2.5 : 2);
        else if (names.has(term)) score += 1.5;
        else if (fields.has(term)) score += 1;
        else missing.push(term);
      }
      if (ask.unit) field = t.fields.find((f) => isNumeric(f) && ask.unit!.test(f.name.replace(/_/g, " ")));
      if (ask.unit && !field) continue;
      // Stakes are no spending, and have their own answers.
      if (ledgerOf(t) || accountOf(t)) continue;
      if (ask.money) {
        if (!moneyField) continue;
        field = moneyField;
        const earned = /\b(?:earn\w*|owed?)\b/i.test(message);
        const name = `${app.name} ${t.name}`;
        if (INCOME.test(name) !== earned && (INCOME.test(name) || earned)) continue;
        if (SPENDING.test(name)) score += 3;
        if (todo) score -= 2;
        if (ask.unpaid && !t.fields.some((f) => f.type === "yesno" && /\bpaid\b/i.test(f.name))) continue;
      }
      if (ask.state && !todo) continue;
      if (ask.state) score += 1;
      all.push({ app, t, rows, filter, missing, field, score });
    }
  all.sort((a, b) => a.missing.length - b.missing.length || b.score - a.score || b.rows.length - a.rows.length);
  const best = all[0];
  if (!best) return null;
  // With nothing to go by it's a guess, and a word nobody wrote down is a question for someone else.
  if (best.missing.length && !(/\b(?:did|have) (?:i|we)\b|\b(?:i|we)(?:'ve| have)? sp|\bmy (?:spending|expenses)\b/i.test(message) && ask.money && ask.kind === "sum" && SPENDING.test(`${best.app.name} ${best.t.name}`))) return null;
  if (!ask.terms.length && !ask.money && !ask.state) return null;
  return best;
}

const dayOf = (t: AppTable, r: Row): string => {
  const f = t.fields.find((x) => x.type === "date");
  return (f && typeof r[f.name] === "string" ? (r[f.name] as string).slice(0, 10) : "") || localDate(new Date(r.at));
};
/** The day a task was done, as far as it's known. */
const doneOn = (t: AppTable, r: Row) => (typeof r.doneAt === "number" ? localDate(new Date(r.doneAt)) : dayOf(t, r));
const dateFrom = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
function sayDay(day: string, now: Date): string {
  const n = Math.round((dateFrom(day).getTime() - plus(now, 0).getTime()) / 864e5);
  if (n === 0) return "today";
  if (n === -1) return "yesterday";
  if (n === 1) return "tomorrow";
  const d = dateFrom(day);
  return d.toLocaleDateString("en-US", { ...(Math.abs(n) < 7 && { weekday: "long" as const }), month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() && Math.abs(n) > 180 && { year: "numeric" as const }) });
}
const ago = (day: string, now: Date) => {
  const n = Math.round((plus(now, 0).getTime() - dateFrom(day).getTime()) / 864e5);
  return n < 2 ? "" : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : `${Math.round(n / 30.4)} months ago`;
};

/** "What's my prediction balance?", "how did my bets do this month?", "what's my win rate?" */
function balanceAsked(message: string, store: MiniAppStore, now: Date): Answer | null {
  const text = message.replace(/\s+/g, " ").trim();
  if (text.length > 140 || !ME.test(text) || /\b(?:should|would|could|might|will|tips?|advice|recommend\w*|build|create|add|widget)\b/i.test(text) || /[.!?] \S/.test(text)) return null;
  const about = /\b(?:predict\w*|bets?|betting|wagers?|sportsbook|picks)\b/i.test(text);
  const balance = /\bbalance\b|\b(?:account|predictions?|betting|sportsbook) total\b/i.test(text) && !/\b(?:bank|savings|checking|card|credit|work|life)\b/i.test(text);
  if (!balance && !(about && /^(?:so |and |hey |ok )?(?:how|what|which|show|tell|am i|are|is|do i)\b|\?$/i.test(text))) return null;
  const [mine] = accounts(store);
  if (mine && (balance || /\b(?:how much|total|doing|stand|have)\b/i.test(text))) {
    const last = totalNow(mine.a, mine.rows);
    return { head: last ? `Account total: ${cash(mine.app, last.total)}` : "No account total entered yet", lines: [last && `Updated ${sayDay(last.day, now)}`, `From ${mine.app.name}`].filter((x): x is string => !!x), app: mine.app.id };
  }
  const all = ledgers(store);
  const p = all.find((x) => text.toLowerCase().includes(x.app.name.toLowerCase())) ?? all[0];
  if (!p) return null;
  const { span } = spanIn(text, now);
  const s = standing(p.l, p.rows, span?.from, span?.to);
  const money = (n: number, sign = false) => cash(p.app, n, sign);
  const games = s.won + s.lost;
  const record = `${s.won} won, ${s.lost} lost${games ? ` (${Math.round((s.won / games) * 100)}% won)` : ""}`;
  const now_ = `Balance: ${money(s.balance)}`;
  const open = s.open.length ? `Open: ${s.open.length}, ${money(s.atStake)} at stake` : "Nothing open";
  const result = `${s.profit < 0 ? "Lost" : "Won"} ${money(Math.abs(s.profit))} ${span ? span.say : "so far"}`;
  const from = `From ${p.app.name}`;
  if (/\b(?:open|riding|at stake|pending|running)\b/i.test(text)) return { head: open, lines: [...s.open.slice(0, 5).map((r) => `${nameOf(p.t, r)}, ${money(Number(r[p.l.stake.name]) || 0)}`), now_, from], app: p.app.id };
  if (/\b(?:win rate|record|how (?:many|often)|percent\w*)\b/i.test(text)) return { head: `${record}${span ? ` ${span.say}` : ""}`, lines: [result, now_, from], app: p.app.id };
  if (!balance && (span || /\b(?:won|win|lost|lose|made|make|up|down|profit|doing|do|did|gone|going)\b/i.test(text))) return { head: result, lines: [record, now_, open, from], app: p.app.id };
  return { head: now_, lines: [open, result, record, from], app: p.app.id };
}

/** The answer to a question about the user's own entries, or null when it isn't one. */
export function askData(message: string, store: MiniAppStore, o: { now?: Date; events?: DayEvent[] } = {}): Answer | null {
  const now = o.now ?? new Date();
  const days = agenda(message, store, { now, events: o.events, sayDay });
  if (days) return days;
  const person = peopleAsked(message, store, now);
  if (person) return person;
  const balance = balanceAsked(message, store, now);
  if (balance) return balance;
  const ask = readAsk(message, now);
  if (!ask) return null;
  if (ask.kind === "last" || ask.kind === "next") return whenIs(ask, store, now, o.events ?? []);
  const place = placeFor(ask, store, message);
  if (!place) return null;
  const { app, t, field } = place;
  const todo = todoOf(t);
  const said = ask.words.filter((w) => place.filter.includes(stem(w)) || place.missing.includes(stem(w))).join(" ").toLowerCase();
  const span = ask.span;
  const when = span ? ` ${span.say}` : "";
  const inTime = (r: Row, s: { from: string; to: string } | null) => {
    const day = ask.state === "done" ? doneOn(t, r) : dayOf(t, r);
    return !s || (day >= s.from && day <= s.to);
  };
  const paid = ask.unpaid && t.fields.find((f) => f.type === "yesno" && /\bpaid\b/i.test(f.name));
  const fit = place.rows.filter((r) => {
    if (place.missing.length) return false;
    if (paid && r[paid.name]) return false;
    const words = inRow(t, r);
    return place.filter.every((term) => has(words, term));
  });
  const tasks = todo && ask.kind === "count" && !field;
  // Of a list of things to do, those that are open are meant, unless it says otherwise.
  const state = tasks ? (ask.state ?? (/\b(?:did|have i|i've)\b/i.test(message) && !/\b(?:do i|have i got)\b/i.test(message) ? "done" : "open")) : undefined;
  const right = (r: Row) => !todo || !state || (state === "done" ? !!r[todo.tick.name] : state === "late" ? isLate(todo, r, now) : !r[todo.tick.name]);
  const some = fit.filter((r) => right(r) && (state === "late" || inTime(r, span)));
  const marks = marksHere();
  const unit = field && field.type !== "money" ? ` ${field.name.replace(/_/g, " ")}` : "";
  const num = (n: number) => `${formatNumber(n, marks, field?.type === "money", app.currency)}${unit}`;
  const of = (r: Row) => (field && typeof r[field.name] === "number" ? (r[field.name] as number) : null);
  const add = (list: Row[]) => Math.round(list.reduce((n, r) => n + (of(r) ?? 0), 0) * 1e6) / 1e6;
  const entry = (r: Row) => [titleOf(t) || !field ? nameOf(t, r) : "", field && of(r) !== null ? num(of(r)!) : "", sayDay(state === "done" ? doneOn(t, r) : dayOf(t, r), now)].filter(Boolean).join(", ");
  const about = said ? ` ${ask.money ? "on" : "with"} ${said}` : "";
  const from = `From ${app.name}`;
  const answer = (head: string, ...lines: (string | false | undefined)[]): Answer => ({ head, lines: lines.filter((l): l is string => !!l), app: app.id });

  if (tasks) {
    const list = [...some].sort((a, b) => dayOf(t, a).localeCompare(dayOf(t, b)));
    const which = { open: "open", done: "done", late: "overdue", due: "due" }[state!];
    return answer(`${list.length} ${list.length === 1 ? "task" : "tasks"} ${which}${state === "late" ? "" : when}`, ...list.slice(0, 5).map(entry), list.length > 5 && `and ${list.length - 5} more in ${app.name}`);
  }
  if (!some.length) {
    const none = ask.unpaid ? `Nothing is unpaid in ${app.name}` : `Nothing${about}${when} in ${app.name}`;
    const other = !place.missing.length && fit.length ? [...fit].sort((a, b) => dayOf(t, b).localeCompare(dayOf(t, a)))[0] : undefined;
    return answer(none, other && `The latest: ${entry(other)}`);
  }
  const before = span?.before && fit.filter((r) => right(r) && inTime(r, span.before!));
  const compare = (n: number, was: number, text: (n: number) => string, more: string, less: string) => (was > 0 ? (n === was ? `The same as ${span!.before!.say}` : `${text(Math.abs(n - was))} ${n > was ? more : less} than ${span!.before!.say} (${text(was)})`) : undefined);

  if (ask.kind === "groups" || (ask.kind === "sum" && field && /\b(?:by|per) category\b/i.test(message))) {
    const by = t.fields.find((f) => f.type === "choice") ?? titleOf(t);
    if (!by || !field) return null;
    const groups = new Map<string, Row[]>();
    for (const r of some) groups.set(String(r[by.name] ?? "") || "Other", [...(groups.get(String(r[by.name] ?? "") || "Other") ?? []), r]);
    const all = add(some);
    const sorted = [...groups].map(([name, rows]) => ({ name, n: add(rows) })).sort((a, b) => b.n - a.n);
    return answer(`${sorted[0].name}: ${num(sorted[0].n)} of ${num(all)}${when}`, ...sorted.slice(1, 6).map((g) => `${g.name}: ${num(g.n)}`));
  }
  if (ask.kind === "most" || ask.kind === "least") {
    const f = field ?? t.fields.find((x) => x.type === "money") ?? t.fields.find((x) => x.type === "number" && /weight|dist|minute|hour|km|mile/i.test(x.name)) ?? t.fields.find(isNumeric);
    if (!f) return null;
    const value = (r: Row) => r[f.name];
    const list = some.filter((r) => typeof value(r) === "number").sort((a, b) => (Number(value(b)) - Number(value(a))) * (ask.kind === "most" ? 1 : -1));
    if (!list.length) return null;
    const line = (r: Row) => `${titleOf(t) ? `${nameOf(t, r)}, ` : ""}${formatNumber(Number(value(r)), marks, f.type === "money", app.currency)}${f.type === "money" ? "" : ` ${f.name}`}, ${sayDay(dayOf(t, r), now)}`;
    return answer(line(list[0]), list.length > 1 && `Then: ${line(list[1])}`, from);
  }
  if (ask.kind === "average") {
    if (ask.per) {
      // Over the days that could have had an entry: from the first one, or the start of the time asked about.
      const first = [...some].map((r) => dayOf(t, r)).sort()[0];
      const start = dateFrom(span && span.from > first ? span.from : span ? span.from : first);
      const end = span && dateFrom(span.to) < now ? dateFrom(span.to) : plus(now, 0);
      const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 864e5) + 1);
      const parts = Math.max(1, days / { day: 1, week: 7, month: 30.4 }[ask.per]);
      const all = field ? add(some) : some.length;
      const each = all / parts;
      return answer(field ? `${num(Math.round(each * 100) / 100)} a ${ask.per}${about}${when}` : `${said ? `${cap(said)}: ` : ""}${formatNumber(Math.round(each * 10) / 10, marks)} times a ${ask.per}${when}`, `${field ? num(all) : `${all} times`} in ${days} ${days === 1 ? "day" : "days"}`, from);
    }
    const f = field ?? t.fields.find(isNumeric);
    const values = f ? some.map((r) => r[f.name]).filter((v): v is number => typeof v === "number") : [];
    if (!f || !values.length) return null;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return answer(`${formatNumber(Math.round(mean * 100) / 100, marks, f.type === "money", app.currency)}${f.type === "money" ? "" : ` ${f.name}`} on average${about}${when}`, `${values.length} ${values.length === 1 ? "entry" : "entries"} in ${app.name}`);
  }
  if (ask.kind === "sum" && !field) return null;
  if (field) {
    const n = add(some);
    const top = some.filter((r) => of(r) !== null).sort((a, b) => of(b)! - of(a)!);
    return answer(`${num(n)}${ask.unpaid ? " unpaid" : about}${when}`, before && compare(n, add(before), num, "more", "less"), ...(top.length > 1 ? top.slice(0, 3).map(entry) : []), `${some.length} ${some.length === 1 ? "entry" : "entries"} in ${app.name}`);
  }
  const n = some.length;
  const times = (x: number) => `${x} ${x === 1 ? "time" : "times"}`;
  const latest = [...some].sort((a, b) => dayOf(t, b).localeCompare(dayOf(t, a)) || b.at - a.at)[0];
  return answer(/\bhow often|times\b/i.test(message) ? `${said ? `${cap(said)}: ` : ""}${times(n)}${when}` : `${n}${said ? ` ${said}` : ` in ${app.name}`}${when}`, before && compare(n, before.length, times, "more", "fewer"), `The latest: ${sayDay(dayOf(t, latest), now)}`, said ? from : undefined);
}

/** "When did I last …" and "when is my …". */
function whenIs(ask: Ask, store: MiniAppStore, now: Date, events: DayEvent[]): Answer | null {
  if (!ask.terms.length) return null;
  const today = localDate(now);
  const kindOf = /^(?:appointment|meet|event|task|call)/;
  const terms = ask.kind === "next" && ask.terms.some((x) => !kindOf.test(x)) ? ask.terms.filter((x) => !kindOf.test(x)) : ask.terms;
  const found: { day: string; time?: string; title: string; app?: string; appName: string; more: string }[] = [];
  for (const app of store.list())
    for (const t of app.tables) {
      if (notesOf(app, t)) continue;
      const todo = todoOf(t);
      const names = new Set(stems(`${app.name} ${t.name}`));
      const money = t.fields.find((f) => f.type === "money");
      for (const r of store.dataOf(app.id).rows[t.name] ?? []) {
        const words = inRow(t, r);
        if (!terms.every((x) => has(words, x) || (!todo && names.has(x)))) continue;
        if (ask.kind === "last") {
          if (todo && !r[todo.tick.name]) continue;
          const day = todo ? doneOn(t, r) : dayOf(t, r);
          if (day <= today) found.push({ day, title: nameOf(t, r), app: app.id, appName: app.name, more: money && typeof r[money.name] === "number" ? formatNumber(r[money.name] as number, marksHere(), true, app.currency) : "" });
        } else if (todo && !r[todo.tick.name] && r[todo.due.name]) {
          const time = todo.time && String(r[todo.time.name] ?? "");
          found.push({ day: dayOf(t, r), title: nameOf(t, r), app: app.id, appName: app.name, more: "", ...(time && { time }) });
        }
      }
    }
  if (ask.kind === "next")
    for (const e of events) {
      const words = new Set(stems(e.title));
      if (e.end < now.getTime() || !terms.every((x) => has(words, x) || kindOf.test(x))) continue;
      const d = new Date(e.start);
      found.push({ day: localDate(d), title: e.title, appName: "your calendar", more: e.place ?? "", ...(!e.allDay && { time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` }) });
    }
  if (!found.length) return null;
  found.sort((a, b) => (ask.kind === "last" ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day) || (a.time ?? "").localeCompare(b.time ?? "")));
  const [first, second] = found;
  const say = (x: (typeof found)[number]) => `${cap(sayDay(x.day, now))}${x.time ? ` at ${timeText(x.time, clockHere())}` : ""}`;
  return {
    head: `${say(first)}: ${first.title}`,
    lines: [ask.kind === "last" ? ago(first.day, now) : first.day < today ? "It's overdue" : "", first.more, second ? `${ask.kind === "last" ? "Before that" : "Then"}: ${say(second)}${second.title !== first.title ? `, ${second.title}` : ""}` : "", `From ${first.appName}`].filter(Boolean),
    ...(first.app && { app: first.app }),
  };
}
