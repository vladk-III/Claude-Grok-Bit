// What the user says and asks about people: "Sarah's birthday is March 3", "I called Ben",
// "whose birthday is next?", "who should I catch up with?". Kept and answered here, without a model.
import type { Answer } from "./ask";
import { APP_IDEAS, readyApp } from "./apps/build";
import { agoText, byBirthday, inDays, nameIn, NO_YEAR, nextBirthday, peopleOf, touchOf, whose, type PeoplePlace } from "./apps/people";
import { localDate, type Row } from "./apps/spec";
import type { MiniAppStore } from "./apps/store";
import type { Added } from "./apps/tasks";
import { dateIn } from "./apps/when";

/** The user's lists of people, the longest first. */
export const peoplePlaces = (store: MiniAppStore): PeoplePlace[] =>
  store
    .list()
    .flatMap((app) => app.tables.flatMap((t) => (([p]) => (p ? [{ app, t, p, rows: store.dataOf(app.id).rows[t.name] ?? [] }] : []))([peopleOf(t)])))
    .sort((a, b) => b.rows.length - a.rows.length);

async function place(store: MiniAppStore): Promise<PeoplePlace> {
  await store.ready;
  const [mine] = peoplePlaces(store);
  if (mine) return mine;
  await store.save(readyApp(APP_IDEAS.find((x) => x.name === "People")!, store.list().map((a) => a.name)));
  return peoplePlaces(store)[0];
}

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();
/** The one this name means: in full, or by the first name when only one has it. */
export function personIn(all: PeoplePlace[], name: string): { at: PeoplePlace; row: Row } | null {
  const said = plain(name.replace(/^my /i, ""));
  if (said.length < 2) return null;
  const list = all.flatMap((at) => at.rows.map((row) => ({ at, row, name: plain(nameIn(at.p, row)) })));
  const full = list.find((x) => x.name === said);
  if (full) return full;
  const some = list.filter((x) => x.name.split(" ")[0] === said || said.split(" ")[0] === x.name);
  return some.length === 1 ? some[0] : null;
}

const title = (s: string) => s.replace(/^my /i, "").replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()).trim();
const NAME = "((?:my )?[\\p{L}][\\p{L}'.-]*(?: [\\p{L}][\\p{L}'.-]*){0,3}?)";
const LEAD = /^(?:(?:hey|hi|ok|okay|so|and|also|please|just|remember that|remember|note that|add|save|fyi|oh)[, ]+)+/i;
const NOT_NAMES = /^(?:my|the|a|an|his|her|their|our|your|it|this|that|today|tomorrow|whose|who|when|what|if|i|we|he|she|they|you|everyone|someone|nobody)$/i;
const OFTEN: [RegExp, string][] = [
  [/^(?:weekly|(?:every|once a|each) week|every 7 days)$/i, "Weekly"],
  [/^(?:every (?:2|two|other|second) weeks?|biweekly|twice a month)$/i, "Every 2 weeks"],
  [/^(?:monthly|(?:every|once a|each) month|every (?:4|four) weeks)$/i, "Monthly"],
  [/^(?:every (?:2|two|3|three|few|other) months?|quarterly|every quarter)$/i, "Every 3 months"],
  [/^(?:every (?:6|six) months|twice a year|every half year)$/i, "Twice a year"],
];

/** The day in "March 3", "3/14/1990" or "tomorrow", with its year only when that was said. */
export function birthdayIn(text: string, now: Date): string | null {
  const m = text.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?(?!\d)/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    const [month, day] = a > 12 || (m[0].includes(".") && b <= 12) ? [b, a] : [a, b];
    const year = !m[3] ? NO_YEAR : m[3].length === 4 ? Number(m[3]) : Number(m[3]) + (Number(m[3]) > now.getFullYear() % 100 ? 1900 : 2000);
    const d = new Date(year, month - 1, day);
    return d.getMonth() === month - 1 && d.getDate() === day ? localDate(d) : null;
  }
  const year = text.match(/\b(?:19|20)\d{2}\b/);
  // February 29 only exists in some years; the others would refuse it.
  const leap = /\bfeb(?:ruary)?\.? 29|\b29(?:th)?(?: of)? feb/i.test(text) && !year;
  const d = leap ? `${NO_YEAR}-02-29` : dateIn(text, true, now)?.date;
  return d ? (year ? d : `${NO_YEAR}${d.slice(4)}`) : null;
}

export type PeopleSaid = { do: "birthday"; name: string; day: string } | { do: "often"; name: string; every: string } | { do: "talked"; name: string; day: string };
export function peopleSaid(message: string, now = new Date()): PeopleSaid | null {
  const text = message.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().replace(LEAD, "").replace(/[.!\s]+$/, "");
  if (text.length > 140 || /\?|[.!] \p{Lu}/u.test(text) || /\bcalendar\b|\bremind me (?:on|to (?:buy|get|send|plan|book|order))\b/i.test(text)) return null;
  const is = (re: string) => text.match(new RegExp(`^(?:${re})$`, "iu"));
  const ok = (name: string) => !name.replace(/^my /i, "").split(" ").some((w) => NOT_NAMES.test(w));
  let m = is(`${NAME}'s? (?:birthday|bday|b-day)(?: is| was|:| =)?(?: on)? (.{3,40})`) ?? is(`(?:the )?(?:birthday|bday) of ${NAME}(?: is|:)?(?: on)? (.{3,40})`) ?? is(`${NAME} (?:was|is) born(?: on)? (.{3,40})`);
  if (m && ok(m[1])) {
    const day = birthdayIn(m[2], now);
    return day ? { do: "birthday", name: title(m[1]), day } : null;
  }
  m = is(`(?:(?:remind me|i want|i(?:'d| would) like|help me|i need) to )?(?:keep in touch|stay in touch|catch up|check in|touch base) with ${NAME},? (weekly|biweekly|monthly|quarterly|(?:every|once a|twice a|each) .{3,20})`);
  if (m && ok(m[1])) {
    const every = OFTEN.find(([re]) => re.test(m![2]))?.[1];
    return every ? { do: "often", name: title(m[1]), every } : null;
  }
  m = is(`(?:i(?:'ve| have)? |we )?(?:just )?(?:talked (?:to|with)|spoke (?:to|with)|called|phoned|texted|saw|visited|met(?: up)?(?: with)?|caught up with|had (?:lunch|dinner|coffee|a call) with) ${NAME}(?: (today|yesterday|this morning|last night|on .{3,15}|(?:\\w+ )?days ago))?`);
  if (m && ok(m[1])) return { do: "talked", name: m[1], day: (m[2] && dateIn(m[2], false, now)?.date) || localDate(now) };
  return null;
}

const say = (day: string) => new Date(`${day}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", ...(Number(day.slice(0, 4)) > NO_YEAR && { year: "numeric" as const }) });

/** Does what was said about a person; null when it isn't about one after all. */
export async function keepPerson(message: string, store: MiniAppStore, now = new Date()): Promise<{ app: string; added?: Added; text: string } | null> {
  const said = peopleSaid(message, now);
  if (!said) return null;
  await store.ready;
  const known = personIn(peoplePlaces(store).filter((x) => (said.do === "birthday" ? x.p.birthday : x.p.every)), said.name);
  // "I called the bank": only about people who are on the list.
  if (said.do === "talked" && !known) return null;
  const { at, row } = known ?? { at: await place(store), row: null };
  const { p } = at;
  if (said.do === "birthday" ? !p.birthday : !p.every) return null;
  const values: Record<string, string> = said.do === "birthday" ? { [p.birthday!.name]: said.day } : said.do === "often" ? { [p.every!.name]: p.every!.options!.find((o) => o === said.every) ?? "Monthly" } : { [p.last!.name]: said.day };
  // An older day doesn't undo a newer one.
  if (said.do === "talked" && String(row![p.last!.name] ?? "") > said.day) values[p.last!.name] = String(row![p.last!.name]);
  const got = await store.handle(at.app.id, row ? { op: "update", table: at.t.name, row: row.id, values } : { op: "add", table: at.t.name, values: { [p.name.name]: said.name, ...values } });
  if (!got) return null;
  const name = nameIn(p, got);
  const next = said.do === "birthday" ? nextBirthday(p, got, now)! : null;
  const text = next
    ? `Noted: **${whose(name)} birthday** is ${say(said.do === "birthday" ? said.day : "")}. ${next.days === 0 ? "That's today!" : `That's ${inDays(next.days).toLowerCase()}`}${next.turns && next.days ? `, turning ${next.turns}` : ""}${next.days ? ". I'll remind you a week before and on the day." : ""}`
    : said.do === "often"
      ? `I'll tell you when it's time to catch up with **${name}** (${String(got[p.every!.name]).toLowerCase()}).`
      : `Noted: last talked to **${name}** ${agoText(Math.round((Date.parse(localDate(now)) - Date.parse(String(got[p.last!.name]))) / 864e5))}.`;
  return { app: at.app.id, ...(!row && { added: { app: at.app.id, table: at.t.name, row: got.id } }), text };
}

const MONTHS = "january february march april may june july august september october november december".split(" ");
/** "When is Sarah's birthday?", "whose birthday is next?", "who should I catch up with?" */
export function peopleAsked(message: string, store: MiniAppStore, now = new Date()): Answer | null {
  const text = message.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().replace(/[?!.\s]+$/, "").replace(/^(?:(?:hey|hi|ok|okay|so|and|please)[, ]+|(?:can|could) you (?:please )?(?:tell|show) me |tell me |show me |do you know )+/i, "");
  if (text.length > 120 || /[.!?] \S/.test(text)) return null;
  const all = peoplePlaces(store);
  if (!all.some((x) => x.rows.length)) return null;
  const is = (re: string) => text.match(new RegExp(`^(?:${re})$`, "iu"));
  const about = (x: { at: PeoplePlace; row: Row }) => ({ app: x.at.app.id, name: nameIn(x.at.p, x.row) });
  const lineOf = (x: { at: PeoplePlace; row: Row }) => (([n]) => `${nameIn(x.at.p, x.row)}: ${say(`${NO_YEAR}${n.day.slice(4)}`)}, ${inDays(n.days).toLowerCase()}${n.turns ? `, turns ${n.turns}` : ""}`)([nextBirthday(x.at.p, x.row, now)!]);

  let m = is(`when(?:'s| is| was)? ${NAME}'s? (?:birthday|bday)`) ?? is(`(?:what(?:'s| is) )?${NAME}'s? (?:birthday|bday)`) ?? is(`how old (?:is|will) ${NAME}(?: be)?`) ?? is(`when (?:was|is) ${NAME} born`);
  const one = m && personIn(all, m[1]);
  if (one) {
    const n = nextBirthday(one.at.p, one.row, now);
    const { app, name } = about(one);
    if (!n) return { head: `I don't have ${whose(name)} birthday yet`, lines: [`Say “${whose(name)} birthday is March 3” to add it`], app };
    const age = n.turns && (n.days ? n.turns - 1 : n.turns);
    if (/^how old/i.test(text)) return age ? { head: `${name} is ${age}`, lines: [`Turns ${n.days ? n.turns : n.turns! + 1} on ${say(`${NO_YEAR}${n.day.slice(4)}`)}`], app } : { head: `I only know the day, not the year`, lines: [lineOf(one)], app };
    return { head: `${whose(name)} birthday: ${say(String(one.row[one.at.p.birthday!.name]).slice(0, 10))}`, lines: [`${inDays(n.days)}${n.turns ? `, turning ${n.turns}` : ""}`], app };
  }
  m = is(`when did (?:i|we) last (?:talk|speak|see|call|text|meet|hear)(?: (?:to|with|from|up with))? ${NAME}`) ?? is(`how long (?:has it been |is it )?since (?:i|we) (?:last )?(?:talked|spoke|saw|called|texted|met)(?: (?:to|with|up with))? ${NAME}`);
  const who = m && personIn(all.filter((x) => x.p.last), m[1]);
  if (who) {
    const last = String(who.row[who.at.p.last!.name] ?? "").slice(0, 10);
    const { app, name } = about(who);
    return last ? { head: `${name}: ${agoText(Math.round((Date.parse(localDate(now)) - Date.parse(last)) / 864e5))}`, lines: [`On ${say(last)}`], app } : { head: `I don't know when you last talked to ${name}`, lines: [`Say “I called ${name}” and I'll keep track`], app };
  }
  if (/\b(?:birthdays?|bdays?)\b/i.test(text) && /^(?:who(?:se|'s| has| is)?|what|which|any|are there|is it|upcoming|next|when(?:'s| is) the next|birthdays?|do i have)\b/i.test(text) && !/\b(?:should|get|buy|give|gift|present|plan|cake|party|write|for (?:her|his|their|my))\b/i.test(text)) {
    const list = all.flatMap((at) => (at.p.birthday ? byBirthday(at.p, at.rows, now).filter((r) => nextBirthday(at.p, r, now)).map((row) => ({ at, row, n: nextBirthday(at.p, row, now)! })) : [])).sort((a, b) => a.n.days - b.n.days);
    if (!list.length) return null;
    const month = text.match(new RegExp(`\\b(?:in )?(${MONTHS.join("|")})\\b`, "i"))?.[1].toLowerCase();
    const within = /\btoday\b/i.test(text) ? 0 : /\btomorrow\b/i.test(text) ? 1 : /\bthis week\b/i.test(text) ? (7 - now.getDay()) % 7 : /\bnext week\b|\bsoon\b|\bcoming up\b|\bupcoming\b/i.test(text) ? 14 : undefined;
    const thisMonth = /\b(this|next) month\b/i.exec(text)?.[1].toLowerCase();
    const wanted = month ? MONTHS.indexOf(month) : thisMonth ? (now.getMonth() + (thisMonth === "next" ? 1 : 0)) % 12 : undefined;
    const some = list.filter((x) => (wanted !== undefined ? Number(x.n.day.slice(5, 7)) - 1 === wanted : within !== undefined ? x.n.days <= within && (within !== 1 || x.n.days === 1) : true));
    const app = list[0].at.app.id;
    if (!some.length) return { head: "No birthdays then", lines: [`Next: ${lineOf(list[0])}`], app };
    if (wanted === undefined && within === undefined) return { head: `Next: ${nameIn(some[0].at.p, some[0].row)}, ${inDays(some[0].n.days).toLowerCase()}`, lines: some.slice(0, 5).map(lineOf), app };
    return { head: `${some.length} ${some.length === 1 ? "birthday" : "birthdays"}`, lines: some.slice(0, 12).map(lineOf), app };
  }
  if (is("who (?:should|could|do|can|must) i (?:(?:need|have) to )?(?:call|text|catch up with|(?:keep|get|be|stay) in touch with|reach out to|talk to|check in (?:with|on)|contact|see)(?: (?:today|this week|next|again|soon))?") ?? is("who (?:have(?:n't| not) i|did i not|have i not) (?:talked to|spoken to|seen|called|texted|heard from|caught up with)(?: (?:in a while|lately|recently|for a while|for long))?")) {
    const list = all.flatMap((at) => at.rows.flatMap((row) => (([t]) => (t ? [{ at, row, t }] : []))([at.p.every ? touchOf(at.p, row, now) : null]))).sort((a, b) => a.t.days - b.t.days);
    if (!list.length) return null;
    const due = list.filter((x) => x.t.days <= 0);
    const line = (x: (typeof list)[number]) => `${nameIn(x.at.p, x.row)}${x.t.since === undefined ? "" : `, last talked ${agoText(x.t.since)}`}${x.t.days > 0 ? `, due ${inDays(x.t.days).toLowerCase()}` : ""}`;
    return due.length ? { head: `Time to catch up with ${nameIn(due[0].at.p, due[0].row)}${due.length > 1 ? ` and ${due.length - 1} more` : ""}`, lines: due.slice(0, 8).map(line), app: due[0].at.app.id } : { head: "You're in touch with everyone", lines: [`Next: ${line(list[0])}`], app: list[0].at.app.id };
  }
  return null;
}

/** Birthdays from the phone's contacts: `day` as contacts have them, 1990-03-14 or --03-14. `known`: names taken in before, which stay out when the user deleted them. */
export async function importBirthdays(store: MiniAppStore, list: { name: string; day: string }[], known: string[] = [], now = new Date()): Promise<{ added: number; names: string[]; app: string }> {
  const at = await place(store);
  const names = new Set(known);
  let added = 0;
  for (const { name, day } of list) {
    const m = day.match(/^(?:(\d{4})|-)-(\d{2})-?(\d{2})/);
    if (!m || !name.trim() || !at.p.birthday) continue;
    const year = m[1] && Number(m[1]) > NO_YEAR && Number(m[1]) <= now.getFullYear() ? m[1] : NO_YEAR;
    const value = `${year}-${m[2]}-${m[3]}`;
    const fresh = peoplePlaces(store).filter((x) => x.p.birthday);
    const there = fresh.flatMap((x) => x.rows.map((row) => ({ x, row }))).find(({ x, row }) => plain(nameIn(x.p, row)) === plain(name));
    if (there) {
      if (!there.row[there.x.p.birthday!.name]) await store.handle(there.x.app.id, { op: "update", table: there.x.t.name, row: there.row.id, values: { [there.x.p.birthday!.name]: value } }), added++;
    } else if (!names.has(name)) {
      if (await store.handle(at.app.id, { op: "add", table: at.t.name, values: { [at.p.name.name]: name.trim(), [at.p.birthday.name]: value } })) added++;
    }
    names.add(name);
  }
  return { added, names: [...names], app: at.app.id };
}

/** A text or chat with somebody on the list counts as having been in touch. */
export async function heardFrom(store: MiniAppStore, messages: { who: string; at: Date }[]): Promise<void> {
  const newest = new Map<string, Date>();
  for (const m of messages) if (!newest.has(m.who) || newest.get(m.who)! < m.at) newest.set(m.who, m.at);
  for (const [who, at] of newest) {
    const x = personIn(peoplePlaces(store).filter((p) => p.p.every), who);
    if (!x || !touchOf(x.at.p, x.row, at)) continue;
    const last = x.at.p.last!.name;
    const day = localDate(at);
    if (String(x.row[last] ?? "") < day) await store.handle(x.at.app.id, { op: "update", table: x.at.t.name, row: x.row.id, values: { [last]: day } });
  }
}
