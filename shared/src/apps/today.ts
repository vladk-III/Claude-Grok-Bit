// What a day holds: everything due from all lists, and what is in the calendar. Worked out
// here for the app and for the home-screen widget alike, so plain JavaScript only.
import { inTurn, isLate, todoOf } from "./todo";
import { localDate, type MiniApp, type Row } from "./spec";

/** The widget that shows all lists together goes by this id. */
export const TODAY = "today";
const AHEAD = 7;

export interface DayEvent {
  title: string;
  /** Milliseconds since 1970; an all-day one starts at midnight here. */
  start: number;
  end: number;
  allDay?: boolean;
  place?: string;
}
export interface DayTask {
  app: string;
  appName: string;
  table: string;
  /** Position of its table in the app. */
  at: number;
  row: Row;
  tick: string;
  title: string;
  priority: string;
}
export interface DayLine {
  group: "late" | "today" | "done" | "next";
  /** 2026-12-28 */
  day: string;
  /** 09:30, or empty. */
  time: string;
  task?: DayTask;
  event?: DayEvent;
}
/** How the user wants their day: its hours, and what the phone says by itself. */
export interface DayPrefs {
  /** When a planned day begins and ends. */
  from: string;
  to: string;
  morning: { on: boolean; at: string };
  late: { on: boolean; at: string };
  evening: { on: boolean; at: string };
  events: { on: boolean; minutes: number };
  /** On the day, and so many days before. */
  birthdays: { on: boolean; at: string; before: number };
  /** Birthdays, people, habits, shopping and unpaid jobs in the day. */
  more: boolean;
}
export const DAY_PREFS: DayPrefs = {
  from: "08:00",
  to: "20:00",
  morning: { on: true, at: "08:00" },
  late: { on: true, at: "10:00" },
  evening: { on: true, at: "20:00" },
  events: { on: true, minutes: 10 },
  birthdays: { on: true, at: "09:00", before: 7 },
  more: true,
};


type Lists = { app: Pick<MiniApp, "id" | "name" | "tables">; rows: Record<string, Row[]> };

const clock = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** In the order things come: what's overdue, today by the clock, what's ticked off today, then the next days. */
export function dayLines(lists: Lists[], events: DayEvent[], now: number): DayLine[] {
  const date = new Date(now);
  const today = localDate(date);
  const until = localDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() + AHEAD));
  const lines: DayLine[] = [];
  for (const e of [...events].sort((a, b) => Number(!!b.allDay) - Number(!!a.allDay) || a.start - b.start)) {
    const start = new Date(e.start);
    if (e.end <= now && !(e.end === e.start && localDate(start) === today)) continue;
    const day = localDate(start) < today ? today : localDate(start);
    if (day <= until) lines.push({ group: day === today ? "today" : "next", day, time: e.allDay ? "" : clock(start), event: e });
  }
  for (const { app, rows } of lists)
    app.tables.forEach((t, at) => {
      const todo = todoOf(t);
      if (!todo) return;
      const title = t.fields.find((f) => f.type === "text") ?? t.fields.find((f) => f.type === "long");
      for (const row of inTurn(todo, rows[t.name] ?? [])) {
        const day = String(row[todo.due.name] ?? "").slice(0, 10);
        const done = !!row[todo.tick.name];
        if (!day || day > until || (done && day !== today)) continue;
        lines.push({
          group: done ? "done" : isLate(todo, row, date) ? "late" : day === today ? "today" : "next",
          day,
          time: (todo.time && String(row[todo.time.name] ?? "")) || "",
          task: { app: app.id, appName: app.name, table: t.name, at, row, tick: todo.tick.name, title: (title && String(row[title.name] ?? "").trim()) || app.name, priority: (todo.priority && String(row[todo.priority.name] ?? "")) || "" },
        });
      }
    });
  const group = { late: 0, today: 1, done: 2, next: 3 };
  // All-day events head their day; tasks without a time close it.
  const when = (l: DayLine) => l.time || (l.event ? "" : "99");
  const by = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return lines
    .map((l, i) => ({ l, i }))
    .sort((a, b) => group[a.l.group] - group[b.l.group] || by(a.l.day, b.l.day) || by(when(a.l), when(b.l)) || a.i - b.i)
    .map((x) => x.l);
}

/** The lists with things to do, the busiest first: that one gets what is added without naming a list. */
export function taskLists<T extends Lists>(lists: T[]): T[] {
  const open = ({ app, rows }: T) => app.tables.reduce((n, t) => ((todo) => n + (todo ? (rows[t.name] ?? []).filter((r) => !r[todo.tick.name]).length : 0))(todoOf(t)), 0);
  return lists
    .filter(({ app }) => app.tables.some((t) => todoOf(t)))
    .map((l) => ({ l, n: open(l) }))
    .sort((a, b) => b.n - a.n)
    .map((x) => x.l);
}
