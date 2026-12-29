// Spreadsheets in and out. A CSV file, or a table copied from one, becomes an app of its own:
// what each column holds is worked out from its values, no model needed.
import { readyParts } from "./build";
import { clockOf, coerce, localDate, makeApp, type AppField, type AppTable, type MiniApp, type Row } from "./spec";
import type { MiniAppStore } from "./store";

export const MAX_ROWS = 5000;

/** Cells of a CSV text; the separator (comma, semicolon or tab) is found out. */
export function readCells(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const cut = (sep: string, max = Infinity) => {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    const endRow = () => (row.push(cell.trim()), row.some(Boolean) && rows.push(row), (row = []), (cell = ""));
    for (let i = 0; i < src.length && rows.length < max; i++) {
      const c = src[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (src[i + 1] === '"') (cell += '"'), i++;
        else quoted = false;
      } else if (c === '"' && !cell.trim()) (quoted = true), (cell = "");
      else if (c === sep) row.push(cell.trim()), (cell = "");
      else if (c === "\n") endRow();
      else cell += c;
    }
    if (rows.length < max) endRow();
    return rows;
  };
  // The one that gives the first rows the same number of cells, and the most of them.
  const score = (sep: string) => {
    const some = cut(sep, 20);
    const n = some[0]?.length ?? 0;
    return n < 2 ? 0 : some.filter((r) => r.length === n).length / some.length + n / 1000;
  };
  const best = ["\t", ";", ","].map((sep) => ({ sep, s: score(sep) })).sort((a, b) => b.s - a.s)[0];
  return cut(best.s > 0 ? best.sep : ",");
}

/** Whether 3/4 is the third of April where this device is. */
const dayFirstHere = () => new Intl.DateTimeFormat(undefined, { day: "numeric", month: "numeric" }).formatToParts(new Date())[0]?.type === "day";

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
type Order = "dmy" | "mdy";
/** A date as spreadsheets write it, as 2026-12-28. */
function dayOf(raw: string, order: Order): string | null {
  const text = raw.trim().replace(/[T ]\d{1,2}:\d{2}.*$/, "");
  let y: number, m: number, d: number;
  let x = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (x) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/))) {
    [d, m] = order === "dmy" ? [Number(x[1]), Number(x[2])] : [Number(x[2]), Number(x[1])];
    y = Number(x[3]) + (x[3].length === 2 ? 2000 : 0);
  } else if ((x = text.match(/^(?:\w{3,9},? )?(\d{1,2})[ -](\p{L}{3,9})\.?,?[ -](\d{4})$/u))) [d, m, y] = [Number(x[1]), MONTHS.indexOf(x[2].slice(0, 3).toLowerCase()) + 1, Number(x[3])];
  else if ((x = text.match(/^(?:\w{3,9},? )?(\p{L}{3,9})\.? (\d{1,2}),? (\d{4})$/u))) [d, m, y] = [Number(x[2]), MONTHS.indexOf(x[1].slice(0, 3).toLowerCase()) + 1, Number(x[3])];
  else return null;
  const date = new Date(y, m - 1, d);
  return m >= 1 && date.getMonth() === m - 1 && date.getDate() === d ? localDate(date) : null;
}
/** 1,234.50 or 1.234,50 with or without a currency; null when it is no number. */
function amountOf(raw: string): number | null {
  let text = raw.trim().replace(/^\((.+)\)$/, "-$1").replace(/[$€£¥₹\s\u00a0]|\b(?:usd|eur|gbp)\b/gi, "").replace(/%$/, "");
  if (!/^[+-]?[\d.,]*\d[\d.,]*$/.test(text)) return null;
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  if (comma > dot && dot < 0 ? !/^[+-]?\d{1,3}(,\d{3})+$/.test(text) : comma > dot) text = text.replace(/\./g, "").replace(",", ".");
  else text = text.replace(/,/g, "");
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}
const YES = /^(?:yes|true|y|x|✓|✔|done)$/i;
const NO = /^(?:no|false|n|-|open)$/i;
const CURRENCY = /[$€£¥₹]/;

interface Column {
  field: AppField;
  /** A cell as the field stores it; null when it is empty or doesn't fit. */
  read: (cell: string) => string | number | boolean | null;
}
function columnOf(name: string, cells: string[], dayFirst: boolean): Column {
  const some = cells.filter((c) => c !== "");
  const all = (fits: (c: string) => boolean) => some.length > 0 && some.filter(fits).length >= Math.max(1, some.length * 0.95);
  const text = (type: "text" | "long"): Column => ({ field: { name, type }, read: (c) => c || null });
  if (some.length === 0) return text("text");
  if (all((c) => YES.test(c) || NO.test(c))) return { field: { name, type: "yesno" }, read: (c) => YES.test(c) };
  const pairs = some.map((c) => c.match(/^(\d{1,2})[-/.](\d{1,2})[-/.]/)).filter((m) => !!m);
  const order: Order = pairs.some((m) => Number(m[1]) > 12) ? "dmy" : pairs.some((m) => Number(m[2]) > 12) ? "mdy" : dayFirst || some.some((c) => /^\d{1,2}\.\d{1,2}\.\d{2,4}/.test(c)) ? "dmy" : "mdy";
  if (all((c) => dayOf(c, order) !== null)) return { field: { name, type: "date" }, read: (c) => dayOf(c, order) };
  if (all((c) => /[:apm]/i.test(c) && clockOf(c) !== null)) return { field: { name, type: "time" }, read: clockOf };
  // A phone number, postcode or id stays as it is written.
  const code = /\b(?:phone|mobile|tel|zip|post ?code|postal|id|no|number|code|isbn|account)\b/i.test(name) || some.some((c) => /^0\d/.test(c) || /^\+?\d{11,}$/.test(c));
  if (!code && all((c) => amountOf(c) !== null)) {
    const money = some.some((c) => CURRENCY.test(c)) || /\b(?:price|cost|amount|total|paid|spent|budget|salary|fee|balance)\b/i.test(name);
    return { field: { name, type: money ? "money" : "number" }, read: amountOf };
  }
  if (some.some((c) => c.length > 80 || c.includes("\n"))) return text("long");
  const kinds = [...new Set(some.map((c) => c.toLowerCase()))].map((k) => some.find((c) => c.toLowerCase() === k)!);
  if (!code && kinds.length >= 2 && kinds.length <= 12 && some.length >= kinds.length * 3 && kinds.every((k) => k.length <= 40)) return { field: { name, type: "choice", options: kinds }, read: (c) => c || null };
  return text("text");
}

export interface Sheet {
  table: AppTable;
  rows: Record<string, string | number | boolean | null>[];
  currency?: string;
  /** More rows than fit in an app. */
  left: number;
}
/** What a CSV text holds, or null when it is no table. */
export function readSheet(text: string, name = "entries", dayFirst = false): Sheet | null {
  const cells = readCells(text);
  const wide = Math.max(0, ...cells.map((r) => r.length));
  // Titles above the table are skipped: its head is the first row that is nearly full.
  const head = cells.findIndex((r) => r.filter(Boolean).length >= Math.max(1, wide * 0.6));
  if (wide < 1 || head < 0 || cells.length - head < 2) return null;
  const body = cells.slice(head + 1);
  const used = new Set<string>();
  const columns: { at: number; column: Column }[] = [];
  for (let at = 0; at < wide && columns.length < 20; at++) {
    const values = body.map((r) => r[at] ?? "");
    if (!cells[head][at] && values.every((v) => !v)) continue;
    let title = (cells[head][at] || `column ${at + 1}`).replace(/[^\p{L}\p{N} '/-]+/gu, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 36) || `column ${at + 1}`;
    if (title === "id" || title === "at") title += " no";
    for (let n = 2, base = title; used.has(title); n++) title = `${base} ${n}`;
    used.add(title);
    columns.push({ at, column: columnOf(title, values, dayFirst) });
  }
  // The design is checked like any other, and may come back with changed names.
  const { app } = makeApp({ name, tables: [{ name, fields: columns.map((c) => c.column.field) }] });
  const table = app.tables[0];
  if (!table || table.fields.length !== columns.length) return null;
  const rows = body.slice(0, MAX_ROWS).map((r) => Object.fromEntries(columns.map(({ at, column }, i) => [table.fields[i].name, fit(table.fields[i], column.read(r[at] ?? ""))])));
  const sign = body.flat().find((c) => CURRENCY.test(c) && amountOf(c) !== null)?.match(CURRENCY)?.[0];
  return { table, rows: rows.filter((r) => Object.values(r).some((v) => v !== null && v !== false)), left: Math.max(0, body.length - MAX_ROWS), ...(sign && { currency: sign }) };
}
const fit = (f: AppField, v: string | number | boolean | null) => {
  try {
    return coerce(f, v);
  } catch {
    return null;
  }
};

/** Makes an app of a CSV text, with its entries in it. */
export async function appFromSheet(store: MiniAppStore, fileName: string, text: string, dayFirst = dayFirstHere()): Promise<{ app: MiniApp; rows: number; left: number }> {
  await store.ready;
  const title = fileName.replace(/\.[a-z]{2,4}$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 36) || "Imported list";
  const sheet = readSheet(text, "entries", dayFirst);
  if (!sheet || sheet.rows.length === 0) throw new Error("There is no table in it. Save the spreadsheet as CSV, with a name above each column.");
  const taken = store.list().map((a) => a.name.toLowerCase());
  let name = title.charAt(0).toUpperCase() + title.slice(1);
  for (let n = 2, base = name; taken.includes(name.toLowerCase()); n++) name = `${base} ${n}`;
  const app = readyParts(name, [sheet.table], sheet.currency);
  await store.save(app);
  try {
    await store.fill(app.id, app.tables[0].name, sheet.rows);
  } catch (err) {
    await store.remove(app.id);
    throw err;
  }
  return { app, rows: sheet.rows.length, left: sheet.left };
}

/** Adds the rows of a CSV text to a table with the same columns; what is there already is skipped. */
export async function addSheet(store: MiniAppStore, id: string, text: string, dayFirst = dayFirstHere()): Promise<{ added: number; skipped: number; ignored: string[] }> {
  const app = store.get(id);
  const cells = readCells(text);
  const sheet = readSheet(text, "entries", dayFirst);
  if (!app || !sheet) throw new Error("There is no table in it. Save the spreadsheet as CSV, with a name above each column.");
  const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const fits = (t: AppTable) => sheet.table.fields.filter((f) => t.fields.some((x) => key(x.name) === key(f.name))).length;
  const table = [...app.tables].sort((a, b) => fits(b) - fits(a))[0];
  if (!table || fits(table) === 0 || cells.length < 2) throw new Error(`None of its columns has a name ${app.name} knows: ${app.tables[0]?.fields.map((f) => f.name).join(", ")}.`);
  const there = store.dataOf(id).rows[table.name] ?? [];
  const same = (r: Record<string, unknown>) => JSON.stringify(table.fields.map((f) => r[f.name] || null));
  const seen = new Set(there.map(same));
  const rows = sheet.rows
    .map((r) => Object.fromEntries(table.fields.map((f) => {
      const from = sheet.table.fields.find((x) => key(x.name) === key(f.name));
      const v = from ? r[from.name] : null;
      // An option the app doesn't know, or a word where a number goes, is left empty.
      return [f.name, fit(f, v)];
    })))
    .filter((r) => Object.values(r).some((v) => v !== null && v !== false));
  const fresh = rows.filter((r) => !seen.has(same(r)));
  await store.fill(id, table.name, fresh);
  return { added: fresh.length, skipped: rows.length - fresh.length, ignored: sheet.table.fields.filter((f) => !table.fields.some((x) => key(x.name) === key(f.name))).map((f) => f.name) };
}

/** A table as CSV, for any spreadsheet program. */
export function toCsv(table: AppTable, rows: Row[]): string {
  const cell = (f: AppField, v: unknown) => {
    if (v === null || v === undefined) return "";
    let text = f.type === "yesno" ? (v ? "yes" : "no") : String(v);
    // A spreadsheet would run a text that begins like this as a formula.
    if (typeof v === "string" && /^[=+\-@\t]/.test(text)) text = `'${text}`;
    return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `\uFEFF${[table.fields.map((f) => cell({ name: "", type: "text" }, f.name)), ...rows.map((r) => table.fields.map((f) => cell(f, r[f.name])))].map((r) => r.join(",")).join("\r\n")}\r\n`;
}
