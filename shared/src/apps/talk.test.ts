import assert from "node:assert/strict";
import { test } from "node:test";
import type { GenerateRequest } from "../engine/scout";
import { makeApp, localDate, type AppButton, type MiniApp } from "./spec";
import { MiniAppStore } from "./store";
import { helperFor, readEntries, runAppButton, talkToApp, type TalkQuestion } from "./talk";
import { spokenTitle } from "./tasks";
import { dateIn, numberIn } from "./when";

const SAT = new Date(2026, 11, 26, 15, 0); // a Saturday
const day = (n: number) => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + n));

const todo = () => makeApp({ name: "To-do", tables: [{ name: "tasks", fields: [{ name: "task", type: "text" }, { name: "due", type: "date" }, { name: "priority", type: "choice", options: ["High", "Medium", "Low"] }, { name: "notes", type: "long" }, { name: "done", type: "yesno" }] }] }).app;
const spending = () => makeApp({ name: "Spending", currency: "$", tables: [{ name: "expenses", fields: [{ name: "what", type: "text" }, { name: "amount", type: "money" }, { name: "category", type: "choice", options: ["Food", "Travel"] }, { name: "date", type: "date" }] }] }).app;

/** An app someone talks to, giving these answers; `null` closes the box. */
async function talk(app: MiniApp, rows: Record<string, unknown>[] = [], replies: string[] = []) {
  const m = new Map<string, string>();
  const store = new MiniAppStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) });
  await store.save(app);
  for (const values of rows) await store.handle(app.id, { op: "add", table: app.tables[0].name, values });
  const asked: TalkQuestion[] = [];
  const prompts: GenerateRequest[] = [];
  const deps = (answers: (string | null)[]) => ({
    store,
    noThink: false,
    contextTokens: 4096,
    generate: async (r: GenerateRequest) => (prompts.push(r), replies.shift() ?? "-"),
    ask: async (q: TalkQuestion) => (asked.push(q), answers.length ? answers.shift()! : null),
  });
  return {
    store,
    asked,
    prompts,
    say: (text: string, ...answers: (string | null)[]) => talkToApp(app.id, text, deps(answers)),
    button: (b: Partial<AppButton>, ...answers: (string | null)[]) => runAppButton(app.id, { id: "b", name: "B", ask: "", gives: "entries", ...b }, answers[0] === "small" ? { ...deps(answers.slice(1)), small: true } : deps(answers)),
    rows: () => (store.dataOf(app.id).rows[app.tables[0].name] ?? []).map(({ id: _i, at: _a, ...r }) => r),
  };
}

test("days as people say them", () => {
  const ahead = (s: string) => dateIn(s, true, SAT);
  for (const [said, date, rest] of [
    ["call the dentist tomorrow", "2026-12-27", "call the dentist"],
    ["pay rent by next Friday", "2027-01-01", "pay rent"],
    ["party on saturday", "2027-01-02", "party"],
    ["friday", "2027-01-01", ""],
    ["renew passport in two weeks", "2027-01-09", "renew passport"],
    ["dinner with Tom on January 5th, bring wine", "2027-01-05", "dinner with Tom, bring wine"],
    ["the 3rd of February", "2027-02-03", ""],
    ["due the 28th", "2026-12-28", ""],
    ["the day after tomorrow", "2026-12-28", ""],
    ["taxes end of the month", "2026-12-31", "taxes"],
    ["in a month", "2027-01-26", ""],
  ]) assert.deepEqual(ahead(said), { date, rest }, said);
  for (const [said, date] of [["friday", "2026-12-25"], ["last Monday", "2026-12-21"], ["3 days ago", "2026-12-23"], ["yesterday", "2026-12-25"], ["Nov 30", "2026-11-30"]]) assert.equal(dateIn(said, false, SAT)?.date, date, said);
  for (const none of ["buy sun cream", "march to the shop", "take 2 pills", "I may go", "Secondhand books"]) assert.equal(ahead(none), null, none);
  assert.equal(numberIn("about twelve"), 12);
  assert.equal(numberIn("$1,250.50"), 1250.5);
});

test("what someone wants to add, without the words around it", () => {
  for (const [said, title] of [
    ["Add milk to my shopping list.", "Milk"],
    ["Remind me to call mom", "Call mom"],
    ["please add a task to clean the car", "Clean the car"],
    ["I need to put the kettle on", "Put the kettle on"],
    ["new task: book flights", "Book flights"],
    ["Put eggs on the list", "Eggs"],
    ["make dinner", "Make dinner"],
    ["record the podcast", "Record the podcast"],
  ]) assert.equal(spokenTitle(said), title);
});

test("a task is stored at once, and what's missing is asked for", async () => {
  const t = await talk(todo());
  const out = await t.say("Remind me to call the dentist", "tomorrow", "High", "No");
  assert.deepEqual(t.rows(), [{ task: "Call the dentist", due: day(1), priority: "High", notes: null, done: false }]);
  assert.deepEqual(t.asked.map((q) => q.text), ["Added Call the dentist. When is it due?", "Which priority?", "Any notes?"]);
  assert.deepEqual(t.asked[1].options, ["High", "Medium", "Low", "Skip", "That's all"]);
  assert.equal(out.text, "Added Call the dentist.\nDue: tomorrow\nPriority: High");
  assert.equal(t.prompts.length, 0, "no model needed");
  await out.undo!();
  assert.deepEqual(t.rows(), []);
});

test("only what wasn't said is asked, and one answer can say more", async () => {
  const t = await talk(todo());
  await t.say("Pay the rent by tomorrow, high priority", "that's all");
  assert.deepEqual(t.asked.map((q) => q.text), ["Added Pay the rent. Any notes?"]);
  await t.say("Water the plants", "tomorrow, low priority", "Use the green can.");
  assert.deepEqual(t.rows()[1], { task: "Water the plants", due: day(1), priority: "Low", notes: "Use the green can", done: false });
});

test("leaving halfway keeps the task; cancel takes it back", async () => {
  const t = await talk(todo());
  await t.say("Buy stamps", null);
  assert.equal(t.rows()[0].task, "Buy stamps");
  const out = await t.say("Buy a boat", "never mind");
  assert.equal(t.rows().length, 1);
  assert.match(out.text, /Nothing was added/);
});

test("an answer that can't be read is asked for once more", async () => {
  const t = await talk(todo(), [], ["due: -"]);
  await t.say("Buy stamps", "when I feel like it", "tomorrow", "That's all");
  assert.match(t.asked[1].text, /didn't get the day/);
  assert.equal(t.rows()[0].due, day(1));
});

test("several things at once", async () => {
  const t = await talk(todo());
  const out = await t.say("add milk, eggs and brown bread");
  assert.deepEqual(t.rows().map((r) => r.task), ["Brown bread", "Eggs", "Milk"]);
  await out.undo!();
  await t.say("milk and eggs", "2 separate");
  assert.equal(t.rows().length, 2);
  await t.say("mac and cheese", "One", null);
  assert.equal(t.rows()[2].task, "Mac and cheese");
});

test("the model reads what the words don't give away", async () => {
  const t = await talk(spending(), [], ["what: taxi\namount: 18\ncategory: Travel\ndate: -"]);
  await t.say("taxi to the airport was 18", null);
  assert.deepEqual(t.rows()[0], { what: "Taxi", amount: 18, category: "Travel", date: day(0) });
  await t.say("Coffee $3.20 yesterday", "food");
  assert.deepEqual(t.rows()[1], { what: "Coffee", amount: 3.2, category: "Food", date: day(-1) });
  assert.equal(t.prompts.length, 1);
  await t.say("I spent 18 dollars on a taxi", null);
  assert.equal(t.rows()[2].what, "Taxi");
});

test("updating: said outright, asked for, or picked from several", async () => {
  const t = await talk(todo(), [{ task: "Call the dentist", due: day(3) }, { task: "Call Tom" }, { task: "Call Tom's mom" }]);
  await t.say("reschedule the dentist for tomorrow");
  assert.equal(t.rows()[0].due, day(1));
  const friday = dateIn("next friday", true)!.date;
  assert.equal((await t.say("Move the dentist to next Friday")).text.split("\n")[0], "Changed Call the dentist.");
  assert.deepEqual([t.rows()[0].task, t.rows()[0].due], ["Call the dentist", friday]);
  await t.say("update the dentist task", "Priority", "low");
  assert.equal(t.rows()[0].priority, "Low");
  assert.deepEqual(t.asked.map((q) => q.text), ["What should change about Call the dentist?", "What's the new priority?"]);
  await t.say("I finished the dentist.");
  assert.equal(t.rows()[0].done, true);
  await t.say("move Tom's mom to tomorrow");
  assert.equal(t.rows()[2].due, day(1));
  const before = t.rows().length;
  await t.say("delete the dentist", "Keep");
  assert.equal(t.rows().length, before);
  await t.say("delete the dentist", "Delete");
  assert.equal(t.rows().length, before - 1);
  await t.say("mark call as done", "task: Call Tom, done: no");
  assert.deepEqual(t.rows().map((r) => r.done), [true, false]);
});

test("a change can be undone, and what isn't there can be added", async () => {
  const t = await talk(todo(), [{ task: "Call Tom", due: day(2) }]);
  const moved = await t.say("move Tom to tomorrow");
  assert.equal(t.rows()[0].due, day(1));
  await moved.undo!();
  assert.equal(t.rows()[0].due, day(2));
  await t.say("change the oil", "Add it", null);
  assert.equal(t.rows()[1].task, "Change the oil");
  assert.equal((await t.say("remove the wallpaper", "No")).text, "Nothing was changed.");
  assert.equal(t.rows().length, 2);
});

test("questions are answered from the app", async () => {
  const t = await talk(todo(), [{ task: "Call Tom", due: day(1) }], ["**Call Tom** is due tomorrow."]);
  assert.equal((await t.say("What's due tomorrow?")).text, "Call Tom is due tomorrow.");
  assert.match(t.prompts[0].system, /Call Tom/);
  assert.equal(t.rows().length, 1);
});

test("a button asks first, adds what is new, and can be undone", async () => {
  const t = await talk(todo(), [{ task: "Buy pasta" }], [`task: Buy pasta\ndue: ${day(1)}\npriority: Low\nnotes: -\n\n1. task: Buy rice\ndue: soon\npriority: Urgent\nnotes: -\ntask: Buy beans\ndue: ${day(1)}\npriority: High\nnotes: two cans\n`]);
  const out = await t.button({ ask: "Plan my groceries", first: "How many people?" }, "4");
  assert.match(t.prompts[0].messages[0].content, /How many people\? 4/);
  // The last one first: lists show the newest on top.
  assert.deepEqual(t.rows().slice(1), [{ task: "Buy beans", due: day(1), priority: "High", notes: "two cans", done: false }, { task: "Buy rice", due: null, priority: null, notes: null, done: false }]);
  assert.equal(out.text, "Added 2 to To-do:\n• Buy rice\n• Buy beans (tomorrow)");
  await out.undo!();
  assert.equal(t.rows().length, 1);
  assert.equal((await t.button({ first: "Sure?" }, null)).text, "Nothing was done.");
});

test("a small model writes a list; days, amounts and kinds are worked out", async () => {
  const t = await talk(todo(), [], ["1. Lemon pasta\n2. Bean chili\n3. Plan 3 dinners for this week, one per day\n"]);
  await t.button({ ask: "Plan 3 dinners for this week, one per day" }, "small");
  assert.deepEqual(t.rows().map((r) => [r.task, r.due, r.priority]), [["Bean chili", day(1), null], ["Lemon pasta", day(0), null]]);
  assert.match(t.prompts[0].grammar!, /"3\. " words/);
  const s = await talk(spending(), [], ["1. Rent: 1200\n2. Train pass 45.50\n", "1. Food\n2. Travel\n"]);
  await s.button({ ask: "Add my bills", first: "Which?" }, "small", "rent 1200 and train pass 45.50");
  assert.deepEqual(s.rows().reverse(), [{ what: "Rent", amount: 1200, category: "Food", date: day(0) }, { what: "Train pass", amount: 45.5, category: "Travel", date: day(0) }]);
});

test("who helps, and buttons that outlast a change of the design", async () => {
  const t = await talk(todo());
  const app = t.store.list()[0];
  await t.store.setHelp(app.id, { agentId: "a2", buttons: [{ id: "b", name: "Plan", ask: "Plan", gives: "entries" }] });
  await t.store.save(makeApp({ ...app, name: "Tasks" } as never, t.store.get(app.id)).app);
  assert.equal(t.store.get(app.id)!.help!.buttons!.length, 1);
  await t.store.setHelp(app.id, { agentId: "a1" });
  await t.store.undo(app.id);
  assert.deepEqual([t.store.get(app.id)!.name, t.store.get(app.id)!.help], ["To-do", { agentId: "a1" }]);
  const agents = [{ id: "a1", provider: "claude" }, { id: "a2", provider: "local" }] as never[];
  const providers = [{ id: "claude", kind: "anthropic" }, { id: "local", kind: "local" }] as never[];
  assert.equal(helperFor(t.store.get(app.id)!, { agents, providers })?.id, "a1");
  assert.equal(helperFor(todo(), { agents, providers })?.id, "a2");
  assert.equal(helperFor(todo(), { agents: agents.slice(0, 1), providers }), null, "an online agent is never picked by itself");
});

test("entries written as lines", () => {
  const f = todo().tables[0].fields;
  assert.deepEqual(readEntries("- **task: A**\n- due: -\n\n\nHere you go\ntask: B", f), [{ task: "A", due: null }, { task: "B" }]);
});

test("the app itself is changed by talking to it, with a way back", async () => {
  const t = await talk(todo(), [{ task: "Dentist" }]);
  const names = () => t.store.list()[0].tables[0].fields.map((f) => f.name);
  const r = await t.say("Can you add a field for the shop?");
  assert.match(r.text, /^I changed To-do: added shop\. Your entries are still there\.$/);
  assert.deepEqual(names(), ["task", "due", "priority", "notes", "done", "shop"]);
  assert.equal(t.rows().length, 1);
  await r.undo!();
  assert.deepEqual(names(), ["task", "due", "priority", "notes", "done"]);
  assert.equal(t.prompts.length, 0);
  // Not clear whether an entry or the app is meant: asked.
  assert.match((await t.say("remove the thingamajig", "Change the app", "add an option urgent to priority")).text, /priority can be High, Medium, Low and Urgent/);
  assert.equal((await t.say("remove the chart from the widget")).undo, undefined);
  assert.equal(t.rows().length, 1);
});
