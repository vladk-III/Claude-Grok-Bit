// The week in numbers, worked out here and not by a model: what got done, what is
// left lying, money, habits and focus time, from whatever apps the user has.
import { dueOf, habitsOf } from "./apps/also";
import { accountOf, totalNow } from "./apps/account";
import { cash, ledgerOf, standing } from "./apps/ledger";
import { peopleOf } from "./apps/people";
import { notesOf } from "./apps/keep";
import { localDate, type MiniApp, type Row } from "./apps/spec";
import { nameOf } from "./apps/tasks";
import { todoOf } from "./apps/todo";

type Lists = { app: Pick<MiniApp, "id" | "name" | "tables"> & { currency?: string }; rows: Record<string, Row[]> }[];

export interface Week {
  /** The last seven days, today last. */
  days: { day: string; done: number }[];
  done: number;
  before: number;
  /** Overdue and open, the longest first. */
  late: { app: string; table: string; row: string; title: string; days: number }[];
  /** Money, minutes and counts by app. */
  facts: { app: string; label: string; value: string; note: string }[];
  /** Nothing at all happened. */
  empty: boolean;
}

const dayBack = (now: Date, n: number) => localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
const round = (n: number) => Math.round(n * 100) / 100;

export function weekOf(lists: Lists, now = new Date()): Week {
  const days = Array.from({ length: 7 }, (_, i) => ({ day: dayBack(now, 6 - i), done: 0 }));
  const [first, today] = [days[0].day, days[6].day];
  const firstBefore = dayBack(now, 13);
  const inWeek = (d: string) => d >= first && d <= today;
  const inBefore = (d: string) => d >= firstBefore && d < first;
  const out: Week = { days, done: 0, before: 0, late: [], facts: [], empty: true };
  const compare = (n: number, b: number, say: (n: number) => string) => (b ? (n === b ? "same as the week before" : `${say(b)} the week before`) : "");
  for (const { app, rows } of lists)
    for (const t of app.tables) {
      const all = rows[t.name] ?? [];
      const dayField = t.fields.find((f) => f.type === "date");
      const dayOf = (r: Row) => (dayField && r[dayField.name] ? String(r[dayField.name]).slice(0, 10) : localDate(new Date(r.at)));
      const fact = (label: string, value: string, note = "") => out.facts.push({ app: app.id, label, value, note });
      const todo = todoOf(t);
      if (todo) {
        for (const r of all) {
          const due = String(r[todo.due.name] ?? "").slice(0, 10);
          if (r[todo.tick.name]) {
            // Ticked off before Thingkin kept the time: its day is the best guess.
            const on = typeof r.doneAt === "number" ? localDate(new Date(r.doneAt)) : due;
            const d = days.find((x) => x.day === on);
            if (d) d.done++, out.done++;
            else if (inBefore(on)) out.before++;
          } else if (due && due < today) out.late.push({ app: app.id, table: t.name, row: r.id, title: nameOf(t, r), days: Math.round((Date.parse(today) - Date.parse(due)) / 864e5) });
        }
        continue;
      }
      const week = all.filter((r) => inWeek(dayOf(r)));
      const before = all.filter((r) => inBefore(dayOf(r)));
      const habit = habitsOf(app, t);
      if (habit) {
        for (const o of habit.what.options!) {
          const n = new Set(week.filter((r) => r[habit.what.name] === o).map(dayOf)).size;
          const b = new Set(before.filter((r) => r[habit.what.name] === o).map(dayOf)).size;
          if (n || b) fact(o, `${n} of 7 days`, compare(n, b, String));
        }
        continue;
      }
      if (!week.length && !before.length) continue;
      if (notesOf(app, t)) {
        if (week.length) fact(app.name, `${week.length} new`);
        continue;
      }
      if (dueOf(t) || !dayField || peopleOf(t)) continue;
      const account = accountOf(t);
      if (account) {
        const last = totalNow(account, [...week, ...before]);
        if (week.length && last) fact(app.name, cash(app, last.total));
        continue;
      }
      const ledger = ledgerOf(t);
      if (ledger) {
        const [now, was] = [week, before].map((list) => standing(ledger, list));
        if (now.won + now.lost) fact(app.name, cash(app, now.profit, true), [`${now.won} won, ${now.lost} lost`, was.won + was.lost && `${cash(app, was.profit, true)} the week before`].filter(Boolean).join(", "));
        continue;
      }
      const money = t.fields.find((f) => f.type === "money");
      const minutes = t.fields.find((f) => f.type === "number" && /\b(minutes?|mins|duration)\b/.test(f.name));
      const field = money ?? minutes;
      if (!field) {
        fact(app.name, `${week.length} ${week.length === 1 ? "entry" : "entries"}`, compare(week.length, before.length, String));
        continue;
      }
      const sum = (list: Row[]) => round(list.reduce((n, r) => n + (Number(r[field.name]) || 0), 0));
      const say = (n: number) => (money ? `${app.currency ?? ""}${Number.isInteger(n) ? n : n.toFixed(2)}` : n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${Math.round(n % 60)} min` : ""}`);
      const kind = t.fields.find((f) => f.type === "choice") ?? (minutes && !money ? t.fields.find((f) => f.type === "text") : undefined);
      const per = new Map<string, number>();
      if (kind) for (const r of week) if (r[kind.name]) per.set(String(r[kind.name]), (per.get(String(r[kind.name])) ?? 0) + (Number(r[field.name]) || 0));
      const [top] = [...per].sort((a, b) => b[1] - a[1]);
      fact(app.name, say(sum(week)), [top && per.size > 1 && `most on ${top[0]} (${say(round(top[1]))})`, compare(sum(week), sum(before), say)].filter(Boolean).join(", "));
    }
  out.late.sort((a, b) => b.days - a.days);
  out.empty = !out.done && !out.before && !out.late.length && !out.facts.length;
  return out;
}

const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
export function weekText(w: Week, late = 6): string {
  if (w.empty) return "There's nothing to look back on yet. Tick off tasks and add to your apps, and I'll sum up your week here.";
  const best = [...w.days].sort((a, b) => b.done - a.done)[0];
  const name = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: "long" });
  return [
    `**${some(w.done, "task")} done** in the last 7 days${w.before ? `, ${w.before} the week before` : ""}.${best.done > 1 ? ` Your best day was ${name(best.day)} with ${best.done}.` : ""}`,
    w.facts.length > 0 && `### Your apps\n${w.facts.slice(0, 12).map((f) => `- **${f.label}**: ${f.value}${f.note ? ` (${f.note})` : ""}`).join("\n")}`,
    w.late.length > 0 && `### Left lying\n${w.late.slice(0, late).map((l) => `- ${l.title} (${some(l.days, "day")} late)`).join("\n")}${w.late.length > late ? `\n- and ${w.late.length - late} more` : ""}`,
  ].filter(Boolean).join("\n\n");
}

/** "Review my week", "how did my week go?" */
export const weekAsked = (message: string) => {
  const m = message.trim();
  return m.length <= 120 && /\b(?:review|recap|sum(?: up|marize|marise)|look back (?:on|at)|go over|reflect on) (?:of )?(?:my|the|this|last|our)(?: past| last)? week\b|\b(?:weekly|week'?s?) (?:review|recap|summary)\b|\bhow (?:was|did|is|has) (?:my|this) week\b/i.test(m) && !/\b(?:build|app|tracker|template|write|news)\b/i.test(m);
};
