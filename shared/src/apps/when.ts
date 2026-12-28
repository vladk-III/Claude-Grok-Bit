// Days as people say them: "tomorrow", "next Friday", "in two weeks", "January 5th".
import { localDate, type AppField, type AppTable } from "./spec";
import { rhythmOf, todoOf, type Rhythm } from "./todo";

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

// ---- times and rhythms -------------------------------------------------------------------

const TO_PLAN = "(?=\\s*(?:$|[,.!?)]|(?:on|in|to|tomorrow|today|tonight|every|each|for|with|and|next|this|daily|weekly|monthly|mon|tue|wed|thu|fri|sat|sun)))";
/** The time of day a text names, and the text without it. `vague`: it didn't say whether morning or evening. */
export function timeIn(text: string, now = new Date()): { time: string; date?: string; vague?: boolean; rest: string } | null {
  const cut = (m: RegExpMatchArray) => `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}`.replace(/\s+/g, " ").replace(/\s+([,.!?])/g, "$1").trim();
  const clock = (h: number, min: number) => `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  const lead = "(?<![\\p{L}\\p{N}$€£.:-])(?:(?:at|by|around|about|@)\\s*)?";
  let m = text.match(new RegExp(`(?<![\\p{L}])in (half an|an|a|\\d{1,3}) ?(hours?|minutes?|mins?)\\b`, "iu"));
  if (m) {
    const n = /^half/i.test(m[1]) ? 0.5 : /^an?$/i.test(m[1]) ? 1 : Number(m[1]);
    const at = new Date(now.getTime() + n * (/^h/i.test(m[2]) ? 3_600_000 : 60_000));
    return { time: clock(at.getHours(), at.getMinutes()), date: localDate(at), rest: cut(m) };
  }
  m = text.match(new RegExp(`${lead}(noon|midnight)\\b`, "iu"));
  if (m) return { time: /noon/i.test(m[1]) ? "12:00" : "00:00", rest: cut(m) };
  m = text.match(new RegExp(`${lead}(\\d{1,2})(?:[:.](\\d{2}))?\\s*([ap])\\.?m\\b\\.?`, "iu"));
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2] ?? 0) < 60) return { time: clock((Number(m[1]) % 12) + (/p/i.test(m[3]) ? 12 : 0), Number(m[2] ?? 0)), rest: cut(m) };
  m = text.match(new RegExp(`${lead}(\\d{1,2}):(\\d{2})(?![\\d:])`, "iu")) ?? text.match(/(?<![\p{L}])(?:at|around|@)\s*(\d{1,2})()(?:\s*o'?clock)/iu) ?? text.match(new RegExp(`(?<![\\p{L}])(?:at|around|@)\\s*(\\d{1,2})()${TO_PLAN}`, "iu"));
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2] || 0)];
  if (h > 23 || min > 59) return null;
  // "At 5" is hardly ever five in the morning.
  if (h === 0 || h > 12 || m[1].startsWith("0")) return { time: clock(h, min), rest: cut(m) };
  if (/\b(tonight|evening|night|afternoon)\b/i.test(text)) return { time: clock((h % 12) + 12, min), rest: cut(m) };
  if (/\bmorning\b/i.test(text)) return { time: clock(h % 12, min), rest: cut(m) };
  return { time: clock(h < 7 ? h + 12 : h, min), vague: true, rest: cut(m) };
}

/** "Every Monday", "daily", "each month": how often, and the text without it. The day itself stays in. */
export function repeatIn(text: string): { rhythm: Rhythm; rest: string } | null {
  const done = (m: RegExpMatchArray, rhythm: Rhythm, keep = "") => ({ rhythm, rest: `${text.slice(0, m.index)} ${keep} ${text.slice(m.index! + m[0].length)}`.replace(/\s+/g, " ").replace(/\s+([,.!?])/g, "$1").trim() });
  let m = text.match(/(?<!\p{L})(?:every|each) (other |second |two |2 |three |3 )?(day|weekday|work ?day|week|month|year|morning|evening|night|afternoon)s?(?!\p{L})/iu);
  if (m) {
    const [more, unit] = [(m[1] ?? "").trim().toLowerCase(), m[2].toLowerCase()];
    const rhythm: Rhythm | null = /^week$/.test(unit) ? (!more ? "week" : /3|three/.test(more) ? null : "two weeks") : /^month$/.test(unit) ? (!more ? "month" : /3|three/.test(more) ? "quarter" : null) : more ? null : /^week|^work/.test(unit) ? "weekday" : unit === "year" ? "year" : "day";
    return rhythm && done(m, rhythm);
  }
  m = text.match(new RegExp(`(?<!\\p{L})(?:every|each) (other |second )?(${DAY.slice(1, -1)})s?(?!\\p{L})`, "iu"));
  if (m) return done(m, m[1] ? "two weeks" : "week", m[2]);
  // "Write the weekly report" names a report.
  m = text.match(/(?<!\p{L})(daily|weekly|monthly|quarterly|yearly|annually|fortnightly|biweekly)(?=\s*(?:$|[,.!?]|(?:at|on|from|starting)\b))/iu);
  return m && done(m, rhythmOf(m[1])!);
}

/** What a message to a to-do list says about when: day, time and how often. Empty for other tables. */
export function planIn(text: string, t: AppTable, now = new Date()): { values: Record<string, string>; rest: string } {
  const todo = todoOf(t);
  const values: Record<string, string> = {};
  if (!todo) return { values, rest: text };
  let rest = text;
  const often = todo.repeat && repeatIn(rest);
  const option = often && todo.repeat!.options!.find((o) => rhythmOf(o) === often.rhythm);
  if (often && option) (values[todo.repeat!.name] = option), (rest = often.rest);
  const time = todo.time && timeIn(rest, now);
  if (time) (values[todo.time!.name] = time.time), (rest = time.rest);
  const day = time?.date ? null : dateIn(rest, true, now);
  if (day) (values[todo.due.name] = day.date), (rest = day.rest);
  else if (time?.date) values[todo.due.name] = time.date;
  const today = localDate(now);
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  if (time && !time.date && (!day || day.date === today) && time.time <= clock) {
    // "At 8", said at three: eight in the evening.
    const later = time.vague && Number(time.time.slice(0, 2)) < 12 ? `${Number(time.time.slice(0, 2)) + 12}${time.time.slice(2)}` : "";
    if (later > clock) values[todo.time!.name] = later;
    else if (!day) values[todo.due.name] = localDate(plus(now, 1));
  }
  if (!values[todo.due.name] && Object.keys(values).length > 0) values[todo.due.name] = option && rhythmOf(option) === "weekday" && now.getDay() % 6 === 0 ? localDate(plus(now, now.getDay() === 6 ? 2 : 1)) : today;
  return { values, rest };
}
