// Notes and focus time: two ready-made apps Thingkin fills by itself. Being ordinary apps,
// they show on the Apps screen, as widgets and in the backup, and agents can work with them.
import { APP_IDEAS, readyApp } from "./build";
import type { DayEvent, DayLine } from "./today";
import type { MiniAppStore } from "./store";
import { localDate, type AppField, type AppTable, type MiniApp, type Row } from "./spec";
import { cap, nameOf, type Added } from "./tasks";
import { stepOf } from "./steps";
import { todoOf } from "./todo";
import type { Guess } from "./schedule";

// ---- notes ---------------------------------------------------------------------------

/** A table of texts to keep: a title and the text itself, and nothing to tick off. */
export function notesOf(app: Pick<MiniApp, "name">, t: AppTable): { title: AppField; text: AppField; day?: AppField } | null {
  const title = t.fields.find((f) => f.type === "text");
  const text = t.fields.find((f) => f.type === "long");
  if (!title || !text || t.fields.length > 4 || t.fields.some((f) => f.type === "yesno") || !/\b(notes?|notebook|journal|diary)\b/i.test(`${app.name} ${t.name}`)) return null;
  return { title, text, day: t.fields.find((f) => f.type === "date") };
}

/** Made on first use; not offered as an app of its own. */
const FOCUS_LOG = { icon: "⏱", name: "Focus log", ask: "a log of focus time", words: /\bfocus time\b/, design: "NAME: Focus log\nTABLE sessions: task (text); minutes (number); date (date)" };

const making = new Map<string, Promise<MiniApp>>();
/** The ready-made app of that kind: the one there is, or a new one. */
async function ready(store: MiniAppStore, name: string, is: (app: MiniApp) => boolean): Promise<MiniApp> {
  await store.ready;
  const there = store.list().find(is);
  if (there) return there;
  // Two at once would otherwise each make one.
  const busy = making.get(name);
  if (busy) return busy.then(() => ready(store, name, is));
  const work = (async () => {
    const made = readyApp(name === FOCUS_LOG.name ? FOCUS_LOG : APP_IDEAS.find((x) => x.name === name)!, store.list().map((a) => a.name));
    await store.save(made);
    return made;
  })();
  making.set(name, work);
  return work.finally(() => making.delete(name));
}

const MOST = 20_000;
/** Keeps a text as it is, under its first words. */
export async function putNote(store: MiniAppStore, text: string, now = new Date()): Promise<Added & { title: string; appName: string }> {
  const body = text.trim().slice(0, MOST);
  if (!body) throw new Error("A note needs some text.");
  const app = await ready(store, "Notes", (a) => a.tables.some((t) => notesOf(a, t)));
  const t = app.tables.find((x) => notesOf(app, x))!;
  const f = notesOf(app, t)!;
  const first = body.split("\n")[0].replace(/^[#\s*-]+/, "").trim();
  const title = first.length <= 60 ? first : `${first.slice(0, 57).replace(/\s+\S*$/, "")}…`;
  const row = (await store.handle(app.id, { op: "add", table: t.name, values: { [f.title.name]: cap(title), [f.text.name]: body, ...(f.day && { [f.day.name]: localDate(now) }) } }))!;
  return { app: app.id, table: t.name, row: row.id, title: cap(title), appName: app.name };
}

/** "Take a note: the gate code is 4411". */
export function noteSaid(message: string): string | null {
  const text = message.trim();
  const m =
    text.match(/^(?:please |can you |could you |hey,? )*(?:take|make|write|add|save|create|jot down)(?: down)?(?: me)? (?:a |this |this as a |the following )?(?:quick |new )?note(?: down)?(?: to self)?(?:\s*[:,-]\s*|\s+(?:that|saying|about how)\s+)([\s\S]{3,})$/i) ??
    text.match(/^(?:please )?(?:note(?: to self)?|idea)\s*:\s*([\s\S]{3,})$/i) ??
    text.match(/^(?:please )?(?:note|jot|write) down(?: that|:)?\s+([\s\S]{3,})$/i);
  return m && !/^(?:in|on|to) (?:my|the)\b/i.test(m[1]) ? m[1].trim() : null;
}

// ---- what to do now --------------------------------------------------------------------

export interface NextUp {
  app: string;
  table: string;
  row: string;
  title: string;
  /** How long it probably takes. */
  minutes: number;
  why: string;
  /** Free minutes before what comes next in the calendar. */
  free?: number;
  before?: string;
}

const RANK: Record<string, number> = { urgent: 0, high: 0, medium: 1, "": 1.5, low: 2 };

/** The one thing to do now: what is set for this time, then what fits before the next event, the late and important first. */
export function nextUp(lines: DayLine[], long: (title: string) => number, now = new Date(), skip: string[] = []): NextUp | null {
  const today = localDate(now);
  const clock = now.getHours() * 60 + now.getMinutes();
  const of = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const event = lines.map((l) => l.event).filter((e): e is DayEvent => !!e && !e.allDay && e.start > now.getTime() && localDate(new Date(e.start)) === today).sort((a, b) => a.start - b.start)[0];
  const free = event && Math.floor((event.start - now.getTime()) / 60_000);
  const open = lines.flatMap((l) => (l.task && (l.group === "late" || l.group === "today") && !skip.includes(l.task.row.id) ? [{ l, task: l.task, minutes: long(l.task.title) }] : []));
  // A step waits for the ones before it, and a task that was split for its steps.
  const steps = lines.flatMap((l) => (l.task && l.group !== "done" ? [stepOf(l.task.row)] : [])).filter((s) => !!s);
  const waits = (x: (typeof open)[number]) => {
    const step = stepOf(x.task.row);
    return steps.some((s) => (step ? s.of === step.of && s.n < step.n : s.of === x.task.title));
  };
  const due = (x: (typeof open)[number]) => x.l.day === today && !!x.l.time && of(x.l.time) <= clock + 10;
  const can = open
    // Set for later today: its time will come.
    .filter((x) => x.l.day < today || !x.l.time || due(x))
    .filter((x) => !waits(x))
    .map((x) => ({ ...x, now: due(x) ? 0 : 1, fits: free === undefined || x.minutes <= free ? 0 : 1, rank: RANK[x.task.priority.toLowerCase()] ?? 1.5 }))
    .sort((a, b) => a.now - b.now || a.fits - b.fits || a.rank - b.rank || (a.l.day < b.l.day ? -1 : a.l.day > b.l.day ? 1 : 0) || a.minutes - b.minutes);
  const [x] = can;
  if (!x) return null;
  const late = Math.round((Date.parse(today) - Date.parse(x.l.day)) / 864e5);
  const why = !x.now ? "It's time for this one" : [x.rank === 0 && "High priority", late > 0 && (late === 1 ? "due yesterday" : `${late} days late`), !x.fits && free !== undefined && "fits before your next event"].filter(Boolean).join(", ") || "Due today";
  return { app: x.task.app, table: x.task.table, row: x.task.row.id, title: x.task.title, minutes: x.minutes, why: cap(why), ...(event && { free, before: event.title }) };
}

/** "What should I do now?" */
export const nowAsked = (message: string) =>
  /^(?:(?:so|ok(?:ay)?|hey|hi)[, ]+)*(?:what (?:should|do|can|shall) i (?:do|work on|focus on|start with|tackle)(?: right)? ?(?:now|next|first|today)|what(?:'s| is) (?:the |my )?(?:next(?: task| thing)?(?: to do| on my list)?|most important(?: thing| task)?(?: to do)?(?: now| today)?)|what(?: now| next)|pick (?:a|my next|the next) task(?: for me)?)\s*[?!.]*$/i.test(message.trim());

// ---- focus time --------------------------------------------------------------------------

export interface Focus {
  app: string;
  table: string;
  row: string;
  title: string;
  startedAt: number;
}
const FOCUS = "focus";
const sessionsOf = (app: MiniApp) => app.tables.find((t) => /^sessions$/.test(t.name) && ["task", "minutes", "date"].every((n) => t.fields.some((f) => f.name === n)));
const focusApp = (store: MiniAppStore) => store.list().find((a) => sessionsOf(a) && /focus/i.test(a.name));

/** The task the user is on, or null. Kept with the focus log, so it's still there after a restart. */
export function focusNow(store: MiniAppStore): Focus | null {
  const app = focusApp(store);
  try {
    const f = JSON.parse((app && store.dataOf(app.id).kept[FOCUS]) || "null") as Focus | null;
    return f && typeof f.startedAt === "number" ? f : null;
  } catch {
    return null;
  }
}
export async function startFocus(store: MiniAppStore, task: Omit<Focus, "startedAt">, now = Date.now()): Promise<void> {
  const app = await ready(store, "Focus log", (a) => !!sessionsOf(a) && /focus/i.test(a.name));
  const { app: a, table, row, title } = task;
  await store.handle(app.id, { op: "keep", key: FOCUS, value: JSON.stringify({ app: a, table, row, title, startedAt: now }) });
}
/** Ends it and writes the time down; `done` ticks the task off as well. */
export async function endFocus(store: MiniAppStore, done: boolean, now = Date.now()): Promise<number> {
  const app = focusApp(store);
  const f = focusNow(store);
  if (!app || !f) return 0;
  await store.handle(app.id, { op: "keep", key: FOCUS, value: null });
  // Forgotten overnight: that isn't how long it took.
  const minutes = Math.round((now - f.startedAt) / 60_000);
  if (minutes >= 1 && minutes <= 480) await store.handle(app.id, { op: "add", table: "sessions", values: { task: f.title, minutes, date: localDate(new Date(now)) } });
  const t = store.get(f.app)?.tables.find((x) => x.name === f.table);
  const todo = t && todoOf(t);
  if (done && todo && store.dataOf(f.app).rows[f.table]?.some((r) => r.id === f.row)) await store.handle(f.app, { op: "update", table: f.table, row: f.row, values: { [todo.tick.name]: true }, at: now });
  return minutes;
}

const wordsOf = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !/^(the|and|for|with|from|this|that)$/.test(w)));
/** How long the user really took for something like it: the middle of the last five times. */
export function learned(store: MiniAppStore): (title: string) => Guess | undefined {
  const app = focusApp(store);
  const per = new Map<string, { words: Set<string>; minutes: number }>();
  for (const r of (app && store.dataOf(app.id).rows.sessions) ?? []) {
    // Several goes at one task on one day are one time.
    const key = `${String(r.task).toLowerCase()} ${r.date}`;
    const old = per.get(key);
    per.set(key, { words: old?.words ?? wordsOf(String(r.task ?? "")), minutes: (old?.minutes ?? 0) + Number(r.minutes ?? 0) });
  }
  const all = [...per.values()].filter((x) => x.words.size > 0 && x.minutes >= 3);
  return (title) => {
    const words = wordsOf(title);
    const like = all.filter((x) => [...x.words].filter((w) => words.has(w)).length / Math.max(x.words.size, words.size, 1) >= 0.6).slice(-5).map((x) => x.minutes).sort((a, b) => a - b);
    return like.length ? { minutes: Math.min(240, Math.max(5, like[Math.floor(like.length / 2)])) } : undefined;
  };
}

