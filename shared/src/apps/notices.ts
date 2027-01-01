// What the phone says about the day by itself: tasks without a time in the morning, what is
// overdue, what comes up in the calendar, and what is left in the evening. Worked out by the
// widget program, so it also goes on with Thingkin closed; plain JavaScript only.
import { dayExtras } from "./also";
import { localDate, type Row } from "./spec";
import { agoText, nameIn, nextBirthday, peopleOf, touchOf, whose } from "./people";
import { todoOf, type Reminder } from "./todo";
import { TODAY, type DayEvent, type DayPrefs } from "./today";
import { timeText, type WidgetApp } from "./widget";

const at = (now: Date, days: number, time: string, minutes = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, Number(time.slice(0, 2)), Number(time.slice(3, 5)) + minutes).getTime();
const some = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const names = (list: string[]) => (list.length <= 3 ? list.join(", ") : `${list.slice(0, 3).join(", ")} and ${list.length - 3} more`);

/** Everything open in all lists: its day, time and name. */
export function openTasks(lists: Pick<WidgetApp, "app" | "rows">[]): { app: string; table: string; row: Row; due: string; time: string; title: string }[] {
  return lists.flatMap(({ app, rows }) =>
    app.tables.flatMap((t) => {
      const todo = todoOf(t);
      if (!todo) return [];
      const name = t.fields.find((f) => f.type === "text") ?? t.fields.find((f) => f.type === "long");
      return (rows[t.name] ?? [])
        .filter((r) => !r[todo.tick.name] && r[todo.due.name])
        .map((row) => ({ app: app.id, table: t.name, row, due: String(row[todo.due.name]).slice(0, 10), time: (todo.time && String(row[todo.time.name] ?? "")) || "", title: (name && String(row[name.name] ?? "").trim()) || app.name }));
    }),
  );
}

/** What to say after `from`, up to so many days ahead, soonest first. */
export function dayNotices(lists: Pick<WidgetApp, "app" | "rows">[], events: DayEvent[], prefs: DayPrefs, from: number, days = 7, h24?: boolean): Reminder[] {
  const start = new Date(from);
  const tasks = openTasks(lists);
  const out: Reminder[] = [];
  const say = (r: Omit<Reminder, "app" | "table">) => r.at > from && out.push({ app: TODAY, table: "", ...r });
  for (let d = 0; d <= days; d++) {
    const day = localDate(new Date(at(start, d, "12:00")));
    const free = tasks.filter((t) => t.due === day && !t.time);
    if (prefs.morning.on && free.length)
      say({ row: "morning", at: at(start, d, prefs.morning.at), until: at(start, d, prefs.morning.at, 300), title: `${some(free.length, "task")} for today`, text: names(free.map((t) => t.title)), buttons: [{ text: "Plan my day", open: `crewbit://app/${TODAY}?plan=1` }] });
    const late = tasks.filter((t) => t.due < day);
    if (prefs.late.on && late.length)
      say({ row: "late", at: at(start, d, prefs.late.at), until: at(start, d, prefs.late.at, 300), title: `${some(late.length, "task")} overdue`, text: names(late.map((t) => t.title)), buttons: [{ text: "Move to today", how: "today" }] });
    const left = tasks.filter((t) => t.due <= day);
    if (prefs.evening.on) {
      // What a habit looks like tomorrow isn't known yet.
      const habits = prefs.more && d === 0 ? dayExtras(lists, from).filter((x) => x.kind === "habit" && !x.done).map((x) => x.title) : [];
      if (left.length || habits.length)
        say({ row: "evening", at: at(start, d, prefs.evening.at), until: at(start, d, "23:59"), title: left.length ? `${some(left.length, "task")} left today` : "Habits left today", text: [names(left.map((t) => t.title)), names(habits)].filter(Boolean).join(" · "), ...(left.length && { buttons: [{ text: "Move to tomorrow", how: "tomorrow" }] }) });
    }
  }
  const people = prefs.birthdays?.on ? lists.flatMap(({ app, rows }) => app.tables.flatMap((t) => (([p]) => (p ? (rows[t.name] ?? []).map((r) => ({ p, r, app })) : []))([peopleOf(t)]))) : [];
  for (let d = 0; people.length && d <= days; d++) {
    const day = new Date(at(start, d, "12:00"));
    const when = { at: at(start, d, prefs.birthdays.at), until: at(start, d, prefs.birthdays.at, 600) };
    for (const { p, r } of people) {
      const b = nextBirthday(p, r, day);
      const name = nameIn(p, r);
      if (b?.days === 0) say({ row: `birthday_${r.id}`, ...when, title: `It’s ${whose(name)} birthday`, text: b.turns ? `Turns ${b.turns} today` : "Send a few words" });
      else if (b && prefs.birthdays.before > 0 && b.days === prefs.birthdays.before) say({ row: `birthday_${r.id}`, ...when, title: `${whose(name)} birthday is in ${some(b.days, "day")}`, text: b.turns ? `Turns ${b.turns}. Time to think of something` : "Time to think of something" });
    }
    // On the day it's time, and then only in the Today list.
    const due = people.flatMap(({ p, r }) => (([x]) => (x && x.days === 0 ? [{ name: nameIn(p, r), since: x.since }] : []))([p.every ? touchOf(p, r, day) : null]));
    if (due.length) say({ row: "touch", ...when, title: `Catch up with ${names(due.map((x) => x.name))}`, text: due.length === 1 && due[0].since ? `Last talked ${agoText(due[0].since)}` : "It’s been a while" });
  }
  if (prefs.events.on)
    for (const e of events) {
      if (e.allDay) continue;
      const begins = new Date(e.start);
      const clock = `${String(begins.getHours()).padStart(2, "0")}:${String(begins.getMinutes()).padStart(2, "0")}`;
      say({ row: `event_${e.start}_${e.title.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}`, at: e.start - prefs.events.minutes * 60_000, until: e.start + 60_000, title: e.title, text: [timeText(clock, h24), e.place].filter(Boolean).join(" · ") });
    }
  return out.sort((a, b) => a.at - b.at).slice(0, 60);
}

/** Moves what is left to tomorrow, or what is overdue to today. A list to store, app by app. */
export function moveOpen(lists: Pick<WidgetApp, "app" | "rows">[], to: "today" | "tomorrow", now: number): { app: string; table: string; row: string; values: Record<string, string> }[] {
  const today = localDate(new Date(now));
  const day = to === "today" ? today : localDate(new Date(at(new Date(now), 1, "12:00")));
  const dueName = (app: string, table: string) => todoOf(lists.find((l) => l.app.id === app)!.app.tables.find((t) => t.name === table)!)!.due.name;
  return openTasks(lists)
    .filter((t) => (to === "today" ? t.due < today : t.due <= today))
    .map((t) => ({ app: t.app, table: t.table, row: t.row.id, values: { [dueName(t.app, t.table)]: day } }));
}
