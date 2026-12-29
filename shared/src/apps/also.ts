// What other apps have to say about a day: habits not done yet, things to buy, jobs not paid.
// Told by the shape of an app's tables, so it works for apps agents built as well.
// Runs inside the home-screen widget too, so plain JavaScript only.
import { todoOf } from "./todo";
import { agoText, byBirthday, inDays, nameIn, nextBirthday, peopleOf, touchOf, whose } from "./people";
import { localDate, type AppField, type AppTable, type MiniApp, type Row } from "./spec";

type App = Pick<MiniApp, "id" | "name" | "tables"> & { currency?: string };
type Lists = { app: App; rows: Record<string, Row[]> };

export interface Extra {
  kind: "birthday" | "touch" | "habit" | "buy" | "unpaid";
  app: string;
  appName: string;
  table: string;
  /** Position of its table in the app. */
  at: number;
  title: string;
  sub: string;
  value: string;
  /** The person's entry. */
  row?: string;
  /** Habits and people: done today. The entry's id, to take it back. */
  done?: string;
}

const HABITS = /\b(habits?|routines?)\b/i;
export interface HabitTable {
  what: AppField;
  day: AppField;
}
/** A table that logs which habit was done on which day. */
export function habitsOf(app: Pick<MiniApp, "name">, t: AppTable): HabitTable | null {
  if (t.fields.some((f) => f.type === "yesno")) return null;
  const choices = t.fields.filter((f) => f.type === "choice");
  const what = choices.find((f) => HABITS.test(f.name)) ?? (choices.length === 1 && (HABITS.test(app.name) || HABITS.test(t.name)) ? choices[0] : undefined);
  const day = t.fields.find((f) => f.type === "date");
  return what?.options?.length && day ? { what, day } : null;
}
/** The box to tick in a list of things to buy or pack. */
export const buyOf = (t: AppTable) => (todoOf(t) ? undefined : t.fields.find((f) => f.type === "yesno" && /\b(bought|got|purchased|packed|in cart|in basket)\b/.test(f.name)));
/** Whether something was paid, and how much it is. */
export function dueOf(t: AppTable): { paid: AppField; amount: AppField; day?: AppField } | null {
  const paid = t.fields.find((f) => f.type === "yesno" && /\b(paid|settled)\b/.test(f.name) && !/\b(un|not )/.test(f.name));
  const amount = t.fields.find((f) => f.type === "money");
  return paid && amount && !todoOf(t) ? { paid, amount, day: t.fields.find((f) => f.type === "date") } : null;
}
export const hasExtras = (app: App) => app.tables.some((t) => habitsOf(app, t) || buyOf(t) || dueOf(t) || peopleOf(t));
export const hasPeople = (app: Pick<MiniApp, "tables">) => app.tables.some((t) => peopleOf(t));

const dayBefore = (day: string, n: number) => localDate(new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) - n));
const names = (list: string[]) => (list.length <= 3 ? list.join(", ") : `${list.slice(0, 2).join(", ")} and ${list.length - 2} more`);

export function dayExtras(lists: Lists[], now: number, money: (n: number, currency: string) => string = (n, c) => `${c}${Number.isInteger(n) ? n : n.toFixed(2)}`): Extra[] {
  const today = localDate(new Date(now));
  const out: Extra[] = [];
  for (const { app, rows } of lists)
    app.tables.forEach((t, at) => {
      const all = rows[t.name] ?? [];
      const base = { app: app.id, appName: app.name, table: t.name, at };
      const people = peopleOf(t);
      if (people) {
        const day = new Date(now);
        for (const r of byBirthday(people, all, day)) {
          const b = nextBirthday(people, r, day);
          if (b && b.days <= 7) out.push({ ...base, kind: "birthday", row: r.id, title: `${whose(nameIn(people, r))} birthday`, sub: b.turns ? `Turns ${b.turns}` : "", value: inDays(b.days) });
        }
        const due = people.every ? all.flatMap((r) => (([x]) => (x && (x.days <= 0 || x.since === 0) ? [{ r, x }] : []))([touchOf(people, r, day)])).sort((a, b) => a.x.days - b.x.days) : [];
        // A few at a time, or it would be a list of everyone.
        for (const { r, x } of due.slice(0, 3)) out.push({ ...base, kind: "touch", row: r.id, title: `Catch up with ${nameIn(people, r)}`, sub: x.since ? `Last talked ${agoText(x.since)}` : "", value: "", ...(x.since === 0 && { done: r.id }) });
        return;
      }
      const habit = habitsOf(app, t);
      if (habit) {
        for (const option of habit.what.options!) {
          const days = new Map(all.filter((r) => r[habit.what.name] === option).map((r) => [String(r[habit.day.name] ?? "").slice(0, 10), r.id]));
          const done = days.get(today);
          let streak = done ? 1 : 0;
          while (days.has(dayBefore(today, streak + (done ? 0 : 1)))) streak++;
          const last = [...days.keys()].filter((d) => d < today).sort().pop();
          const missed = !done && last && streak === 0 ? Math.round((Date.parse(today) - Date.parse(last)) / 864e5) : 0;
          out.push({ ...base, kind: "habit", title: option, sub: missed ? `Last done ${missed} days ago` : "", value: streak > 1 ? `${streak} days` : "", ...(done && { done }) });
        }
        return;
      }
      const buy = buyOf(t);
      const title = t.fields.find((f) => f.type === "text") ?? t.fields[0];
      if (buy) {
        const left = all.filter((r) => !r[buy.name]);
        if (left.length) out.push({ ...base, kind: "buy", title: `${left.length} to ${/pack/.test(buy.name) ? "pack" : "buy"}`, sub: names(left.map((r) => String(r[title.name] ?? "")).filter(Boolean)), value: "" });
        return;
      }
      const due = dueOf(t);
      const open = due ? all.filter((r) => !r[due.paid.name] && Number(r[due.amount.name]) > 0) : [];
      if (!due || !open.length) return;
      const oldest = due.day && open.map((r) => String(r[due.day!.name] ?? "").slice(0, 10)).filter((d) => d && d < today).sort()[0];
      const days = oldest ? Math.round((Date.parse(today) - Date.parse(oldest)) / 864e5) : 0;
      out.push({ ...base, kind: "unpaid", title: `${open.length} unpaid`, sub: [app.name, days > 0 && `oldest from ${days === 1 ? "yesterday" : `${days} days ago`}`].filter(Boolean).join(" · "), value: money(Math.round(open.reduce((n, r) => n + Number(r[due.amount.name]), 0) * 100) / 100, app.currency ?? "") });
    });
  const order = { birthday: 0, touch: 1, habit: 2, buy: 3, unpaid: 4 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

/** Only the entries that matter for the above, for the widget with the whole day. */
export function extraRows(app: App, t: AppTable, rows: Row[], now: number): Row[] {
  const people = peopleOf(t);
  // Without the notes, which can be long.
  if (people) return rows.filter((r) => nextBirthday(people, r, new Date(now)) || touchOf(people, r, new Date(now))).slice(0, 400).map((r) => ({ id: r.id, at: r.at, ...Object.fromEntries(Object.values(people).map((f: AppField) => [f.name, r[f.name]])) }) as Row);
  const habit = habitsOf(app, t);
  if (habit) {
    const from = dayBefore(localDate(new Date(now)), 60);
    return rows.filter((r) => String(r[habit.day.name] ?? "") >= from).slice(-600);
  }
  const box = buyOf(t) ?? dueOf(t)?.paid;
  return box ? rows.filter((r) => !r[box.name]).slice(0, 200) : [];
}
