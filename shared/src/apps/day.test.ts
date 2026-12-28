import assert from "node:assert/strict";
import { test } from "node:test";
import { dayExtras } from "./also";
import { APP_IDEAS, readyApp } from "./build";
import { logSaid } from "./log";
import { dayNotices } from "./notices";
import { acceptDraft, draftDay, draftNow, fit, planAsked, readGuesses, undoDraft } from "./schedule";
import { makeApp, type MiniApp, type Row } from "./spec";
import { MiniAppStore } from "./store";
import { DAY_PREFS } from "./today";
import { pressWidget, storeOps, todayApp, widgetApp, widgetView, type WidgetOp } from "./widget";
import { widgetReminders } from "./widget";

const NOW = new Date(2026, 11, 28, 9, 2).getTime();
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const ready = (name: string) => readyApp(APP_IDEAS.find((x) => x.name === name)!);
const memory = () => {
  const kept = new Map<string, string>();
  return { getItem: async (k: string) => kept.get(k) ?? null, setItem: async (k: string, v: string) => void kept.set(k, v), removeItem: async (k: string) => void kept.delete(k) };
};
async function storeWith(...apps: [MiniApp, Record<string, Partial<Row>[]>][]) {
  const store = new MiniAppStore(memory());
  for (const [app, tables] of apps) {
    await store.save(app);
    for (const [table, rows] of Object.entries(tables)) for (const values of rows) await store.handle(app.id, { op: "add", table, values });
  }
  return store;
}
const EVENTS = [{ title: "Standup", start: at(28, 9, 30), end: at(28, 10) }, { title: "Lunch", start: at(28, 12), end: at(28, 13), place: "Café" }, { title: "Holiday", start: at(28, 0), end: at(29, 0), allDay: true }];

test("tasks go into free time, the suitable part of the day first", () => {
  const { placed, left } = fit([{ n: "a", minutes: 60, part: "morning" as const }, { n: "b", minutes: 60, part: "morning" as const }, { n: "c", minutes: 30, part: "evening" as const }, { n: "d", minutes: 240 }, { n: "e", minutes: 240 }], [[540, 600]], 480, 1200);
  assert.deepEqual(placed.map((p) => [p.task.n, p.at]), [["a", 480], ["b", 600], ["d", 675], ["c", 1020]]);
  assert.deepEqual(left.map((x) => x.n), ["e"]);
});

test("a draft around the calendar, accepted and taken back", async () => {
  const tracker = ready("Task tracker");
  const chores = makeApp({ name: "Chores", tables: [{ name: "chores", fields: [{ name: "what", type: "text" }, { name: "due", type: "date" }, { name: "done", type: "yesno" }] }], widgets: [{ kind: "list", table: "chores" }] }).app;
  const store = await storeWith(
    [tracker, { tasks: [{ task: "Taxes", due: "2026-12-20", priority: "High", time: 90 }, { task: "Call mom", due: "2026-12-28" }, { task: "Dentist", due: "2026-12-28", reminder: "15:00" }, { task: "Done", due: "2026-12-28", completed: true }, { task: "Later", due: "2026-12-30" }] }],
    [chores, { chores: [{ what: "Water plants", due: "2026-12-28" }] }],
  );
  let asked = "";
  const draft = (await draftDay(store, { now: NOW, events: EVENTS, ask: async (_r, tasks) => ((asked = tasks), "TASK 1 | 30 | any\nTASK 2 | 10 | afternoon\n3 | 20 min | evening") }))!;
  assert.match(asked, /1\. Taxes/);
  const got = Object.fromEntries(draft.slots.map((s) => [s.title, [s.time, s.minutes]]));
  // What the user wrote down counts more than the guess.
  assert.deepEqual(got.Taxes, ["10:15", 90]);
  assert.equal(draft.slots.length, 3);
  for (const s of draft.slots) {
    const from = Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3));
    for (const [a, b] of [[570, 600], [720, 780], [900, 930]]) assert.ok(from >= b || from + s.minutes <= a, `${s.title} at ${s.time}`);
  }
  assert.ok(draftNow(store, draft).every((s) => !s.on));
  await acceptDraft(store, draft);
  assert.ok(draftNow(store, draft).every((s) => s.on));
  const row = store.dataOf(chores.id).rows.chores[0];
  assert.equal(Object.values(row).filter((v) => /^\d\d:\d\d$/.test(String(v))).length, 1, "the list got a time");
  await undoDraft(store, draft.slots);
  assert.equal(store.dataOf(tracker.id).rows.tasks[0].due, "2026-12-20");
  assert.ok(draftNow(store, draft).every((s) => !s.on));
});

test("late in the day it is about tomorrow; nothing open, no draft; no model, still a draft", async () => {
  const store = await storeWith([ready("Task tracker"), { tasks: [{ task: "Call mom", due: "2026-12-28" }] }]);
  const draft = (await draftDay(store, { now: at(28, 21), ask: async () => { throw new Error("no model"); } }))!;
  assert.equal(draft.day, "2026-12-29");
  assert.equal(draft.slots[0].time, "08:00");
  assert.equal(await draftDay(await storeWith([ready("Task tracker"), {}]), { now: NOW }), null);
});

test("what counts as asking for a plan, and estimates read from a reply", () => {
  for (const s of ["Plan my day", "can you organize my day please?", "Plan out my day around my meetings", "Draft me a schedule for tomorrow", "schedule my tasks", "Make a daily schedule"]) assert.ok(planAsked(s), s);
  assert.equal(planAsked("Plan my day tomorrow"), "tomorrow");
  for (const s of ["Plan my day trip to Rome", "Plan my trip", "what's a good schedule for training?", "write a plan for the product launch"]) assert.equal(planAsked(s), null, s);
  assert.deepEqual([...readGuesses("<think>TASK 9 | 5</think>\n- TASK 1 | 45 | morning\n2 | 1 hour | any\nhello")], [[1, { minutes: 45, part: "morning" }], [2, { minutes: 60 }]]);
});

test("notices: tasks without a time, overdue, before events, and what is left", async () => {
  const store = await storeWith([ready("Task tracker"), { tasks: [{ task: "Taxes", due: "2026-12-20" }, { task: "Call mom", due: "2026-12-28" }, { task: "Gym", due: "2026-12-29" }] }], [ready("Habit tracker"), { log: [{ habit: "Read", date: "2026-12-28" }] }]);
  const all = store.list().map((a) => widgetApp(a, store.dataOf(a.id)));
  const given = todayApp(all, EVENTS, NOW, DAY_PREFS);
  const say = (from: number) => widgetReminders(given, [], from).filter((r) => r.at < at(29, 9)).map((r) => [new Date(r.at).getHours(), r.row.split("_")[0], r.title, r.text]);
  assert.deepEqual(say(at(28, 7)), [
    [8, "morning", "1 task for today", "Call mom"],
    [9, "event", "Standup", "9:30 AM"],
    [10, "late", "1 task overdue", "Taxes"],
    [11, "event", "Lunch", "12:00 PM · Café"],
    [20, "evening", "2 tasks left today", "Taxes, Call mom · Exercise, Water, Sleep early"],
    [8, "morning", "1 task for today", "Gym"],
  ]);
  const off = { ...DAY_PREFS, morning: { on: false, at: "08:00" }, late: { on: false, at: "08:00" }, evening: { on: false, at: "08:00" }, events: { on: false, minutes: 10 } };
  assert.equal(dayNotices(all, EVENTS, off, NOW).length, 0);
  // The button on the last one.
  const { ops } = pressWidget(given, [], null, "remind:tomorrow:evening", NOW);
  await storeOps(store, ops);
  const rows = store.list().flatMap((a) => store.dataOf(a.id).rows.tasks ?? []);
  assert.deepEqual(rows.map((r) => r.due), ["2026-12-29", "2026-12-29", "2026-12-29"]);
});

test("habits, shopping and unpaid jobs join the day, and habits tick in the widget", async () => {
  const store = await storeWith(
    [ready("Habit tracker"), { log: [{ habit: "Read", date: "2026-12-27" }, { habit: "Read", date: "2026-12-26" }, { habit: "Water", date: "2026-12-25" }] }],
    [ready("Shopping list"), { items: [{ item: "Milk" }, { item: "Bread", bought: true }] }],
    [ready("Client list"), { jobs: [{ client: "Anna", what: "Logo", price: 300, date: "2026-12-18" }, { client: "Ben", what: "Site", price: 150, paid: true }] }],
  );
  const lists = store.list().map((app) => ({ app, rows: store.dataOf(app.id).rows }));
  assert.deepEqual(dayExtras(lists, NOW).map((x) => [x.title, x.sub, x.value]), [["Exercise", "", ""], ["Read", "", "2 days"], ["Water", "Last done 3 days ago", ""], ["Sleep early", "", ""], ["1 to buy", "Milk", ""], ["1 unpaid", "Clients · oldest from 10 days ago", "300"]]);
  const given = todayApp(store.list().map((a) => widgetApp(a, store.dataOf(a.id))), [], NOW, DAY_PREFS);
  const ops: WidgetOp[] = [];
  const row = (title: string) => widgetView(given, ops, null, { now: NOW, width: 320, height: 800, typing: "form" }).parts.flatMap((p) => (p.part === "row" && p.title === title ? [p] : []))[0];
  assert.ok(row("1 unpaid"));
  ops.push(...pressWidget(given, ops, null, row("Read").tick!.act, NOW).ops);
  assert.equal(row("Read").tick!.on, true);
  assert.equal(row("Read").value, "3 days");
  ops.push(...pressWidget(given, ops, null, row("Read").tick!.act, NOW + 1).ops);
  assert.equal(row("Read").tick!.on, false);
  await storeOps(store, ops);
  // Switched off, it is tasks and events alone.
  assert.equal(todayApp(store.list().map((a) => widgetApp(a, store.dataOf(a.id))), [], NOW, { ...DAY_PREFS, more: false }).inside!.length, 0);
});

test("things said in passing go into the right app, and other talk doesn't", async () => {
  const store = await storeWith([ready("Habit tracker"), {}], [ready("Workout log"), {}], [ready("Shopping list"), { items: [{ item: "Eggs" }, { item: "Coffee", bought: true }] }], [ready("Spending tracker"), {}], [ready("Client list"), {}]);
  const lists = store.list().map((app) => ({ app, rows: store.dataOf(app.id).rows }));
  const log = (s: string) => logSaid(s, lists, new Date(NOW)).map((l) => Object.values(l.values).filter((v) => v !== null).join(" | ")).sort();
  assert.deepEqual(log("I ran 5k this morning"), ["Exercise | 2026-12-28", "Run 5 km | 2026-12-28"]);
  assert.deepEqual(log("I went for a run in the park yesterday for 30 minutes"), ["Exercise | 2026-12-27", "Run 30 min | 2026-12-27"]);
  assert.deepEqual(log("I did 3 sets of 10 bench press at 60 kg"), ["Bench press | 2026-12-28 | 3 | 10 | 60"]);
  assert.deepEqual(log("Just read 20 pages"), []);
  assert.deepEqual(log("I read 20 pages today"), ["Read | 2026-12-28"]);
  assert.deepEqual(log("I spent $12.50 on lunch"), ["Lunch | 12.5 | 2026-12-28 | Food"]);
  assert.deepEqual(log("I paid 40 euros for gas yesterday"), ["Gas | 40 | 2026-12-27 | Transport"]);
  assert.deepEqual(log("We're out of milk and eggs"), ["Milk"]);
  assert.deepEqual(log("I need to buy some bread, butter and jam"), ["Bread", "Butter", "Jam"]);
  assert.deepEqual(log("I need to get coffee"), ["Coffee"]);
  for (const s of ["I need to pick up Sam", "We need more people", "I ran into Sam this morning", "I ran out of time", "I ran the numbers", "Did I run today?", "I didn't run today", "I read that coffee is good for you", "I read your message", "I spent two hours on this", "I spent the day at home", "I need to buy a car for my sister", "We're out of ideas", "I would have run 5k", "I walked away", "He ran 5k", "I ran 5k last year", "I need more time", "We need to get going", "I'm out of office tomorrow"]) assert.deepEqual(log(s), [], s);
});
