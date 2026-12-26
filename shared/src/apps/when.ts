// Days as people say them: "tomorrow", "next Friday", "in two weeks", "January 5th".
import { localDate, type AppField, type AppTable } from "./spec";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const DAY = "(sunday|monday|tuesday|wednesday|thursday|friday|saturday|tues?|thu(?:rs?)?|fri)";
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const COUNT = "(\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)";
const LEAD = "(?:(?:due|deadline|do it|it's|for|by|on|until|till|before|since|this|the)\\s+)*";

const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const countOf = (w: string) => (/^\d/.test(w) ? Number(w) : /^an?$/.test(w) ? 1 : SMALL.indexOf(w));

/** The first number said, in digits or as a small word. */
export function numberIn(text: string): number | null {
  const m = text.match(/-?\d[\d,]*(?:\.\d+)?/);
  if (m) return Number(/^-?\d+,\d{1,2}$/.test(m[0]) ? m[0].replace(",", ".") : m[0].replace(/,/g, ""));
  const w = (text.toLowerCase().match(/[a-z]+/g) ?? []).find((x) => SMALL.includes(x));
  return w === undefined ? null : SMALL.indexOf(w);
}

/** To-dos and appointments lie ahead; what someone logs has happened. */
export const isAhead = (t: AppTable, f: AppField) => t.fields.some((x) => x.type === "yesno") || /\b(due|deadline|by|when|remind\w*|starts?|appointment|event|plan\w*|until|expir\w*|next)\b/.test(f.name);

/** The day a text names, and the text without it. `ahead`: "Friday" is the next one, not the last. */
export function dateIn(text: string, ahead: boolean, now = new Date()): { date: string; rest: string } | null {
  const today = plus(now, 0);
  const find = (body: string, day: (m: RegExpMatchArray) => Date | null) => {
    const m = text.match(new RegExp(`(^|[\\s,(])${LEAD}(?:${body})(?=$|[\\s,.!?)])`, "i"));
    const d = m && day(m.slice(1) as RegExpMatchArray);
    if (!m || !d) return null;
    const rest = `${text.slice(0, m.index)}${m[1]}${text.slice(m.index! + m[0].length)}`;
    return { date: localDate(d), rest: rest.replace(/\s+/g, " ").replace(/\s+([,.!?])/g, "$1").trim() };
  };
  /** That day this year, or the nearest one that lies ahead or behind. */
  const inYear = (month: number, day: number, year?: number) => {
    const make = (y: number) => new Date(y, month, day);
    if (day < 1 || make(2024).getMonth() !== month) return null;
    if (year) return make(year);
    const d = make(today.getFullYear());
    return ahead && d < today ? make(today.getFullYear() + 1) : !ahead && d > today ? make(today.getFullYear() - 1) : d;
  };
  const monthOf = (m: string) => MONTHS.findIndex((x) => x.startsWith(m.toLowerCase().slice(0, 3)));
  const weekday = (which: string | undefined, name: string) => {
    const to = DAYS.findIndex((x) => x.startsWith(name.toLowerCase().slice(0, 3)));
    const w = which?.toLowerCase();
    if (w === "next") return plus(today, 7 - ((today.getDay() + 6) % 7) + ((to + 6) % 7));
    const next = (to - today.getDay() + 7) % 7;
    return w === "last" || (!ahead && !w) ? plus(today, next === 0 ? (w ? -7 : 0) : next - 7) : plus(today, next || 7);
  };
  return (
    find("(\\d{4})-(\\d{2})-(\\d{2})", ([, y, m, d]) => inYear(Number(m) - 1, Number(d), Number(y))) ??
    find("(?:the )?day after tomorrow", () => plus(today, 2)) ??
    find("tomorrow(?: (?:morning|afternoon|evening|night))?", () => plus(today, 1)) ??
    find("today|tonight|this (?:morning|afternoon|evening)", () => today) ??
    find("yesterday(?: (?:morning|afternoon|evening))?|last night", () => plus(today, -1)) ??
    find(`(?:in|within) ${COUNT} (day|week|month)s?`, ([, n, unit]) => step(today, countOf(n.toLowerCase()), unit)) ??
    find(`${COUNT} (day|week|month)s? from (?:now|today)`, ([, n, unit]) => step(today, countOf(n.toLowerCase()), unit)) ??
    find(`${COUNT} (day|week|month)s? ago`, ([, n, unit]) => step(today, -countOf(n.toLowerCase()), unit)) ??
    find("(next|last) (week|month)", ([, w, unit]) => step(today, w.toLowerCase() === "next" ? 1 : -1, unit)) ??
    find("(?:the )?end of (?:the |this )?(week|month)", ([, unit]) => (unit.toLowerCase() === "week" ? plus(today, 7 - (today.getDay() || 7)) : new Date(today.getFullYear(), today.getMonth() + 1, 0))) ??
    find(`${MONTH}\\.? (?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?`, ([, m, d, y]) => inYear(monthOf(m), Number(d), y ? Number(y) : undefined)) ??
    find(`(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}(?:,? (\\d{4}))?`, ([, d, m, y]) => inYear(monthOf(m), Number(d), y ? Number(y) : undefined)) ??
    find("(\\d{1,2})(?:st|nd|rd|th)", ([, d]) => {
      const day = new Date(today.getFullYear(), today.getMonth(), Number(d));
      if (day.getMonth() !== today.getMonth() || Number(d) < 1) return null;
      return ahead && day < today ? new Date(today.getFullYear(), today.getMonth() + 1, Number(d)) : !ahead && day > today ? new Date(today.getFullYear(), today.getMonth() - 1, Number(d)) : day;
    }) ??
    find(`(?:(next|last|coming) )?${DAY}(?: (?:morning|afternoon|evening|night))?`, ([, w, d]) => weekday(w?.toLowerCase() === "coming" ? undefined : w, d))
  );
}
function step(d: Date, n: number, unit: string): Date {
  const u = unit.toLowerCase();
  if (u !== "month") return plus(d, u === "week" ? 7 * n : n);
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
}
