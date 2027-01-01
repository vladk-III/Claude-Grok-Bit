// "What do I have on Friday?", "am I free Thursday afternoon?": read from the phone's calendar
// and the user's lists, and worked out here. A small model would guess at both.
import type { Answer } from "./ask";
import { DAY_PREFS, type DayEvent } from "./apps/today";
import { localDate } from "./apps/spec";
import type { MiniAppStore } from "./apps/store";
import { nameOf } from "./apps/tasks";
import { todoOf } from "./apps/todo";
import { clockHere, timeText } from "./apps/widget";
import { dateIn, timeIn } from "./apps/when";

/** How many days of the calendar are read for a question. */
export const AHEAD = 60;
/** A gap shorter than this is no free time. */
const GAP = 30;
const LINES = 8;

const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const of = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (min: number) => timeText(`${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`, clockHere());

const PARTS: [RegExp, string, number, number][] = [
  [/\bmorning\b/i, "morning", 6 * 60, 12 * 60],
  [/\bafternoon\b/i, "afternoon", 12 * 60, 18 * 60],
  [/\b(?:evening|night|tonight)\b/i, "evening", 17 * 60, 23 * 60],
];
// Every word of the question has to be one of these: "what's on the shopping list for Friday" is another question.
const SMALL = "what whats what's which how when is are am i im i'm we do does did have i've ive we've got my me our on in at for the a an any anything something there to and of s show tell please hey so ok okay can you will be going day days week weekend look looks like today tonight tomorrow this next much time else happening up busy free available".split(" ");
const PLANS = "plan plans planned schedule scheduled calendar agenda coming happening have got meeting meetings appointment appointments event events on look looks".split(" ");
const only = (text: string, words: string[]) => (text.toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}][\p{L}\p{N}']*/gu) ?? []).every((w) => words.includes(w));
const some = (text: string, words: string[]) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).some((w) => words.includes(w));

interface Asked {
  free: boolean;
  /** Only what is in the calendar: "any meetings on Friday?". */
  events: boolean;
  days: Date[];
  /** "this week"; nothing for a single day. */
  range?: string;
  part?: { name: string; from: number; to: number };
  at?: number;
}

export function readAgenda(message: string, now: Date): Asked | null {
  const text = message.trim().replace(/[?!.\s]+$/, "");
  if (text.length > 100 || text.includes("\n")) return null;
  const free = /\b(?:am i|are we|will i be|i'?m)\b.*\b(?:free|busy|available)\b|\b(?:have|got) (?:any |some )?(?:free )?time\b|^when (?:am|are|will) (?:i|we) (?:be )?(?:free|available)\b/i.test(text);
  if (!free && !/^(?:(?:hey|so|ok|okay|and)[, ]+)?(?:what|whats|what's|what’s|which|do i|do we|have i|is there|are there|any|anything|show|tell|how does|how is|how's)\b/i.test(text)) return null;
  const today = plus(now, 0);
  const monday = plus(today, -((today.getDay() + 6) % 7));
  const list = (from: Date, n: number) => Array.from({ length: n }, (_, i) => plus(from, i)).filter((d) => d >= today);
  let days: Date[] = [];
  let range: string | undefined;
  let rest = text;
  const week = text.match(/\b(this|next|the coming) (weekend|week)\b|\b(?:the )?(weekend)\b/i);
  if (week) {
    const late = /next/i.test(week[1] ?? "") ? 7 : 0;
    const end = (week[2] ?? week[3]).toLowerCase() === "weekend";
    days = end ? list(plus(monday, 5 + late), 2) : list(plus(monday, late), 7);
    range = `${late ? "next" : "this"} ${end ? "weekend" : "week"}`;
    rest = text.replace(week[0], " ");
  }
  const part = PARTS.find(([re]) => re.test(text));
  const when = range ? null : dateIn(text, true, now);
  if (when) {
    const [y, m, d] = when.date.split("-").map(Number);
    days = [new Date(y, m - 1, d)];
    rest = when.rest;
  }
  const time = range ? null : timeIn(rest === text ? text : `${rest}${part ? ` ${part[1]}` : ""}`, now);
  if (time) rest = time.rest;
  if (!days.length && (time || part)) days = [today];
  if (!days.length && free) {
    // "When am I free?"
    if (!/^when\b/i.test(text)) days = [today];
    else (days = Array.from({ length: 7 }, (_, i) => plus(today, i))), (range = "in the next 7 days");
  }
  for (const [re] of PARTS) rest = rest.replace(re, " ");
  if (!days.length || days[days.length - 1] < today || days[0] > plus(today, AHEAD - 1)) return null;
  if (!only(rest, free ? SMALL : [...SMALL, ...PLANS]) || (!free && !some(text, PLANS))) return null;
  return {
    free,
    events: !free && /\b(?:meetings?|appointments?|events?|calendar)\b/i.test(text),
    days,
    ...(range && { range }),
    ...(part && { part: { name: part[1], from: part[2], to: part[3] } }),
    ...(time && { at: of(time.time) }),
  };
}

interface Item {
  title: string;
  /** Minutes after midnight; none for the whole day. */
  from?: number;
  to?: number;
  task?: boolean;
  place?: string;
  app?: string;
}
function itemsOn(day: Date, store: MiniAppStore, events: DayEvent[]): Item[] {
  const date = localDate(day);
  const next = plus(day, 1).getTime();
  const minute = (ms: number, end: boolean) => (ms <= day.getTime() ? 0 : ms >= next ? 1440 : new Date(ms).getHours() * 60 + new Date(ms).getMinutes() + (end && ms % 60_000 ? 1 : 0));
  const items: Item[] = events
    .filter((e) => (e.allDay ? localDate(new Date(e.start)) === date || (e.start < next && e.end > day.getTime()) : e.start < next && (e.end > day.getTime() || e.start >= day.getTime())))
    .map((e) => ({ title: e.title, ...(e.place && { place: e.place }), ...(!e.allDay && { from: minute(e.start, false), to: minute(e.end, true) }) }));
  for (const app of store.list())
    for (const t of app.tables) {
      const todo = todoOf(t);
      if (!todo) continue;
      for (const r of store.dataOf(app.id).rows[t.name] ?? []) {
        if (r[todo.tick.name] || r[todo.due.name] !== date) continue;
        const time = todo.time && String(r[todo.time.name] ?? "");
        items.push({ title: nameOf(t, r), task: true, app: app.id, ...(time && /^\d{2}:\d{2}$/.test(time) && { from: of(time) }) });
      }
    }
  return items.sort((a, b) => (a.from ?? (a.task ? 9999 : -1)) - (b.from ?? (b.task ? 9999 : -1)));
}

/** What is left of `from`–`to` between the events. */
function gaps(items: Item[], from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  let at = from;
  for (const e of items.filter((x) => x.from !== undefined && x.to !== undefined && !x.task).sort((a, b) => a.from! - b.from!)) {
    if (e.from! >= to) break;
    if (e.from! - at >= GAP) out.push([at, e.from!]);
    at = Math.max(at, e.to!);
  }
  if (to - at >= GAP) out.push([at, to]);
  return out;
}

/** Null when the message isn't about the user's days. `events`: undefined when the calendar can't be read. */
export function agenda(message: string, store: MiniAppStore, o: { now: Date; events?: DayEvent[]; sayDay: (day: string, now: Date) => string }): Answer | null {
  const { now, events } = o;
  const asked = readAgenda(message, now);
  if (!asked) return null;
  const prefs = { ...DAY_PREFS, ...store.day };
  const isToday = (d: Date) => localDate(d) === localDate(now);
  const minuteNow = now.getHours() * 60 + now.getMinutes();
  const say = (d: Date) => o.sayDay(localDate(d), now);
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  const blind = events ? "" : "Thingkin can't see your calendar here, so this is from your lists alone.";
  const line = (x: Item) => [x.from !== undefined ? `${clock(x.from)} ` : x.task ? "" : "All day: ", x.title, x.place ? `, ${x.place}` : "", x.task ? " (task)" : ""].join("");
  const span = ([a, b]: [number, number]) => `${clock(a)} – ${clock(b)}`;
  const [day] = asked.days;
  const name = `${say(day)}${asked.part ? (isToday(day) && asked.part.name === "evening" ? " evening" : ` ${asked.part.name}`) : ""}`.replace(/^today (morning|afternoon|evening)$/, "this $1");

  if (asked.free) {
    // Without the calendar nobody knows.
    if (!events) return { head: "I can't see your calendar here", lines: ["Tap “Show my calendar here” in Today on your phone, and Thingkin can tell when you're free."] };
    const windowOf = (d: Date): [number, number] => {
      const [a, b] = asked.part ? [asked.part.from, asked.part.to] : [of(prefs.from), of(prefs.to)];
      return [isToday(d) ? Math.max(a, Math.ceil(minuteNow / 15) * 15) : a, b];
    };
    if (asked.range) {
      const lines = asked.days.flatMap((d) => {
        const [a, b] = windowOf(d);
        if (b - a < GAP) return [];
        const open = gaps(itemsOn(d, store, events), a, b);
        return [`${cap(say(d))}: ${!open.length ? "full" : open.length === 1 && open[0][0] === a && open[0][1] === b ? "free" : open.map(span).join(", ")}`];
      });
      return { head: `Your free time ${asked.range}`, lines: [...lines, asked.part ? "" : `Between ${clock(of(prefs.from))} and ${clock(of(prefs.to))}, by your calendar`].filter(Boolean) };
    }
    const items = itemsOn(day, store, events);
    const rest = items.filter((x) => x.from === undefined && !x.task).map(line);
    if (asked.at !== undefined) {
      const { at } = asked;
      const there = items.filter((x) => !x.task && x.from !== undefined && x.from < at + 60 && Math.max(x.to!, x.from + 1) > at);
      const later = items.find((x) => !x.task && x.from !== undefined && x.from >= at + 60);
      const when = `${say(day)} at ${clock(at)}`;
      const task = items.filter((x) => x.task && x.from !== undefined && Math.abs(x.from - at) < 60).map(line);
      if (there.length) return { head: `Not free ${when}`, lines: [...there.map((x) => `${span([x.from!, x.to!])} ${x.title}`), ...rest] };
      return { head: `Free ${when}`, lines: [later ? `Next after that: ${line(later)}` : "Nothing else in your calendar after that", ...task, ...rest] };
    }
    const [a, b] = windowOf(day);
    if (b - a < GAP) return { head: `${cap(name)} is over`, lines: [] };
    const open = gaps(items, a, b);
    const inside = items.filter((x) => x.from !== undefined && x.from < b && (x.to ?? x.from + 1) > a).map(line);
    const head = !open.length ? `${cap(name)} is full` : open.length === 1 && open[0][0] === a && open[0][1] === b ? `${cap(name)} is free` : `${cap(name)}: free ${open.map(span).join(", ")}`;
    return { head, lines: [...inside, ...rest].slice(0, LINES) };
  }

  const inPart = (x: Item) => !asked.part || x.from === undefined || (x.from < asked.part.to && (x.to ?? x.from + 1) > asked.part.from);
  const fit = (d: Date) => itemsOn(d, store, events ?? []).filter((x) => (!asked.events || !x.task) && inPart(x) && !(isToday(d) && x.to !== undefined && x.to < minuteNow));
  // "Any meetings?" is about the calendar alone.
  if (asked.events && !events) return { head: "I can't see your calendar here", lines: ["Tap “Show my calendar here” in Today on your phone, and Thingkin can answer this."] };
  const found = asked.days.map((d) => ({ d, items: fit(d) })).filter((x) => x.items.length);
  const n = found.reduce((sum, x) => sum + x.items.length, 0);
  const when = asked.range ?? name;
  if (!n) return { head: `Nothing ${asked.events ? "in your calendar " : ""}${/^(?:to|this|next)/.test(when) ? "" : "on "}${when}`, lines: blind ? [blind] : [] };
  const lines = found.flatMap(({ d, items }) => items.map((x) => (asked.range ? `${cap(say(d))}: ${line(x)}` : line(x))));
  return {
    head: `${n} ${n === 1 ? "thing" : "things"} ${/^(?:to|this|next)/.test(when) ? "" : "on "}${when}`,
    lines: [...lines.slice(0, LINES), lines.length > LINES ? `and ${lines.length - LINES} more` : "", blind].filter(Boolean),
    ...(n === 1 && found[0].items[0].app && { app: found[0].items[0].app }),
  };
}
