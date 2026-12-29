// Birthdays, and people to keep in touch with. Told by the shape of a table, so it works for
// apps agents built as well. The first part also runs inside the home-screen widget, so plain
// JavaScript only there.
import { localDate, type AppField, type AppTable, type MiniApp, type Row } from "./spec";

export interface People {
  name: AppField;
  birthday?: AppField;
  /** How often to be in touch, and when that was last. */
  every?: AppField;
  last?: AppField;
}
/** Days between, for each choice. */
const EVERY: Record<string, number> = { weekly: 7, "every 2 weeks": 14, monthly: 30, "every 3 months": 91, "twice a year": 182, yearly: 365 };
/** A birthday without its year is kept in this one; it has a February 29. */
export const NO_YEAR = 1904;

export function peopleOf(t: Pick<AppTable, "fields">): People | null {
  if (t.fields.some((f) => f.type === "yesno" || f.type === "money")) return null;
  const name = t.fields.find((f) => f.type === "text");
  const birthday = t.fields.find((f) => f.type === "date" && /\b(birthday|birth|born)\b/.test(f.name));
  const every = t.fields.find((f) => f.type === "choice" && (f.options ?? []).filter((o) => EVERY[o.toLowerCase()]).length >= 2);
  const last = t.fields.find((f) => f.type === "date" && f !== birthday && /\b(talked|talk|contact|contacted|spoke|touch|called|met|seen|saw)\b/.test(f.name));
  return name && (birthday || (every && last)) ? { name, ...(birthday && { birthday }), ...(every && last && { every, last }) } : null;
}
/** Dates that aren't today when nothing is said. */
export const isBirthday = (f: Pick<AppField, "type" | "name">) => f.type === "date" && /\b(birthday|birth|born)\b/.test(f.name);

const at = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const between = (a: Date, b: Date) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);

export interface NextBirthday {
  /** The day it is next. */
  day: string;
  days: number;
  turns?: number;
}
export function nextBirthday(p: People, r: Row, now: Date): NextBirthday | null {
  const v = p.birthday && r[p.birthday.name];
  if (!isDay(v)) return null;
  const born = at(v);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const inYear = (y: number) => {
    const d = new Date(y, born.getMonth(), born.getDate());
    // February 29 in other years.
    return d.getMonth() === born.getMonth() ? d : new Date(y, born.getMonth() + 1, 0);
  };
  const next = inYear(today.getFullYear()) < today ? inYear(today.getFullYear() + 1) : inYear(today.getFullYear());
  const turns = next.getFullYear() - born.getFullYear();
  return { day: localDate(next), days: between(today, next), ...(born.getFullYear() > NO_YEAR && turns > 0 && { turns }) };
}
export interface Touch {
  /** Days until it's time; below zero when it's overdue. */
  days: number;
  /** Days since the last time; undefined when it isn't known. */
  since?: number;
}
export function touchOf(p: People, r: Row, now: Date): Touch | null {
  const every = p.every && EVERY[String(r[p.every.name] ?? "").toLowerCase()];
  if (!every) return null;
  const last = r[p.last!.name];
  const since = isDay(last) ? between(at(last), now) : undefined;
  return { days: every - (since ?? between(new Date(r.at), now)), ...(since !== undefined && { since }) };
}
export const inDays = (n: number) => (n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`);
export const agoText = (n: number) => (n <= 0 ? "today" : n === 1 ? "yesterday" : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : n < 700 ? `${Math.round(n / 30.4)} months ago` : `${Math.round(n / 365)} years ago`);
export const nameIn = (p: People, r: Row) => String(r[p.name.name] ?? "").trim();
export const whose = (name: string) => `${name}${/s$/i.test(name) ? "’" : "’s"}`;

/** Whoever has their birthday next comes first. */
export const byBirthday = (p: People, rows: Row[], now: Date) =>
  rows
    .map((r) => ({ r, days: nextBirthday(p, r, now)?.days ?? 999 }))
    .sort((a, b) => a.days - b.days || nameIn(p, a.r).localeCompare(nameIn(p, b.r)))
    .map((x) => x.r);
/** Ticked: talked today. Taken back: it's time again. */
export function touched(p: People, r: Row, now: Date): Record<string, string> {
  const today = localDate(now);
  const every = EVERY[String(r[p.every!.name] ?? "").toLowerCase()] ?? 30;
  return { [p.last!.name]: r[p.last!.name] === today ? localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - every)) : today };
}

/** Which app and table a list of people is in. */
export interface PeoplePlace {
  app: MiniApp;
  t: AppTable;
  p: People;
  rows: Row[];
}
