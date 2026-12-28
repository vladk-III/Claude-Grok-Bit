// Adding to the user's task list, from a sentence or by an agent: "remind me to call mom
// tomorrow at 3". What can be read off the words is; no model is needed.
import { APP_IDEAS, POLITE, readyApp } from "./build";
import { coerce, localDate, type AppField, type AppTable, type MiniApp, type Row, type Value } from "./spec";
import type { MiniAppStore } from "./store";
import { rhythmOf, todoOf } from "./todo";
import { taskLists } from "./today";
import { clockHere, timeText } from "./widget";
import { dateIn, isAhead, numberIn, planIn, timeIn } from "./when";

/** An entry an agent added by itself: shown under its message, with Undo. */
export interface Added {
  app: string;
  table: string;
  row: string;
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const titleOf = (t: AppTable) => t.fields.find((f) => f.type === "text") ?? t.fields.find((f) => f.type === "long");
export const nameOf = (t: AppTable, r: Record<string, unknown>) => String(r[(titleOf(t) ?? t.fields.find((f) => r[f.name] != null && f.type !== "yesno") ?? t.fields[0]).name] ?? "").trim() || "it";

const NOUN = "(?:task|item|entry|to-?do|reminder|note|thing|one|errand)s?";
const STARTS = [
  /^(?:please|hey|hi|ok(?:ay)?|so|um+|uh+|well)[,\s]+/i,
  /^(?:can|could|would) you (?:please )?/i,
  /^i(?:'d like| would like| want| need| have|'ve got| got| gotta)(?: you)? to /i,
  /^i(?:'ll| will| must| should) (?:need to |have to )?/i,
  /^(?:remind me|don'?t (?:let me )?forget|remember) (?:to|about) /i,
  /^i (?:just )?(?:spent|paid)(?: (?:on|for))? (?:an? |the )?/i,
  new RegExp(`^(?:add|create|make|new|put|log|record|save|enter|set|write)(?: down)?(?: me)?(?: an?| the| another| one| some)?(?: new)? ${NOUN}\\b(?:[:,]| (?:called|named|to|for|that says|saying|about))?\\s*`, "i"),
  /^(?:add|create|new|log|write down|note down)(?: in)?[:\s]+/i,
];
/** "add milk to my shopping list" is about milk. */
export function spokenTitle(said: string): string {
  let text = said.replace(/\s*\b(?:to|on|onto|in|into) (?:my|the|our|this) (?:[\p{L}-]+ ){0,3}(?:list|app|tracker|log|tasks|to-?dos?|board|planner)\W*$/iu, "");
  // Only with the list named: "put the kettle on" is something to do.
  if (text !== said) text = text.replace(/^(?:put|enter|save|record|note) /i, "");
  for (let before = ""; before !== text; ) {
    before = text;
    for (const re of STARTS) text = text.replace(re, "");
  }
  return tidy(text);
}
/** `cut`: words were taken out, so what led up to them goes too. */
export const tidy = (s: string, cut = false) => {
  const t = s.replace(/\s+/g, " ").replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "");
  return cap(cut ? t.replace(/(?:,?\s+(?:and|by|on|for|at|due|it's|is|with))+$/i, "").trim() : t);
};
export const titleLeft = (c: { values: object; rest: string }) => {
  const cut = Object.keys(c.values).length > 0;
  return tidy(cut ? spokenTitle(c.rest).replace(/^(?:on|for) (?:an? |the )?/i, "") : c.rest, cut);
};

/** What the words say outright: days, options named with their field, amounts of money. */
export function clearParts(said: string, t: AppTable, missing: AppField[]): { values: Record<string, Value>; rest: string } {
  const values: Record<string, Value> = {};
  let rest = said;
  const plan = planIn(said, t);
  // All of it or none: a time without its day would come up on the wrong one.
  if (Object.keys(plan.values).length > 0 && Object.keys(plan.values).some((k) => missing.some((f) => f.name === k))) {
    for (const f of missing) if (plan.values[f.name]) values[f.name] = plan.values[f.name];
    rest = plan.rest;
  }
  for (const f of missing) {
    if (values[f.name] !== undefined) continue;
    if (f.type === "date" && !Object.keys(values).some((k) => t.fields.find((x) => x.name === k)?.type === "date")) {
      const hit = dateIn(rest, isAhead(t, f));
      if (hit) (values[f.name] = hit.date), (rest = hit.rest);
    } else if (f.type === "choice") {
      for (const o of [...f.options!].sort((a, b) => b.length - a.length)) {
        const re = new RegExp(`(?:^|[\\s,]+)(?:(?:with|in|under|and|as|it's|a|the)\\s+)*(?:${escaped(f.name)}(?: is|:)?\\s+${escaped(o)}|${escaped(o)}\\s+${escaped(f.name)}|,\\s*${escaped(o)}(?=\\s*(?:,|$)))(?=$|[\\s,.!?])`, "iu");
        if (!re.test(rest)) continue;
        values[f.name] = o;
        rest = rest.replace(re, " ");
        break;
      }
    } else if (f.type === "money") {
      const m = rest.match(/(?:^|\s)(?:for |at |costs? |about )?(?:[$€£¥₹]\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:[$€£¥₹]|dollars?|bucks|euros?|pounds?)|(\d+\.\d{2}))(?=$|[\s,.!?])/i);
      if (m) (values[f.name] = numberIn(m[0])), (rest = rest.replace(m[0], " "));
    }
  }
  return { values, rest: rest.replace(/\s+/g, " ").trim() };
}

export const addRow = async (app: MiniApp, t: AppTable, values: Record<string, unknown>, store: MiniAppStore) => (await store.handle(app.id, { op: "add", table: t.name, values }))!;
export function detail(app: MiniApp, t: AppTable, r: Row): string {
  const rest = t.fields.filter((f) => f !== titleOf(t) && f.type !== "yesno" && r[f.name] !== null && r[f.name] !== undefined && r[f.name] !== "");
  return rest.length ? `\n${rest.map((f) => `${cap(f.name)}: ${sayValue(app, f, r[f.name])}`).join("\n")}` : "";
}
export function sayValue(app: MiniApp, f: AppField, v: Value): string {
  if (f.type === "money") return `${app.currency ?? ""}${Number.isInteger(v) ? v : Number(v).toFixed(2)}`;
  if (f.type === "time") return timeText(v, clockHere());
  const m = f.type === "date" && String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(v);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const days = Math.round((d.getTime() - new Date(new Date().setHours(0, 0, 0, 0)).getTime()) / 86_400_000);
  return days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : `${"Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ")[d.getDay()]}, ${"January February March April May June July August September October November December".split(" ")[d.getMonth()]} ${d.getDate()}`;
}


/** The list new tasks go to: the busiest one, or a task tracker made for it. */
export async function taskList(store: MiniAppStore): Promise<MiniApp> {
  await store.ready;
  const there = taskLists(store.list().map((app) => ({ app, rows: store.dataOf(app.id).rows })))[0]?.app;
  if (there) return there;
  const made = readyApp(APP_IDEAS.find((x) => x.name === "Task tracker")!, store.list().map((a) => a.name));
  await store.save(made);
  return made;
}

export interface NewTask {
  title: string;
  /** 2026-12-28 */
  due?: string;
  /** 15:00 */
  time?: string;
  repeat?: string;
  priority?: string;
  notes?: string;
}
export interface TaskAdded extends Added {
  title: string;
  /** Its day, time and so on, a line each. */
  detail: string;
  appName: string;
  /** It was on a list already; nothing was added. */
  already?: boolean;
}

const same = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !/^(the|a|an|my|to)$/.test(w)).join(" ");
const adding = new Map<MiniAppStore, Promise<unknown>>();

/** Adds a task, for today when no day is given. `once`: not if an open one says the same. */
export function putTask(store: MiniAppStore, task: NewTask, once = false): Promise<TaskAdded> {
  // Agents side by side would otherwise each make a list, or add the same thing.
  const next = (adding.get(store) ?? Promise.resolve()).then(() => put(store, task, once));
  adding.set(store, next.catch(() => {}));
  return next;
}
async function put(store: MiniAppStore, task: NewTask, once: boolean): Promise<TaskAdded> {
  const title = task.title.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!title) throw new Error("A task needs a title.");
  const told = (app: MiniApp, table: AppTable, row: Row): TaskAdded => ({ app: app.id, table: table.name, row: row.id, title: nameOf(table, row), detail: detail(app, table, row).trim(), appName: app.name });
  const app = await taskList(store);
  if (once)
    for (const a of store.list())
      for (const t of a.tables) {
        const todo = todoOf(t);
        const row = todo && (store.dataOf(a.id).rows[t.name] ?? []).find((r) => !r[todo.tick.name] && same(nameOf(t, r)) === same(title));
        if (row) return { ...told(a, t, row), already: true };
      }
  const t = app.tables.find((x) => todoOf(x))!;
  const todo = todoOf(t)!;
  const name = titleOf(t);
  if (!name) throw new Error(`${app.name} has no text field to write a task in.`);
  const values: Record<string, unknown> = { [todo.due.name]: task.due ?? localDate(), [name.name]: title };
  if (task.time && todo.time) values[todo.time.name] = task.time;
  else if (task.time) values[name.name] = `${title} (${timeText(task.time, clockHere())})`;
  const repeat = task.repeat && todo.repeat?.options!.find((o) => rhythmOf(o) === rhythmOf(task.repeat!));
  if (repeat) values[todo.repeat!.name] = repeat;
  const priority = task.priority && todo.priority?.options?.find((o) => o.toLowerCase() === task.priority!.toLowerCase());
  if (priority) values[todo.priority!.name] = priority;
  const notes = t.fields.find((f) => f.type === "long" && f !== name);
  if (task.notes && notes) values[notes.name] = task.notes.slice(0, 1000);
  for (const f of t.fields) if (f.name in values) coerce(f, values[f.name]);
  return told(app, t, await addRow(app, t, values, store));
}

/** Adds what was typed or said in one go: "call mom tomorrow at 3pm". */
export async function addTask(store: MiniAppStore, said: string, once = false): Promise<TaskAdded | null> {
  const text = said.replace(/\s+/g, " ").trim().slice(0, 500);
  if (!text) return null;
  const t = (await taskList(store)).tables.find((x) => todoOf(x))!;
  const todo = todoOf(t)!;
  const { values, rest } = clearParts(spokenTitle(text), t, t.fields);
  const read = (f?: AppField) => (f && typeof values[f.name] === "string" ? String(values[f.name]) : undefined);
  return putTask(store, { title: titleLeft({ values, rest }) || cap(text), due: read(todo.due), time: read(todo.time), repeat: read(todo.repeat), priority: read(todo.priority) }, once);
}

const LIST = "(?:to-?do(?: list)?s?|tasks?(?: list)?|list of (?:tasks|things to do))";
const TO_LIST = new RegExp(`^(?:add|put|write|note|save)\\b.+ (?:to|on|in|onto) (?:my|the) ${LIST}\\W*$`, "i");
const NEW_ONE = /^(?:add|create|make|set|new)(?: me)?(?: an?| the| another)?(?: new)? (?:task|to-?do|reminder)s?(?::| (?:to|for|about|called|that))\s*\S/i;
const NOT_TASKS = /\b(app|tracker|widget|fields?|columns?|charts?|buttons?|website|page)\b/i;

/** A message that asks for a task (`sure`), or mentions something the user has to do on a certain day. */
export function taskSaid(message: string, now = new Date()): { text: string; sure: boolean } | null {
  const text = message.replace(/\s+/g, " ").trim();
  if (text.length > 300) return null;
  const plain = text.replace(POLITE, "");
  const dated = () => !!dateIn(plain, true, now) || !!timeIn(plain, now);
  if (/^remind me\b/i.test(plain)) {
    if (/^remind me (?:again |please )?(?:what|how|who|why|when|where|which|if|whether|of|again)\b/i.test(plain)) return null;
    return /\bto\b/i.test(plain) || dated() ? { text: plain, sure: true } : null;
  }
  if (/^(?:don'?t let me forget|(?:help me )?remember) to /i.test(plain)) return { text: plain.replace(/^help me /i, ""), sure: true };
  if ((TO_LIST.test(plain) || NEW_ONE.test(plain)) && !NOT_TASKS.test(plain)) return { text: plain, sure: true };
  const duty = text.match(/^i(?:'ve got| have got| have| need| must|'ve| gotta)(?: to)? (\w+)/i);
  if (duty && text.length <= 140 && !/[?\n]|[.!] \S/.test(text) && /^i (?:must|gotta) |^i\S* (?:got |have |need )*to /i.test(text) && !/^(know|find|understand|decide|see|learn|figure|ask|say|admit|be|choose|pick)$/i.test(duty[1]) && dateIn(text, true, now)) return { text, sure: false };
  return null;
}

// ---- appointments ------------------------------------------------------------------

export interface NewEvent {
  title: string;
  /** 2026-12-28T15:00, or only the day for the whole day. */
  start: string;
  end?: string;
  place?: string;
}
const WHEN: AppTable = {
  name: "tasks",
  fields: [
    { name: "task", type: "text" },
    { name: "due", type: "date" },
    { name: "time", type: "time" },
    { name: "done", type: "yesno" },
  ],
};
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const later = (day: string, time: string, by: number) => {
  const d = new Date(`${day}T${time}`);
  d.setMinutes(d.getMinutes() + by);
  return `${localDate(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** "Put lunch with Sam on my calendar on Friday from 1 to 2pm". "when": it doesn't say which day. */
export function eventSaid(message: string, now = new Date()): NewEvent | "when" | null {
  let text = message.replace(/\s+/g, " ").trim().replace(POLITE, "").replace(/[.!]+$/, "");
  const named = /\b(?:to|on|in|into|onto) (?:my|the|our) (?:\w+ )?calendar\b/i;
  const verb = /^(?:add|put|create|schedule|set up|book|make|enter|save|new)\b/i;
  if (text.length > 300 || !verb.test(text)) return null;
  const calendar = named.test(text) || /^\w+(?: an?| the)?(?: new)? calendar (?:event|entry|appointment)\b/i.test(text);
  if (!calendar && !/^(?:add|create|schedule|set up)(?: an?| the| my)?(?: new)? (?:event|meeting|appointment)\b/i.test(text)) return null;
  text = text.replace(named, " ").replace(verb, "").replace(/^ (?:an? |the )?(?:new )?(?:calendar )?(?:event|entry)\b(?: for| called| named|:)?/i, "").trim();
  let long = 0;
  const lasts = text.match(/\bfor (?:(half an|an?|one|two|three|four|\d+(?:\.\d+)?) (hours?|hrs?|minutes?|mins?)(?: and a half)?)\b/i);
  if (lasts) {
    const n = /half/i.test(lasts[1]) ? 0.5 : (numberIn(lasts[1]) ?? 1);
    long = Math.round((n + (/and a half/i.test(lasts[0]) ? 0.5 : 0)) * (/^h/i.test(lasts[2]) ? 60 : 1));
    text = text.replace(lasts[0], " ");
  }
  const span = text.match(/\b(from )?(\d{1,2}(?::\d{2})?) ?(am|pm)? ?(?:to|until|till|-|–) ?(\d{1,2}(?::\d{2})?) ?(am|pm)?\b/i);
  if (span && (span[1] || span[3] || span[5] || /:/.test(span[2] + span[4]))) {
    const at = (t: string, half?: string) => timeIn(`at ${t}${half ? ` ${half}` : ""}`, now)?.time;
    const to = at(span[4], span[5]);
    let from = at(span[2], span[3] ?? span[5]);
    // "11 to 1pm" begins in the morning.
    if (from && to && !span[3] && span[5] && from > to) from = at(span[2], "am");
    if (from && to) {
      long = (minutes(to) - minutes(from) + 1440) % 1440;
      // "3 to 4": the end is as many hours on as the numbers say.
      if (!span[3] && !span[5]) long %= 720;
      text = text.replace(span[0], `at ${from}`);
    }
  }
  const { values, rest } = planIn(text.replace(/\s+/g, " ").trim(), WHEN, now);
  const day = values.due;
  if (!day) return calendar ? "when" : null;
  const title = tidy(rest.replace(/^(?:an? |the |my )(?=\S)/i, "").replace(/\s+(?:on|at|for|from)$/i, ""), true) || "Event";
  return values.time ? { title, start: `${day}T${values.time}`, end: later(day, values.time, long || 60) } : { title, start: day };
}
