// Things to do: a table with a box to tick and a day it's due. They come in the order they
// have to be done, are late after their day, can come back (every week), and remind.
// Runs inside the home-screen widget too, so nothing but plain JavaScript here.
import { localDate, makeApp, type AppField, type AppTable, type MiniApp, type Row, type Value, type Widget } from "./spec";

export interface Todo {
  tick: AppField;
  due: AppField;
  /** Time of day to be reminded. */
  time?: AppField;
  repeat?: AppField;
  priority?: AppField;
}

/** The parts that make a table one of things to do; null for logs, where a past day is no problem. */
export function todoOf(t: AppTable): Todo | null {
  const tick = t.fields.find((f) => f.type === "yesno");
  const due = t.fields.find((f) => f.type === "date");
  if (!tick || !due) return null;
  if (!/\b(done|complete\w*|finish\w*|tick\w*|check\w*|handled)\b/.test(tick.name) && !/\b(due|deadline|by|when|remind\w*)\b/.test(due.name)) return null;
  const choice = (re: RegExp) => t.fields.find((f) => f.type === "choice" && re.test(f.name));
  return { tick, due, time: t.fields.find((f) => f.type === "time"), repeat: choice(/\b(repeats?|recurr\w*|how often|every)\b/), priority: choice(/\b(priority|importance|urgency)\b/) };
}

const dayIn = (v: Value | undefined) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");
export const isLate = (todo: Todo, r: Row, now: Date) => !r[todo.tick.name] && dayIn(r[todo.due.name]) !== "" && dayIn(r[todo.due.name]) < localDate(now);

/** What to do next comes first: by day (late ones lead, those without a day come last), time and priority. What's done goes to the end. */
export function inTurn(todo: Todo, rows: Row[]): Row[] {
  const rank = (r: Row) => {
    const i = todo.priority?.options?.indexOf(String(r[todo.priority.name] ?? "")) ?? -1;
    return i < 0 ? 99 : i;
  };
  const day = (r: Row) => dayIn(r[todo.due.name]) || "9999";
  const time = (r: Row) => (todo.time && String(r[todo.time.name] ?? "")) || "99";
  const by = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...rows].sort((a, b) => {
    const done = Number(!!a[todo.tick.name]) - Number(!!b[todo.tick.name]);
    if (done) return done;
    if (a[todo.tick.name]) return by(dayIn(b[todo.due.name]), dayIn(a[todo.due.name])) || b.at - a.at;
    return by(day(a), day(b)) || by(time(a), time(b)) || rank(a) - rank(b) || b.at - a.at;
  });
}

// ---- coming back ------------------------------------------------------------------------

const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dateOf = (s: string) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));

export type Rhythm = "day" | "weekday" | "week" | "two weeks" | "month" | "quarter" | "year";
/** How often a word means; null for "Never" and the like. */
export function rhythmOf(word: string): Rhythm | null {
  const w = word.toLowerCase();
  if (/weekday|work ?day/.test(w)) return "weekday";
  if (/quarter|(3|three) months/.test(w)) return "quarter";
  if (/month/.test(w)) return "month";
  if (/year|annual/.test(w)) return "year";
  if (/(two|2|other) weeks?|fortnight|biweek/.test(w)) return "two weeks";
  if (/week/.test(w)) return "week";
  return /dai|day/.test(w) ? "day" : null;
}

/** The next day after `due` that isn't today or gone already; null for a word that isn't a rhythm. */
export function nextDue(due: string, repeat: string, now: Date): string | null {
  const how = rhythmOf(repeat);
  if (!how) return null;
  const start = dateOf(due);
  const today = localDate(now);
  const months = { month: 1, quarter: 3, year: 12, day: 0, weekday: 0, week: 0, "two weeks": 0 }[how];
  const days = { day: 1, week: 7, "two weeks": 14, weekday: 0, month: 0, quarter: 0, year: 0 }[how];
  if (days) {
    const gone = Math.max(0, Math.round((dateOf(today).getTime() - start.getTime()) / 86_400_000));
    return localDate(plus(start, (Math.floor(gone / days) + 1) * days));
  }
  if (how === "weekday") {
    let d = plus(due > today ? start : dateOf(today), 1);
    while (d.getDay() % 6 === 0) d = plus(d, 1);
    return localDate(d);
  }
  for (let n = 1; n < 2400; n++) {
    const last = new Date(start.getFullYear(), start.getMonth() + n * months + 1, 0).getDate();
    const d = localDate(new Date(start.getFullYear(), start.getMonth() + n * months, Math.min(start.getDate(), last)));
    if (d > today) return d;
  }
  return null;
}

/**
 * The rows after one of them changed: ticking off something that repeats puts the next one on
 * the list, unticking takes it away again. Its id follows from the first one's, so the widget
 * and the app come to the same.
 */
export function withNext(t: AppTable, rows: Row[], old: Row, row: Row, at: number): Row[] {
  const todo = todoOf(t);
  const repeat = todo?.repeat && String(old[todo.repeat.name] ?? "");
  const due = todo && dayIn(old[todo.due.name]);
  if (!todo || !repeat || !due || !!old[todo.tick.name] === !!row[todo.tick.name]) return rows;
  const chain = `${old.id.replace(/_\d{8}$/, "").slice(0, 30)}_`;
  if (row[todo.tick.name]) {
    const next = nextDue(due, repeat, new Date(at));
    const id = next && chain + next.replace(/-/g, "");
    if (!id || rows.some((r) => r.id === id)) return rows;
    const fresh: Row = { ...row, [todo.tick.name]: false, [todo.due.name]: next, id, at };
    delete (fresh as Record<string, Value>).doneAt;
    return [...rows, fresh];
  }
  // Only the one it made, and only when nobody has touched it.
  const made = rows.find((r) => r.id.startsWith(chain) && r.id !== old.id && !r[todo.tick.name] && dayIn(r[todo.due.name]) > due && t.fields.every((f) => f === todo.due || f === todo.tick || (r[f.name] ?? null) === (row[f.name] ?? null)));
  return made ? rows.filter((r) => r !== made) : rows;
}

// ---- reminding --------------------------------------------------------------------------

export interface Reminder {
  app: string;
  table: string;
  row: string;
  title: string;
  text: string;
  at: number;
  /** Not worth saying any more after this. */
  until?: number;
  /** Instead of the usual ones: does something (`how`, see pressWidget) or opens a link. */
  buttons?: { text: string; how?: string; open?: string }[];
}
/** What has to be reminded of after `from`, soonest first. */
export function remindersIn(app: Pick<MiniApp, "id" | "name" | "tables">, rows: Record<string, Row[]>, from: number): Reminder[] {
  const out: Reminder[] = [];
  for (const t of app.tables) {
    const todo = todoOf(t);
    if (!todo?.time) continue;
    const title = t.fields.find((f) => f.type === "text") ?? t.fields.find((f) => f.type === "long");
    for (const r of rows[t.name] ?? []) {
      const day = dayIn(r[todo.due.name]);
      const time = String(r[todo.time.name] ?? "").match(/^(\d{2}):(\d{2})$/);
      if (r[todo.tick.name] || !day || !time) continue;
      const d = dateOf(day);
      const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(time[1]), Number(time[2])).getTime();
      if (at <= from) continue;
      const priority = todo.priority && r[todo.priority.name];
      out.push({ app: app.id, table: t.name, row: r.id, title: (title && String(r[title.name] ?? "").trim().slice(0, 120)) || app.name, text: [app.name, priority && `${todo.priority!.name}: ${priority}`].filter(Boolean).join(" · "), at });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 60);
}

// ---- giving an app all this ----------------------------------------------------------------

export const REPEATS = ["Daily", "Weekdays", "Weekly", "Every two weeks", "Monthly", "Yearly"];
/** What a list of things to do could still get: null when it has it all, or isn't one. */
export function planningFor(app: MiniApp): Pick<MiniApp, "tables" | "widgets"> | null {
  const t = app.tables.find((x) => todoOf(x));
  const todo = t && todoOf(t);
  if (!t || !todo || (todo.time && todo.repeat)) return null;
  const free = (...names: string[]) => names.find((n) => !t.fields.some((f) => f.name === n))!;
  const more: AppField[] = [
    ...(todo.time ? [] : [{ name: free("reminder", "remind at", "reminder time"), type: "time" as const }]),
    ...(todo.repeat ? [] : [{ name: free("repeat", "repeats", "how often"), type: "choice" as const, options: REPEATS }]),
  ];
  const at = t.fields.indexOf(todo.due) + 1;
  const late: Widget = { kind: "total", table: t.name, how: "count", when: "late" };
  return {
    tables: app.tables.map((x) => (x === t ? { ...t, fields: [...t.fields.slice(0, at), ...more, ...t.fields.slice(at)] } : x)),
    widgets: app.widgets.some((w) => w.kind === "total" && w.when === "late") ? app.widgets : [late, ...app.widgets],
  };
}
/** The app with them; its entries stay as they are. */
export const withPlanning = (app: MiniApp): MiniApp => (([plan]) => (plan ? makeApp({ ...app, ...plan } as unknown as Parameters<typeof makeApp>[0], app).app : app))([planningFor(app)]);
