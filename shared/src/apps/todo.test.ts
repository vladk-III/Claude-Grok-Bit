import assert from "node:assert/strict";
import { test } from "node:test";
import { appPage } from "./page";
import { APP_IDEAS, readyApp, tableText } from "./build";
import { plainChange, wantsDesign } from "./change";
import { clockOf, localDate, makeApp, type Row } from "./spec";
import { MiniAppStore } from "./store";
import { talkToApp } from "./talk";
import { inTurn, nextDue, planningFor, remindersIn, todoOf } from "./todo";
import { planIn, repeatIn, timeIn } from "./when";
import { pressWidget, storeOps, timeText, widgetApp, widgetForm, widgetReminders, widgetView, withOps, type WidgetOp } from "./widget";

const NOW = new Date(2026, 11, 24, 15, 0); // a Thursday
const tracker = readyApp(APP_IDEAS.find((x) => x.name === "Task tracker")!);
const table = tracker.tables[0];
const task = (id: string, name: string, due: string | null, more: Record<string, unknown> = {}) => ({ id: `row_${id}000000`, at: 1, task: name, due, reminder: null, repeat: null, priority: null, completed: false, time: null, notes: null, ...more }) as unknown as Row;
const rows = [
  task("a", "Conference", "2027-06-01"), task("b", "Someday", null), task("c", "Old and done", "2026-12-01", { completed: true }), task("d", "Taxes", "2026-12-20", { priority: "Low" }),
  task("e", "Low today", "2026-12-24", { priority: "Low" }), task("f", "High today", "2026-12-24", { priority: "High" }), task("g", "Timed today", "2026-12-24", { reminder: "18:00", priority: "Low" }),
];
const ORDER = ["Taxes", "Timed today", "High today", "Low today", "Conference", "Someday", "Old and done"];
const names = (list: Row[]) => list.map((r) => r.task);

test("what to do next comes first, in the widget, the app and for the agents", () => {
  assert.deepEqual(names(inTurn(todoOf(table)!, rows)), ORDER);
  const v = widgetView(widgetApp(tracker, { rows: { tasks: rows }, kept: {} }), [], null, { now: NOW.getTime(), width: 338, height: 700, typing: "form" });
  const shown = v.parts.flatMap((p) => (p.part === "row" ? [p] : []));
  assert.deepEqual(shown.map((r) => r.title), ORDER);
  assert.deepEqual(shown.filter((r) => r.late).map((r) => r.title), ["Taxes"]);
  assert.ok(v.parts.some((p) => p.part === "numbers" && p.items.some((i) => /overdue/i.test(i.label) && i.value === "1")));
  const code = appPage(tracker, { rows: {}, kept: {} }).match(/\/\*turn\*\/([\s\S]*?)\/\*end turn\*\//)![1];
  const inPage = new Function(`${code};return function(t,l){return inTurn(todoOf(t),l)}`)() as (t: unknown, l: Row[]) => Row[];
  assert.deepEqual(names(inPage(table, rows)), ORDER);
  const text = tableText(table, rows, 10, NOW);
  assert.match(text, /Not done: 6, of those overdue: 1/);
  assert.ok(text.indexOf("Taxes") < text.indexOf("Conference"));
  assert.match(text, /Taxes.*\(overdue\)/);
});

test("a log is no to-do list", () => {
  for (const idea of ["Spending tracker", "Habit tracker", "Workout log", "Client list", "Study timer"]) assert.ok(readyApp(APP_IDEAS.find((x) => x.name === idea)!).tables.every((t) => !todoOf(t)), idea);
});

test("the next time something repeats", () => {
  for (const [due, how, next] of [
    ["2026-12-24", "Daily", "2026-12-25"], ["2026-12-20", "Daily", "2026-12-25"], ["2026-12-25", "Weekdays", "2026-12-28"], ["2026-12-24", "Weekdays", "2026-12-25"],
    ["2026-12-21", "Weekly", "2026-12-28"], ["2026-12-01", "Weekly", "2026-12-29"], ["2026-12-31", "Weekly", "2027-01-07"], ["2026-12-20", "Every two weeks", "2027-01-03"],
    ["2026-10-31", "Monthly", "2026-12-31"], ["2027-01-31", "Monthly", "2027-02-28"], ["2024-02-29", "Yearly", "2027-02-28"], ["2026-12-24", "Never", null],
  ] as const) assert.equal(nextDue(due, how, NOW), next, `${due} ${how}`);
});

test("ticking off what repeats brings it back, the same in the widget and the app", async () => {
  const m = new Map<string, string>();
  const store = new MiniAppStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) });
  await store.save(tracker);
  const weekly = (await store.handle(tracker.id, { op: "add", table: "tasks", values: { task: "Water plants", due: "2026-12-21", reminder: "9 am", repeat: "Weekly" } }))!;
  assert.equal(weekly.reminder, "09:00");
  const given = widgetApp(tracker, store.dataOf(tracker.id));
  const ops: WidgetOp[] = [];
  const press = (act: string) => ops.push(...pressWidget(given, ops, null, act, NOW.getTime()).ops);
  press(`remind:done:${weekly.id}`);
  const open = () => withOps(given, ops).rows.tasks.filter((r) => !r.completed);
  assert.deepEqual(open().map((r) => [r.task, r.due, r.reminder, r.repeat]), [["Water plants", "2026-12-28", "09:00", "Weekly"]]);
  // Stored later, and twice: the same single entry.
  await storeOps(store, ops);
  await storeOps(store, ops);
  // The app also keeps when it was ticked off.
  assert.equal(store.dataOf(tracker.id).rows.tasks[0].doneAt, NOW.getTime());
  assert.deepEqual(store.dataOf(tracker.id).rows.tasks.map(({ doneAt: _at, ...r }) => r), withOps(given, ops).rows.tasks);
  await store.handle(tracker.id, { op: "update", table: "tasks", row: weekly.id, values: { completed: false } });
  assert.deepEqual(names(store.dataOf(tracker.id).rows.tasks), ["Water plants"]);
  // One that was changed since stays.
  await store.handle(tracker.id, { op: "update", table: "tasks", row: weekly.id, values: { completed: true }, at: NOW.getTime() });
  const next = store.dataOf(tracker.id).rows.tasks[1];
  await store.handle(tracker.id, { op: "update", table: "tasks", row: next.id, values: { notes: "mine" } });
  await store.handle(tracker.id, { op: "update", table: "tasks", row: weekly.id, values: { completed: false } });
  assert.equal(store.dataOf(tracker.id).rows.tasks.length, 2);
  // The chain goes on from the second one.
  await store.handle(tracker.id, { op: "update", table: "tasks", row: next.id, values: { completed: true }, at: new Date(2026, 11, 28, 9).getTime() });
  assert.deepEqual(store.dataOf(tracker.id).rows.tasks.map((r) => r.due), ["2026-12-21", "2026-12-28", "2027-01-04"]);
});

test("reminders: what comes up, and the buttons on them", () => {
  const list = [task("a", "Later", "2026-12-25", { reminder: "08:00", priority: "High" }), task("b", "Soon", "2026-12-24", { reminder: "16:00" }), task("c", "Past", "2026-12-24", { reminder: "14:00" }), task("d", "Done", "2026-12-25", { reminder: "08:00", completed: true }), task("e", "No time", "2026-12-25")];
  assert.deepEqual(remindersIn(tracker, { tasks: list }, NOW.getTime()).map((r) => [r.title, r.text, new Date(r.at).getHours()]), [["Soon", "Task tracker", 16], ["Later", "Task tracker · priority: High", 8]]);
  const given = widgetApp(tracker, { rows: { tasks: list }, kept: {} });
  const after = (act: string) => pressWidget(given, [], null, act, NOW.getTime()).ops;
  assert.deepEqual(after(`remind:later:${list[1].id}`)[0].req, { op: "update", table: "tasks", row: list[1].id, values: { due: "2026-12-24", reminder: "16:00" }, at: NOW.getTime() });
  assert.deepEqual(widgetReminders(given, after(`remind:tomorrow:${list[1].id}`), NOW.getTime()).map((r) => r.title), ["Later", "Soon"]);
  assert.deepEqual(widgetReminders(given, after(`remind:done:${list[0].id}`), NOW.getTime()).map((r) => r.title), ["Soon"]);
  assert.deepEqual(after("remind:done:row_gone"), []);
});

test("a time on the form and with the keys", () => {
  const given = widgetApp(tracker, { rows: { tasks: rows }, kept: {} });
  const form = widgetForm(given, [], null, "sheet:row:row_g000000", NOW.getTime())!;
  const f = form.fields.find((x) => x.kind === "time")!;
  assert.equal(f.value, "18:00");
  assert.deepEqual(f.near!.map((n) => n.value), ["09:00", "12:00", "18:00"]);
  assert.ok(!widgetForm(given, [], null, "sheet:filter", NOW.getTime())!.fields.some((x) => x.name === "reminder"));
  assert.equal(timeText("18:05"), "6:05 PM");
  assert.equal(timeText("00:05"), "12:05 AM");
  assert.equal(timeText("18:05", true), "18:05");
  for (const [said, time] of [["9:30", "09:30"], ["9am", "09:00"], ["12 a.m.", "00:00"], ["12pm", "12:00"], ["noon", "12:00"], ["21.05", "21:05"], ["9", null], ["25:00", null], ["13pm", null], ["soon", null]]) assert.equal(clockOf(said!), time, said!);
});

test("times and rhythms as people say them", () => {
  for (const [said, time, rest] of [
    ["call mom at 5", "17:00", "call mom"], ["call mom at 9 tomorrow", "09:00", "call mom tomorrow"], ["meeting 2:30pm with Sam", "14:30", "meeting with Sam"], ["take pills at 8 tonight", "20:00", "take pills tonight"],
    ["standup by 9:15 am", "09:15", "standup"], ["lunch at noon", "12:00", "lunch"], ["train at 18:40", "18:40", "train"], ["in half an hour check the oven", "15:30", "check the oven"], ["wake up at 6 in the morning", "06:00", "wake up in the morning"],
  ]) assert.deepEqual((({ time, rest }) => [time, rest])(timeIn(said, NOW)!), [time, rest], said);
  for (const none of ["buy 2 pizzas", "meet at 5 Main Street", "pay $4.50 am", "read chapter 9", "version 2.30"]) assert.equal(timeIn(none, NOW), null, none);
  for (const [said, rhythm, rest] of [
    ["water plants every Monday", "week", "water plants Monday"], ["pay rent every month on the 1st", "month", "pay rent on the 1st"], ["stretch daily", "day", "stretch"], ["take pills every morning", "day", "take pills"],
    ["bins every other Tuesday", "two weeks", "bins Tuesday"], ["report weekly at 9", "week", "report at 9"], ["standup every weekday", "weekday", "standup"],
  ]) assert.deepEqual(repeatIn(said), { rhythm, rest }, said);
  for (const none of ["write the weekly report", "every single one", "check every 3 days"]) assert.equal(repeatIn(none), null, none);
});

test("when a task is due is worked out from all of it", () => {
  const plan = (s: string) => planIn(s, table, NOW);
  assert.deepEqual(plan("water plants every Monday at 9"), { values: { repeat: "Weekly", reminder: "09:00", due: "2026-12-28" }, rest: "water plants" });
  assert.deepEqual(plan("call mom at 5").values, { reminder: "17:00", due: "2026-12-24" });
  assert.deepEqual(plan("call mom at 8").values, { reminder: "20:00", due: "2026-12-24" }, "8 in the morning is over");
  assert.deepEqual(plan("call mom at 8 am").values, { reminder: "08:00", due: "2026-12-25" });
  assert.deepEqual(plan("call mom tomorrow at 8").values, { reminder: "08:00", due: "2026-12-25" });
  assert.deepEqual(plan("stretch every day").values, { repeat: "Daily", due: "2026-12-24" });
  assert.deepEqual(plan("clean the car"), { values: {}, rest: "clean the car" });
  assert.deepEqual(planIn("lunch at noon", readyApp(APP_IDEAS[0]).tables[0], NOW).values, {});
});

test("spoken tasks get their time and rhythm, and one entry for each day named", async () => {
  const m = new Map<string, string>();
  const store = new MiniAppStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) });
  await store.save(tracker);
  const asked: string[] = [];
  const say = (text: string) => talkToApp(tracker.id, text, { store, noThink: false, contextTokens: 4096, generate: async () => "-", ask: async (q) => (asked.push(q.text), null) });
  const last = () => store.dataOf(tracker.id).rows.tasks.at(-1)!;
  await say("Remind me every Monday at 9 to take out the trash");
  assert.deepEqual([last().task, last().repeat, last().reminder, new Date(`${last().due}T12:00`).getDay()], ["Take out the trash", "Weekly", "09:00", 1]);
  await say("Call mom tomorrow");
  assert.match(asked.at(-1)!, /remind you/);
  await say("Clean the car");
  assert.match(asked.at(-1)!, /due/);
  const before = store.dataOf(tracker.id).rows.tasks.length;
  await say("Gym every Monday and Thursday at 6 pm");
  const gym = store.dataOf(tracker.id).rows.tasks.slice(before);
  assert.deepEqual(gym.map((r) => [r.task, r.repeat, r.reminder]), [["Gym", "Weekly", "18:00"], ["Gym", "Weekly", "18:00"]]);
  assert.deepEqual(gym.map((r) => new Date(`${r.due}T12:00`).getDay()).sort(), [1, 4]);
  const done = await say("Tick off take out the trash");
  assert.match(done.text, /It's back on/);
  await say("Move call mom to 3pm");
  assert.equal(store.dataOf(tracker.id).rows.tasks.find((r) => r.task === "Call mom")!.reminder, "15:00");
});

test("an older tracker gets reminders and repeats without losing anything", async () => {
  const old = makeApp({ name: "Task tracker", tables: [{ name: "tasks", fields: [{ name: "task", type: "text" }, { name: "due", type: "date" }, { name: "priority", type: "choice", options: ["High", "Low"] }, { name: "completed", type: "yesno" }, { name: "time", type: "number" }] }], widgets: [{ kind: "list", table: "tasks" }] }).app;
  const m = new Map<string, string>();
  const store = new MiniAppStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) });
  await store.save(old);
  await store.handle(old.id, { op: "add", table: "tasks", values: { task: "A", due: localDate(), time: 5 } });
  assert.ok(planningFor(old));
  for (const ask of ["Add reminders and repeats to my task tracker", "add reminders", "Turn on reminders and recurring tasks"]) {
    assert.ok(wantsDesign(ask.toLowerCase(), old), ask);
    const next = plainChange(ask, old)!;
    assert.deepEqual(next.tables[0].fields.map((f) => f.name), ["task", "due", "reminder", "repeat", "priority", "completed", "time"], ask);
    await store.save(next);
    assert.equal(planningFor(next), null);
  }
  const [r] = store.dataOf(old.id).rows.tasks;
  assert.deepEqual([r.task, r.time, r.reminder ?? null], ["A", 5, null]);
  assert.ok(!wantsDesign("add a reminder to call mom", old));
  assert.equal(plainChange("add a repeat field", old)!.tables[0].fields.at(-1)!.options!.length, 6);
});
