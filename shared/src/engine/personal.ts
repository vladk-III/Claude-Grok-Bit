// Finds out in code whether a question is about the user's own life (messages,
// calendar, email, files) and looks it up there. Used for models that can't call
// tools, and by the chat screen to offer a source that isn't switched on yet.
import type { ConnectorId, ToolSpec } from "../connectors";
import { formatLocal } from "../connectors";
import { clipMiddle, keywords, relevantPassages } from "./compact";
import type { ChatLine } from "./intent";

export type PersonalSource = "messages" | "calendar" | "email" | "files";

export const SOURCE_CONNECTORS: Record<PersonalSource, ConnectorId[]> = {
  messages: ["texts", "messages"],
  calendar: ["calendar"],
  email: ["gmail"],
  files: ["files", "drive"],
};

export interface PersonalPlan {
  sources: PersonalSource[];
  /** False when it could also be about public news ("what did the mayor say?"). */
  sure: boolean;
  /** Who it's about, as the user wrote it ("mom", "Alex"). */
  person?: string;
  /** Words to look for. */
  query?: string;
  /** App the user named, e.g. WhatsApp. */
  app?: string;
  range?: { from: Date; to: Date };
}

// ---- which source --------------------------------------------------------------------

const ON_THE_WEB = /\b(on|search|check|browse|from) (the )?(web|internet|online)\b|\bgoogle (it|that|this|for)\b|\bweb ?search\b/i;
const WRITES = /^\s*(please |can you |could you |now |help me )*(write|draft|compose|rewrite|rephrase|proofread|translate|fix|edit|correct)\b/i;
const REPLIES = /\b(reply|replies|respond|response|answer) (to|back)\b/i;

const CHAT_APPS = "whatsapp|messenger|signal|telegram|instagram|discord|slack|snapchat|viber|google chat|teams";
const MESSAGES = new RegExp(
  [
    `\\b(my|any|new|unread|recent|latest|last|these|those) (\\w+ ){0,2}(texts?|text messages?|sms|messages|dms?|chats?|voicemails?)\\b`,
    `\\b(texts?|sms|messages?|dms?) (from|with|between)\\b`,
    `\\b(texted|messaged|dm'?e?d) (me|us)\\b`,
    `\\b(text|message|dm|write|get back to|reply to|respond to|answer) (me|us)\\b(?! (a|an|the|some|about|how|what|why|code|down)\\b)`,
    `\\bwho (has )?(texted|messaged|wrote|replied)\\b`,
    `\\bwhat (did|does|has|was) (?!you\\b|the\\b|it\\b|this\\b|that\\b)[\\w'’. -]{2,30} (say|said|saying|want|write|written|text|send|sent|ask|tell) ?(me|us|to me|about|when|yesterday|today|last|earlier|this|\\?|$)`,
    `\\b(did|has|have) (?!you\\b|the\\b|it\\b)[\\w'’. -]{2,30} (repl(y|ied)|respond(ed)?|text(ed)?|message(d)?|get back|got back|gotten back|written back|write back|answer(ed)?)\\b`,
    `\\bdid (?!you\\b|it\\b|we\\b|i\\b)[\\w'’. -]{2,30} (agree|confirm|decide|promise|mention|accept|cancel|let me know|tell me|say|ask)\\b`,
    `\\b(heard|hear) (back )?from\\b`,
    `\\b(in|on|from) (my )?(${CHAT_APPS})\\b`,
    `\\bmy (${CHAT_APPS})\\b`,
  ].join("|"),
  "i",
);
const CALENDAR = new RegExp(
  [
    `\\b(my|our) (\\w+ ){0,3}(calendar|schedule|agenda|meetings?|appointments?|events?|day look|week look|next meeting)\\b`,
    `\\b(am|are) (i|we) (free|busy|available|booked|doing anything|working)\\b`,
    `\\bdo (i|we) have (anything|something|any|a|an|time|plans|\\w+ (meeting|appointment))\\b.*\\b(today|tomorrow|tonight|on|at|this|next|meeting|appointment|plans|scheduled|planned)\\b`,
    `\\bwhat('?s| is| do i have| have i got| am i doing)( happening)? (on |planned |scheduled )*(for )?(my (day|week|calendar|schedule|agenda)|today|tonight|tomorrow|this (week|weekend|morning|afternoon|evening)|next week)\\??\\s*$`,
    `\\bwhat (do|have) (i|we) (have|got) (on|planned|scheduled|today|tonight|tomorrow|this|next)\\b`,
    `\\bwhen('?s| is| are| do i have| does)? (my|our)\\b`,
    `\\b(check|look at|see|in|on) (my|the) calendar\\b`,
  ].join("|"),
  "i",
);
const EMAIL = new RegExp(
  [
    `\\b(my|any|new|unread|recent|latest|last) (\\w+ ){0,2}(e-?mails?|inbox|mail|gmail)\\b`,
    `\\b(e-?mails?|mail) (from|with|about|that)\\b`,
    `\\be-?mailed (me|us)\\b`,
    `\\b(did|has) [\\w'’. -]{2,30} e-?mail(ed)?\\b`,
    `\\b(in|check|search|through) (my )?(inbox|gmail|outlook|e-?mails?)\\b`,
    `\\bmy (\\w+ ){0,2}(order|package|parcel|delivery|flight|train|bus|hotel|booking|reservation|receipt|invoice|bill|tracking number|subscription|tickets?)\\b`,
  ].join("|"),
  "i",
);
const FILES = /\b(my|our) (\w+ ){0,2}(files?|documents?|docs?|notes|pdfs?|spreadsheets?|sheets?|slides|drive|resume|cv|contract|lease)\b|\b(did|have) i (write|written|note|noted|jot|jotted)( down)?\b|\b(file|document|doc|pdf|spreadsheet) (i|that i|we|called|named)\b|\b(google )?(drive|docs|sheets)\b.*\b(find|open|read|check)\b|\b(in|check|search) (my )?(google )?drive\b/i;

/** Sources a message clearly points to, by its own words. */
export function sourcesNamed(message: string): PersonalSource[] {
  if (ON_THE_WEB.test(message)) return [];
  if (WRITES.test(message) && !REPLIES.test(message)) return [];
  const out: PersonalSource[] = [];
  if (MESSAGES.test(message)) out.push("messages");
  if (EMAIL.test(message)) out.push("email");
  if (CALENDAR.test(message)) out.push("calendar");
  if (FILES.test(message)) out.push("files");
  // "Did Alex email me?" also fits the wording for messages.
  // So does "what does my lease say".
  if (out.includes("messages") && !/\b(texts?|texted|sms|messages?|messaged|dms?)\b/i.test(message) && ((out.includes("email") && /\be-?mail/i.test(message)) || out.includes("files"))) {
    return out.filter((s) => s !== "messages");
  }
  return out;
}

const THEIRS =
  /\b(i|i'm|my|me|mine|we|us|our|mom|mum|mama|mother|dad|papa|father|wife|husband|son|daughter|brother|sister|grandma|grandpa|aunt|uncle|cousin|boss|landlord|girlfriend|boyfriend|texts?|texted|sms|dms?|messaged?|e-?mails?|inbox|calendar)\b/i;

const FOLLOW_UP = /^\s*(and|what about|how about|or|also|then|ok(ay)?,? and|on|from|with)\b/i;

/** What to look up in the user's own data for the latest message, or null when it isn't about that. */
export function personalPlan(chat: ChatLine[], now = new Date()): PersonalPlan | null {
  const users = chat.filter((m) => m.role === "user").map((m) => m.text.trim());
  const message = users[users.length - 1] ?? "";
  let sources = sourcesNamed(message);
  const before = users.length > 1 ? users[users.length - 2] : "";
  if (sources.length === 0 && message.length <= 50 && FOLLOW_UP.test(message) && !ON_THE_WEB.test(message)) {
    // "And tomorrow?", "what about Dad?"
    sources = sourcesNamed(before);
    if (sources.length === 0) return null;
    const earlier = detailsOf(before, now);
    const own = detailsOf(message, now);
    const person = own.person ?? (own.range ? earlier.person : message.replace(FOLLOW_UP, "").replace(/[^\p{L}\p{N} '’-]/gu, "").trim() || undefined);
    return { sources, sure: THEIRS.test(before) || THEIRS.test(message), person: person && cleanPerson(person), query: own.query ?? earlier.query, app: own.app ?? earlier.app, range: own.range ?? earlier.range };
  }
  return sources.length > 0 ? planFor(sources, users, now) : null;
}

/** The details of a lookup whose sources are already decided. */
export function planFor(sources: PersonalSource[], users: string[], now = new Date()): PersonalPlan {
  const d = detailsOf(users[users.length - 1] ?? "", now);
  if (d.pronoun) {
    // "What did she say?": whoever was mentioned last.
    for (let i = users.length - 2; i >= 0 && !d.person; i--) d.person = detailsOf(users[i], now).person;
  }
  const { pronoun: _p, ...rest } = d;
  return { sources, sure: THEIRS.test(users[users.length - 1] ?? ""), ...rest };
}

/** "Connect my Gmail": the connector's group, else null. */
export function asksToConnect(message: string): ConnectorId[] | null {
  const m = message.match(/\b(?:connect|link|hook up|set up|add)(?: to)? (?:my |the |your )?(.{3,40})/i)?.[1];
  if (!m || message.length > 80) return null;
  if (/\b(texts?|sms|text messages?)\b/i.test(m)) return ["texts"];
  if (/\b(whatsapp|messenger|signal|telegram|instagram|messages?|messaging)\b/i.test(m)) return ["messages", "texts"];
  if (/\b(gmail|e-?mail|inbox|yahoo|icloud mail)\b/i.test(m)) return ["gmail"];
  if (/\bcalendar\b/i.test(m)) return ["calendar"];
  if (/\b(drive|google docs|google sheets|google slides)\b/i.test(m)) return ["drive"];
  if (/\b(slack|notion|outlook|zapier|composio|github|todoist|asana|trello|dropbox)\b/i.test(m)) return ["apps"];
  return null;
}

/** Asks for advice, ideas or an explanation: about the user, but not something written down anywhere. */
const ADVICE =
  /^\W*(please |can you |could you |hey |hi )*(give me|help me|teach me|show me how|explain|recommend|suggest|plan me|make me|why (do|does|is|are|am)|how (can|do|should|could|would) (i|we)|should (i|we)|(what|which|where|when) (\w+ )?(should|could|can|would) (i|we))\b|\b(tips|ideas|advice|recommendations?|best|cheapest|good|better)\b.{0,60}\b(for|to) (me|my|us|our)\b/i;

/** True when a message is about the user, though not clearly about one source. */
export function aboutTheUser(message: string): boolean {
  return /\b(i|i'm|my|me|mine|we|our|us)\b/i.test(message) && !ON_THE_WEB.test(message) && !WRITES.test(message) && !ADVICE.test(message);
}

// ---- who, what and when ----------------------------------------------------------------

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTH = "january|february|march|april|may|june|july|august|september|october|november|december";
const NOT_A_PERSON = new Set(
  (
    "a an the my our your his her their me you i we us it he she they them him this that these those who what which any anyone anybody someone somebody everyone new last latest recent next " +
    "today tomorrow yesterday tonight week weekend month morning afternoon evening work now earlier yet and or about for at in on of is was did do does have has not no all more " +
    "email emails mail gmail inbox text texts message messages sms calendar schedule meeting appointment file files document documents phone app " +
    `sunday monday tuesday wednesday thursday friday saturday ${MONTH.replace(/\|/g, " ")} ${CHAT_APPS.replace(/\|/g, " ")}`
  ).split(" "),
);
const VERBS =
  "text|texts|texted|message|messages|messaged|say|says|said|saying|email|emails|emailed|e-mail|e-mailed|write|writes|wrote|written|send|sends|sent|reply|replied|respond|responded|answer|answered|ask|asks|asked|tell|tells|told|want|wants|wanted|get back|got back|gotten back|mention|mentioned|need|needed";
const NAME = "((?:(?:my|our|the) )?[\\p{L}][\\p{L}'’-]*(?: [\\p{Lu}][\\p{L}'’-]+)?)";
const PERSON_PATTERNS = [
  new RegExp(`\\b(?:did|has|have|does|is|was)\\s+${NAME}\\s+(?:ever |already |just )?(?:${VERBS})\\b`, "u"),
  new RegExp(`\\b(?:from|with|between me and)\\s+${NAME}`, "u"),
  new RegExp(`(?:^|\\s)${NAME}['’]s\\s+(?:\\w+ )?(?:texts?|messages?|e-?mails?|reply|invite|birthday|party)\\b`, "u"),
  new RegExp(`(?:^|\\s)${NAME}\\s+(?:${VERBS.split("|").filter((v) => /ed$|said|wrote|sent|told/.test(v)).join("|")})\\b`, "u"),
];

function cleanPerson(raw: string): string | undefined {
  const words = raw.replace(/^(my|our|the)\s+/i, "").replace(/['’]s$/i, "").split(" ");
  while (words.length > 1 && NOT_A_PERSON.has(words[words.length - 1].toLowerCase())) words.pop();
  return NOT_A_PERSON.has(words[0].toLowerCase()) ? undefined : words.join(" ");
}

function detailsOf(message: string, now: Date): Omit<PersonalPlan, "sources" | "sure"> & { pronoun?: boolean } {
  // Sentence starts are lowercased so "Has Mom" and "has Mom" read alike.
  const text = message.trim().replace(/^\p{Lu}(?=\p{Ll}+ )/u, (c) => c.toLowerCase());
  const out: Omit<PersonalPlan, "sources" | "sure"> & { pronoun?: boolean } = {};
  for (const re of PERSON_PATTERNS) {
    const m = text.match(re);
    if (!m) continue;
    const who = cleanPerson(m[1]);
    if (who) {
      out.person = who;
      break;
    }
  }
  if (!out.person && /\b(she|he|they|her|him|them)\b/i.test(text)) out.pronoun = true;
  const app = text.match(new RegExp(`\\b(${CHAT_APPS})\\b`, "i"))?.[1];
  if (app) out.app = app;
  out.range = timeRange(text, now) ?? undefined;
  const about = text.match(/\b(?:about|regarding|mention(?:s|ed|ing)?|containing|called|named|titled)\s+(.+)$/i)?.[1];
  const mine = text.match(/\b(?:my|our) (?:next |last |latest |upcoming )*([\p{L} '’-]{3,40}?)(?: (?:appointment|meeting|with|on|at|today|tomorrow|this|next|arrive|coming|due|confirmation|say|is)\b|[?.!,]|$)/iu)?.[1];
  const words = topicWords(about ?? (MESSAGES.test(message) && !FILES.test(message) ? "" : mine) ?? "", out.person);
  if (words) out.query = words;
  return out;
}

const NOT_A_TOPIC = /^(texts?|messages?|e-?mails?|inbox|mail|calendar|schedule|agenda|meetings?|appointments?|events?|files?|documents?|docs?|notes?|pdfs?|drive|day|week|weekend|month|today|tomorrow|tonight|yesterday|morning|afternoon|evening|week|look|like|unread|latest|recent|new|next|last|mom|dad|\w*day)$/i;

function topicWords(text: string, person: string | undefined): string {
  const who = new Set((person ?? "").toLowerCase().split(" "));
  return keywords(text.replace(new RegExp(`\\b(${CHAT_APPS})\\b`, "gi"), " "))
    .filter((w) => !NOT_A_TOPIC.test(w) && !who.has(w.toLowerCase()))
    .slice(0, 3)
    .join(" ");
}

/** The days a message talks about ("tomorrow", "on Friday", "last week"), or null. */
export function timeRange(text: string, now = new Date()): { from: Date; to: Date } | null {
  const t = text.toLowerCase();
  const day = (offset: number, length = 1) => {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return { from, to: new Date(from.getFullYear(), from.getMonth(), from.getDate() + length, 0, 0, -1) };
  };
  const toMonday = (now.getDay() + 6) % 7;
  const n = t.match(/\b(?:last|past) (\d{1,3}) (day|week|month)s?\b/);
  if (n) {
    const days = Number(n[1]) * { day: 1, week: 7, month: 30 }[n[2] as "day"]!;
    return day(-days, days + 1);
  }
  if (/\bday after tomorrow\b/.test(t)) return day(2);
  if (/\btomorrow\b/.test(t)) return day(1);
  if (/\byesterday\b|\blast night\b/.test(t)) return day(-1, 2);
  if (/\b(today|tonight|this (morning|afternoon|evening))\b/.test(t)) return day(0);
  if (/\bnext week\b/.test(t)) return day(7 - toMonday, 7);
  if (/\blast week\b/.test(t)) return day(-7 - toMonday, 7);
  if (/\b(this|the) weekend\b/.test(t)) return now.getDay() === 0 ? day(0) : day(5 - toMonday, 2);
  if (/\bthis week\b|\bmy week\b/.test(t)) return day(-toMonday, 7);
  if (/\b(this|next) month\b/.test(t)) return day(0, 31);
  if (/\blast month\b/.test(t)) return day(-31, 32);
  const name = t.match(new RegExp(`\\b(last |next |on |this )?(${DAY_NAMES.join("|")})\\b`));
  if (name) {
    const ahead = (DAY_NAMES.indexOf(name[2]) - now.getDay() + 7) % 7;
    // "What did Sam say on Friday" looks back, "am I free on Friday" ahead.
    const past = name[1] === "last " || /\b(did|said|sent|texted|wrote|emailed|was|were)\b/.test(t);
    return day(past ? (ahead === 0 ? -7 : ahead - 7) : ahead);
  }
  const date = t.match(new RegExp(`\\b(${MONTH})\\.? (\\d{1,2})\\b`)) ?? t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (date) {
    const month = date.length === 4 ? Number(date[2]) - 1 : MONTH.split("|").indexOf(date[1]);
    const from = new Date(date.length === 4 ? Number(date[1]) : now.getFullYear(), month, Number(date[date.length - 1]));
    return { from, to: new Date(from.getFullYear(), month, from.getDate(), 23, 59, 59) };
  }
  return null;
}

const FAMILY = [
  ["mom", "mum", "mama", "mommy", "mother", "ma"],
  ["dad", "papa", "daddy", "father", "pa"],
  ["grandma", "grandmother", "nana", "granny"],
  ["grandpa", "grandfather", "granddad"],
  ["wife", "wifey"],
  ["husband", "hubby"],
];

/** Names a contact may be saved under: "mom" may be "Mum" or "Mama" in the phone book. */
export function personNames(person: string): string[] {
  const p = person.trim().replace(/^(my|our)\s+/i, "").toLowerCase();
  return FAMILY.find((f) => f.includes(p)) ?? [p];
}

/** Whether a name in a list of messages is the person asked about (whole words, so "Al" isn't "Alex"). */
export function isPerson(name: string, person: string): boolean {
  const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const have = words(name);
  return personNames(person).some((p) => {
    const want = words(p);
    return want.length > 0 && want.every((w) => have.includes(w) || (w.length >= 4 && have.some((h) => h.startsWith(w))));
  });
}

// ---- looking it up ---------------------------------------------------------------------

export interface Lookup {
  /** Findings for the prompt, one block per source. */
  notes: string;
  /** How many messages, events or files turned up. */
  found: number;
}

type Row = Record<string, unknown>;
const rowsOf = (out: string, key?: string): Row[] => {
  try {
    const v = JSON.parse(out) as unknown;
    const list = key && !Array.isArray(v) ? (v as Row)[key] : v;
    return Array.isArray(list) ? (list as Row[]) : [];
  } catch {
    return [];
  }
};
const flat = (v: unknown, max: number) => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
};

export async function lookUp(
  plan: PersonalPlan,
  deps: {
    tools: ToolSpec[];
    runTool(name: string, input: unknown): Promise<string>;
    onTool(label: string, ok: boolean): void;
    onStatus?(text: string): void;
    question: string;
    /** Characters the notes may take. */
    max: number;
    now?: Date;
  },
): Promise<Lookup> {
  const now = deps.now ?? new Date();
  const has = (name: string) => deps.tools.some((t) => t.name === name);
  const blocks: string[] = [];
  let found = 0;

  const run = async (name: string, input: Row): Promise<string | null> => {
    const label = deps.tools.find((t) => t.name === name)!.label(input as never);
    deps.onStatus?.(label.replace(/^Searched/, "Searching").replace(/^Checked/, "Checking").replace(/^Listed/, "Looking through").replace(/^Read /, "Reading "));
    try {
      const out = await deps.runTool(name, input);
      deps.onTool(label, true);
      return out;
    } catch (err) {
      deps.onTool(label, false);
      blocks.push(`${label}: failed. ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };
  const add = (heading: string, lines: string[]) => {
    found += lines.length;
    if (lines.length > 0) blocks.push(`### ${heading}\n${lines.join("\n")}`);
  };
  /** Runs a search with every detail, then with fewer until something turns up. */
  const widen = async (name: string, tries: Row[], key?: string) => {
    const seen = new Set<string>();
    for (const input of tries) {
      const id = JSON.stringify(input);
      if (seen.has(id)) continue;
      seen.add(id);
      const out = await run(name, input);
      if (out === null) return [];
      const rows = rowsOf(out, key);
      if (rows.length > 0) return rows;
    }
    return [];
  };
  const clean = (r: Row) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined));
  const daysBack = plan.range ? Math.max(1, Math.ceil((now.getTime() - plan.range.from.getTime()) / 864e5)) : undefined;
  const inRange = (r: Row) => {
    if (!plan.range || plan.range.from > now) return true;
    const t = Date.parse(String(r.date ?? "").replace(/^\w{3} /, "").replace(" ", "T"));
    return Number.isNaN(t) || (t >= plan.range.from.getTime() && t <= plan.range.to.getTime());
  };
  const about = plan.person ? ` with ${plan.person}` : "";

  if (plan.sources.includes("messages")) {
    for (const name of ["texts_search", "messages_search"]) {
      if (!has(name)) continue;
      if (name === "texts_search" && plan.app) continue;
      const base = clean({ person: plan.person, max: 30, ...(name === "messages_search" && { app: plan.app }) });
      const rows = await widen(name, [
        clean({ ...base, query: plan.query, days: daysBack ?? 30 }),
        clean({ ...base, days: daysBack ?? 30 }),
        clean({ ...base, days: 365 }),
      ]);
      const day = rows.filter(inRange);
      add(
        `${name === "texts_search" ? "Text messages" : "Chat app messages"}${about}, newest first`,
        (day.length > 0 ? day : rows).map((r) => {
          const sent = r.to !== undefined;
          return `- ${r.date}, ${sent ? `the user to ${r.to}` : `${r.from}`}${r.app ? ` (${r.app}${r.chat ? `, ${r.chat}` : ""})` : ""}: ${flat(r.text, 300)}`;
        }),
      );
    }
  }
  if (plan.sources.includes("email") && has("email_search")) {
    const rows = await widen("email_search", [
      clean({ from: plan.person, query: plan.query, days: daysBack, unread: /\bunread\b/i.test(deps.question) || undefined, max: 8 }),
      clean({ query: [plan.person, plan.query].filter(Boolean).join(" ") || undefined, max: 8 }),
      clean({ from: plan.person, max: 8 }),
    ]);
    add(
      "Email, newest first",
      rows.map((r) => `- ${r.date}, from ${flat(r.from, 60)}: "${flat(r.subject, 90)}" ${flat(r.snippet, 160)}`),
    );
    // One specific email was asked about: read it.
    if (rows.length > 0 && rows[0].id && (plan.person || plan.query || rows.length === 1)) {
      const full = await run("email_read", { id: rows[0].id });
      if (full) blocks.push(`### The newest of those emails\n${relevantPassages(full, deps.question, 1800)}`);
    }
  }
  if (plan.sources.includes("calendar") && has("calendar_events")) {
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const later = new Date(now.getTime() + 60 * 864e5);
    const range = plan.range ?? { from: now, to: plan.query || plan.person ? later : new Date(now.getTime() + 7 * 864e5) };
    const days = { start: iso(range.from), end: iso(range.to) };
    const rows = await widen("calendar_events", [clean({ ...days, query: plan.query ?? plan.person, max: 30 }), { ...days, max: 30 }], "events");
    add(
      `Calendar, ${days.start === days.end ? days.start : `${days.start} to ${days.end}`}`,
      rows.map((r) => `- ${r.start}${r.allDay ? " (all day)" : ` to ${String(r.end).split(" ").pop()}`}: ${flat(r.title, 100)}${r.location ? ` at ${flat(r.location, 80)}` : ""}${r.notes ? ` (${flat(r.notes, 120)})` : ""}`),
    );
    if (rows.length === 0) blocks.push(`### Calendar\nNothing on the calendar from ${days.start} to ${days.end}.`);
  }
  if (plan.sources.includes("files")) {
    const words = plan.query || topicWords(deps.question, undefined);
    if (has("files_list")) {
      const files = rowsOf((await run("files_list", {})) ?? "").map((f) => String(f.name));
      let name = files.find((f) => words && keywords(words).some((w) => f.toLowerCase().includes(w.toLowerCase())));
      for (const w of name ? [] : keywords(words).slice(0, 3)) {
        name = String(rowsOf((await run("files_search", { query: w })) ?? "")[0]?.file ?? "") || undefined;
        if (name) break;
      }
      name ??= files.length === 1 ? files[0] : undefined;
      if (files.length > 0) add("Files the user added", files.slice(0, 20).map((f) => `- ${f}`));
      const text = name && (await run("files_read", { name }));
      if (text) blocks.push(`### From ${name}\n${relevantPassages(text, deps.question, 1800)}`);
    }
    if (has("drive_search")) {
      const rows = await widen("drive_search", [clean({ query: words || undefined, max: 8 }), { max: 8 }]);
      add("Google Drive, newest first", rows.map((r) => `- ${flat(r.name, 90)} (${r.type}, ${r.date})`));
      const text = words && rows[0]?.id ? await run("drive_read", { id: rows[0].id }) : null;
      if (text) blocks.push(`### From ${flat(rows[0].name, 90)}\n${relevantPassages(text, deps.question, 1800)}`);
    }
  }
  if (found === 0) blocks.push(`Nothing was found${plan.person ? ` for "${plan.person}"` : ""}${plan.query ? ` about "${plan.query}"` : ""}.`);
  const room = Math.max(400, Math.floor(deps.max / Math.max(1, blocks.length)));
  // Newest first, so what doesn't fit is the oldest.
  const notes = blocks.map((b) => (b.length > room && b.startsWith("### ") ? `${b.slice(0, room).replace(/\n[^\n]*$/, "")}\n(older ones left out)` : clipMiddle(b, room)));
  return { notes: `Now: ${formatLocal(now)}\n\n${notes.join("\n\n")}`, found };
}
