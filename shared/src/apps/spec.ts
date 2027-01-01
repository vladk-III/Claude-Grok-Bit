// Apps the user's agents build: tables for the data, and widgets wired to them.
// Whatever a model comes up with goes through makeApp, which only lets through
// what works.
import { accountOf } from "./account";
import { ledgerOf } from "./ledger";
import { peopleOf } from "./people";
import { todoOf } from "./todo";
import { newId } from "../ids";
import { parseFormula, type Formula } from "./formula";

export type FieldType = "text" | "long" | "number" | "money" | "date" | "time" | "yesno" | "choice";
export interface AppField {
  name: string;
  type: FieldType;
  options?: string[];
}
export interface AppTable {
  name: string;
  fields: AppField[];
}

export type How = "sum" | "average" | "count" | "latest";
/** "late": not ticked off though its day is over. */
export type When = "all" | "today" | "week" | "month" | "late";
export type Widget =
  | { kind: "form"; table: string }
  | { kind: "list"; table: string }
  /** `less`: a field to take away. Over all time that is a balance, else what was won or lost then. */
  | { kind: "total"; table: string; how: How; field?: string; less?: string; when: When }
  /** `by`: a field, or day/week/month. */
  | { kind: "chart"; table: string; how: "sum" | "average" | "count"; field?: string; /** The balance at the end of each day, week or month. */ less?: string; by: string }
  /** Counts minutes and saves them in a number field. */
  | { kind: "timer"; table: string; field: string }
  | { kind: "calc"; inputs: { name: string; value: number }[]; results: { name: string; formula: string; tree: Formula }[] }
  /** Written by the model itself; runs shut off from the internet and the rest of the app. */
  | { kind: "page"; html: string };

/** A task an agent does at a tap, in the app or on its home-screen widget. */
export interface AppButton {
  id: string;
  name: string;
  /** What the agent should do. */
  ask: string;
  /** Asked before it starts. */
  first?: string;
  /** Adds entries to the app, or only says something. */
  gives: "entries" | "answer";
}
/** How agents help in an app; the user's own settings, not part of the design. */
export interface AppHelp {
  /** The user said no to reminders and repeats here. */
  plain?: boolean;
  /** The agent that listens and does the tasks. */
  agentId?: string;
  /** No microphone on the widget. */
  quiet?: boolean;
  buttons?: AppButton[];
}

export interface MiniApp {
  id: string;
  name: string;
  icon: string;
  tables: AppTable[];
  widgets: Widget[];
  /** Shown before amounts of money. */
  currency?: string;
  help?: AppHelp;
  createdAt: number;
  updatedAt: number;
  /** The app before its last change, for Undo. */
  previous?: Omit<MiniApp, "previous">;
}

export type Value = string | number | boolean | null;
export type Row = { id: string; at: number } & Record<string, Value>;

export const MAX_HTML = 200_000;
const RESERVED = ["id", "at"];
const TIME = ["day", "week", "month"];

export const isNumeric = (f: AppField) => f.type === "number" || f.type === "money";
export const fieldOf = (t: AppTable | undefined, name: string | undefined) => t?.fields.find((f) => f.name === name);

const clean = (s: unknown, max: number) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f<>*`|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") === b.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Other names models use for the field types. */
export function fieldType(raw: string): FieldType | null {
  const t = raw.toLowerCase().trim();
  if (/^(long|note|multi|paragraph|textarea)/.test(t)) return "long";
  if (/^(money|currency|price|amount|cost)/.test(t)) return "money";
  if (/^(num|int|float|dec|count|duration|minutes|rating)/.test(t)) return "number";
  if (/^(time( of day)?|clock|hour of day)$/.test(t)) return "time";
  if (/^(date|day|time)/.test(t)) return "date";
  if (/^(yes|bool|check|done|true)/.test(t)) return "yesno";
  if (/^(choice|select|option|enum|category|dropdown)/.test(t)) return "choice";
  if (/^(text|string|short|name|url|email|phone)/.test(t)) return "text";
  return null;
}

/** A looser shape than the finished app: what a model or the user hands in. */
export interface AppDraft {
  name?: string;
  icon?: string;
  currency?: string;
  tables?: { name?: string; fields?: { name?: string; type?: string; options?: string[] }[] }[];
  widgets?: Record<string, unknown>[];
}

/** Checks and tidies a draft. `problems` says what was left out, in words a model can act on. */
export function makeApp(draft: AppDraft, base?: MiniApp): { app: MiniApp; problems: string[] } {
  const problems: string[] = [];
  const tables: AppTable[] = [];
  for (const raw of (draft.tables ?? []).slice(0, 8)) {
    const name = clean(raw.name, 40).toLowerCase() || "entries";
    if (tables.some((t) => same(t.name, name))) {
      problems.push(`There are two tables called "${name}"; only the first was kept.`);
      continue;
    }
    const fields: AppField[] = [];
    for (const f of (raw.fields ?? []).slice(0, 20)) {
      let field = clean(f.name, 40).toLowerCase();
      if (!field) continue;
      if (RESERVED.includes(field)) field = `${field} no`;
      if (fields.some((x) => same(x.name, field))) continue;
      const options = [...new Set((f.options ?? []).map((o) => clean(o, 40)).filter(Boolean))].slice(0, 30);
      let type = fieldType(String(f.type ?? "text"));
      if (!type) {
        problems.push(`Field "${field}" has an unknown type "${clean(f.type, 30)}"; it is text now.`);
        type = "text";
      }
      // Options must read like words, not like the alphabet.
      if (type === "choice" && (options.length < 2 || options.some((o) => /(^| )\p{L}( \p{L}){3}/u.test(o)))) type = "text";
      fields.push(type === "choice" ? { name: field, type, options } : { name: field, type });
    }
    if (fields.length === 0) problems.push(`Table "${name}" has no fields and was left out.`);
    else tables.push({ name, fields });
  }

  const widgets: Widget[] = [];
  const skip = (w: Record<string, unknown>, why: string) => problems.push(`Left out the ${clean(w.kind, 20) || "unnamed"} widget: ${why}.`);
  for (const w of (draft.widgets ?? []).slice(0, 24)) {
    const table = tables.find((t) => same(t.name, String(w.table ?? ""))) ?? (tables.length === 1 ? tables[0] : undefined);
    const field = table?.fields.find((f) => same(f.name, String(w.field ?? "")));
    if (w.kind === "page") {
      const html = bodyOf(String(w.html ?? ""));
      if (!html.trim()) skip(w, "it has no html");
      else if (html.length > MAX_HTML) skip(w, `its html is over ${MAX_HTML} characters`);
      else widgets.push({ kind: "page", html });
      continue;
    }
    if (w.kind === "calc") {
      const inputs = ((w.inputs as { name?: unknown; value?: unknown }[] | undefined) ?? [])
        .map((x) => ({ name: clean(x.name, 40).toLowerCase(), value: Number(x.value) || 0 }))
        .filter((x) => x.name)
        .slice(0, 12);
      const names = inputs.map((x) => x.name);
      const results: Extract<Widget, { kind: "calc" }>["results"] = [];
      for (const r of ((w.results as { name?: unknown; formula?: unknown }[] | undefined) ?? []).slice(0, 12)) {
        const name = clean(r.name, 40).toLowerCase();
        const formula = String(r.formula ?? "").slice(0, 300);
        if (!name || names.includes(name)) continue;
        try {
          results.push({ name, formula, tree: parseFormula(formula, names) });
          names.push(name);
        } catch (err) {
          problems.push(`Result "${name}" was left out. ${err instanceof Error ? err.message : ""} Use only the inputs, earlier results, numbers, + - * / ^ and round, floor, ceil, abs, sqrt, min, max.`);
        }
      }
      if (inputs.length === 0 || results.length === 0) skip(w, "it needs inputs and at least one working result");
      else widgets.push({ kind: "calc", inputs, results });
      continue;
    }
    if (!table) {
      skip(w, `there is no table "${clean(w.table, 40)}"`);
      continue;
    }
    if (w.kind === "form" || w.kind === "list") widgets.push({ kind: w.kind, table: table.name });
    else if (w.kind === "timer") {
      const into = field && isNumeric(field) ? field : table.fields.find((f) => f.type === "number");
      if (into) widgets.push({ kind: "timer", table: table.name, field: into.name });
      else skip(w, `"${table.name}" has no number field to save minutes in`);
    } else if (w.kind === "total" || w.kind === "chart") {
      const how = (["sum", "average", "count", "latest"] as const).find((h) => h === w.how) ?? (field ? "sum" : "count");
      if (how !== "count" && !(field && isNumeric(field))) {
        skip(w, `"${clean(w.field, 40)}" isn't a number or money field of "${table.name}"`);
        continue;
      }
      const less = how === "sum" ? table.fields.find((f) => isNumeric(f) && f !== field && same(f.name, String(w.less ?? "")))?.name : undefined;
      const what = how === "count" ? {} : { field: field!.name, ...(less && { less }) };
      if (w.kind === "total") {
        widgets.push({ kind: "total", table: table.name, how, ...what, when: (["today", "week", "month", ...(how === "count" ? (["late"] as const) : [])] as const).find((x) => x === w.when) ?? "all" });
      } else {
        const by = TIME.find((x) => x === w.by) ?? table.fields.find((f) => same(f.name, String(w.by ?? "")) && !isNumeric(f) && f.type !== "long" && f.type !== "time")?.name;
        if (less && !TIME.some((x) => x === by)) skip(w, "a balance can only be shown by day, week or month");
        else if (!by) skip(w, `"by" must be day, week, month or a field of "${table.name}"`);
        else widgets.push({ kind: "chart", table: table.name, how: how === "latest" ? "average" : how, ...what, by: fieldOf(table, by)?.type === "date" ? "day" : by });
      }
    } else skip(w, "there is no such kind");
  }
  const key = (w: Widget) => JSON.stringify(w);
  const unique = widgets.filter((w, i) => widgets.findIndex((x) => key(x) === key(w)) === i);
  // Data nobody can reach is no use: every table gets a list, unless a page takes care of it.
  if (!unique.some((w) => w.kind === "page")) {
    for (const t of tables) if (!unique.some((w) => w.kind === "list" && w.table === t.name)) unique.push({ kind: "list", table: t.name });
  }
  const now = Date.now();
  const name = clean(draft.name, 40) || base?.name || "My app";
  return {
    app: {
      id: base?.id ?? newId("app"),
      name,
      icon: emojiOf(draft.icon) ?? base?.icon ?? iconFor(name, tables),
      tables,
      widgets: unique,
      ...((draft.currency ?? base?.currency) && { currency: clean(draft.currency ?? base?.currency, 4) }),
      ...(base?.help && { help: base.help }),
      createdAt: base?.createdAt ?? now,
      updatedAt: now,
    },
    problems,
  };
}

/** The part of an HTML document that goes inside our own page. */
function bodyOf(html: string): string {
  return html
    .replace(/^[\s\S]*?```(?:html)?\s*\n(?=[\s\S]*<)/i, "")
    .replace(/\n```[\s\S]*$/, "")
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<\/?(html|head|body)\b[^>]*>/gi, "")
    .replace(/<(meta|link|base)\b[^>]*>/gi, "")
    .replace(/<title>[\s\S]*?<\/title>/gi, "")
    .trim();
}

/** The icon a model gave, when it is an emoji and not a word. */
const emojiOf = (raw: string | undefined) => {
  const first = raw?.trim().split(/\s/)[0] ?? "";
  return first.length > 0 && first.length <= 14 && !/[\u0000-\u1fff]/.test(first) ? first : undefined;
};

const ICONS: [RegExp, string][] = [
  [/calcul|\btip\b|convert|split/, "🧮"],
  [/spend|expens|budget|money|bill|cost|invoice/, "💸"],
  [/habit|streak|routine/, "🔥"],
  [/workout|gym|exercise|training|lift/, "🏋️"],
  [/run|step|walk/, "🏃"],
  [/shop|grocer/, "🛒"],
  [/book|read/, "📚"],
  [/water|drink/, "💧"],
  [/recipe|meal|food|cook|calori/, "🍽️"],
  [/weight|health|blood|symptom|medic|pill/, "🩺"],
  [/mood|journal|diary|gratitude/, "📔"],
  [/plant|garden/, "🌱"],
  [/study|quiz|flash|homework|exam|learn/, "🎓"],
  [/tip|calcul|convert|split|loan/, "🧮"],
  [/game|dice|play|snake|score/, "🎮"],
  [/client|customer|contact|people/, "👥"],
  [/stock|inventor|item/, "📦"],
  [/time|timer|hour|focus/, "⏱️"],
  [/trip|travel|pack/, "🧳"],
  [/car|fuel|mileage/, "🚗"],
  [/pet|dog|cat/, "🐾"],
  [/site|web|page/, "🌐"],
  [/task|todo|to-do|chore|check/, "✅"],
];
export function iconFor(name: string, tables: AppTable[] = []): string {
  const text = `${name} ${tables.map((t) => t.name).join(" ")}`.toLowerCase();
  return ICONS.find(([re]) => re.test(text))?.[1] ?? "🧩";
}

const WHEN: Record<When, string> = { all: "in total", today: "today", week: "this week", month: "this month", late: "overdue" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What a widget shows, in words; also its title in the app. */
export function widgetTitle(w: Widget): string {
  switch (w.kind) {
    case "form":
      return `Add to ${w.table}`;
    case "list":
      return cap(w.table);
    case "timer":
      return `Timer for ${w.table}`;
    case "calc":
      return "Calculator";
    case "page":
      return "Custom page";
    case "total":
      if (w.less) return w.when === "all" ? "Balance" : cap(`won or lost ${WHEN[w.when]}`);
      if (w.how === "count") return `${cap(w.table)} ${WHEN[w.when]}`;
      if (w.how === "latest" && w.field === "account total") return "Account total";
      return cap(`${w.how === "average" ? "average " : w.how === "latest" ? "latest " : ""}${w.field}${w.how === "latest" || (w.how === "average" && w.when === "all") ? "" : ` ${WHEN[w.when]}`}`);
    case "chart":
      if (w.less) return `Balance by ${w.by}`;
      return cap(`${w.how === "count" ? w.table : `${w.how === "average" ? "average " : ""}${w.field}`} by ${w.by}`);
  }
}

/** Every widget that can be put on this app's tables, most useful first: to choose from, for models and people. */
export function possibleWidgets(tables: AppTable[]): Widget[] {
  const out: Widget[] = [];
  for (const { name: table, fields } of tables) {
    const ledger = ledgerOf({ fields });
    if (ledger) {
      const net = { table, how: "sum" as const, field: ledger.back.name, less: ledger.stake.name };
      out.push({ kind: "total", ...net, when: "all" }, { kind: "total", ...net, when: "month" }, { kind: "total", ...net, when: "week" }, { kind: "total", ...net, when: "today" });
      out.push({ kind: "chart", ...net, by: "day" }, { kind: "chart", ...net, by: "week" }, { kind: "chart", ...net, by: "month" }, { kind: "chart", table, how: "count", by: ledger.result.name }, { kind: "form", table });
      continue;
    }
    // The newest total counts; adding them up says nothing.
    const account = accountOf({ fields });
    if (account) {
      const of = { table, field: account.total.name };
      out.push({ kind: "total", ...of, how: "latest", when: "all" });
      if (account.date) out.push({ kind: "chart", ...of, how: "average", by: "day" }, { kind: "chart", ...of, how: "average", by: "month" });
      out.push({ kind: "form", table });
      continue;
    }
    // Nothing to add up about people.
    if (peopleOf({ fields })) {
      out.push({ kind: "form", table });
      continue;
    }
    const numbers = fields.filter(isNumeric).slice(0, 3);
    const dated = fields.some((f) => f.type === "date");
    const groups = fields.filter((f) => f.type === "choice").slice(0, 2);
    for (const { name: field } of numbers) {
      // Adding up body weights or ratings says nothing.
      if (/weight|systolic|diastolic|sugar|pace|rating|mood|temperature|height|pressure|bpm|pulse|speed|score|age\b/.test(field)) {
        out.push({ kind: "total", table, how: "latest", field, when: "all" }, { kind: "total", table, how: "average", field, when: "all" });
        if (dated) out.push({ kind: "chart", table, how: "average", field, by: "day" }, { kind: "chart", table, how: "average", field, by: "month" });
        for (const g of groups) out.push({ kind: "chart", table, how: "average", field, by: g.name });
        continue;
      }
      out.push({ kind: "total", table, how: "sum", field, when: dated ? "month" : "all" });
      if (dated) out.push({ kind: "total", table, how: "sum", field, when: "today" });
      out.push({ kind: "total", table, how: "average", field, when: "all" }, { kind: "total", table, how: "latest", field, when: "all" });
      if (dated) out.push({ kind: "chart", table, how: "sum", field, by: "day" }, { kind: "chart", table, how: "average", field, by: "day" }, { kind: "chart", table, how: "sum", field, by: "month" });
      for (const g of groups) out.push({ kind: "chart", table, how: "sum", field, by: g.name });
    }
    out.push({ kind: "total", table, how: "count", when: dated ? "week" : "all" });
    if (dated) out.push({ kind: "chart", table, how: "count", by: "day" });
    if (todoOf({ name: table, fields })) out.push({ kind: "total", table, how: "count", when: "late" });
    for (const g of groups) out.push({ kind: "chart", table, how: "count", by: g.name });
    const minutes = fields.find((f) => f.type === "number" && /minute|duration|time|hour/.test(f.name));
    if (minutes) out.push({ kind: "timer", table, field: minutes.name });
    out.push({ kind: "form", table });
  }
  return out;
}

const TYPE_WORD: Record<FieldType, string> = { text: "text", long: "long text", number: "number", money: "money", date: "date", time: "time", yesno: "yes/no", choice: "choice" };
/** One line per table: "expenses: what (text); amount (money)". */
export const describeTable = (t: AppTable) =>
  `${t.name}: ${t.fields.map((f) => `${f.name} (${TYPE_WORD[f.type]}${f.options ? `: ${f.options.join("/")}` : ""})`).join("; ")}`;

const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "9:30", "9am" or "21.05" as 09:30, 09:00 and 21:05; null when it is no time of day. */
export function clockOf(text: string): string | null {
  const m = text.trim().toLowerCase().match(/^(\d{1,2})(?:[:.h](\d{2}))?(?::\d{2})?\s*(?:(a|p)\.?m\.?)?$/);
  if (!m || (m[2] === undefined && !m[3])) return /^noon$/i.test(text.trim()) ? "12:00" : /^midnight$/i.test(text.trim()) ? "00:00" : null;
  let hour = Number(m[1]);
  if (m[3] && (hour < 1 || hour > 12)) return null;
  if (m[3]) hour = (hour % 12) + (m[3] === "p" ? 12 : 0);
  return hour > 23 || Number(m[2] ?? 0) > 59 ? null : `${pad(hour)}:${m[2] ?? "00"}`;
}

/** A value as its field wants it. Throws, in plain words, when it doesn't fit. */
export function coerce(f: AppField, raw: unknown): Value {
  if (raw === null || raw === undefined || raw === "") return f.type === "yesno" ? false : null;
  switch (f.type) {
    case "number":
    case "money": {
      const text = String(raw).replace(/[^\d.,+-]/g, "");
      const n = Number(/^[+-]?\d+,\d{1,2}$/.test(text) ? text.replace(",", ".") : text.replace(/,/g, ""));
      if (!text || !Number.isFinite(n)) throw new Error(`${cap(f.name)} has to be a number.`);
      return n;
    }
    case "yesno":
      return raw === true || /^(yes|true|1|done|on|y)$/i.test(String(raw));
    case "date": {
      const m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})/);
      const d = m && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (!d || d.getMonth() !== Number(m[2]) - 1) throw new Error(`${cap(f.name)} has to be a date like ${localDate()}.`);
      return m[0];
    }
    case "time": {
      const time = clockOf(String(raw));
      if (!time) throw new Error(`${cap(f.name)} has to be a time like 09:30.`);
      return time;
    }
    case "choice": {
      const hit = f.options!.find((o) => same(o, String(raw)));
      if (!hit) throw new Error(`${cap(f.name)} has to be one of: ${f.options!.join(", ")}.`);
      return hit;
    }
    default:
      return String(raw).slice(0, 10_000);
  }
}

/** Every widget an app could show, and whether it does: for the Edit screen. */
export function widgetChoices(app: MiniApp): { widget: Widget; on: boolean }[] {
  const same = (a: Widget, b: Widget) => JSON.stringify(a) === JSON.stringify(b);
  const more = possibleWidgets(app.tables).filter((w) => !app.widgets.some((x) => same(x, w)));
  return [...app.widgets.map((widget) => ({ widget, on: true })), ...more.map((widget) => ({ widget, on: false }))];
}

const ORDER: Widget["kind"][] = ["calc", "page", "total", "timer", "form", "chart", "list"];
/** Numbers first, long lists last. */
export const inOrder = (widgets: Widget[]) => [...widgets].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

/** The app with another name or other widgets, checked like any design. */
export const withEdits = (app: MiniApp, edits: { name?: string; widgets?: Widget[] }): MiniApp =>
  makeApp({ ...app, ...edits, widgets: inOrder(edits.widgets ?? app.widgets) as unknown as Record<string, unknown>[] }, app).app;
