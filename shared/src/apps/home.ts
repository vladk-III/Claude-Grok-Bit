// What an app shows as a home-screen widget. A widget can't run the app, so its
// numbers are worked out here, also for the coming days: "today" has to start at 0
// again after midnight even when nobody opens Crewbit.
import { fieldOf, isNumeric, localDate, widgetTitle, type AppField, type MiniApp, type Row, type Value, type Widget } from "./spec";
import type { AppData, MiniAppStore } from "./store";

export interface HomeApp {
  id: string;
  name: string;
  icon: string;
  /** The first day of `values`, YYYY-MM-DD. After the last day, the last value holds. */
  from: string;
  numbers: { label: string; values: string[] }[];
  /** `tick`: the yes/no field its rows can be ticked off with. */
  list?: { table: string; tick?: string; rows: HomeRow[]; more: number };
}
export interface HomeRow {
  id: string;
  title: string;
  sub: string;
  value: string;
  done: boolean;
}
/** A row ticked on the home screen, waiting for the app to store it. */
export interface HomeTap {
  key: string;
  app: string;
  table: string;
  row: string;
  field: string;
  value: boolean;
}

/** Past this, "this month" is next month and has nothing in it. */
const DAYS = 32;
const ROWS = 12;
const NUMBERS = 3;

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const dateOf = (s: Value | undefined) => {
  const m = String(s ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const monday = (d: Date) => plus(d, -((d.getDay() + 6) % 7));

function formatNumber(v: number | null, f: AppField | undefined, currency = ""): string {
  if (v === null || !Number.isFinite(v)) return "–";
  const money = f?.type === "money";
  const text = Math.abs(v).toLocaleString(undefined, money ? { minimumFractionDigits: /[¥₩]/.test(currency) ? 0 : 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 });
  return `${v < 0 ? "−" : ""}${money ? currency : ""}${text}`;
}

/** The day an entry belongs to: its date field, or when it was added. */
function dayOf(app: MiniApp, table: string, r: Row): Date | null {
  const f = app.tables.find((t) => t.name === table)?.fields.find((x) => x.type === "date");
  return f ? dateOf(r[f.name]) : new Date(r.at);
}

function total(app: MiniApp, w: Extract<Widget, { kind: "total" }>, rows: Row[], day: Date): number | null {
  const on = (r: Row) => {
    if (w.when === "all" || w.how === "latest") return true;
    const d = dayOf(app, w.table, r);
    if (!d) return false;
    if (w.when === "today") return localDate(d) === localDate(day);
    if (w.when === "week") return localDate(monday(d)) === localDate(monday(day));
    return localDate(d).slice(0, 7) === localDate(day).slice(0, 7);
  };
  const some = rows.filter(on);
  if (w.how === "count") return some.length;
  const values = some.map((r) => r[w.field!]).filter((x): x is number => typeof x === "number");
  if (w.how === "latest") return newest(app, w.table, some).map((r) => r[w.field!]).find((x): x is number => typeof x === "number") ?? null;
  if (values.length === 0) return w.how === "sum" ? 0 : null;
  const sum = values.reduce((a, b) => a + b, 0);
  return w.how === "sum" ? Math.round(sum * 1e6) / 1e6 : sum / values.length;
}

const newest = (app: MiniApp, table: string, rows: Row[]) =>
  [...rows].sort((a, b) => (dayOf(app, table, b)?.getTime() ?? 0) - (dayOf(app, table, a)?.getTime() ?? 0) || b.at - a.at);

export function homeApp(app: MiniApp, data: AppData, now = new Date()): HomeApp {
  const rowsOf = (table: string) => data.rows[table] ?? [];
  const today = plus(now, 0);
  const numbers = app.widgets
    .flatMap((w) => (w.kind === "total" ? [w] : []))
    .slice(0, NUMBERS)
    .map((w) => {
      const f = fieldOf(app.tables.find((t) => t.name === w.table), w.field);
      const days = w.when === "all" || w.how === "latest" ? 1 : DAYS;
      return { label: widgetTitle(w), values: Array.from({ length: days }, (_, i) => formatNumber(total(app, w, rowsOf(w.table), plus(today, i)), f, app.currency)) };
    });
  const shown = app.widgets.find((w) => w.kind === "list");
  const table = shown?.kind === "list" ? app.tables.find((t) => t.name === shown.table) : undefined;
  const out: HomeApp = { id: app.id, name: app.name, icon: app.icon, from: localDate(today), numbers };
  if (!table) return out;

  // Laid out like the list in the app itself.
  const by = (...types: string[]) => table.fields.find((f) => types.includes(f.type));
  const tick = by("yesno");
  const title = by("text") ?? by("choice", "long") ?? table.fields[0];
  const amount = table.fields.filter((f) => isNumeric(f) && f !== title).sort((a, b) => Number(b.type === "money") - Number(a.type === "money"))[0];
  const show = (f: AppField, v: Value | undefined): string => {
    if (v === null || v === undefined || v === "") return "";
    if (isNumeric(f)) return formatNumber(Number(v), f, app.currency);
    if (f.type === "yesno") return v ? f.name : "";
    const d = f.type === "date" ? dateOf(v) : null;
    // Never "today": the widget may still be there tomorrow.
    if (d) return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
    return String(v).replace(/\s+/g, " ").slice(0, 80);
  };
  const rows = newest(app, table.name, rowsOf(table.name));
  if (tick) rows.sort((a, b) => Number(!!a[tick.name]) - Number(!!b[tick.name]));
  out.list = {
    table: table.name,
    ...(tick && { tick: tick.name }),
    rows: rows.slice(0, ROWS).map((r) => ({
      id: r.id,
      title: show(title, r[title.name]) || "–",
      sub: table.fields.filter((f) => f !== title && f !== amount && f !== tick && f.type !== "long").map((f) => show(f, r[f.name])).filter(Boolean).join(" · "),
      value: amount ? show(amount, r[amount.name]) : "",
      done: !!(tick && r[tick.name]),
    })),
    more: Math.max(0, rows.length - ROWS),
  };
  return out;
}

/** Stores what was ticked on the home screen; returns the taps that are dealt with. */
export async function storeTaps(store: MiniAppStore, taps: HomeTap[]): Promise<string[]> {
  await store.ready;
  const done: string[] = [];
  for (const t of taps) {
    const there = store.dataOf(t.app).rows[t.table]?.some((r) => r.id === t.row);
    try {
      if (there) await store.handle(t.app, { op: "update", table: t.table, row: t.row, values: { [t.field]: t.value } });
    } catch {
      continue; // couldn't be saved now: kept for the next time
    }
    done.push(t.key);
  }
  return done;
}

/** crewbit://app/<id>?add=1, the address a widget opens. */
export function readAppLink(url: string | null | undefined): { id: string; add: boolean } | null {
  const m = url?.match(/^crewbit:\/\/app\/([\w-]+)\/?(?:\?(.*))?$/);
  return m ? { id: m[1], add: /(^|&)add=1/.test(m[2] ?? "") } : null;
}
