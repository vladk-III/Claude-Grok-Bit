// Talking to an app: "call the dentist" becomes an entry, the agent asks for what is
// still missing, and the answers go in. Also the tasks behind an app's buttons. Works the
// same for a small model on the phone and a big one online: what can be read off the
// words is, the model reads the rest, and everything is checked against the app's tables.
import { isStepwise } from "../connectors";
import { clipMiddle } from "../engine/compact";
import type { FetchLike } from "../engine/adapter";
import { roomFor } from "../engine/room";
import { runCrew, soloGenerate, type RunOptions } from "../engine/run";
import type { Generate, GenerateRequest } from "../engine/scout";
import { runOnServer, applyRunEvent } from "../client";
import { newId } from "../ids";
import { staysHome } from "../memory";
import type { Agent, ChatMessage, Memory, Provider, RunRequest } from "../types";
import type { RoutineData } from "../routines";
import { APP_IDEAS, appAsk, POLITE, readyApp, list, performApp, plain, readEntry, rowText, shortFor, tableText, type AppAccess, type AppAsk, type BuildDeps } from "./build";
import { wantsDesign } from "./change";
import { partOf } from "./live";
import { clockOf, coerce, describeTable, isNumeric, localDate, type AppButton, type AppField, type AppTable, type MiniApp, type Row, type Value } from "./spec";
import type { MiniAppStore } from "./store";
import { clockHere, timeText } from "./widget";
import { todoOf } from "./todo";
import { taskLists } from "./today";
import { dateIn, isAhead, numberIn, planIn, timeIn } from "./when";

export interface TalkQuestion {
  text: string;
  /** Answers to tap. */
  options: string[];
}
export interface TalkDeps {
  store: MiniAppStore;
  generate(req: GenerateRequest): Promise<string>;
  /** Null once nobody is there to answer any more; what is stored by then stays. */
  ask(q: TalkQuestion): Promise<string | null>;
  onStatus?(text: string): void;
  /** Lets the agent search, or look in the user's calendar and such, before it does a task. */
  look?(request: string): Promise<string>;
  noThink: boolean;
  /** A small model: it gets one simple thing to do at a time. */
  small?: boolean;
  contextTokens: number;
}
export interface TalkResult {
  text: string;
  /** Takes back what was done. */
  undo?(): Promise<void>;
}

export const SKIP = "Skip";
export const ENOUGH = "That's all";
const CHANGE_APP = "Change the app";
const MOST_QUESTIONS = 5;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const tickOf = (t: AppTable) => t.fields.find((f) => f.type === "yesno");
const titleOf = (t: AppTable) => t.fields.find((f) => f.type === "text") ?? t.fields.find((f) => f.type === "long");
const nameOf = (t: AppTable, r: Record<string, unknown>) => String(r[(titleOf(t) ?? t.fields.find((f) => r[f.name] != null && f.type !== "yesno") ?? t.fields[0]).name] ?? "").trim() || "it";

const QUESTION = /\?\s*$|^(what|when|how|which|who|where)\b|^(is|are) (there|my|any|it|the)\b|^(do|did|have|has|should|can|will) (i|we)\b|^(show me|tell me|read me|list (me|my|all))\b/i;

/** Hears what the user says to an app and does it. */
export async function talkToApp(id: string, message: string, deps: TalkDeps): Promise<TalkResult> {
  const { store } = deps;
  await store.ready;
  const app = store.get(id);
  if (!app) return { text: "This app was deleted." };
  const said = message.replace(/\s+/g, " ").trim().slice(0, 1000);
  if (!said) return { text: "I didn't hear anything." };
  const access: AppAccess = { store, chatApps: [id], home: true };
  const build: BuildDeps = {
    access,
    generate: deps.generate,
    onApp: () => {},
    onStatus: deps.onStatus,
    noThink: deps.noThink,
    contextTokens: deps.contextTokens,
    confirm: async (title, detail) => (await deps.ask({ text: `${title}\n${detail.replace(/^.*:\n/, "").replace(/^- /gm, "")}`, options: ["Delete", "Keep"] })) === "Delete",
    pick: async (question, options) => {
      const answer = await deps.ask({ text: question, options });
      const i = answer === null ? -1 : options.indexOf(answer);
      if (i >= 0 || answer === null) return i < 0 ? null : i;
      const told = wordsOf(answer);
      const fits = options.map((o) => wordsOf(o).filter((w) => told.includes(w)).length);
      const best = Math.max(...fits);
      return best > 0 && fits.filter((n) => n === best).length === 1 ? fits.indexOf(best) : null;
    },
    fill: (t, r) => changeEntry(app, t, r, said, deps),
  };
  /** What it says once done; null when nothing in the app fits. */
  const run = async (text: string): Promise<TalkResult | null> => {
    // Here that's about an entry, never about the app itself.
    const how: "change" | "remove" | null = /^change /i.test(text) ? "change" : /^(delete|remove|erase|get rid of|take off) /i.test(text) ? "remove" : null;
    const ask: AppAsk | null = how ? { do: "edit", app, request: text, how } : appAsk([{ role: "user", text }], [app], app);
    if (ask?.do !== "edit" && ask?.do !== "use") return null;
    const before = store.dataOf(id).rows;
    let told = await performApp(ask, build);
    if (told === null) return null;
    const changed = ask.do === "edit" ? app.tables.flatMap((t) => (store.dataOf(id).rows[t.name] ?? []).filter((r) => !(before[t.name] ?? []).includes(r)).map((r) => ({ t, r }))) : [];
    // Shorter than in a chat: the entry as it is now.
    if (how === "change" && changed[0]) told = `Changed ${nameOf(changed[0].t, changed[0].r)}.${detail(app, changed[0].t, changed[0].r)}`;
    const undo = async () => {
      for (const { t, r } of changed) {
        const { id: row, at: _at, ...values } = before[t.name].find((x) => x.id === r.id)!;
        await store.handle(id, { op: "update", table: t.name, row, values }).catch(() => {});
      }
    };
    return { text: told.replace(/\*\*/g, "").replace(/^- /gm, "• "), ...(changed.length > 0 && { undo }) };
  };

  /** The app itself: "add a field for the shop", "remove the chart". */
  const redesign = async (request: string): Promise<TalkResult> => {
    const told = (await performApp({ do: "change", app, request }, build)) ?? "I couldn't work out that change.";
    const changed = store.get(id) !== app;
    return { text: told.replace(/\*\*/g, "").replace(/ Your entries are still there, and Undo in the app takes this back\.$/, " Your entries are still there."), ...(changed && { undo: () => store.undo(id) }) };
  };
  if (wantsDesign(said.replace(POLITE, "").toLowerCase(), app)) return redesign(said);

  if (partOf(app, "calc") || partOf(app, "timer")) {
    const worked = await run(said);
    if (worked) return worked;
  }
  if (app.tables.length === 0) return { text: partOf(app, "calc") ? "Say it with the numbers, for example “a bill of 80 for 4 people”." : `There is nothing to add to in ${app.name}.` };
  if (QUESTION.test(said)) return { text: await answer(app, said, deps) };

  const edit = asEdit(said);
  const edited = await run(edit);
  if (edited) return edited;
  // "Change the oil" may well be something to do.
  if (/^(change|delete|remove|erase|get rid of|take off) /i.test(edit)) {
    const add = await deps.ask({ text: `There's no such entry in ${app.name}. Add “${spokenTitle(said)}” as a new one?`, options: ["Add it", CHANGE_APP, "No"] });
    if (add === CHANGE_APP) {
      const how = await deps.ask({ text: `What should change in ${app.name} itself? For example “add a field for the shop”.`, options: [] });
      return how === null || giveUp(how) ? { text: "Nothing was changed." } : redesign(how);
    }
    if (!add || !/^(add|yes|yeah|yep|sure|ok|please)\b/i.test(add)) return { text: "Nothing was changed." };
  }
  return addSpoken(app, said, deps);
}

/** Other ways to say what the app knows as "tick off …" and "change … to …". */
function asEdit(said: string): string {
  const text = said.replace(/[.!]+$/, "").replace(/^(?:please|hey|ok(?:ay)?|and)[,\s]+/i, "");
  const did = text.match(/^(?:i(?:'ve| have)? )?(?:just |already )?(?:finished|completed|done with|did|bought|paid(?: for)?) (?:the |my )?(.+)$/i) ?? text.match(/^(?:the )?(.+?) (?:is|are) (?:done|finished|complete|completed|bought|paid)$/i);
  if (did) return `tick off ${did[1]}`;
  const moved = text.match(/^(?:move|reschedule|postpone|push|shift|rename|edit|correct|update|change) (.+)$/i);
  // "Reschedule the dentist for Friday": the new day comes after another word.
  return moved ? `change ${moved[1].replace(/ (?:for|until|till|on)(?= (?:next |this |the )?\w+(?: \d+\w*)?$)/i, " to")}` : text;
}

// ---- adding ------------------------------------------------------------------------------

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
const tidy = (s: string, cut = false) => {
  const t = s.replace(/\s+/g, " ").replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "");
  return cap(cut ? t.replace(/(?:,?\s+(?:and|by|on|for|at|due|it's|is|with))+$/i, "").trim() : t);
};
const titleLeft = (c: { values: object; rest: string }) => {
  const cut = Object.keys(c.values).length > 0;
  return tidy(cut ? spokenTitle(c.rest).replace(/^(?:on|for) (?:an? |the )?/i, "") : c.rest, cut);
};

/** What the words say outright: days, options named with their field, amounts of money. */
function clearParts(said: string, t: AppTable, missing: AppField[]): { values: Record<string, Value>; rest: string } {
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

async function addSpoken(app: MiniApp, said: string, deps: TalkDeps): Promise<TalkResult> {
  const { store } = deps;
  const lower = said.toLowerCase();
  const t = app.tables.find((x) => app.tables.length > 1 && (lower.includes(x.name) || lower.includes(x.name.replace(/s$/, "")))) ?? app.tables[0];
  const title = titleOf(t);
  const short = shortFor(deps);
  const spoken = spokenTitle(said);
  // "Gym every Monday and Thursday" is two entries, each coming back every week.
  const days = todoOf(t)?.repeat && spoken.match(/\b(?:every|each) ((?:mon|tues|wednes|thurs|fri|satur|sun)days?(?:(?:,? and |, )(?:mon|tues|wednes|thurs|fri|satur|sun)days?)+)/i);
  if (title && days) {
    const each = days[1].split(/,? and |, /i).map((d) => clearParts(spoken.replace(days[0], `every ${d}`), t, t.fields));
    const rows = await addRows(app, t, each.map((c) => ({ ...c.values, [title.name]: titleLeft(c) })), store);
    return { text: `Added ${nameOf(t, rows[0])}, every ${days[1]}.`, undo: undoOf(app, t, rows, store) };
  }
  // "Add a task" and nothing else: ask what.
  let clear = clearParts(spoken, t, t.fields);
  let values = clear.values;
  let name = titleLeft(clear);

  if (title && !name && Object.keys(values).length === 0) {
    const what = await deps.ask({ text: questionFor(t, title, app, store).text, options: [] });
    if (what === null || giveUp(what)) return { text: "Nothing was added." };
    clear = clearParts(spokenTitle(what), t, t.fields);
    values = clear.values;
    name = titleLeft(clear);
    if (!name) return { text: "Nothing was added." };
  }

  const items = title && Object.keys(values).length === 0 && !/\d/.test(name) ? await severalIn(name, deps) : [];
  if (title && items.length > 1) {
    const rows = await addRows(app, t, items.map((item) => ({ [title.name]: cap(item) })), store);
    return { text: `Added ${list(items)}.`, undo: undoOf(app, t, rows, store) };
  }

  const texts = t.fields.filter((f) => f.type === "text");
  const open = t.fields.filter((f) => isNumeric(f) && values[f.name] === undefined);
  const simple = !!title && texts.length === 1 && wordsOf(name).length <= 8 && !(open.length > 0 && /\d/.test(name));
  if (simple) values[title.name] = name;
  else {
    deps.onStatus?.("Working out what to add");
    const read = await readEntry(said, t, short).catch(() => null);
    for (const f of t.fields) {
      // The day is only kept when it was said: here it can be asked for.
      if (values[f.name] !== undefined || f.type === "date" || f.type === "time" || f.type === "yesno") continue;
      const v = read?.[f.name];
      if (v !== undefined && v !== null && v !== "") values[f.name] = v as Value;
    }
    if (title && !values[title.name] && name) values[title.name] = name;
    else if (title && values[title.name]) values[title.name] = titleLeft(clearParts(spokenTitle(String(values[title.name])), t, t.fields.filter((f) => f.type === "date"))) || name;
  }
  if (Object.values(values).every((v) => v === null || v === undefined)) return { text: `I couldn't find anything to add in that. ${app.name} keeps ${list(t.fields.map((f) => f.name))}.` };

  // Stored at once, so nothing is lost if the user leaves; the answers are added to it.
  const row = await addRow(app, t, { ...todayFor(t), ...values }, store);
  const undo = undoOf(app, t, [row], store);
  const end = await askMissing(app, t, row, deps);
  if (end === "cancel") {
    await undo();
    return { text: "Taken back. Nothing was added." };
  }
  const now = store.dataOf(app.id).rows[t.name]?.find((r) => r.id === row.id) ?? row;
  return { text: `Added ${nameOf(t, now)}.${detail(app, t, now)}`, undo };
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
/** Adds what was typed in one go, without asking anything: "call mom tomorrow at 3pm". For today when no day is named. */
export async function addTask(store: MiniAppStore, said: string, to?: MiniApp): Promise<{ app: MiniApp; table: AppTable; row: Row; text: string } | null> {
  const text = said.replace(/\s+/g, " ").trim().slice(0, 500);
  if (!text) return null;
  const app = to ?? (await taskList(store));
  const t = app.tables.find((x) => todoOf(x));
  const title = t && titleOf(t);
  if (!t || !title) return null;
  const clear = clearParts(spokenTitle(text), t, t.fields);
  const row = await addRow(app, t, { [todoOf(t)!.due.name]: localDate(), ...clear.values, [title.name]: titleLeft(clear) || cap(text) }, store);
  return { app, table: t, row, text: detail(app, t, row).trim() };
}

/** What someone logs without naming a day is about today; for something ahead, the day is asked. */
const todayFor = (t: AppTable): Record<string, Value> => Object.fromEntries(t.fields.filter((f) => f.type === "date" && !isAhead(t, f)).map((f) => [f.name, localDate()]));
const addRow = async (app: MiniApp, t: AppTable, values: Record<string, unknown>, store: MiniAppStore) => (await store.handle(app.id, { op: "add", table: t.name, values }))!;
/** Lists show the newest first, so the last one goes in first: that keeps their order. */
async function addRows(app: MiniApp, t: AppTable, all: Record<string, Value>[], store: MiniAppStore): Promise<Row[]> {
  const rows: Row[] = [];
  const now = Date.now();
  for (let i = all.length - 1; i >= 0; i--) rows.unshift((await store.handle(app.id, { op: "add", table: t.name, values: { ...todayFor(t), ...all[i] }, id: newId("row"), at: now - i }))!);
  return rows;
}
const undoOf = (app: MiniApp, t: AppTable, rows: Row[], store: MiniAppStore) => async () => {
  // One may have been deleted by hand meanwhile.
  for (const r of rows) await store.handle(app.id, { op: "remove", table: t.name, row: r.id }).catch(() => {});
};
function detail(app: MiniApp, t: AppTable, r: Row): string {
  const rest = t.fields.filter((f) => f !== titleOf(t) && f.type !== "yesno" && r[f.name] !== null && r[f.name] !== undefined && r[f.name] !== "");
  return rest.length ? `\n${rest.map((f) => `${cap(f.name)}: ${sayValue(app, f, r[f.name])}`).join("\n")}` : "";
}
function sayValue(app: MiniApp, f: AppField, v: Value): string {
  if (f.type === "money") return `${app.currency ?? ""}${Number.isInteger(v) ? v : Number(v).toFixed(2)}`;
  if (f.type === "time") return timeText(v, clockHere());
  const m = f.type === "date" && String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(v);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const days = Math.round((d.getTime() - new Date(new Date().setHours(0, 0, 0, 0)).getTime()) / 86_400_000);
  return days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : `${"Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ")[d.getDay()]}, ${"January February March April May June July August September October November December".split(" ")[d.getMonth()]} ${d.getDate()}`;
}

/** "Milk, eggs and bread" are three things. "Mac and cheese" may be one: that's asked. */
async function severalIn(name: string, deps: TalkDeps): Promise<string[]> {
  if (!/,|\band\b|&/i.test(name)) return [];
  const parts = name.split(/\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 12 || parts.some((p) => wordsOf(p).length > 5)) return [];
  if (name.includes(",") && parts.every((p) => wordsOf(p).length <= 3)) return parts;
  const apart = `${parts.length} separate`;
  const said = await deps.ask({ text: `${name}: one entry, or ${parts.length}?`, options: ["One", apart] });
  return said && (said === apart || /\b(two|three|separate|separately|both|split|different|apart|[2-9])\b/i.test(said)) ? parts : [];
}

// ---- asking ------------------------------------------------------------------------------

function questionFor(t: AppTable, f: AppField, app: MiniApp, store: MiniAppStore): TalkQuestion {
  const n = f.name;
  if (f.type === "date") return { text: /\b(due|deadline)\b/.test(n) ? "When is it due?" : isAhead(t, f) ? (/^(date|day|when)$/.test(n) ? "What day is it?" : `${cap(n)}: which day?`) : "Which day was it?", options: isAhead(t, f) ? ["Today", "Tomorrow", "Next week"] : ["Today", "Yesterday"] };
  if (f.type === "time") return { text: todoOf(t)?.time === f ? "What time should I remind you?" : `${cap(n)}: what time?`, options: ["09:00", "12:00", "18:00"].map((x) => timeText(x, clockHere())) };
  if (f.type === "choice") return { text: `Which ${n}?`, options: f.options!.slice(0, 8) };
  if (f.type === "yesno") return { text: `${cap(n)}?`, options: ["Yes", "No"] };
  if (f.type === "money") return { text: /^(price|cost|amount|paid|total)$/.test(n) ? "How much is it?" : `How much is the ${n}?`, options: [] };
  if (f.type === "number") return { text: /^(minutes|hours|days|people|sets|reps|pages|steps|calories|glasses|miles)$/.test(n) ? `How many ${n}?` : `What's the ${n}?`, options: [] };
  if (f.type === "long" || /^(notes?|comments?|details?|description)$/.test(n)) return { text: /s$/.test(n) ? `Any ${n}?` : `Any ${n} to add?`, options: [] };
  // What was entered before, most often first.
  const counts = new Map<string, number>();
  if (f !== titleOf(t)) for (const r of store.dataOf(app.id).rows[t.name] ?? []) if (r[n] && String(r[n]).length <= 30) counts.set(String(r[n]), (counts.get(String(r[n])) ?? 0) + 1);
  return { text: f === titleOf(t) && tickOf(t) ? "What should I add?" : `What's the ${n}?`, options: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([v]) => v) };
}

const NOTHING = /^(?:skip(?: (?:it|that|this))?|no(?:pe|ne|thing)?|no thanks?(?: you)?|not (?:really|sure|yet|now)|i don'?t know|doesn'?t matter|whatever|pass|leave it(?: empty)?|no .{0,20}(?:date|deadline|notes?|priority|category))$/i;
const STOP = /^(?:(?:no,? )?that'?s (?:all|it|everything|fine)|that is all|done|finish(?:ed)?|stop|enough|save(?: it)?|just save it|nothing else|i'?m done)$/i;
const CANCEL = /^(?:cancel(?: (?:it|that|this))?|never ?mind|forget (?:it|that)|undo(?: (?:it|that))?|delete (?:it|that|this)|scratch that)$/i;
const bare = (s: string) => s.replace(/[.!,\s]+$/, "").trim();
const giveUp = (s: string) => [NOTHING, STOP, CANCEL].some((re) => re.test(bare(s)));

/** An answer as the field wants it; undefined when it can't be read. */
function readAnswer(t: AppTable, f: AppField, said: string): Value | undefined {
  const text = bare(said);
  try {
    if (f.type === "date") return dateIn(text, isAhead(t, f))?.date;
    if (f.type === "time") return clockOf(text) ?? timeIn(/^\d{1,2}$/.test(text) ? `at ${text}` : text)?.time;
    if (isNumeric(f)) return numberIn(text) ?? undefined;
    if (f.type === "yesno") return /^(yes|yeah|yep|sure|true|done|it is)\b/i.test(text) ? true : /^(no|nope|not)\b/i.test(text) ? false : undefined;
    if (f.type === "choice") {
      const told = wordsOf(text).join(" ");
      const hits = f.options!.filter((o) => ` ${told} `.includes(` ${wordsOf(o).join(" ")} `));
      return hits.sort((a, b) => b.length - a.length)[0] ?? f.options!.find((o) => wordsOf(o).some((w) => w.length > 3 && wordsOf(text).includes(w)));
    }
    return coerce(f, cap(text.replace(/^(?:it'?s |its |it is |that'?s |the \w+ is |make it |say )/i, "")));
  } catch {
    return undefined;
  }
}

/** Asks for the empty fields one by one and stores each answer right away. */
async function askMissing(app: MiniApp, t: AppTable, row: Row, deps: TalkDeps): Promise<"done" | "cancel"> {
  const empty = (f: AppField) => (([v]) => v === null || v === undefined || v === "")([deps.store.dataOf(app.id).rows[t.name]?.find((r) => r.id === row.id)?.[f.name]]);
  const rank = (f: AppField) => (f === titleOf(t) ? 0 : f.type === "long" ? 2 : 1);
  const asked = new Set<string>();
  while (asked.size < MOST_QUESTIONS) {
    // Most things don't repeat, and without a day there is nothing to be reminded of.
    const todo = todoOf(t);
    const f = t.fields.filter((x) => x.type !== "yesno" && x !== todo?.repeat && !(x === todo?.time && empty(todo.due)) && !asked.has(x.name) && empty(x)).sort((a, b) => rank(a) - rank(b))[0];
    if (!f) break;
    asked.add(f.name);
    const q = questionFor(t, f, app, deps.store);
    // The name first, so it's clear what the questions are about.
    const about = asked.size === 1 && !empty(titleOf(t) ?? f) ? `Added ${nameOf(t, deps.store.dataOf(app.id).rows[t.name].find((r) => r.id === row.id) ?? row)}. ` : "";
    let text = `${about}${q.text}`;
    for (let tries = 0; tries < 2; tries++) {
      const said = await deps.ask({ text, options: [...q.options, SKIP, ENOUGH] });
      if (said === null || STOP.test(bare(said)) || said === ENOUGH) return "done";
      if (CANCEL.test(bare(said))) return "cancel";
      if (NOTHING.test(bare(said))) break;
      const values = await fromAnswer(app, t, f, said, t.fields.filter((x) => x.type !== "yesno" && empty(x)), deps);
      if (Object.keys(values).length > 0) {
        // Gone meanwhile, deleted in the widget: nothing more to ask.
        if (!(await deps.store.handle(app.id, { op: "update", table: t.name, row: row.id, values }).catch(() => null))) return "done";
      }
      if (f.name in values) break;
      text = f.type === "time" ? "I didn't get the time. Say it like “9 AM” or “9:30”." : f.type === "date" ? "I didn't get the day. Say it like “tomorrow”, “Friday” or “January 5”." : f.type === "choice" ? `I know these: ${list(f.options!)}. Which one?` : `I didn't get a number. ${q.text}`;
    }
  }
  return "done";
}

/** The field asked for, and anything else the answer says outright: "Friday, high priority". */
async function fromAnswer(app: MiniApp, t: AppTable, f: AppField, said: string, missing: AppField[], deps: TalkDeps): Promise<Record<string, Value>> {
  const typed = f.type === "text" || f.type === "long";
  const more = typed ? {} : clearParts(said, t, missing.filter((x) => x !== f)).values;
  const value = readAnswer(t, f, said);
  if (value !== undefined && value !== null) return { ...more, [f.name]: value };
  if (typed) return more;
  deps.onStatus?.("Thinking");
  const read = await readEntry(`${f.name}: ${said}`, { name: t.name, fields: [f] }, shortFor(deps)).catch(() => null);
  const v = read?.[f.name];
  // For days, that falls back to today when it finds none.
  return v === undefined || v === null || (f.type === "date" && v === localDate()) ? more : { ...more, [f.name]: v as Value };
}

/** Changes an entry when it isn't clear yet what about it. */
async function changeEntry(app: MiniApp, t: AppTable, r: Row, said: string, deps: TalkDeps): Promise<string | null> {
  const name = nameOf(t, r);
  const put = async (values: Record<string, Value>) => {
    const row = await deps.store.handle(app.id, { op: "update", table: t.name, row: r.id, values });
    return `Changed ${nameOf(t, row!)}.${detail(app, t, row!)}`;
  };
  const own = wordsOf(name);
  const now = clearParts(said.split(" ").filter((w) => !own.includes(wordsOf(w)[0])).join(" "), t, t.fields).values;
  if (Object.keys(now).length > 0) return put(now);
  const fields = t.fields.filter((f) => f.type !== "yesno");
  const what = await deps.ask({ text: `What should change about ${name}?`, options: fields.map((f) => cap(f.name)) });
  if (what === null || giveUp(what)) return "Nothing was changed.";
  const given = clearParts(what, t, t.fields).values;
  if (Object.keys(given).length > 0) return put(given);
  const f = fields.find((x) => ` ${wordsOf(what).join(" ")} `.includes(` ${wordsOf(x.name).join(" ")} `)) ?? fields.find((x) => x.type === "choice" && readAnswer(t, x, what));
  if (!f) return `I didn't get that. ${app.name} keeps ${list(fields.map((x) => x.name))}.`;
  const direct = f.type === "choice" ? readAnswer(t, f, what) : undefined;
  if (direct) return put({ [f.name]: direct });
  const q = questionFor(t, f, app, deps.store);
  const to = await deps.ask({ text: `What's the new ${f.name}?`, options: q.options });
  if (to === null || giveUp(to)) return "Nothing was changed.";
  const values = await fromAnswer(app, t, f, to, [f], deps);
  return f.name in values ? put(values) : `I didn't get that, so ${name} stays as it was.`;
}

// ---- answers and tasks -------------------------------------------------------------------

/** What's in the app, cut to a share of what the model can read. */
function contents(app: MiniApp, store: MiniAppStore, chars: number): string {
  return app.tables
    .map((t) => {
      const rows = store.dataOf(app.id).rows[t.name] ?? [];
      let n = 60;
      while (n > 3 && tableText(t, rows, n).length > chars / app.tables.length) n = Math.floor(n / 2);
      return tableText(t, rows, n);
    })
    .join("\n\n");
}
/** What is coming up, worked out here: small models can't compare days. */
function comingUp(app: MiniApp, store: MiniAppStore): string {
  const out: string[] = [];
  const now = new Date();
  const at = (n: number) => localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  const toSunday = (7 - now.getDay()) % 7;
  const spans: [string, string, string][] = [["overdue", "0", at(-1)], ["today", at(0), at(0)], ["tomorrow", at(1), at(1)], ["later this week", at(2), at(toSunday)], ["next week", at(toSunday + 1), at(toSunday + 7)], ["after that", at(toSunday + 8), "9"]];
  for (const t of app.tables) {
    const f = t.fields.find((x) => x.type === "date" && isAhead(t, x));
    if (!f) continue;
    const open = (store.dataOf(app.id).rows[t.name] ?? []).filter((r) => !(tickOf(t) && r[tickOf(t)!.name]));
    for (const [label, from, to] of spans) {
      const some = open.filter((r) => r[f.name] && String(r[f.name]) >= from && String(r[f.name]) <= to);
      out.push(`${cap(t.name)}, ${f.name} ${label}: ${some.length ? some.slice(0, 15).map((r) => `${nameOf(t, r)} (${sayValue(app, f, r[f.name])})`).join("; ") : "none"}`);
    }
    const none = open.filter((r) => !r[f.name]);
    if (none.length) out.push(`${cap(t.name)}, no ${f.name} set: ${none.slice(0, 15).map((r) => nameOf(t, r)).join("; ")}`);
  }
  return out.length ? `\n\nNot done yet:\n${out.join("\n")}` : "";
}
const roomIn = (deps: TalkDeps) => Math.min(24_000, deps.contextTokens * 1.4);

async function answer(app: MiniApp, request: string, deps: TalkDeps, found = ""): Promise<string> {
  deps.onStatus?.("Looking it up");
  const reply = await deps.generate({
    system:
      `You help the user with their app "${app.name}". Reply in one to four short plain sentences or lines, without formatting: it is shown in a small box on their phone. ` +
      `Answer from what is stored in the app${found ? " and what was found" : ""}. The sums are already worked out: use them. If something isn't there, say so. Don't offer to change anything.\n\n` +
      `Stored in the app:\n${contents(app, deps.store, roomIn(deps))}${comingUp(app, deps.store)}${found ? `\n\nFound for this:\n${clipMiddle(found, roomIn(deps))}` : ""}`,
    messages: [{ role: "user", content: `${request}${deps.noThink ? " /no_think" : ""}` }],
    maxTokens: 350,
    temperature: 0.2,
  });
  return plain(reply).replace(/\*\*|^#+ /gm, "").trim() || "I have no answer to that.";
}

const MOST_ENTRIES = 12;
const WEEK = (now = new Date()) => Array.from({ length: 8 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)).map((d, i) => `${i === 0 ? "today, " : i === 1 ? "tomorrow, " : ""}${d.toLocaleDateString("en", { weekday: "long" })} = ${localDate(d)}`).join("; ");

/** Does the task behind one of an app's buttons. */
export async function runAppButton(id: string, button: AppButton, deps: TalkDeps): Promise<TalkResult> {
  const { store } = deps;
  await store.ready;
  const app = store.get(id);
  if (!app) return { text: "This app was deleted." };
  let request = button.ask;
  if (button.first?.trim()) {
    const said = await deps.ask({ text: button.first.trim(), options: [SKIP] });
    if (said === null || CANCEL.test(bare(said))) return { text: "Nothing was done." };
    if (!NOTHING.test(bare(said))) request += `\n${button.first.trim()} ${bare(said)}`;
  }
  deps.onStatus?.("Working on it");
  const found = deps.look ? await deps.look(request) : "";
  if (button.gives === "answer" || app.tables.length === 0) return { text: app.tables.length === 0 && found ? found : await answer(app, request, deps, found) };

  const lower = request.toLowerCase();
  const t = app.tables.find((x) => lower.includes(x.name)) ?? app.tables[0];
  const kept = store.dataOf(id).rows[t.name] ?? [];
  const made = deps.small && titleOf(t)?.type === "text" ? await listedEntries(app, t, request, kept, found, deps) : await wholeEntries(app, t, request, kept, found, deps);
  const fresh: Record<string, Value>[] = [];
  const seen = new Set(kept.filter((r) => !(tickOf(t) && r[tickOf(t)!.name])).map((r) => nameOf(t, r).toLowerCase()));
  for (const values of made) {
    const name = nameOf(t, values).toLowerCase();
    if (fresh.length >= MOST_ENTRIES || (titleOf(t) && (name === "it" || seen.has(name)))) continue;
    seen.add(name);
    fresh.push(values);
  }
  const rows = await addRows(app, t, fresh, store);
  if (rows.length === 0) return { text: `I couldn't come up with anything new for ${app.name}. Try describing the task in more detail.` };
  return {
    text: `Added ${rows.length} to ${app.name}:\n${rows.map((r) => `• ${nameOf(t, r)}${(([d]) => (d ? ` (${sayValue(app, d, r[d.name])})` : ""))([t.fields.find((f) => f.type === "date" && r[f.name])])}`).join("\n")}`,
    undo: undoOf(app, t, rows, store),
  };
}

/** Every field at once, for models that can. */
async function wholeEntries(app: MiniApp, t: AppTable, request: string, kept: Row[], found: string, deps: TalkDeps): Promise<Record<string, Value>[]> {
  const fields = t.fields.filter((f) => f.type !== "yesno" && f.type !== "time" && f !== todoOf(t)?.repeat);
  const value = (f: AppField) => (f.type === "choice" ? `(${f.options!.map((o) => JSON.stringify(o)).join(" | ")})` : isNumeric(f) ? '("-" | num)' : f.type === "date" ? '("-" | day)' : '("-" | words)');
  // The first line can't be left out, so every entry says something.
  const line = (f: AppField, i: number) => `"${f.name}: " ${i === fields.indexOf(titleOf(t) ?? fields[0]) && (f.type === "text" || f.type === "long") ? "words" : value(f)} "\\n"`;
  const grammar = `root ::= entry{1,${MOST_ENTRIES}}\nentry ::= ${fields.map(line).join(" ")} "\\n"\nnum ::= [0-9]{1,7} ("." [0-9]{1,2})?\nday ::= "20" [0-9]{2} "-" [0-1] [0-9] "-" [0-3] [0-9]\nwords ::= [^\\n-] [^\\n]{0,90}\n`;
  const reply = plain(
    await shortFor(deps)(
      `You add entries to the user's app "${app.name}". Do the user's task and write only the new entries: each field on its own line as "field: value", and an empty line after each entry. ` +
        `Write - where nothing fits. Every entry must be different and useful, and none may be there already. At most ${MOST_ENTRIES}; if the user says how many, write exactly that many.\n` +
        `Days: ${WEEK()}.\nFields: ${describeTable({ ...t, fields })}\nEach entry has this form:\n${fields.map((f) => `${f.name}: value`).join("\n")}` +
        `${kept.length ? `\n\nThere already:\n${clipMiddle(kept.slice(-40).map((r) => `- ${rowText(t, r)}`).join("\n"), roomIn(deps) / 2)}` : ""}${found ? `\n\nFound for this task; use it:\n${clipMiddle(found, roomIn(deps))}` : ""}`,
      `Task: ${request}`,
      grammar,
      900,
      0.3,
    ),
  );
  return readEntries(reply, fields);
}

/** For small models, which echo a form and make up what goes in it: they write a plain list, and the rest is worked out from the words. */
async function listedEntries(app: MiniApp, t: AppTable, request: string, kept: Row[], found: string, deps: TalkDeps): Promise<Record<string, Value>[]> {
  const short = shortFor(deps);
  const title = titleOf(t)!;
  const amount = t.fields.find(isNumeric);
  const wanted = [...request.matchAll(/\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\b(?! ?(?:minutes?|hours?|days?|weeks?|people|persons?|kids|%|dollars|euros|[.:]\d))/gi)].map((m) => numberIn(m[0])!).find((n) => n >= 2 && n <= MOST_ENTRIES);
  // "rent 1200 and internet 45": the numbers are amounts, not how many.
  const count = amount && /\d{3}|[$€£]/.test(request) ? undefined : wanted;
  const reply = plain(
    await short(
      `You write the new entries for the user's list "${app.name}". Do the task yourself and give the results, as a numbered list of short, concrete entries. Never repeat the task itself.${amount ? ` Put the ${amount.name} at the end of an entry if the user gave one.` : ""}\n\n` +
        `Example task: Get me ready for a camping trip\n1. Pack the tent\n2. Buy gas for the stove\n3. Check the weather\n4. Charge the lamp\n\nExample task: 3 quick lunches\n1. Tuna wrap\n2. Tomato soup with toast\n3. Egg fried rice` +
        `${kept.length ? `\n\nOn the list already, don't repeat them: ${clipMiddle(kept.slice(-25).map((r) => nameOf(t, r)).join("; "), 1200)}` : ""}${found ? `\n\nFound for this task; use it:\n${clipMiddle(found, roomIn(deps))}` : ""}`,
      `Task: ${request}${count ? `\nWrite exactly ${count} entries.` : ""}`,
      count ? `root ::= ${Array.from({ length: count }, (_, i) => `"${i + 1}. " words "\n"`).join(" ")}\nwords ::= [^\\n0-9] [^\\n]{1,70}\n` : `root ::= (num words "\n"){1,${MOST_ENTRIES}}\nnum ::= [0-9]{1,2} ". "\nwords ::= [^\\n0-9] [^\\n]{1,70}\n`,
      400,
      0.3,
    ),
  );
  const day = t.fields.find((f) => f.type === "date");
  const daily = /\b(per|each|every|a) (day|night|evening|morning)\b|\bdaily\b/i.test(request);
  const all = day && !daily ? dateIn(request, isAhead(t, day))?.date : undefined;
  const out: Record<string, Value>[] = [];
  for (const line of reply.split("\n")) {
    const text = line.replace(/^\s*(?:\d+[.)]|[-*•])\s*|\*\*/g, "").trim();
    if (!text || (wordsOf(text).length > 5 && request.toLowerCase().includes(text.toLowerCase().replace(/[.\s]+$/, "")))) continue;
    const { values, rest } = clearParts(text, t, t.fields.filter((f) => f.type !== "choice"));
    let name = rest;
    const n = amount && values[amount.name] === undefined ? rest.match(/[\s:(–-]+\$?(\d[\d,.]*)\)?$/) : null;
    if (amount && n) (values[amount.name] = numberIn(n[1])), (name = rest.slice(0, n.index));
    if (day && values[day.name] === undefined) {
      if (daily) values[day.name] = localDate(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + out.length));
      else if (all) values[day.name] = all;
    }
    out.push({ ...values, [title.name]: tidy(name, true) || cap(text) });
  }
  // Kinds of things can be told from their name; how important they are is the user's to say.
  for (const f of t.fields.filter((x) => x.type === "choice" && !/repeat|priority|status|importan|urgen|state|stage/.test(x.name)).slice(0, 1)) {
    if (out.length === 0) break;
    const picked = plain(
      await short(`Choose the ${f.name} of each entry. The choices: ${f.options!.join(", ")}. Answer with the entry's number and the choice.`, out.map((r, i) => `${i + 1}. ${r[title.name]}`).join("\n"), `root ::= ${out.map((_, i) => `"${i + 1}. " o "\n"`).join(" ")}\no ::= ${f.options!.map((o) => JSON.stringify(o)).join(" | ")}\n`, 160),
    );
    out.forEach((r, i) => {
      const o = picked.match(new RegExp(`^${i + 1}[.:)]\\s*(.+)$`, "m"))?.[1];
      const hit = o && f.options!.find((x) => x.toLowerCase() === o.trim().toLowerCase());
      if (hit) r[f.name] = hit;
    });
  }
  return out;
}

/** Buttons to start from, by what the app keeps. */
export function buttonIdeas(app: Pick<MiniApp, "tables" | "help">): Omit<AppButton, "id">[] {
  const ideas: Omit<AppButton, "id">[] = [];
  const t = app.tables[0];
  if (!t) return [{ name: "Explain", ask: "Explain in a few lines how to use this app well.", gives: "answer" }];
  if (tickOf(t)) {
    ideas.push({ name: "What's next?", ask: "Tell me which open ones to do first today, at most three, and why in a few words each.", gives: "answer" });
    ideas.push({ name: "Plan a job", ask: "Break the job into small steps in the right order and add each step.", first: "What's the job?", gives: "entries" });
  }
  if (t.fields.some((f) => f.type === "money")) {
    ideas.push({ name: "Where did it go?", ask: "Tell me what the most money went to, and the total.", gives: "answer" });
    ideas.push({ name: "Several at once", ask: "Add each of these with its amount.", first: "What did you buy, and for how much?", gives: "entries" });
  }
  if (!tickOf(t)) ideas.push({ name: "Sum it up", ask: "Sum up the latest entries in two or three lines and point out what stands out.", gives: "answer" });
  ideas.push({ name: "Suggest some", ask: "Suggest five new entries that fit with what is there already, and add them.", gives: "entries" });
  const has = new Set((app.help?.buttons ?? []).map((b) => b.name));
  return ideas.filter((i) => !has.has(i.name));
}

/** Entries written as "field: value" lines; a field that comes round again starts the next one. */
export function readEntries(text: string, fields: AppField[]): Record<string, Value>[] {
  const out: Record<string, Value>[] = [];
  let now: Record<string, Value> = {};
  const seen = new Set<string>();
  const next = () => {
    if (Object.values(now).some((v) => v !== null)) out.push(now);
    now = {};
    seen.clear();
  };
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^[\s*>•-]+|\*\*/g, "").replace(/^\d+[.)]\s+/, "").trim();
    const f = fields.filter((x) => line.toLowerCase().startsWith(`${x.name}:`)).sort((a, b) => b.name.length - a.name.length)[0];
    if (!f) {
      if (!line && seen.size > 0) next();
      continue;
    }
    if (seen.has(f.name)) next();
    seen.add(f.name);
    const value = line.slice(f.name.length + 1).trim();
    try {
      now[f.name] = /^[-–—]?$/.test(value) ? null : coerce(f, f.type === "date" ? (value.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null) : value);
    } catch {
      now[f.name] = null;
    }
  }
  next();
  return out;
}

// ---- the agent behind it -----------------------------------------------------------------

/** Whether an agent works on the user's own devices, so an app's entries stay there. */
export const helpsAtHome = (agent: Agent, data: Pick<RoutineData, "providers"> & Partial<Pick<RoutineData, "runMode" | "server">>) => staysHome([agent], data.providers, data.runMode === "server" ? data.server?.url : undefined);

/** Who helps in an app: the agent chosen for it, or else one that runs on the user's own devices. Null: the user has to choose. */
export function helperFor(app: Pick<MiniApp, "help">, data: Pick<RoutineData, "agents" | "providers"> & Partial<Pick<RoutineData, "runMode" | "server">>): Agent | null {
  const chosen = data.agents.find((a) => a.id === app.help?.agentId);
  if (chosen) return chosen;
  const able = data.agents.filter((a) => data.providers.some((p) => p.id === a.provider));
  return able.find((a) => helpsAtHome(a, data)) ?? null;
}

const LOOK = "Find out what the task needs and report it in short lines: names, days, times and numbers. Nobody can answer you now, so don't ask questions. Don't say what you would add; someone else does that.";

/** Lets an agent talk to the user and do tasks, with the model it has. */
export function helperDeps(
  agent: Agent,
  data: RoutineData,
  o: { store: MiniAppStore; fetch: FetchLike; runOptions?: RunOptions; signal: AbortSignal; ask: TalkDeps["ask"]; onStatus?(text: string): void },
): TalkDeps {
  const provider = data.providers.find((p) => p.id === agent.provider);
  const server = data.runMode === "server";
  const home = helpsAtHome(agent, data);
  const memories: Memory[] | undefined = home || data.memoryPrefs?.online ? data.memories : undefined;
  /** One turn of the agent as in a chat, with whatever it may use. */
  const turn = async (who: Agent, history: ChatMessage[], known?: Memory[]) => {
    const request: RunRequest = { agents: [who], providers: data.providers.filter((p) => p.id === who.provider), crew: { agentIds: [who.id], mode: "parallel", rounds: 1, noQuestions: true }, history, memories: known };
    let messages: ChatMessage[] = [];
    let failure = "";
    const onEvent = (e: Parameters<typeof applyRunEvent>[1]) => {
      if (e.type === "error") failure = e.message;
      if (e.type === "status") o.onStatus?.(e.text);
      if (e.type === "search") o.onStatus?.(`Searching for “${e.query}”`);
      messages = applyRunEvent(messages, e);
    };
    if (server) await runOnServer(o.fetch, data.server, request, onEvent, o.signal);
    else await runCrew(request, onEvent, o.signal, o.fetch, o.runOptions);
    const text = messages.map((m) => m.text.trim()).filter(Boolean).pop() ?? "";
    if (!text && failure) throw new Error(failure);
    return text;
  };
  const says = (role: "user" | "agent", text: string): ChatMessage => ({ id: newId("msg"), role, text, createdAt: Date.now(), ...(role === "agent" && { agentId: agent.id, agentName: agent.name }) });
  const small = isStepwise(provider);
  const direct: Generate | null = server ? null : soloGenerate(agent, provider, o.fetch, o.signal, (s) => o.onStatus?.(s), o.runOptions?.local);
  const looks = agent.webSearch || (agent.connectors ?? []).some((c) => c !== "built");
  return {
    store: o.store,
    ask: o.ask,
    onStatus: o.onStatus,
    noThink: /qwen3/i.test(agent.model),
    small,
    contextTokens: roomFor(provider, o.runOptions?.local).contextTokens,
    generate: async (req) =>
      direct
        ? // Bigger models may think first, and some take no temperature.
          (await direct(small ? req : { ...req, maxTokens: undefined, temperature: undefined, grammar: undefined })).text
        : turn({ ...agent, systemPrompt: req.system, webSearch: false, scout: false, connectors: [] }, req.messages.map((m) => says(m.role === "user" ? "user" : "agent", m.content))),
    ...(looks && { look: (request: string) => turn({ ...agent, systemPrompt: `${agent.systemPrompt}\n\n${LOOK}` }, [says("user", request)], memories) }),
  };
}
