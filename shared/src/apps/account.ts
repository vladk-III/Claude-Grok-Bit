// One number that is kept up to date: what an account holds now. The newest entry is the
// total, so entries are never added up.
import { ledgerOf } from "./ledger";
import { localDate, type AppField, type AppTable, type MiniApp, type Row } from "./spec";
import type { MiniAppStore } from "./store";

export interface Account {
  total: AppField;
  date?: AppField;
}
export const ACCOUNT_TABLE: AppTable = { name: "updates", fields: [{ name: "account total", type: "money" }, { name: "date", type: "date" }] };

export function accountOf(t: Pick<AppTable, "fields">): Account | null {
  const total = t.fields.find((f) => f.type === "money" && f.name === "account total");
  const date = t.fields.find((f) => f.type === "date");
  return total && !t.fields.some((f) => f.type === "text") ? { total, ...(date && { date }) } : null;
}
const dayOf = (a: Account, r: Row) => String((a.date && r[a.date.name]) || "").slice(0, 10) || localDate(new Date(r.at));

/** The newest total and its day; null before the first one. */
export function totalNow(a: Account, rows: Row[]): { total: number; day: string } | null {
  const [r] = rows.filter((x) => typeof x[a.total.name] === "number").sort((x, y) => dayOf(a, y).localeCompare(dayOf(a, x)) || y.at - x.at);
  return r ? { total: r[a.total.name] as number, day: dayOf(a, r) } : null;
}

export interface AccountPlace {
  app: MiniApp;
  t: AppTable;
  a: Account;
  rows: Row[];
}
/** The user's account totals, the one used last first. */
export const accounts = (store: MiniAppStore): AccountPlace[] =>
  store
    .list()
    .flatMap((app) => app.tables.flatMap((t) => (([a]) => (a ? [{ app, t, a, rows: store.dataOf(app.id).rows[t.name] ?? [] }] : []))([accountOf(t)])))
    .sort((x, y) => Math.max(0, ...y.rows.map((r) => r.at)) - Math.max(0, ...x.rows.map((r) => r.at)));

/** Null when that is the total already. */
export async function setTotal(store: MiniAppStore, p: AccountPlace, to: number, now = new Date()) {
  const rows = store.dataOf(p.app.id).rows[p.t.name] ?? [];
  if (totalNow(p.a, rows)?.total === to) return null;
  const row = await store.handle(p.app.id, { op: "add", table: p.t.name, values: { [p.a.total.name]: to, ...(p.a.date && { [p.a.date.name]: localDate(now) }) } });
  return row && { app: p.app.id, table: p.t.name, row: row.id };
}

const OLD = "prediction:text stake:money returned:money result:choice date:date";
/**
 * The ready-made prediction app once kept every stake and result; now it keeps the total.
 * Its entries become the total at the end of each day. They stay stored, and Undo brings them
 * back: with totals there already, this isn't done again. Devices that sync arrive at the same.
 */
export function toAccount(app: MiniApp, rows: Record<string, Row[]>): { app: MiniApp; rows: Record<string, Row[]> } | null {
  const [t] = app.tables;
  const l = app.tables.length === 1 && t.fields.map((f) => `${f.name}:${f.type}`).join(" ") === OLD ? ledgerOf(t) : null;
  if (!l || rows[ACCOUNT_TABLE.name]) return null;
  const day = (r: Row) => String(r.date || "").slice(0, 10) || localDate(new Date(r.at));
  const days = new Map<string, { sum: number; at: number }>();
  let sum = 0;
  for (const r of [...(rows[t.name] ?? [])].sort((x, y) => day(x).localeCompare(day(y)) || x.at - y.at)) {
    sum = Math.round((sum + (Number(r[l.back.name]) || 0) - (Number(r[l.stake.name]) || 0)) * 100) / 100;
    days.set(day(r), { sum, at: Math.max(r.at, days.get(day(r))?.at ?? 0) });
  }
  const totals = [...days].map(([date, d]) => ({ id: `row_total${date.replace(/\D/g, "")}`, at: d.at, "account total": d.sum, date }) as Row);
  const { previous: _older, ...previous } = app;
  return {
    app: { ...app, tables: [ACCOUNT_TABLE], widgets: [{ kind: "total", table: ACCOUNT_TABLE.name, how: "latest", field: "account total", when: "all" }, { kind: "list", table: ACCOUNT_TABLE.name }], updatedAt: app.updatedAt + 1, previous },
    rows: { ...rows, [ACCOUNT_TABLE.name]: totals },
  };
}
