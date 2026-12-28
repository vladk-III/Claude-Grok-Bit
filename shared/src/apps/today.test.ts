import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_IDEAS, readyApp } from "./build";
import { makeApp, type Row } from "./spec";
import { MiniAppStore } from "./store";
import { addTask, type TaskAdded } from "./tasks";
import { dayLines, taskLists } from "./today";
import { pressWidget, storeOps, todayApp, widgetApp, widgetForm, widgetView, type WidgetEnv, type WidgetOp, type WidgetPlace } from "./widget";

const NOW = new Date(2026, 11, 24, 15, 0).getTime();
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const tracker = readyApp(APP_IDEAS.find((x) => x.name === "Task tracker")!);
const chores = makeApp({ name: "Chores", tables: [{ name: "chores", fields: [{ name: "what", type: "text" }, { name: "due", type: "date" }, { name: "done", type: "yesno" }] }], widgets: [{ kind: "list", table: "chores" }] }).app;
const task = (id: string, name: string, due: string | null, more = {}): Row => ({ id, at: 1, task: name, due, reminder: null, repeat: null, priority: null, completed: false, time: null, notes: null, ...more });
const TASKS = [
  task("row_task_a", "Taxes", "2026-12-20", { priority: "High" }),
  task("row_task_b", "Gym", "2026-12-24", { reminder: "18:00", repeat: "Weekly" }),
  task("row_task_c", "Call mom", "2026-12-24"),
  task("row_task_d", "Shop", "2026-12-24", { completed: true }),
  task("row_task_e", "Dentist", "2026-12-26"),
  task("row_task_f", "Someday", null),
  task("row_task_g", "Next month", "2027-01-20"),
];
const CHORES: Row[] = [{ id: "row_chore_x", at: 1, what: "Water plants", due: "2026-12-24", done: false }];
const EVENTS = [
  { title: "Standup", start: at(24, 9), end: at(24, 9, 30) },
  { title: "Review", start: at(24, 16), end: at(24, 17), place: "Room 2" },
  { title: "Holiday", start: at(24, 0), end: at(25, 0), allDay: true },
  { title: "Lunch", start: at(26, 12), end: at(26, 13) },
];
const lists = [widgetApp(chores, { rows: { chores: CHORES }, kept: {} }), widgetApp(tracker, { rows: { tasks: TASKS }, kept: {} })];

function today(more: Partial<WidgetEnv> = {}) {
  const given = todayApp(lists, EVENTS, NOW);
  const env: WidgetEnv = { now: NOW, width: 320, height: 700, typing: "form", ...more };
  let place: WidgetPlace | null = null;
  const ops: WidgetOp[] = [];
  const view = () => widgetView(given, ops, place, env);
  const press = (act: string) => {
    const out = pressWidget(given, ops, place, act, NOW);
    place = out.place;
    ops.push(...out.ops);
  };
  const rows = () => view().parts.flatMap((p) => (p.part === "row" ? [p] : []));
  const row = (title: string) => rows().find((r) => r.title === title)!;
  return { given, ops, view, press, rows, row, form: (act: string) => widgetForm(given, ops, place, act, NOW), titles: () => rows().map((r) => r.title) };
}

test("a day in order: overdue, by the clock, without a time, done, the next days", () => {
  const lines = dayLines(lists, EVENTS, NOW);
  assert.deepEqual(lines.map((l) => [l.group, l.task?.title ?? l.event!.title]), [
    ["late", "Taxes"], ["today", "Holiday"], ["today", "Review"], ["today", "Gym"], ["today", "Water plants"], ["today", "Call mom"], ["done", "Shop"], ["next", "Lunch"], ["next", "Dentist"],
  ]);
  assert.equal(taskLists(lists)[0].app.name, "Task tracker");
});

test("the widget with all lists: ticks and forms reach the right one", async () => {
  const w = today();
  assert.deepEqual(w.titles(), ["Taxes", "Holiday", "Review", "Gym", "Call mom", "Water plants", "Shop", "Lunch", "Dentist"]);
  assert.equal((w.view().parts[0] as { title: string }).title, "Thu, Dec 24");
  assert.deepEqual([w.row("Taxes").late, w.row("Taxes").sub, w.row("Gym").value, w.row("Review").sub], [true, "Sun, Dec 20 · High · Task tracker", "6:00 PM", "Room 2"]);
  w.press(w.row("Water plants").tick!.act);
  w.press(w.row("Gym").tick!.act);
  assert.ok(w.row("Water plants").done && w.row("Gym").done);
  w.press(w.row("Gym").tick!.act);
  w.press(w.row("Gym").tick!.act);

  const form = w.form(w.row("Call mom").act!)!;
  assert.equal(form.title, "Change Call mom");
  w.press(`put:${JSON.stringify({ kind: "change", table: form.table, row: form.row, values: { task: "Call dad", due: "2026-12-25" } })}`);
  assert.equal(w.row("Call dad").sub, "Fri, Dec 25 · Task tracker");
  w.press(w.form(w.row("Taxes").act!)!.remove!.act);
  assert.equal(w.row("Taxes"), undefined);
  const head = w.view().parts[0] as { keys: { act: string }[] };
  const add = w.form(head.keys[head.keys.length - 1].act)!;
  assert.equal(add.title, "Add to tasks");
  w.press(`put:${JSON.stringify({ kind: "add", table: add.table, values: { task: "Bread", due: "2026-12-24" } })}`);
  assert.ok(w.row("Bread"));

  const m = new Map<string, string>();
  const store = new MiniAppStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) });
  await store.save(tracker);
  await store.save(chores);
  for (const r of TASKS) await store.handle(tracker.id, { op: "add", table: "tasks", values: r, id: r.id, at: 1 });
  await store.handle(chores.id, { op: "add", table: "chores", values: CHORES[0], id: "row_chore_x", at: 1 });
  await storeOps(store, w.ops);
  assert.equal(store.dataOf(chores.id).rows.chores[0].done, true);
  assert.deepEqual(store.dataOf(tracker.id).rows.tasks.filter((r) => !r.completed).map((r) => r.task).sort(), ["Bread", "Call dad", "Dentist", "Gym", "Next month", "Someday"]);
});

test("without a form over the home screen, an entry opens inside the same widget", () => {
  const w = today({ typing: "keys", height: 330 });
  w.press(w.row("Taxes").act!);
  const head = () => w.view().parts[0] as { title: string; back?: string };
  assert.equal(head().title, "Taxes");
  w.press(`field:${tracker.tables[0].fields.findIndex((f) => f.name === "due")}`);
  w.press("pick:2026-12-24");
  w.press("home");
  assert.equal(head().title, "Thu, Dec 24");
  assert.equal(w.row("Taxes").late, undefined);
});

test("little room, and nothing yet", () => {
  const w = today({ height: 134 });
  assert.equal(w.rows().length, 3);
  const empty = widgetView(todayApp([], undefined, NOW), [], null, { now: NOW, width: 300, height: 300, typing: "form" });
  assert.equal(empty.opens, true);
  const free = widgetView(todayApp([widgetApp(tracker, { rows: { tasks: [] }, kept: {} })], [], NOW), [], null, { now: NOW, width: 300, height: 300, typing: "form" });
  assert.ok(free.parts.some((p) => p.part === "note" && /Nothing more today/.test(p.text)));
});

test("typed in one go", async () => {
  const m = new Map<string, string>();
  const store = new MiniAppStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) });
  const got = await addTask(store, "remind me to call mom at 3pm every monday");
  assert.equal(got!.appName, "Task tracker");
  const row = (x: TaskAdded | null) => store.dataOf(x!.app).rows[x!.table].find((r) => r.id === x!.row)!;
  assert.deepEqual([row(got).task, row(got).reminder, row(got).repeat], ["Call mom", "15:00", "Weekly"]);
  const plain = await addTask(store, "buy milk");
  assert.equal(row(plain).task, "Buy milk");
  assert.ok(row(plain).due);
  assert.equal(await addTask(store, "  "), null);
});
