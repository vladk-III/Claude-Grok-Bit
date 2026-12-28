// Showing only some entries of a list: used by the home-screen widget. The page an app
// runs in does the same (page.ts); a test holds the two against each other.
import { isNumeric, localDate, type AppField, type AppTable, type Row } from "./spec";

export type Span = "overdue" | "today" | "tomorrow" | "yesterday" | "week" | "month" | "none";
/** What an entry has to have in one field; all that is given has to fit. */
export interface FieldFilter {
  /** Text: contains this. */
  text?: string;
  /** Choice: one of these. */
  options?: string[];
  yes?: boolean;
  when?: Span;
  min?: number;
  max?: number;
}
/** By field name. */
export type Filter = Record<string, FieldFilter>;

export const SPAN: Record<Span, string> = { overdue: "Overdue", today: "Today", tomorrow: "Tomorrow", yesterday: "Yesterday", week: "This week", month: "This month", none: "No date" };
/** Dates ahead can be late or tomorrow; for what is logged, yesterday is of more use. */
export const spansFor = (ahead: boolean): Span[] => (ahead ? ["overdue", "today", "tomorrow", "week", "month", "none"] : ["today", "yesterday", "week", "month", "none"]);

/** A time of day says little without its day. */
export const canFilterBy = (f: AppField) => f.type !== "time";

/** Only what still makes sense: the app may have changed since. */
export function filterFor(t: AppTable, saved: Filter | undefined): Filter {
  const out: Filter = {};
  for (const f of t.fields) {
    const x = saved?.[f.name];
    if (!x || !canFilterBy(f)) continue;
    const options = x.options?.filter((o) => f.options?.includes(o));
    if (f.type === "choice" ? options?.length : f.type === "yesno" ? x.yes !== undefined : f.type === "date" ? x.when : isNumeric(f) ? x.min !== undefined || x.max !== undefined : x.text) out[f.name] = f.type === "choice" ? { options } : x;
  }
  return out;
}

function inSpan(span: Span, value: unknown, now: Date, done: boolean): boolean {
  const day = typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
  if (span === "none") return !day;
  if (!day) return false;
  const at = (n: number) => localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  const monday = -((now.getDay() + 6) % 7);
  switch (span) {
    case "overdue":
      return day < at(0) && !done;
    case "today":
      return day === at(0);
    case "tomorrow":
      return day === at(1);
    case "yesterday":
      return day === at(-1);
    case "week":
      return day >= at(monday) && day <= at(monday + 6);
    case "month":
      return day.slice(0, 7) === at(0).slice(0, 7);
  }
}

/** Whether an entry is among those asked for. `filter`: as `filterFor` gives it. */
export function fits(t: AppTable, r: Row, filter: Filter, now: Date): boolean {
  const tick = t.fields.find((f) => f.type === "yesno");
  return t.fields.every((f) => {
    const x = filter[f.name];
    if (!x) return true;
    const v = r[f.name];
    if (f.type === "choice") return x.options!.includes(String(v ?? ""));
    if (f.type === "yesno") return !!v === x.yes;
    if (f.type === "date") return inSpan(x.when!, v, now, !!(tick && r[tick.name]));
    if (isNumeric(f)) return typeof v === "number" && (x.min === undefined || v >= x.min) && (x.max === undefined || v <= x.max);
    return String(v ?? "").toLowerCase().includes(x.text!.toLowerCase());
  });
}

/** "High or Medium", "10 or more": the condition on one field, in a few words. */
export function condition(f: AppField, x: FieldFilter | undefined, number: (n: number) => string): string {
  if (!x) return "";
  if (f.type === "choice") return x.options!.join(" or ");
  if (f.type === "yesno") return x.yes ? "Yes" : "No";
  if (f.type === "date") return SPAN[x.when!];
  if (isNumeric(f)) return x.min !== undefined && x.max !== undefined ? `${number(x.min)} to ${number(x.max)}` : x.min !== undefined ? `${number(x.min)} or more` : `${number(x.max!)} or less`;
  return `“${x.text}”`;
}
/** The whole filter in a line; yes/no needs its field's name to say anything. */
export const conditions = (t: AppTable, filter: Filter, number: (n: number) => string): string[] =>
  t.fields.filter((f) => filter[f.name]).map((f) => (f.type === "yesno" ? (filter[f.name].yes ? f.name : `not ${f.name}`) : isNumeric(f) ? `${f.name} ${condition(f, filter[f.name], number)}` : f.type === "date" && filter[f.name].when !== "none" ? (filter[f.name].when === "overdue" ? "overdue" : `${f.name} ${SPAN[filter[f.name].when!].toLowerCase()}`) : condition(f, filter[f.name], number))).map((s) => s.charAt(0).toUpperCase() + s.slice(1));
