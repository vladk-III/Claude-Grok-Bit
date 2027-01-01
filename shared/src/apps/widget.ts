// An app on the home screen. The phone's widget can't run the app, only draw simple
// parts and say which one was tapped. So this works out both what to draw and what a
// tap does. It runs inside the widget itself (see mobile/modules/home-widgets), with
// Thingkin closed: no browser or device functions here, and nothing but plain values in and out.
import { newId } from "../ids";
import { canFilterBy, condition, conditions, filterFor, fits, SPAN, spansFor, type FieldFilter, type Filter, type Span } from "./filter";
import { accountOf, totalNow } from "./account";
import { isSettled, ledgerOf, netOf } from "./ledger";
import { inTurn, isLate, remindersIn, todoOf, withNext, type Reminder } from "./todo";
import { dayExtras, extraRows, habitsOf, hasExtras, hasPeople } from "./also";
import { byBirthday, inDays, isBirthday, nextBirthday, peopleOf, touched } from "./people";
import { dayNotices, moveOpen } from "./notices";
import { dayLines, taskLists, TODAY, type DayEvent, type DayLine, type DayPrefs } from "./today";
import { isAhead } from "./when";
import { calcInputs, calcKey, calcResults, partOf, timerMs, timerRequests, timerState, type TimerStep, type TimerWidget } from "./live";
import { coerce, fieldOf, isNumeric, localDate, widgetTitle, type AppField, type AppTable, type MiniApp, type Row, type Value, type Widget } from "./spec";
import { NotSaved, type AppData, type AppRequest, type MiniAppStore } from "./store";

/** What a widget is given of an app. */
export interface WidgetApp {
  app: Pick<MiniApp, "id" | "name" | "currency" | "tables" | "widgets">;
  rows: Record<string, Row[]>;
  kept: Record<string, string>;
  /** Very long tables are cut short; this is what the entries left out add up to. */
  older: Record<string, { count: number; sums: Record<string, [sum: number, n: number]> }>;
  /** Agents can be spoken to here, and do these tasks at a tap. */
  talk?: boolean;
  buttons?: { id: string; name: string }[];
  /** How this phone writes numbers: between thousands, and before decimals. */
  marks: [string, string];
  /** This phone writes 9 PM as 21:00. */
  h24?: boolean;
  /** All lists of things to do in one widget; it has no tables of its own. */
  inside?: WidgetApp[];
  /** What the calendar has; Android puts it in just before drawing. */
  events?: DayEvent[];
  /** What the day shows and what the phone says about it. */
  day?: DayPrefs;
}
/** A change made on the home screen, waiting for the app to store it. */
export interface WidgetOp {
  /** Starts with the time, so they sort in order. */
  key: string;
  app: string;
  req: AppRequest;
}

/** Where someone is within the widget. */
export interface WidgetPlace {
  /** When it was last touched; left alone for a while, a widget goes back to its start. */
  at: number;
  /** "form": a new entry with all its fields; "filter": what the list shows; "find": one field of that. */
  screen: "main" | "row" | "edit" | "calc" | "form" | "filter" | "find";
  /** The first line shown, for lists longer than the widget. */
  from?: number;
  table?: string;
  row?: string;
  /** Position of the field being filled in. */
  field?: number;
  draft?: Record<string, Value>;
  typed?: string;
  input?: string;
  sure?: boolean;
  digits?: boolean;
  /** This field belongs to the form, which comes back after it. */
  form?: boolean;
  /** Which end of a range of numbers is typed. */
  bound?: "min" | "max";
  /** What the lists show, by table; stays when the widget goes back to its start. */
  filters?: Record<string, Filter>;
  /** In the widget with all lists: the one an entry is being changed in, and where in it. */
  sub?: { app: string; place: WidgetPlace };
}

export interface WidgetEnv {
  now: number;
  /** Room for the parts, in dp or points. */
  width: number;
  height: number;
  /** "form": entries are filled in on a form over the home screen (Android). "keys": in the widget, where letters are drawn too (iPhone). */
  typing: "form" | "keys";
}

/** What a tap does: handed back to `pressWidget`; or "open" / "open:add" for the app, "sheet:add", "sheet:row:<id>" and "sheet:filter" for the form over the home screen (`widgetForm`), "talk" or "run:<button>" for the box where agents help. */
export type Act = string;
export interface Key {
  text: string;
  act: Act;
  look?: "main" | "on" | "danger" | "quiet";
  /** Drawn instead of the text, which screen readers still say. */
  icon?: "add" | "back" | "next" | "done" | "up" | "down" | "erase" | "delete" | "mic" | "filter";
}
export type Part =
  | { part: "head"; title: string; act?: Act; back?: Act; keys: Key[] }
  | { part: "numbers"; items: { value: string; label: string }[] }
  /** Columns side by side; `high` is the height in hundredths, `on` the one the value is of. */
  | { part: "chart"; title: string; value: string; bars: { label: string; high: number; value: string; on?: boolean }[] }
  | { part: "row"; title: string; sub: string; value: string; done: boolean; /** Its day is over: the line below the title stands out. */ late?: boolean; act?: Act; tick?: { on: boolean; act: Act } }
  /** Buttons of the same width. */
  | { part: "keys"; keys: Key[] }
  | { part: "big"; text: string }
  | { part: "note"; text: string }
  /** `since`: the moment a running clock counts from; otherwise `text`. */
  | { part: "clock"; since?: number; text: string; label: string; keys: Key[] };
export interface WidgetView {
  /** Little room: parts are drawn smaller. */
  small: boolean;
  /** Plenty of it: drawn bigger. */
  large: boolean;
  parts: Part[];
  /** Nothing to use in the widget itself: a tap anywhere opens the app. */
  opens: boolean;
}

export interface FormField {
  name: string;
  label: string;
  kind: "text" | "long" | "number" | "range" | "pick" | "check" | "date" | "time";
  /** Text, a number as written here, or a date. */
  value?: string;
  /** A range: what is in its two boxes. */
  ends?: [string, string];
  on?: boolean;
  options?: { id: string; text: string }[];
  picked?: string[];
  /** More than one can be picked. */
  many?: boolean;
  /** Taps that fill in a value: days nearby, or what was entered often. */
  near?: { text: string; value: string }[];
}
/** A form with everything at once, drawn by FormActivity.kt. Handed back as "put:" and a `FormAnswer`. */
export interface FormView {
  title: string;
  kind: "add" | "change" | "filter";
  table: string;
  row?: string;
  save: string;
  remove?: { text: string; act: Act; sure?: string };
  /** Said when there is nothing in it to save. */
  empty?: string;
  fields: FormField[];
}
interface FormAnswer {
  kind: FormView["kind"] | "remove";
  table: string;
  row?: string;
  /** By field: text, yes or no, what was picked, or both ends of a range. */
  values?: Record<string, string | boolean | string[]>;
}

/** Heights the widget draws the parts in; keep the same as in Kotlin and Swift. */
const HEIGHT = {
  normal: { head: 48, numbers: 52, chart: 92, row: 44, keys: 48, big: 40, note: 32, clock: 52 },
  small: { head: 32, numbers: 40, chart: 72, row: 32, keys: 32, big: 28, note: 24, clock: 40 },
  large: { head: 56, numbers: 68, chart: 116, row: 60, keys: 58, big: 52, note: 40, clock: 68 },
};
const ROWS = 1500;
const LEFT_ALONE = 10 * 60_000;

// ---- numbers and dates ---------------------------------------------------------------

const DAYS = "Sun Mon Tue Wed Thu Fri Sat".split(" ");
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dateOf = (s: Value | undefined) => {
  const m = String(s ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const monday = (d: Date) => plus(d, -((d.getDay() + 6) % 7));
const shortDate = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;

/** Written out here: the engine inside a widget doesn't know the phone's language. */
export function formatNumber(v: number | null | undefined, marks: [string, string], money = false, currency = ""): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const places = money && !/[¥₩]/.test(currency) ? 2 : 0;
  let [whole, rest = ""] = Math.abs(v).toFixed(money ? places : 2).split(".");
  if (!money) rest = rest.replace(/0+$/, "");
  whole = whole.replace(/\B(?=(\d{3})+$)/g, marks[0]);
  const zero = !/[1-9]/.test(whole + rest);
  return `${v < 0 && !zero ? "−" : ""}${money ? currency : ""}${whole}${rest ? marks[1] + rest : ""}`;
}

/** The day an entry belongs to: its date field, or when it was added. */
function dayOf(table: AppTable, r: Row): Date | null {
  const f = table.fields.find((x) => x.type === "date");
  return f ? dateOf(r[f.name]) : new Date(r.at);
}
const newest = (table: AppTable, rows: Row[]) =>
  rows
    .map((r) => ({ r, day: dayOf(table, r)?.getTime() ?? 0 }))
    .sort((a, b) => b.day - a.day || b.r.at - a.r.at)
    .map((x) => x.r);
/** As a list shows them: what to do next, or else what's new; ticked ones last. */
function listOrder(t: AppTable, rows: Row[]): Row[] {
  const todo = todoOf(t);
  if (todo) return inTurn(todo, rows);
  const people = peopleOf(t);
  if (people) return byBirthday(people, rows, new Date());
  const tick = tickOf(t);
  return newest(t, rows).sort((a, b) => (tick ? Number(!!a[tick.name]) - Number(!!b[tick.name]) : 0));
}
/** 21:05, or 9:05 PM. */
export function timeText(v: Value | undefined, h24 = false): string {
  const m = String(v ?? "").match(/^(\d{2}):(\d{2})$/);
  if (!m || h24) return m ? m[0] : "";
  return `${Number(m[1]) % 12 || 12}:${m[2]} ${Number(m[1]) < 12 ? "AM" : "PM"}`;
}

const num = (v: Value | undefined) => (typeof v === "number" ? v : 0);
const cents = (x: number) => Math.round(x * 100) / 100;

function total(data: WidgetApp, w: Extract<Widget, { kind: "total" }>, day: Date): number | null {
  const table = data.app.tables.find((t) => t.name === w.table);
  const rows = data.rows[w.table] ?? [];
  if (!table) return null;
  if (w.when === "late") {
    const todo = todoOf(table);
    return todo ? rows.filter((r) => isLate(todo, r, day)).length : 0;
  }
  if (w.how === "latest") return newest(table, rows).map((r) => r[w.field!]).find((x): x is number => typeof x === "number") ?? null;
  const key = (d: Date) => (w.when === "today" ? localDate(d) : w.when === "week" ? localDate(monday(d)) : localDate(d).slice(0, 7));
  const now = key(day);
  const ledger = w.less && w.when !== "all" ? ledgerOf(table) : null;
  const some = w.when === "all" ? rows : rows.filter((r) => (!ledger || isSettled(ledger, r)) && (([d]) => !!d && key(d) === now)([dayOf(table, r)]));
  const older = w.when === "all" ? data.older[w.table] : undefined;
  if (w.how === "count") return some.length + (older?.count ?? 0);
  let [sum, n] = older?.sums[w.field!] ?? [0, 0];
  if (w.less) return cents(sum - (older?.sums[w.less]?.[0] ?? 0) + some.reduce((s, r) => s + num(r[w.field!]) - num(r[w.less!]), 0));
  for (const r of some) {
    const v = r[w.field!];
    if (typeof v === "number") (sum += v), n++;
  }
  if (n === 0) return w.how === "sum" ? 0 : null;
  return w.how === "sum" ? Math.round(sum * 1e6) / 1e6 : sum / n;
}

/** The last days, weeks or months, or the biggest groups, as few columns as stay readable. */
export function chartOf(data: WidgetApp, w: Extract<Widget, { kind: "chart" }>, now: Date, room: number): Extract<Part, { part: "chart" }> | null {
  const table = data.app.tables.find((t) => t.name === w.table);
  const rows = data.rows[w.table] ?? [];
  if (!table || !rows.length) return null;
  const f = fieldOf(table, w.field);
  const add = (some: Row[]) => {
    if (w.how === "count") return some.length;
    const all = some.map((r) => r[w.field!]).filter((v): v is number => typeof v === "number");
    const sum = all.reduce((a, b) => a + b, 0);
    return w.how === "sum" ? Math.round(sum * 1e6) / 1e6 : all.length ? sum / all.length : 0;
  };
  const text = (n: number) => formatNumber(n, data.marks, f?.type === "money" && w.how !== "count", data.app.currency);
  const most = Math.max(3, Math.min(7, Math.floor(room / 38)));
  let bars: { label: string; n: number; on?: boolean }[];
  let title = widgetTitle(w);
  if (w.by === "day" || w.by === "week" || w.by === "month") {
    const start = (d: Date) => (w.by === "week" ? monday(d) : w.by === "month" ? new Date(d.getFullYear(), d.getMonth(), 1) : plus(d, 0));
    const back = (n: number) => (w.by === "month" ? new Date(now.getFullYear(), now.getMonth() - n, 1) : plus(start(now), -n * (w.by === "week" ? 7 : 1)));
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const d = dayOf(table, r);
      if (!d) continue;
      const key = localDate(start(d));
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const n = w.by === "day" ? most : Math.min(6, most);
    const days = Array.from({ length: n }, (_, i) => back(n - 1 - i));
    // A balance goes on from what it was before: up to the end of each day.
    const older = data.older[w.table]?.sums;
    const before = w.less ? (older?.[w.field!]?.[0] ?? 0) - (older?.[w.less]?.[0] ?? 0) : 0;
    const until = (d: Date) => cents(rows.reduce((s, r) => s + (localDate(start(dayOf(table, r) ?? new Date(r.at))) <= localDate(d) ? num(r[w.field!]) - num(r[w.less!]) : 0), before));
    bars = days.map((d, i) => ({ label: w.by === "day" ? DAYS[d.getDay()] : w.by === "month" ? MONTHS[d.getMonth()] : shortDate(d), n: w.less ? until(d) : add(groups.get(localDate(d)) ?? []), ...(i === n - 1 && { on: true }) }));
  } else {
    // What was left out of a very long table would be missing here.
    if (data.older[w.table]?.count) return null;
    const by = fieldOf(table, w.by);
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const key = (by && r[by.name] !== null && r[by.name] !== undefined && show(data, by, r[by.name])) || "None";
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const all = [...groups].map(([label, some]) => ({ label, n: add(some) })).sort((a, b) => b.n - a.n);
    bars = all.slice(0, Math.min(5, most)).map((b, i) => ({ ...b, ...(i === 0 && { on: true }) }));
    if (all.length > bars.length) title += ` (top ${bars.length})`;
  }
  const top = Math.max(...bars.map((b) => b.n));
  // Nothing in this time, or less than nothing: no picture of that here.
  if (!(top > 0) || bars.length < 2 || bars.some((b) => b.n < 0)) return null;
  const on = bars.find((b) => b.on)!;
  return { part: "chart", title, value: `${on.label} ${text(on.n)}`, bars: bars.map((b) => ({ label: b.label, high: b.n > 0 ? Math.max(3, Math.round((b.n / top) * 100)) : 0, value: text(b.n), ...(b.on && { on: true }) })) };
}

// ---- the app's side --------------------------------------------------------------------

/** Whether there is anything in an app that can be done by talking. */
export const canTalk = (app: Pick<MiniApp, "tables" | "widgets">) => app.tables.length > 0 || app.widgets.some((w) => w.kind === "calc");

/** What to hand to the widgets for one app. */
export function widgetApp(app: MiniApp, data: AppData): WidgetApp {
  const out: WidgetApp = { app: { id: app.id, name: app.name, currency: app.currency, tables: app.tables, widgets: app.widgets.map((w) => (w.kind === "page" ? { ...w, html: "" } : w)) }, rows: {}, kept: {}, older: {}, marks: marksHere(), ...(clockHere() && { h24: true }) };
  if (canTalk(app) && !app.help?.quiet) out.talk = true;
  if (app.help?.buttons?.length) out.buttons = app.help.buttons.slice(0, 6).map(({ id, name }) => ({ id, name }));
  for (const [k, v] of Object.entries(data.kept)) if (/^(calc|timer):/.test(k)) out.kept[k] = v;
  for (const t of app.tables) {
    const rows = todoOf(t) ? listOrder(t, data.rows[t.name] ?? []) : newest(t, data.rows[t.name] ?? []);
    out.rows[t.name] = rows.slice(0, ROWS);
    if (rows.length <= ROWS) continue;
    const sums: Record<string, [number, number]> = {};
    for (const f of t.fields.filter(isNumeric)) {
      const values = rows.slice(ROWS).map((r) => r[f.name]).filter((x): x is number => typeof x === "number");
      sums[f.name] = [values.reduce((a, b) => a + b, 0), values.length];
    }
    out.older[t.name] = { count: rows.length - ROWS, sums };
  }
  return out;
}
/** All lists of things to do as one widget. A month ahead, as Thingkin may stay closed for a while. */
export function todayApp(all: WidgetApp[], events?: DayEvent[], now = Date.now(), day?: DayPrefs): WidgetApp {
  const today = localDate(new Date(now));
  const until = localDate(plus(new Date(now), 30));
  const lists = taskLists(all);
  const others = all.filter((a) => !lists.includes(a) && (day?.more ? hasExtras(a.app) : !!day?.birthdays?.on && hasPeople(a.app)));
  const inside = [...lists, ...others].map((a) => ({
    ...a,
    app: { ...a.app, widgets: [] },
    kept: {},
    older: {},
    buttons: undefined,
    rows: Object.fromEntries(
      a.app.tables.map((t) => {
        const todo = todoOf(t);
        const soon = (r: Row) => ((day) => !!day && day <= until && (!r[todo!.tick.name] || day >= today))(String(r[todo!.due.name] ?? "").slice(0, 10));
        return [t.name, todo ? (a.rows[t.name] ?? []).filter(soon).slice(0, 300) : day?.more || peopleOf(t) ? extraRows(a.app, t, a.rows[t.name] ?? [], now) : []];
      }),
    ),
  }));
  return { app: { id: TODAY, name: "Today", currency: "", tables: [], widgets: [] }, rows: {}, kept: {}, older: {}, marks: marksHere(), ...(clockHere() && { h24: true }), ...(lists.some((a) => a.talk) && { talk: true }), inside, ...(day && { day }), ...(events && { events }) };
}
export const clockHere = () => !/[ap]\.?\s?m/i.test(new Date(2024, 0, 1, 21).toLocaleTimeString());
export function marksHere(): [string, string] {
  const m = (1234567.5).toLocaleString().match(/^1(\D*)234\D*567(\D)5$/);
  return m ? [m[1], m[2]] : [",", "."];
}

/** Ticks as an earlier version of the app left them. */
type OldTap = { key: string; app: string; table: string; row: string; field: string; value: boolean };

/** Stores what was done on the home screen; returns the keys of what is dealt with. */
export async function storeOps(store: MiniAppStore, ops: (WidgetOp | OldTap)[]): Promise<string[]> {
  await store.ready;
  const done: string[] = [];
  for (const o of ops) {
    const req: AppRequest = "req" in o ? o.req : { op: "update", table: o.table, row: o.row, values: { [o.field]: o.value } };
    try {
      await store.handle(o.app, req);
    } catch (err) {
      // No room now: this and what came after it wait. Anything else, such as an entry deleted since, never will fit.
      if (err instanceof NotSaved) break;
    }
    done.push(o.key);
  }
  return done;
}

/** crewbit://app/<id>, the address a widget opens; ?add=1 for a new entry, ?talk=1 to speak, ?run=<button> for a task. */
export function readAppLink(url: string | null | undefined): { id: string; add: boolean; talk?: boolean; run?: string; plan?: boolean } | null {
  const m = url?.match(/^crewbit:\/\/app\/([\w-]+)\/?(?:\?(.*))?$/);
  if (!m) return null;
  const run = m[2]?.match(/(?:^|&)run=([\w-]+)/)?.[1];
  return { id: m[1], add: /(^|&)add=1/.test(m[2] ?? ""), ...(/(^|&)talk=1/.test(m[2] ?? "") && { talk: true }), ...(run && { run }), ...(/(^|&)plan=1/.test(m[2] ?? "") && { plan: true }) };
}

// ---- the widget's side -----------------------------------------------------------------

/** The app with the changes it hasn't stored yet. */
export function withOps(data: WidgetApp, ops: WidgetOp[]): WidgetApp {
  const rows = { ...data.rows };
  const kept = { ...data.kept };
  for (const { key, app, req } of ops) {
    if (app !== data.app.id || !req) continue;
    if (req.op === "keep") {
      if (req.value === null) delete kept[req.key];
      else kept[req.key] = req.value;
      continue;
    }
    const list = rows[req.table];
    if (!list) continue;
    if (req.op === "add") {
      if (!list.some((r) => r.id === req.id)) rows[req.table] = [...list, { ...(req.values as Record<string, Value>), id: req.id!, at: req.at! }];
    } else if (req.op === "remove") rows[req.table] = list.filter((r) => r.id !== req.row);
    else {
      const old = list.find((r) => r.id === req.row);
      const t = data.app.tables.find((x) => x.name === req.table);
      if (!old || !t) continue;
      const row = { ...old, ...(req.values as Record<string, Value>) } as Row;
      rows[req.table] = withNext(t, list.map((r) => (r === old ? row : r)), old, row, req.at ?? Number(key.slice(0, 15)));
    }
  }
  return { ...data, rows, kept };
}

const START: WidgetPlace = { at: 0, screen: "main" };
/** The place saved for a widget, as long as it still makes sense. */
function placeNow(data: WidgetApp, place: WidgetPlace | null, now: number): WidgetPlace {
  const start: WidgetPlace = { ...START, at: now, ...(place?.filters && { filters: place.filters }) };
  if (!place) return start;
  // What it lists is a setting, not a place halfway.
  if (now - place.at > LEFT_ALONE || place.at > now + 60_000) return { ...start, ...(place.table && { table: place.table }) };
  const table = data.app.tables.find((t) => t.name === place.table);
  if (place.screen === "calc") return partOf(data.app as MiniApp, "calc")?.inputs.some((x) => x.name === place.input) ? place : start;
  if (place.screen === "main") return table || !place.table ? place : start;
  if (!table || (place.row && !data.rows[table.name]?.some((r) => r.id === place.row))) return start;
  if ((place.screen === "edit" || place.screen === "find") && !table.fields[place.field ?? 0]) return start;
  return place;
}

const filterOf = (t: AppTable, place: WidgetPlace) => filterFor(t, place.filters?.[t.name]);
/** Many fields are filled in from a form, where all of them can be seen; a few one after the other. */
const hasForm = (t: AppTable) => asked(t).length > 2;

/** Tables the widget lists: those with a list, or all of them when a page of its own shows them. */
const listed = (data: WidgetApp) => {
  const names = data.app.widgets.flatMap((w) => (w.kind === "list" ? [w.table] : []));
  return data.app.tables.filter((t) => names.length === 0 || names.includes(t.name));
};
const tableNow = (data: WidgetApp, place: WidgetPlace) => data.app.tables.find((t) => t.name === place.table) ?? listed(data)[0];
const tickOf = (t: AppTable) => t.fields.find((f) => f.type === "yesno");
/** A new entry isn't done yet, so that isn't asked. */
const asked = (t: AppTable) => t.fields.map((f, i) => ({ f, i })).filter(({ f }) => t.fields.length === 1 || f !== tickOf(t));

const show = (data: WidgetApp, f: AppField, v: Value | undefined): string => {
  if (v === null || v === undefined || v === "") return "";
  if (isNumeric(f)) return formatNumber(Number(v), data.marks, f.type === "money", data.app.currency);
  if (f.type === "yesno") return v ? "Yes" : "No";
  if (f.type === "time") return timeText(v, data.h24);
  const d = f.type === "date" ? dateOf(v) : null;
  // Never "today": the widget may still be there tomorrow.
  return d ? shortDate(d) : String(v).replace(/\s+/g, " ").slice(0, 80);
};

/** How a row reads, laid out like the list in the app itself. */
function rowLook(data: WidgetApp, t: AppTable, r: Row, now?: number) {
  const by = (...types: string[]) => t.fields.find((f) => types.includes(f.type));
  const tick = tickOf(t);
  const title = by("text") ?? by("choice", "long") ?? t.fields[0];
  const people = peopleOf(t);
  if (people?.birthday) {
    const b = nextBirthday(people, r, new Date(now ?? Date.now()));
    return { title: show(data, title, r[title.name]) || "–", sub: [b?.turns && `Turns ${b.turns}`, people.last && r[people.last.name] && `Last talked ${show(data, people.last, r[people.last.name])}`].filter(Boolean).join(" · "), value: b ? (b.days <= 14 ? inDays(b.days) : show(data, people.birthday, b.day)) : "", done: false };
  }
  const ledger = ledgerOf(t);
  const amount = t.fields.filter((f) => isNumeric(f) && f !== title).sort((a, b) => Number(b.type === "money") - Number(a.type === "money"))[0];
  return {
    title: show(data, title, r[title.name]) || "–",
    sub: t.fields
      .filter((f) => f !== title && f !== amount && f !== tick && f.type !== "long" && f !== ledger?.back)
      .map((f) => (f.type === "yesno" ? (r[f.name] ? f.name : "") : show(data, f, r[f.name])))
      .filter(Boolean)
      .join(" · "),
    value: ledger ? `${r[ledger.result.name] !== "Open" && netOf(ledger, [r]) > 0 ? "+" : ""}${formatNumber(netOf(ledger, [r]), data.marks, true, data.app.currency)}` : amount ? show(data, amount, r[amount.name]) : "",
    done: !!(tick && r[tick.name]),
    ...(now && ((todo) => todo && isLate(todo, r, new Date(now)) && { late: true })(todoOf(t))),
  };
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};
const inRows = <T,>(items: T[], n: number) => Array.from({ length: Math.ceil(items.length / n) }, (_, i) => items.slice(i * n, i * n + n));

export function widgetView(given: WidgetApp, ops: WidgetOp[], saved: WidgetPlace | null, env: WidgetEnv): WidgetView {
  const data = withOps(given, ops);
  const forms = env.typing === "form";
  let place = placeNow(data, saved, env.now);
  const sub = place.sub && data.inside?.find((a) => a.app.id === place.sub!.app);
  if (sub && placeNow(withOps(sub, ops), place.sub!.place, env.now).screen !== "main") return widgetView(sub, ops, place.sub!.place, env);
  // Where an earlier version filled in one thing at a time.
  if (forms && !["main", "row", "calc"].includes(place.screen)) place = { ...START, at: place.at, table: place.table, filters: place.filters };
  const small = env.height < 190;
  // iPhones have their own setting for the size of text, and their widgets are never this big.
  const large = forms && env.width >= 300 && env.height >= 310;
  const size = small ? "small" : large ? "large" : "normal";
  const high = HEIGHT[size];
  const view: WidgetView = { small, large, parts: [], opens: false };
  let room = env.height;
  const put = (p: Part) => {
    view.parts.push(p);
    room -= high[p.part];
  };
  /** As many lines as fit, with a way to the others. */
  const lines = (all: Part[]) => {
    const each = (p: Part) => high[p.part];
    const fit = Math.floor(room / each(all[0] ?? { part: "row" }));
    if (all.length <= fit) return all.forEach(put);
    const head = view.parts[0];
    // Little room: one button beside the title, round and round, instead of a line of them.
    if (small && fit > 0 && head.part === "head" && head.keys.length < (env.width >= 280 ? 4 : env.width >= 200 ? 3 : 2) && place.screen !== "edit") {
      const from = (place.from ?? 0) < all.length ? (place.from ?? 0) : 0;
      all.slice(from, from + fit).forEach(put);
      head.keys.unshift({ text: "Further down the list", icon: "down", act: `from:${from + fit < all.length ? from + fit : 0}`, look: "quiet" });
      return;
    }
    const n = Math.max(1, Math.floor((room - high.keys) / each(all[0])));
    const from = Math.min(place.from ?? 0, Math.max(0, Math.floor((all.length - 1) / n) * n));
    all.slice(from, from + n).forEach(put);
    if (room < high.keys) return;
    put({
      part: "keys",
      keys: [
        { text: "Earlier in the list", icon: "up", act: `from:${Math.max(0, from - n)}`, look: "quiet" },
        { text: `${from + 1}–${Math.min(all.length, from + n)} of ${all.length}`, act: "stay", look: "quiet" },
        { text: "Further down the list", icon: "down", act: `from:${from + n < all.length ? from + n : from}`, look: "quiet" },
      ],
    });
  };
  if (data.inside) {
    const lists = data.inside.map((a) => withOps(a, ops));
    const all = dayLines(lists, data.events ?? [], env.now);
    const now = new Date(env.now);
    const tasks = lists.filter((l) => l.app.tables.some((t) => todoOf(t)));
    const first = tasks[0];
    const extras = data.day?.more ? dayExtras(lists, env.now, (n, c) => formatNumber(n, data.marks, !Number.isInteger(n), c)) : [];
    const to = (l: { app: string; at: number }, act: string) => `in:${l.app}:${l.at}:${act}`;
    const add = first && to({ app: first.app.id, at: first.app.tables.findIndex((t) => todoOf(t)) }, "add");
    const dayName = (d: Date) => `${DAYS[d.getDay()]}, ${shortDate(d)}`;
    put({ part: "head", title: dayName(now), act: "open", keys: [
      ...(data.talk && (forms || env.width >= 200) ? [{ text: "Talk to your Thing", act: "talk", icon: "mic" as const, look: "main" as const }] : []),
      ...(add ? [{ text: "Add a task", act: forms ? `sheet:${add}` : add, icon: "add" as const, look: "main" as const }] : []),
    ] });
    if (!first && !all.length && !extras.length) {
      put({ part: "note", text: "Add a task list in Thingkin" });
      view.opens = true;
      return view;
    }
    const count = (f: (l: DayLine) => boolean) => all.filter(f).length;
    const late = count((l) => l.group === "late");
    if (!small && room >= high.numbers + high.row)
      put({ part: "numbers", items: [
        { value: String(count((l) => l.group === "today" && !!l.task)), label: "To do" },
        { value: String(late), label: "Overdue" },
        ...(data.events ? [{ value: String(count((l) => l.group === "today" && !!l.event)), label: "Events" }] : []),
      ].slice(0, env.width >= 300 ? 3 : 2) });
    if (!all.some((l) => l.group !== "next") && room >= high.note) put({ part: "note", text: "Nothing more today" });
    const soon = all.findIndex((l) => l.group === "next");
    const day = all.map(({ group, day, time, task, event }): Part => {
          const date = group === "late" || group === "next" ? dayName(dateOf(day)!) : "";
          const value = small && date ? shortDate(dateOf(day)!) : event?.allDay ? "All day" : timeText(time, data.h24);
          if (event) return { part: "row", title: event.title, sub: small ? "" : [date, event.place].filter(Boolean).join(" · "), value, done: false };
          const t = task!;
          return {
            part: "row",
            title: t.title,
            sub: small ? "" : [date, t.priority, tasks.length > 1 && t.appName].filter(Boolean).join(" · "),
            value,
            done: group === "done",
            ...(group === "late" && { late: true }),
            act: (forms ? "sheet:" : "") + to(t, `row:${t.row.id}`),
            tick: { on: group === "done", act: to(t, `tick:${t.row.id}`) },
          };
        });
    const also = extras.map((x): Part => ({
      part: "row",
      title: x.title,
      sub: small ? "" : x.sub,
      value: x.value,
      done: !!x.done,
      ...(x.kind === "touch" && { act: to(x, `touch:${x.row}`), tick: { on: !!x.done, act: to(x, `touch:${x.row}`) } }),
      ...(x.kind === "habit" && { act: to(x, `habit:${x.title}`), tick: { on: !!x.done, act: to(x, `habit:${x.title}`) } }),
    }));
    // What else there is today comes before the next days.
    day.splice(soon < 0 ? day.length : soon, 0, ...also);
    if (day.length && room >= high.row) lines(day);
    return view;
  }
  const table = tableNow(data, place);

  if (place.screen === "row") {
    const row = data.rows[table.name].find((r) => r.id === place.row)!;
    const look = rowLook(data, table, row);
    put({ part: "head", title: look.title, back: "home", keys: place.sure ? [] : [{ text: "Delete", act: "delete", look: "quiet", icon: "delete" }] });
    if (place.sure) {
      put({ part: "note", text: "Delete this entry?" });
      put({ part: "keys", keys: [{ text: "Keep", act: "keep" }, { text: "Delete", act: "sure", look: "danger" }] });
      return view;
    }
    lines(
      table.fields.map((f, i): Part =>
        f.type === "yesno"
          ? { part: "row", title: cap(f.name), sub: "", value: "", done: false, act: `flip:${i}`, tick: { on: !!row[f.name], act: `flip:${i}` } }
          : { part: "row", title: cap(f.name), sub: "", value: show(data, f, row[f.name]) || "–", done: false, act: forms ? `sheet:row:${row.id}` : `field:${i}` },
      ),
    );
    return view;
  }

  const number = (n: number) => formatNumber(n, data.marks);
  if (place.screen === "form") {
    put({ part: "head", title: `Add to ${table.name}`, back: "home", keys: [{ text: "Save", act: "store", icon: "done", look: "main" }] });
    lines(
      table.fields.map((f, i): Part =>
        f.type === "yesno"
          ? { part: "row", title: cap(f.name), sub: "", value: "", done: false, act: `flip:${i}`, tick: { on: !!place.draft?.[f.name], act: `flip:${i}` } }
          : { part: "row", title: cap(f.name), sub: "", value: show(data, f, place.draft?.[f.name]) || "–", done: false, act: `fill:${i}` },
      ),
    );
    return view;
  }
  if (place.screen === "filter") {
    const filter = filterOf(table, place);
    put({ part: "head", title: `Filter ${table.name}`, back: "home", keys: [...(Object.keys(filter).length ? [{ text: "Clear the filter", act: "unfilter", icon: "delete" as const, look: "quiet" as const }] : []), { text: "Show", act: "home", icon: "done", look: "main" }] });
    lines(table.fields.flatMap((f, i): Part[] => (canFilterBy(f) ? [{ part: "row", title: cap(f.name), sub: "", value: condition(f, filter[f.name], number) || "Any", done: false, act: `find:${i}` }] : [])));
    return view;
  }
  if (place.screen === "find" && !place.bound) {
    const f = table.fields[place.field ?? 0];
    const x = filterOf(table, place)[f.name];
    const on = (is: boolean): Partial<Key> => (is ? { look: "on" } : {});
    const any: Key = { text: "Any", act: "any", ...on(!x) };
    const head: Extract<Part, { part: "head" }> = { part: "head", title: cap(f.name), back: "filter", keys: [{ text: "Show", act: "home", icon: "done", look: "main" }] };
    if (f.type === "choice" || f.type === "yesno" || f.type === "date") {
      put(head);
      const keys: Key[] =
        f.type === "choice"
          ? f.options!.map((o) => ({ text: o, act: `one:${o}`, ...on(!!x?.options!.includes(o)) }))
          : f.type === "yesno"
            ? [{ text: "Yes", act: "yes", ...on(x?.yes === true) }, { text: "No", act: "no", ...on(x?.yes === false) }]
            : spansFor(isAhead(table, f)).map((w) => ({ text: SPAN[w], act: `span:${w}`, ...on(x?.when === w) }));
      const all = [any, ...keys];
      const across = Math.max(...all.map((k) => k.text.length)) > 12 || env.width < 220 ? 2 : 3;
      lines(inRows(all, across).map((some): Part => ({ part: "keys", keys: some })));
      return view;
    }
    if (isNumeric(f)) {
      put(head);
      lines([
        { part: "row", title: "At least", sub: "", value: x?.min === undefined ? "Any" : number(x.min), done: false, act: "bound:min" },
        { part: "row", title: "At most", sub: "", value: x?.max === undefined ? "Any" : number(x.max), done: false, act: "bound:max" },
      ]);
      return view;
    }
  }

  if (place.screen === "edit" || place.screen === "calc" || place.screen === "find") {
    const finding = place.screen === "find";
    const f: AppField = place.screen === "calc" ? { name: place.input!, type: "number" } : table.fields[place.field ?? 0];
    const order = place.screen === "edit" && !place.row ? asked(table) : [];
    const at = order.findIndex((x) => x.i === place.field);
    const last = at < 0 || at === order.length - 1;
    const now = place.draft?.[f.name];
    const numeric = isNumeric(f);
    const shown = numeric ? (place.typed ?? "").replace(".", data.marks[1]) : f.type === "text" || f.type === "long" ? (place.typed ?? "") : show(data, f, now);
    const letters = (f.type === "text" || f.type === "long") && env.width >= 280;
    const name = finding ? (place.bound ? `${cap(f.name)}: at ${place.bound === "min" ? "least" : "most"}` : `${cap(f.name)} with`) : cap(f.name);
    const head: Extract<Part, { part: "head" }> = {
      part: "head",
      title: name,
      back: finding ? (place.bound ? `find:${place.field}` : "filter") : place.form ? "form" : at > 0 ? "prev" : place.row ? "detail" : "home",
      keys: [...(last ? [] : [{ text: "Next", act: "next", icon: "next" as const }]), { text: finding || place.form ? "OK" : "Save", act: "save", icon: "done", look: "main" as const }],
    };
    put(head);
    const inHead = () => (head.title = shown ? `${name}${finding ? " " : ": "}${shown}` : name);

    if (numeric || letters) {
      // The biggest keys that fit, with what was typed above them, or else beside the name.
      const plans: { rows: Key[][]; small: boolean; big: boolean }[] = [];
      const digits = (n: number): Key[][] => {
        const point: Key = { text: data.marks[1], act: "type:." };
        const erase: Key = { text: "Erase", icon: "erase", act: "erase", look: "quiet" };
        const d = (x: string): Key[] => [...x].map((c) => ({ text: c, act: `type:${c}` }));
        if (n === 3) return [d("123"), d("456"), d("789"), [point, ...d("0"), erase]];
        if (n === 4) return [d("1234"), d("5678"), [...d("90"), point, erase]];
        return [d("12345").concat(erase), d("67890").concat(point)];
      };
      const abc = (): Key[][] => {
        const upper = !(place.typed ?? "") || /[.!?]\s$/.test(place.typed ?? "");
        const c = (x: string): Key[] => [...x].map((k) => ({ text: upper ? k.toUpperCase() : k, act: `type:${upper ? k.toUpperCase() : k}` }));
        const erase: Key = { text: "Erase", icon: "erase", act: "erase", look: "quiet" };
        const swap: Key = { text: place.digits ? "abc" : "123", act: "swap", look: "quiet" };
        const space: Key = { text: "space", act: "type: ", look: "quiet" };
        if (place.digits) return [c("1234567890"), [...c("-/:&'\"+%#"), erase], [swap, ...c(".,!?"), space]];
        return [c("qwertyuiop"), [...c("asdfghjkl"), erase], [swap, ...c("zxcvbnm"), space]];
      };
      for (const tight of small ? [true] : [false, true]) {
        for (const big of [true, false]) {
          if (letters) plans.push({ rows: abc(), small: tight, big });
          else for (const n of env.width >= 280 && small ? [6, 4, 3] : [3, 4, 6]) plans.push({ rows: digits(n), small: tight, big });
        }
      }
      const height = (p: (typeof plans)[number]) => (p.big ? high.big : 0) + p.rows.length * HEIGHT[p.small ? "small" : size].keys;
      const plan = plans.find((p) => height(p) <= room) ?? plans.reduce((a, b) => (height(b) < height(a) ? b : a));
      if (plan.small) (view.small = true), (view.large = false);
      if (plan.big) put({ part: "big", text: shown || (numeric ? "0" : " ") });
      else inHead();
      plan.rows.forEach((keys) => put({ part: "keys", keys }));
      return view;
    }

    if (f.type === "text" || f.type === "long") {
      put({ part: "keys", keys: [finding ? { text: "Pick one", act: "stay", look: "quiet" } : { text: "Type in the app", act: "open:add" }, ...(finding && place.typed ? [{ text: "Any", act: "any" }] : [])] });
      // What was entered before, most often first: usually one tap is enough.
      const usual = f.type === "text" ? often(data, table, f).map(([v]) => v).filter((v) => v !== place.typed) : [];
      const across = env.width >= 280 ? 3 : 2;
      inRows(usual, across)
        .slice(0, Math.max(0, Math.floor(room / high.keys)))
        .forEach((some) => put({ part: "keys", keys: some.map((v) => ({ text: v, act: `pick:${v}` })) }));
      return view;
    }
    if (f.type === "date") {
      const today = new Date(env.now);
      const near = (d: number): Key => ({ text: d === 0 ? "Today" : d < 0 ? "Yesterday" : "Tomorrow", act: `pick:${localDate(plus(today, d))}`, ...(now === localDate(plus(today, d)) && { look: "on" as const }) });
      const d = dateOf(now) ?? today;
      const step: Key[] = [
        { text: "A day earlier", icon: "back", act: `set:${localDate(plus(d, -1))}` },
        { text: "A day later", icon: "next", act: `set:${localDate(plus(d, 1))}` },
      ];
      if (room >= high.big + 2 * high.keys) put({ part: "big", text: shown || "No date" });
      else inHead();
      put({ part: "keys", keys: env.width < 170 ? [near(-1), near(0)] : [near(-1), near(0), near(1)] });
      put({ part: "keys", keys: step });
      return view;
    }
    if (f.type === "time") {
      const at = /^\d/.test(String(now ?? "")) ? Number(String(now).slice(0, 2)) * 60 + Number(String(now).slice(3)) : 9 * 60;
      const step = (n: number) => ((m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`)((at + n + 1440) % 1440);
      if (room >= high.big + 2 * high.keys) put({ part: "big", text: shown || "No time" });
      else inHead();
      put({ part: "keys", keys: TIMES.map((x) => ({ text: timeText(x, data.h24), act: `pick:${x}`, ...(now === x && { look: "on" as const }) })) });
      put({ part: "keys", keys: [{ text: "Half an hour earlier", icon: "back", act: `set:${step(-30)}` }, { text: "None", act: "pick:" }, { text: "Half an hour later", icon: "next", act: `set:${step(30)}` }] });
      return view;
    }
    const options = f.type === "choice" ? f.options! : ["Yes", "No"];
    const across = Math.max(...options.map((o) => o.length)) > 12 || env.width < 220 ? 2 : 3;
    const picked = (o: string) => (f.type === "choice" ? now === o : now === (o === "Yes"));
    lines(inRows(options, across).map((some): Part => ({ part: "keys", keys: some.map((o) => ({ text: o, act: `pick:${o}`, ...(picked(o) && { look: "on" as const }) })) })));
    return view;
  }

  // The start.
  const lists = listed(data);
  const calc = partOf(data.app as MiniApp, "calc");
  const timer = partOf(data.app as MiniApp, "timer");
  const filter = table ? filterOf(table, place) : {};
  const chosen = table ? conditions(table, filter, number) : [];
  // Only the total matters there, not how it came about.
  const account = !calc && table && lists.length === 1 ? accountOf(table) : null;
  const canFilter = !calc && !account && !!table && ((data.rows[table.name] ?? []).length > 0 || chosen.length > 0);
  const toFilter = forms ? "sheet:filter" : "filter";
  const filterKey: Key = { text: `Filter ${table?.name}`, act: toFilter, icon: "filter", look: chosen.length ? "main" : "quiet" };
  const inHead = env.width >= (small ? 280 : 240);
  put({ part: "head", title: small && chosen.length ? chosen.join(" · ") : data.app.name, act: "open", keys: [
    ...(canFilter && inHead ? [filterKey] : []),
    // An iPhone's small widget has no room for links.
    ...(data.talk && (forms || env.width >= 200) ? [{ text: "Talk to your Thing", act: "talk", icon: "mic" as const, look: "main" as const }] : []),
    ...(table ? [{ text: `Add to ${table.name}`, act: forms ? "sheet:add" : hasForm(table) && !small ? "new" : "add", icon: "add" as const, look: "main" as const }] : []),
  ] });
  if (!table && !calc) {
    if (data.buttons?.length && forms) put({ part: "keys", keys: data.buttons.slice(0, 2).map((b) => ({ text: b.name, act: `run:${b.id}` })) });
    put({ part: "note", text: "Tap to open" });
    view.opens = true;
    return view;
  }
  const found = canFilter ? (data.rows[table.name] ?? []).filter((r) => fits(table, r, filter, new Date(env.now))) : [];
  const items = chosen.length
    ? // Numbers of what is shown, rather than of everything.
      [{ value: number(found.length), label: "Found" }, ...table.fields.filter(isNumeric).map((f) => ({ value: formatNumber(found.reduce((sum, r) => sum + (Number(r[f.name]) || 0), 0), data.marks, f.type === "money", data.app.currency), label: `${cap(f.name)} in all` }))]
    : calc
    ? calcResults(calc, calcInputs(calc, data.kept)).map((r) => ({ value: formatNumber(r.value, data.marks), label: cap(r.name) }))
    : data.app.widgets.flatMap((w) => {
        if (w.kind !== "total") return [];
        const f = fieldOf(data.app.tables.find((t) => t.name === w.table), w.field);
        return [{ value: formatNumber(total(data, w, new Date(env.now)), data.marks, f?.type === "money" && w.how !== "count", data.app.currency), label: widgetTitle(w) }];
      });
  if (items.length > 0 && room >= high.numbers) put({ part: "numbers", items: items.slice(0, Math.min(3, Math.max(1, Math.floor(env.width / 110)))) });
  // Where there is space for a picture and still a few entries.
  const left = room - high.chart - (data.buttons?.length ? high.keys : 0) - (lists.length > 1 ? high.keys : 0);
  if (!calc && !timer && !small && !chosen.length && left >= Math.min(high.row * Math.max(1, found.length), 2 * high.row + high.keys)) {
    const charts = data.app.widgets.filter((w): w is Extract<Widget, { kind: "chart" }> => w.kind === "chart").sort((a, b) => Number(b.table === table?.name) - Number(a.table === table?.name));
    const chart = charts.map((w) => chartOf(data, w, new Date(env.now), env.width - 32)).find(Boolean);
    if (chart) put(chart);
  }
  const buttons = data.buttons?.slice(0, env.width >= 280 ? 3 : 2) ?? [];
  if (buttons.length > 0 && !small && room >= high.keys + high.row) put({ part: "keys", keys: buttons.map((b) => ({ text: b.name, act: `run:${b.id}` })) });
  if (calc) {
    const inputs = calcInputs(calc, data.kept);
    lines(calc.inputs.map((x): Part => ({ part: "row", title: cap(x.name), sub: "", value: formatNumber(inputs[x.name], data.marks), done: false, act: `calc:${x.name}` })));
    return view;
  }
  if (account) {
    const last = totalNow(account, data.rows[table!.name] ?? []);
    if (room >= high.note) put({ part: "note", text: last ? `Updated ${shortDate(dateOf(last.day)!)}` : "Tap + to enter your total." });
    return view;
  }
  if (timer && room >= high.clock) {
    const s = timerState(data.kept, timer);
    const ms = timerMs(s, env.now);
    put({
      part: "clock",
      ...(s.since > 0 && { since: s.since - s.before }),
      text: clock(ms),
      label: widgetTitle(timer),
      keys: s.since ? [{ text: "Pause", act: "timer:pause" }, { text: "Save", act: "timer:save", look: "main" }] : ms >= 1000 ? [{ text: "Continue", act: "timer:start" }, { text: "Save", act: "timer:save", look: "main" }] : [{ text: "Start", act: "timer:start", look: "main" }],
    });
  }
  if (lists.length > 1 && room >= high.keys + high.row) put({ part: "keys", keys: lists.slice(0, 3).map((t) => ({ text: cap(t.name), act: `table:${t.name}`, look: t === table ? "on" : "quiet" })) });
  if (canFilter && !small && (chosen.length > 0 || !inHead) && room >= high.keys + high.row) put({ part: "keys", keys: chosen.length ? [{ text: chosen.join(" · "), act: toFilter, look: "on" }, { text: "Clear", act: "unfilter", look: "quiet" }] : [{ text: "Filter", act: toFilter, look: "quiet" }] });
  const tick = tickOf(table);
  const rows = listOrder(table, found);
  if (rows.length === 0) {
    if (room >= high.note) put({ part: "note", text: chosen.length ? "Nothing fits the filter." : "Nothing here yet. Tap + to add." });
    return view;
  }
  if (room < high.row) return view;
  lines(
    rows.map((r): Part => {
      const look = rowLook(data, table, r, env.now);
      return { part: "row", ...look, ...(small && { sub: "" }), act: `${forms ? "sheet:" : ""}row:${r.id}`, ...(tick && { tick: { on: look.done, act: `tick:${r.id}` } }) };
    }),
  );
  return view;
}

/** "in:<list>:<table>:<act>": something about one of the lists in the widget that shows them all. */
function inList(all: WidgetApp, act: Act, now: number): { app: WidgetApp; place: WidgetPlace; act: Act } | null {
  const m = act.match(/^in:([\w-]+):(\d+):([\s\S]+)$/);
  const app = m && all.inside?.find((a) => a.app.id === m[1]);
  const table = app && app.app.tables[Number(m[2])];
  return table ? { app, place: { at: now, screen: "main", table: table.name }, act: m[3] } : null;
}
/** The form's answer, back to the list its table belongs to. */
function fromForm(all: WidgetApp, act: Act, now: number): ReturnType<typeof inList> {
  try {
    const answer = JSON.parse(act.slice(4)) as FormAnswer;
    const cut = answer.table.indexOf("/");
    const app = all.inside?.find((a) => a.app.id === answer.table.slice(0, cut));
    const table = answer.table.slice(cut + 1);
    return app ? { app, place: { at: now, screen: "main", table }, act: `put:${JSON.stringify({ ...answer, table })}` } : null;
  } catch {
    return null;
  }
}

/** What was entered in a field before, most often first, with what it weighs: lately counts for more. */
function often(data: WidgetApp, t: AppTable, f: AppField): [string, number][] {
  const counts = new Map<string, number>();
  newest(t, data.rows[t.name] ?? []).forEach((r, i) => {
    const v = String(r[f.name] ?? "").trim();
    if (v && v.length <= 40) counts.set(v, (counts.get(v) ?? 0) + 1 / (1 + i / 20));
  });
  return [...counts].sort((a, b) => b[1] - a[1]);
}

const TIMES = ["09:00", "12:00", "18:00"];

/** The form for "sheet:add", "sheet:row:<id>" or "sheet:filter"; null when the entry is gone. */
export function widgetForm(given: WidgetApp, ops: WidgetOp[], saved: WidgetPlace | null, act: Act, now: number): FormView | null {
  if (given.inside) {
    const to = inList(given, act.replace(/^sheet:/, ""), now);
    const form = to && widgetForm(to.app, ops, to.place, `sheet:${to.act}`, now);
    if (!to || !form) return null;
    // The answer has to find its way back to the same list.
    const table = `${to.app.app.id}/${form.table}`;
    return { ...form, table, ...(form.remove && { remove: { ...form.remove, act: form.remove.act.replace(`"table":${JSON.stringify(form.table)}`, () => `"table":${JSON.stringify(table)}`) } }) };
  }
  const data = withOps(given, ops);
  const place = placeNow(data, saved, now);
  const table = tableNow(data, place);
  if (!table) return null;
  const written = (v: Value | undefined) => (typeof v === "number" ? String(v).replace(".", data.marks[1]) : "");
  const label = (f: AppField) => (f.type === "money" ? `${cap(f.name)} (${data.app.currency})` : cap(f.name));
  if (act === "sheet:filter") {
    const filter = filterOf(table, place);
    return {
      title: `Filter ${table.name}`,
      kind: "filter",
      table: table.name,
      save: "Show",
      ...(Object.keys(filter).length > 0 && { remove: { text: "Clear", act: "unfilter" } }),
      fields: table.fields.filter(canFilterBy).map((f): FormField => {
        const x = filter[f.name];
        const base = { name: f.name, label: label(f) };
        if (f.type === "choice") return { ...base, kind: "pick", many: true, options: f.options!.map((o) => ({ id: o, text: o })), picked: x?.options ?? [] };
        if (f.type === "yesno") return { ...base, kind: "pick", options: [{ id: "yes", text: "Yes" }, { id: "no", text: "No" }], picked: x ? [x.yes ? "yes" : "no"] : [] };
        if (f.type === "date") return { ...base, kind: "pick", options: spansFor(isAhead(table, f)).map((w) => ({ id: w, text: SPAN[w] })), picked: x?.when ? [x.when] : [] };
        if (isNumeric(f)) return { ...base, kind: "range", ends: [written(x?.min), written(x?.max)] };
        return { ...base, kind: "text", value: x?.text ?? "" };
      }),
    };
  }
  const id = act.startsWith("sheet:row:") ? act.slice(10) : undefined;
  const row = id === undefined ? undefined : data.rows[table.name]?.find((r) => r.id === id);
  if (id !== undefined && !row) return null;
  const today = new Date(now);
  return {
    title: row ? `Change ${rowLook(data, table, row).title}` : `Add to ${table.name}`,
    kind: row ? "change" : "add",
    table: table.name,
    ...(row && { row: row.id, remove: { text: "Delete", sure: "Really delete?", act: `put:${JSON.stringify({ kind: "remove", table: table.name, row: row.id })}` } }),
    ...(!row && { empty: "Fill in something first." }),
    save: "Save",
    fields: table.fields.map((f): FormField => {
      const v = row ? row[f.name] : f.type === "date" && !peopleOf(table) ? localDate(today) : null;
      const base = { name: f.name, label: label(f) };
      if (f.type === "choice") return { ...base, kind: "pick", options: f.options!.map((o) => ({ id: o, text: o })), picked: v ? [String(v)] : [] };
      if (f.type === "yesno") return { ...base, kind: "check", on: !!v };
      if (isNumeric(f)) return { ...base, kind: "number", value: written(v) };
      if (f.type === "time") return { ...base, kind: "time", value: String(v ?? ""), near: TIMES.map((x) => ({ text: timeText(x, data.h24), value: x })) };
      if (f.type === "date") return { ...base, kind: "date", value: String(v ?? ""), near: (isAhead(table, f) ? [0, 1] : [-1, 0]).map((d) => ({ text: d === 0 ? "Today" : d < 0 ? "Yesterday" : "Tomorrow", value: localDate(plus(today, d)) })) };
      const usual = !row && f.type === "text" ? often(data, table, f).filter(([, n]) => n > 1).slice(0, 4) : [];
      return { ...base, kind: f.type === "long" ? "long" : "text", value: String(v ?? ""), ...(usual.length > 0 && { near: usual.map(([u]) => ({ text: u, value: u })) }) };
    }),
  };
}

/** What this app has to remind of from then on. */
export const widgetReminders = (given: WidgetApp, ops: WidgetOp[], from: number): Reminder[] =>
  given.inside ? (given.day ? dayNotices(given.inside.map((a) => withOps(a, ops)), given.events ?? [], given.day, from, 7, given.h24) : []) : remindersIn(given.app, withOps(given, ops).rows, from);
/** Whether the calendar has to be looked at now and then for what comes up. */
export const watchesCalendar = (given: WidgetApp) => !!given.inside && !!given.events && !!given.day?.events.on;

const keyFor = (now: number, n: number) => `${String(now).padStart(15, "0")}-${String(n).padStart(5, "0")}${newId("op").slice(-6)}`;

/** Carries out a tap. `ops` are the changes to store, after those there already. */
export function pressWidget(given: WidgetApp, ops: WidgetOp[], saved: WidgetPlace | null, act: Act, now: number): { place: WidgetPlace; ops: WidgetOp[] } {
  // From a notification about the day: "remind:tomorrow:evening".
  const move = given.inside && act.match(/^remind:(today|tomorrow):/);
  if (move)
    return {
      place: placeNow(given, saved, now),
      ops: moveOpen(given.inside!.map((a) => withOps(a, ops)), move[1] as "today" | "tomorrow", now).map(({ app, ...req }, i) => ({ key: keyFor(now, ops.length + i), app, req: { op: "update", ...req, at: now } })),
    };
  if (given.inside) {
    const at = placeNow(given, saved, now);
    const open = at.sub && given.inside.find((a) => a.app.id === at.sub!.app);
    const to = open ? { app: open, place: at.sub!.place, act } : act.startsWith("put:") ? fromForm(given, act, now) : inList(given, act, now);
    if (!to) return { place: { at: now, screen: "main", from: act.startsWith("from:") ? Math.max(0, Number(act.slice(5)) || 0) : at.from }, ops: [] };
    const done = pressWidget(to.app, ops, to.place, to.act, now);
    return { place: { at: now, screen: "main", ...(at.from && { from: at.from }), ...(done.place.screen !== "main" && { sub: { app: to.app.app.id, place: done.place } }) }, ops: done.ops };
  }
  const data = withOps(given, ops);
  const place: WidgetPlace = { ...placeNow(data, saved, now), at: now };
  const table = tableNow(data, place);
  const out: WidgetOp[] = [];
  const store = (req: AppRequest) => out.push({ key: keyFor(now, ops.length + out.length), app: data.app.id, req: req.op === "update" ? { ...req, at: now } : req });
  const go = (next: Partial<WidgetPlace> = {}) => ({ place: { at: now, screen: "main" as const, ...(place.table && { table: place.table }), ...(place.filters && { filters: place.filters }), ...next }, ops: out });
  const stay = (next: Partial<WidgetPlace> = {}) => ({ place: { ...place, ...next }, ops: out });
  const colon = act.indexOf(":");
  const what = colon < 0 ? act : act.slice(0, colon);
  const arg = colon < 0 ? "" : act.slice(colon + 1);

  switch (what) {
    case "home":
      return go();
    case "from":
      return stay({ from: Math.max(0, Number(arg) || 0) });
    case "table":
      return go({ table: arg });
    case "timer": {
      const w = partOf(data.app as MiniApp, "timer") as TimerWidget | undefined;
      const t = data.app.tables.find((x) => x.name === w?.table);
      if (!w || !t) return stay();
      let added: string | undefined;
      for (const req of timerRequests(w, t, timerState(data.kept, w), arg as TimerStep, now)) {
        if (req.op === "add") store({ ...req, values: whole(t, req.values), id: (added = newId("row")), at: now });
        else store(req);
      }
      // What it was for can be filled in right away.
      return added && t.fields.length > 1 ? go({ screen: "row", table: t.name, row: added }) : stay();
    }
    case "calc": {
      const calc = partOf(data.app as MiniApp, "calc");
      // Starts empty: the old number is on the screen before.
      return calc?.inputs.some((x) => x.name === arg) ? go({ screen: "calc", input: arg, typed: "" }) : stay();
    }
  }
  // From a reminder: about one entry, wherever a widget is.
  if (what === "remind") {
    const [how, id] = [arg.slice(0, arg.indexOf(":")), arg.slice(arg.indexOf(":") + 1)];
    for (const t of data.app.tables) {
      const todo = todoOf(t);
      if (!todo || !data.rows[t.name]?.some((r) => r.id === id)) continue;
      const later = new Date(now + 3_600_000);
      const values: Record<string, Value> =
        how === "done" ? { [todo.tick.name]: true } : how === "tomorrow" ? { [todo.due.name]: localDate(plus(new Date(now), 1)) } : { [todo.due.name]: localDate(later), ...(todo.time && { [todo.time.name]: `${String(later.getHours()).padStart(2, "0")}:${String(later.getMinutes()).padStart(2, "0")}` }) };
      store({ op: "update", table: t.name, row: id, values });
      break;
    }
    return stay();
  }
  if (!table) return edit();
  if (what === "put") return put();
  // Been in touch, or not after all.
  if (what === "touch") {
    const people = peopleOf(table);
    const row = people?.every && data.rows[table.name].find((r) => r.id === arg);
    if (!row) return stay();
    store({ op: "update", table: table.name, row: arg, values: touched(people, row, new Date(now)) });
    return go();
  }
  // Done today, or not after all.
  if (what === "habit") {
    const habit = habitsOf(data.app, table);
    if (!habit?.what.options!.includes(arg)) return stay();
    const today = localDate(new Date(now));
    const there = data.rows[table.name].filter((r) => r[habit.what.name] === arg && String(r[habit.day.name] ?? "").slice(0, 10) === today);
    if (there.length) for (const r of there) store({ op: "remove", table: table.name, row: r.id });
    else store({ op: "add", table: table.name, values: whole(table, { [habit.what.name]: arg, [habit.day.name]: today }), id: newId("row"), at: now });
    return go();
  }

  /** Puts a condition on a field in place of the one there, and goes back to the others unless told otherwise. */
  const only = (name: string, x: FieldFilter | null, next: Partial<WidgetPlace> = { screen: "filter" }) => {
    const { [name]: _old, ...rest } = filterOf(table, place);
    return go({ ...next, table: table.name, filters: { ...place.filters, [table.name]: x ? { ...rest, [name]: x } : rest } });
  };
  const at = table.fields[place.field ?? 0];
  const had = filterOf(table, place)[at?.name];
  const finding = place.screen === "find" && !!at;

  switch (what) {
    case "filter":
      return go({ screen: "filter", table: table.name });
    case "unfilter":
      return go({ screen: place.screen === "filter" ? "filter" : "main", table: table.name, filters: { ...place.filters, [table.name]: {} } });
    case "find": {
      const f = table.fields[Number(arg)];
      return f ? go({ screen: "find", table: table.name, field: Number(arg), typed: filterOf(table, place)[f.name]?.text ?? "" }) : stay();
    }
    case "any":
      return finding ? only(at.name, null) : stay();
    case "yes":
    case "no":
      return finding && at.type === "yesno" ? only(at.name, { yes: what === "yes" }) : stay();
    case "span":
      return finding && at.type === "date" && arg in SPAN ? only(at.name, { when: arg as Span }) : stay();
    case "one": {
      // More than one may be wanted, so this stays open.
      if (!finding || at.type !== "choice" || !at.options!.includes(arg)) return stay();
      const options = at.options!.filter((o) => (o === arg) !== !!had?.options!.includes(o));
      return only(at.name, options.length ? { options } : null, { screen: "find", field: place.field, from: place.from });
    }
    case "bound":
      return finding && isNumeric(at) ? stay({ bound: arg === "max" ? "max" : "min", typed: "" }) : stay();
    case "new":
      return go({ screen: "form", table: table.name, draft: today() });
    case "form":
      return go({ screen: "form", table: table.name, draft: place.draft });
    case "fill": {
      const f = table.fields[Number(arg)];
      const v = f && place.draft?.[f.name];
      return f && place.screen === "form" ? go({ screen: "edit", table: table.name, form: true, field: Number(arg), draft: place.draft, typed: typedOf(f, v) }) : stay();
    }
    case "store":
      return place.screen === "form" ? add(place.draft ?? {}, stay) : stay();
    case "add": {
      const draft = today();
      return go({ screen: "edit", table: table.name, field: asked(table)[0].i, draft, typed: "" });
    }
    case "tick": {
      const tick = tickOf(table);
      const row = data.rows[table.name]?.find((r) => r.id === arg);
      if (tick && row) store({ op: "update", table: table.name, row: arg, values: { [tick.name]: !row[tick.name] } });
      return stay();
    }
    case "row":
      return data.rows[table.name]?.some((r) => r.id === arg) ? go({ screen: "row", table: table.name, row: arg }) : stay();
  }
  if (what === "flip" && place.screen === "form") {
    const f = table.fields[Number(arg)];
    return f?.type === "yesno" ? stay({ draft: { ...place.draft, [f.name]: !place.draft?.[f.name] } }) : stay();
  }
  const row = data.rows[table.name]?.find((r) => r.id === place.row);
  if (row) {
    const detail = (next: Partial<WidgetPlace> = {}) => go({ screen: "row", table: table.name, row: row.id, ...next });
    const f = table.fields[Number(arg)];
    if (what === "detail" || what === "keep") return detail();
    if (what === "delete") return detail({ sure: true });
    if (what === "sure" && place.sure) {
      store({ op: "remove", table: table.name, row: row.id });
      return go();
    }
    if (what === "flip" && f?.type === "yesno") {
      store({ op: "update", table: table.name, row: row.id, values: { [f.name]: !row[f.name] } });
      return stay();
    }
    if (what === "field" && f) return go({ screen: "edit", table: table.name, row: row.id, field: Number(arg), draft: { [f.name]: row[f.name] ?? null }, typed: isNumeric(f) ? "" : String(row[f.name] ?? "") });
  }
  return edit();

  /** What was filled in on the form over the home screen. */
  function put() {
    let a: FormAnswer;
    try {
      a = JSON.parse(arg) as FormAnswer;
    } catch {
      return stay();
    }
    const t = data.app.tables.find((x) => x.name === a.table);
    if (!t) return stay();
    const given = a.values ?? {};
    if (a.kind === "filter") {
      const filter: Filter = {};
      for (const f of t.fields) {
        const x = given[f.name];
        const [one, two] = Array.isArray(x) ? x : [];
        const end = (s: string | undefined) => (typeof value(f, s) === "number" ? (value(f, s) as number) : undefined);
        if (f.type === "choice") filter[f.name] = { options: f.options!.filter((o) => Array.isArray(x) && x.includes(o)) };
        else if (f.type === "yesno") one && (filter[f.name] = { yes: one === "yes" });
        else if (f.type === "date") one && one in SPAN && (filter[f.name] = { when: one as Span });
        else if (isNumeric(f)) filter[f.name] = { ...(end(one) !== undefined && { min: end(one) }), ...(end(two) !== undefined && { max: end(two) }) };
        else if (typeof x === "string") filter[f.name] = { text: x.trim() };
      }
      return go({ table: t.name, filters: { ...place.filters, [t.name]: filterFor(t, filter) } });
    }
    const values: Record<string, Value> = {};
    for (const f of t.fields) if (f.name in given) values[f.name] = value(f, Array.isArray(given[f.name]) ? (given[f.name] as string[])[0] : given[f.name]);
    if (a.kind === "add") return add(values, stay, t);
    const row = data.rows[t.name]?.find((r) => r.id === a.row);
    if (!row) return go({ table: t.name });
    if (a.kind === "remove") store({ op: "remove", table: t.name, row: row.id });
    else {
      const changed = Object.entries(values).filter(([k, v]) => (v ?? "") !== (row[k] ?? (v === false ? false : "")));
      if (changed.length > 0) store({ op: "update", table: t.name, row: row.id, values: Object.fromEntries(changed) });
    }
    return go({ table: t.name });
  }
  function today() {
    return Object.fromEntries(table.fields.filter((f) => f.type === "date" && !isBirthday(f)).map((f): [string, Value] => [f.name, localDate(new Date(now))]));
  }
  /** Stores a new entry; `empty`: where to go when there is nothing in it but today's date. */
  function add(draft: Record<string, Value>, empty: () => ReturnType<typeof go>, to = table) {
    const dates = to.fields.every((x) => x.type === "date" || x === tickOf(to));
    if (!dates && to.fields.every((x) => x.type === "date" || x === tickOf(to) || draft[x.name] === null || draft[x.name] === undefined || draft[x.name] === "")) return empty();
    store({ op: "add", table: to.name, values: whole(to, draft), id: newId("row"), at: now });
    return go();
  }

  /** Filling in a field, for a new entry, an old one, the calculator or the filter. */
  function edit() {
    if (place.screen !== "edit" && place.screen !== "calc" && place.screen !== "find") return stay();
    const f: AppField = place.screen === "calc" ? { name: place.input!, type: "number" } : table.fields[place.field ?? 0];
    const typed = place.typed ?? "";
    const text = f.type === "text" || f.type === "long";
    const typing = text || isNumeric(f);
    if (what === "swap") return stay({ digits: !place.digits });
    if (what === "erase") return stay({ typed: [...typed].slice(0, -1).join("") });
    if (what === "type" && typing) {
      if (text) return stay({ typed: (typed + arg).slice(0, 500), ...(arg === " " && { digits: false }) });
      if ((arg === "." && typed.includes(".")) || typed.replace(/\D/g, "").length >= 12) return stay();
      return stay({ typed: arg === "." && !typed ? "0." : typed === "0" && arg !== "." ? arg : typed + arg });
    }
    if (place.screen === "find") {
      const to = what === "pick" ? arg : typed;
      if (!["save", "pick"].includes(what)) return stay();
      if (text) return only(f.name, to.trim() ? { text: to.trim() } : null);
      if (!place.bound) return stay();
      const { [place.bound]: _was, ...rest } = filterOf(table, place)[f.name] ?? {};
      const n = to ? value(f, to) : null;
      const x = typeof n === "number" ? { ...rest, [place.bound]: n } : rest;
      return only(f.name, Object.keys(x).length ? x : null, { screen: "find", field: place.field });
    }
    const draft = { ...place.draft };
    if (what === "set" || what === "pick") draft[f.name] = value(f, arg);
    else if (typing && (typed || text)) draft[f.name] = value(f, typed);

    if (place.screen === "calc") {
      if (what === "save" && typed) store({ op: "keep", key: calcKey(f.name), value: String(draft[f.name] ?? 0) });
      return what === "save" ? go() : stay();
    }
    if (what === "set") return stay({ draft });
    const order = asked(table);
    const at = order.findIndex((x) => x.i === place.field);
    const to = (i: number) => {
      const g = table.fields[i];
      return stay({ draft, field: i, from: 0, digits: false, typed: typedOf(g, draft[g.name]) });
    };
    const finish = () => {
      if (place.row) {
        store({ op: "update", table: table.name, row: place.row, values: { [f.name]: draft[f.name] ?? null } });
        return go({ screen: "row", table: table.name, row: place.row });
      }
      if (place.form) return go({ screen: "form", table: table.name, draft });
      return add(draft, go);
    };
    if (what === "prev" && at > 0) return to(order[at - 1].i);
    if (what === "save") return finish();
    if (what === "next" || what === "pick") return place.row || at < 0 || at === order.length - 1 || (place.form && what !== "next") ? finish() : to(order[at + 1].i);
    return stay();
  }
}

/** What stands in a field already, as typed; for the ones that are typed. */
const typedOf = (f: AppField, v: Value | undefined) => (v === null || v === undefined || !(isNumeric(f) || f.type === "text" || f.type === "long") ? "" : String(v));
/** A value for a field; one that doesn't fit is left empty. */
function value(f: AppField, raw: unknown): Value {
  try {
    return coerce(f, typeof raw === "string" ? raw.trim() : raw);
  } catch {
    return null;
  }
}
const whole = (t: AppTable, values: Record<string, unknown>) => Object.fromEntries(t.fields.map((f) => [f.name, value(f, values[f.name])]));
