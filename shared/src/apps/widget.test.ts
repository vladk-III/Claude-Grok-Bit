import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_IDEAS, readyApp } from "./build";
import { fits, SPAN, type Filter, type Span } from "./filter";
import { appPage } from "./page";
import { makeApp, type MiniApp } from "./spec";
import { MiniAppStore } from "./store";
import { formatNumber, pressWidget, readAppLink, storeOps, widgetApp, widgetForm, widgetView, withOps, type FormField, type FormView, type Part, type WidgetApp, type WidgetEnv, type WidgetOp, type WidgetPlace } from "./widget";

const NOW = new Date(2026, 11, 24, 15, 0).getTime();
const env = (more: Partial<WidgetEnv> = {}): WidgetEnv => ({ now: NOW, width: 300, height: 320, typing: "keys", ...more });
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const tasks = makeApp({
  name: "Tasks",
  currency: "$",
  tables: [{ name: "tasks", fields: [{ name: "task", type: "text" }, { name: "cost", type: "money" }, { name: "room", type: "choice", options: ["Kitchen", "Bath"] }, { name: "due", type: "date" }, { name: "done", type: "yesno" }] }],
  widgets: [
    { kind: "total", table: "tasks", how: "sum", field: "cost", when: "today" },
    { kind: "total", table: "tasks", how: "sum", field: "cost", when: "month" },
    { kind: "total", table: "tasks", how: "count", when: "all" },
  ],
}).app;
const row = (id: string, task: string, cost: number | null, due: string, done: boolean) => ({ id, at: 1, task, cost, room: null, due, done });
const rows = [row("a", "Bread", 3, "2026-12-24", true), row("b", "Gifts", 40, "2026-12-24", false), row("c", "Cake", 10.5, "2026-12-26", false)];

/** A widget on a home screen, used by tapping what it shows. */
function widget(app: MiniApp, data = { rows: {} as Record<string, typeof rows>, kept: {} as Record<string, string> }, e = env()) {
  const given = widgetApp(app, data as never);
  let place: WidgetPlace | null = null;
  const ops: WidgetOp[] = [];
  const view = () => widgetView(given, ops, place, e);
  const keys = () => view().parts.flatMap((p) => [...("keys" in p ? p.keys.map((k) => [k.text, k.act]) : []), ...("back" in p && p.back ? [["Back", p.back]] : []), ...(p.part === "row" ? [[p.title, p.act ?? ""], ...(p.tick ? [[`Tick ${p.title}`, p.tick.act]] : [])] : [])]);
  const press = (act: string) => {
    const out = pressWidget(given, ops, place, act, e.now);
    place = out.place;
    ops.push(...out.ops);
  };
  const tap = (...names: string[]) => {
    for (const name of names) {
      const key = keys().find(([text]) => text === name);
      assert.ok(key, `no "${name}" among ${keys().map((k) => k[0]).join(", ")}`);
      press(key[1]);
    }
  };
  const form = (act: string) => widgetForm(given, ops, place, act, e.now);
  const find = <K extends Part["part"]>(kind: K) => view().parts.filter((p): p is Extract<Part, { part: K }> => p.part === kind);
  return { given, ops, view, keys, press, tap, find, form, e, now: () => withOps(given, ops), title: () => find("head")[0].title };
}

test("numbers are right on the days after too", () => {
  const on = (y: number, m: number, d: number) => widget(tasks, { rows: { tasks: rows }, kept: {} }, env({ width: 340, now: new Date(y, m, d, 0, 0).getTime() })).find("numbers")[0].items.map((i) => i.value);
  assert.deepEqual(on(2026, 11, 24), ["$43.00", "$53.50", "3"]);
  assert.deepEqual(on(2026, 11, 26), ["$10.50", "$53.50", "3"]);
  assert.deepEqual(on(2027, 0, 1), ["$0.00", "$0.00", "3"]);
});

test("numbers as the phone writes them", () => {
  assert.equal(formatNumber(1234567.5, [",", "."], true, "$"), "$1,234,567.50");
  assert.equal(formatNumber(1234.5, [".", ","]), "1.234,5");
  assert.equal(formatNumber(-12, [",", "."], true, "€"), "−€12.00");
  assert.equal(formatNumber(1500, [",", "."], true, "¥"), "¥1,500");
  assert.equal(formatNumber(-0.001, [",", "."]), "0");
  assert.equal(formatNumber(null, [",", "."]), "–");
});

test("the list: open ones first, pages for the rest", () => {
  const w = widget(tasks, { rows: { tasks: rows }, kept: {} });
  assert.deepEqual(w.find("row").map((r) => [r.title, r.value, r.sub, r.done]), [["Gifts", "$40.00", "Dec 24", false], ["Cake", "$10.50", "Dec 26", false], ["Bread", "$3.00", "Dec 24", true]]);
  const many = widget(tasks, { rows: { tasks: Array.from({ length: 20 }, (_, i) => row(`r${i}`, `T${i}`, null, "2026-12-24", false)) }, kept: {} });
  const seen = new Set<string>();
  for (let i = 0; i < 8; i++) {
    many.find("row").forEach((r) => seen.add(r.title));
    many.tap("Further down the list");
  }
  assert.equal(seen.size, 20);
  assert.ok(many.find("row").length > 0, "still something at the end");
  // An iPhone's small and medium sizes: two entries at a time, and round to the start again.
  const little = widget(tasks, { rows: { tasks: rows }, kept: {} }, env({ height: 146, typing: "keys" }));
  assert.equal(little.find("row").length, 2);
  little.tap("Further down the list");
  assert.deepEqual(little.find("row").map((r) => r.title), ["Bread"]);
  little.tap("Further down the list");
  assert.equal(little.find("row")[0].title, "Gifts");
});

test("an entry is added without leaving the widget, and the app stores it once", async () => {
  const store = new MiniAppStore(memory());
  await store.save(tasks);
  const w = widget(tasks);
  w.tap("Add to tasks", "Task");
  assert.equal(w.title(), "Task");
  w.press("type:Milk: 2 litres");
  w.tap("OK");
  assert.equal(w.title(), "Add to tasks");
  w.tap("Cost", "1", "2", ".", "5");
  assert.equal(w.find("big")[0].text, "12.5");
  w.tap("Next", "Bath", "Due", "Tomorrow");
  assert.deepEqual(w.find("row").map((r) => [r.title, r.value]), [["Task", "Milk: 2 litres"], ["Cost", "$12.50"], ["Room", "Bath"], ["Due", "Dec 25"], ["Done", ""]]);
  w.tap("Save");
  assert.equal(w.title(), "Tasks");
  assert.deepEqual(w.find("row").map((r) => [r.title, r.value, r.sub]), [["Milk: 2 litres", "$12.50", "Bath · Dec 25"]]);
  w.tap("Tick Milk: 2 litres");
  const keys = w.ops.map((o) => o.key);
  assert.deepEqual([...keys].sort(), keys);
  assert.deepEqual(await storeOps(store, w.ops), keys);
  await storeOps(store, w.ops); // the phone closed the app before it could say so
  const saved = store.dataOf(tasks.id).rows.tasks;
  assert.equal(saved.length, 1);
  const { id: _id, doneAt: _done, at, ...values } = saved[0];
  assert.deepEqual([at, values], [NOW, { task: "Milk: 2 litres", cost: 12.5, room: "Bath", due: "2026-12-25", done: true }]);
  // What the app hands back isn't changed again by the changes it holds already.
  assert.deepEqual(withOps(widgetApp(tasks, store.dataOf(tasks.id)), w.ops).rows.tasks, saved);
});

test("an entry is changed and deleted in the widget; going back changes nothing", () => {
  const w = widget(tasks, { rows: { tasks: rows }, kept: {} });
  w.tap("Gifts", "Cost", "Back", "Back");
  assert.equal(w.ops.length, 0);
  w.tap("Gifts", "Cost", "5", "0", "Save");
  assert.equal(w.now().rows.tasks.find((r) => r.id === "b")!.cost, 50);
  w.tap("Room", "Kitchen");
  assert.equal(w.now().rows.tasks.find((r) => r.id === "b")!.room, "Kitchen");
  w.tap("Delete", "Keep", "Delete");
  assert.equal(w.now().rows.tasks.length, 3);
  w.tap("Delete");
  assert.equal(w.title(), "Tasks");
  assert.deepEqual(w.now().rows.tasks.map((r) => r.id).sort(), ["a", "c"]);
  // Leaving "+" with nothing filled in adds nothing.
  w.tap("Add to tasks", "Save", "Back");
  assert.equal(w.now().rows.tasks.length, 2);
});

test("on an iPhone, letters are typed in the widget", () => {
  const w = widget(tasks, undefined, env({ typing: "keys", width: 314, height: 134 }));
  w.tap("Add to tasks", "O", "a", "t", "space", "123", "2", "Next");
  assert.equal(w.title(), "Cost");
  w.tap("Save");
  assert.equal(w.now().rows.tasks[0].task, "Oat 2");
});

test("the calculator and the timer work in the widget", async () => {
  const tip = makeApp({ name: "Tip", widgets: [{ kind: "calc", inputs: [{ name: "bill", value: 50 }, { name: "people", value: 2 }], results: [{ name: "each", formula: "bill * 1.1 / people" }] }] }).app;
  const c = widget(tip);
  assert.equal(c.find("numbers")[0].items[0].value, "27.5");
  c.tap("Bill", "8", "0", "Save");
  assert.equal(c.find("numbers")[0].items[0].value, "44");
  assert.deepEqual(c.ops.map((o) => o.req), [{ op: "keep", key: "calc:bill", value: "80" }]);

  const focus = makeApp({ name: "Focus", tables: [{ name: "sessions", fields: [{ name: "minutes", type: "number" }, { name: "date", type: "date" }, { name: "note", type: "text" }] }], widgets: [{ kind: "timer", table: "sessions", field: "minutes" }] }).app;
  const t = widget(focus);
  t.tap("Start");
  assert.equal(t.find("clock")[0].since, NOW);
  t.e.now += 90_000;
  t.tap("Pause");
  assert.deepEqual([t.find("clock")[0].text, t.find("clock")[0].since], ["1:30", undefined]);
  t.tap("Continue");
  t.e.now += 60_000;
  t.tap("Save");
  assert.deepEqual(t.now().rows.sessions.map((r) => [r.minutes, r.date]), [[2.5, "2026-12-24"]]);
  assert.equal(t.title(), "–", "the new entry, to fill in the note");
  assert.deepEqual(t.now().kept, {});
});

test("changes for things deleted since are dropped; without room they wait", async () => {
  const store = new MiniAppStore(memory());
  await store.save(tasks);
  const saved = (await store.handle(tasks.id, { op: "add", table: "tasks", values: { task: "Bread" } }))!;
  const old = { app: tasks.id, table: "tasks", field: "done", value: true };
  assert.deepEqual(await storeOps(store, [{ ...old, key: "1", row: saved.id }, { ...old, key: "2", row: "gone" }, { key: "3", app: "none", req: { op: "keep", key: "x", value: "1" } }]), ["1", "2", "3"]);
  assert.equal(store.dataOf(tasks.id).rows.tasks[0].done, true);
  const full = new MiniAppStore({ getItem: () => null, setItem: (k) => { if (k.startsWith("crewbit:app:")) throw new Error("quota"); } });
  await full.save(tasks);
  assert.deepEqual(await storeOps(full, [{ key: "1", app: tasks.id, req: { op: "add", table: "tasks", values: { task: "x" }, id: "row_abcdef1", at: 1 } }]), []);
});

test("very long lists are cut short, with totals still right", () => {
  const many = Array.from({ length: 2000 }, (_, i) => row(`r${i}`, `T${i}`, 1, "2026-12-01", false));
  const w = widget(tasks, { rows: { tasks: many }, kept: {} }, env({ width: 340 }));
  assert.equal(w.given.rows.tasks.length, 1500);
  assert.equal(w.find("numbers")[0].items[2].value, "2,000");
});

test("a page of its own opens the app; one with tables still lists them", () => {
  const game = widget(makeApp({ name: "Snake", widgets: [{ kind: "page", html: "<b>hi</b>" }] }).app);
  assert.equal(game.view().opens, true);
  assert.equal(JSON.stringify(game.given).includes("<b>"), false);
  const site = makeApp({ name: "Site", tables: [{ name: "guests", fields: [{ name: "name", type: "text" }] }], widgets: [{ kind: "page", html: "<b>hi</b>" }] }).app;
  assert.ok(widget(site).keys().some(([k]) => k === "Add to guests"));
});

test("tapping anything, anywhere, at any size: it fits, never breaks, and stores only what the app accepts", async () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const two = makeApp({
    name: "Garden",
    tables: [
      { name: "plants", fields: [{ name: "name", type: "text" }, { name: "watered", type: "yesno" }, { name: "kind", type: "choice", options: Array.from({ length: 14 }, (_, i) => `Kind number ${i}`) }] },
      { name: "sessions", fields: [{ name: "minutes", type: "number" }, { name: "notes", type: "long" }, { name: "date", type: "date" }] },
    ],
    widgets: [{ kind: "timer", table: "sessions", field: "minutes" }, { kind: "total", table: "plants", how: "count" }, { kind: "list", table: "plants" }, { kind: "list", table: "sessions" }],
  }).app;
  const HIGH = { normal: { head: 48, numbers: 52, chart: 92, row: 44, keys: 48, big: 40, note: 32, clock: 52 }, small: { head: 32, numbers: 40, chart: 72, row: 32, keys: 32, big: 28, note: 24, clock: 40 }, large: { head: 56, numbers: 68, chart: 116, row: 60, keys: 58, big: 52, note: 40, clock: 68 } };
  /** Something filled in on the form over the home screen. */
  let form: (act: string) => FormView | null;
  const answer = (app: MiniApp, act: string) => {
    const f = form(act)!;
    assert.deepEqual(f.fields.map((x) => x.name), app.tables.find((t) => t.name === f.table)!.fields.map((x) => x.name));
    if (f.remove && random(4) === 0) return f.remove.act;
    const some = (x: FormField) => (x.kind === "check" ? random(2) === 0 : x.kind === "pick" ? (random(2) ? [x.options![random(x.options!.length)].id] : []) : x.kind === "range" ? [random(2) ? "5" : "", ""] : x.kind === "number" ? ["", "12.5", "oops"][random(3)] : x.kind === "date" ? ["", "2026-12-30"][random(2)] : ["", `Word ${random(5)}`][random(2)]);
    return `put:${JSON.stringify({ kind: f.kind, table: f.table, row: f.row, values: Object.fromEntries(f.fields.map((x) => [x.name, some(x)])) })}`;
  };
  for (const app of [tasks, two]) {
    for (const [width, height, typing] of [[134, 134, "keys"], [314, 134, "keys"], [314, 330, "keys"], [160, 110, "form"], [250, 200, "form"], [320, 312, "form"], [380, 420, "form"]] as const) {
      const store = new MiniAppStore(memory());
      await store.save(app);
      const w = widget(app, app === tasks ? { rows: { tasks: rows }, kept: {} } : undefined, env({ width, height, typing }));
      form = w.form;
      for (const r of w.given.rows.tasks ?? []) await store.handle(app.id, { op: "add", table: "tasks", values: { ...r } });
      for (let i = 0; i < 400; i++) {
        const v = w.view();
        const used = v.parts.reduce((n, p) => n + HIGH[v.small ? "small" : v.large ? "large" : "normal"][p.part], 0);
        assert.ok(used <= height, `${width}x${height}: ${used} high: ${JSON.stringify(v.parts).slice(0, 400)}`);
        const all = w.keys().filter(([, act]) => act && !act.startsWith("open"));
        assert.ok(all.length > 0);
        const act = all[random(all.length)][1];
        w.press(act.startsWith("sheet:") ? answer(app, act) : act);
        w.e.now += 700;
      }
      const real = new MiniAppStore(memory());
      await real.save(app);
      const start = w.given.rows.tasks ?? [];
      for (const r of start) await real.handle(app.id, { op: "add", table: "tasks", values: { ...r } });
      assert.equal((await storeOps(real, w.ops)).length, w.ops.length);
      for (const t of app.tables) {
        // The rows it began with have other ids in this store, so compare the ones made in the widget.
        const made = (list: ({ id: string } & Record<string, unknown>)[]) => list.filter((r) => r.id.startsWith("row_") && w.ops.some((o) => o.req.op === "add" && o.req.id === r.id)).map(({ doneAt: _at, ...r }) => r);
        assert.deepEqual(made(real.dataOf(app.id).rows[t.name] ?? []), made(w.now().rows[t.name]));
      }
    }
  }
});

test("a widget left halfway goes back to its start", () => {
  const w = widget(tasks, { rows: { tasks: rows }, kept: {} });
  w.tap("Add to tasks");
  w.e.now += 11 * 60_000;
  assert.equal(w.title(), "Tasks");
});

test("the microphone and the task buttons", () => {
  const helped = { ...tasks, help: { buttons: [1, 2, 3, 4].map((n) => ({ id: `b${n}`, name: `Job ${n}`, ask: "x", gives: "entries" as const })) } };
  const acts = (app: MiniApp, e = env()) => widget(app, { rows: { tasks: rows }, kept: {} }, e).keys().map((k) => k[1]).filter((a) => /^(talk|run:)/.test(a));
  assert.deepEqual(acts(helped), ["talk", "run:b1", "run:b2", "run:b3"]);
  assert.deepEqual(acts({ ...helped, help: { ...helped.help, quiet: true } }, env({ width: 200 })), ["run:b1", "run:b2"]);
  assert.deepEqual(acts(tasks), ["talk"]);
  // Links do nothing in an iPhone's smallest widget.
  assert.deepEqual(acts(helped, env({ width: 150, height: 150, typing: "keys" })), []);
  const text = JSON.stringify(widgetApp(helped, { rows: {}, kept: {} }));
  assert.ok(!text.includes('"ask"'), "what the agent is told stays in the app");
});

test("only a widget's address is taken as one", () => {
  assert.deepEqual(readAppLink("crewbit://app/app_1x?add=1"), { id: "app_1x", add: true });
  assert.deepEqual(readAppLink("crewbit://app/app_1x"), { id: "app_1x", add: false });
  assert.deepEqual(readAppLink("crewbit://app/app_1x?talk=1"), { id: "app_1x", add: false, talk: true });
  assert.deepEqual(readAppLink("crewbit://app/app_1x?run=btn_2"), { id: "app_1x", add: false, run: "btn_2" });
  for (const no of [null, "crewbit://connect?x=app/1", "https://x.com/app/1", "crewbit://app/a/b"]) assert.equal(readAppLink(no), null);
});

const tracker = readyApp(APP_IDEAS.find((x) => x.name === "Task tracker")!);
const todo = (id: string, task: string, due: string | null, priority: string | null, completed: boolean, time: number | null, notes = "") => ({ id, at: 1, task, due, priority, completed, time, notes });
const list = [
  todo("a", "Call the dentist", "2026-12-22", "High", false, 10, "ask about Friday"), todo("b", "Wrap gifts", "2026-12-24", "Medium", false, 45), todo("c", "Buy milk", "2026-12-24", "Low", true, 15),
  todo("d", "Plan the trip", "2027-01-05", "High", false, 120), todo("e", "Clean the car", null, null, false, null), todo("f", "Book a dentist for Sam", "2026-12-27", "Low", false, 5), todo("g", "Taxes", "2026-12-20", "High", true, 200),
];

test("the task tracker: all its fields are entered in one form in the widget", () => {
  const tall = widget(tracker, undefined, env({ height: 480 }));
  tall.tap("Add to tasks");
  assert.deepEqual(tall.find("row").map((r) => r.title), ["Task", "Due", "Reminder", "Repeat", "Priority", "Completed", "Time", "Notes"]);
  tall.tap("Task");
  tall.press("type:Water plants");
  tall.tap("OK");
  tall.tap("Priority", "High", "Tick Completed", "Time", "2", "0", "OK", "Notes");
  tall.press("type:Only the big ones");
  tall.tap("OK", "Reminder", "9:00 AM", "Reminder", "Half an hour later", "OK");
  tall.tap("Save");
  const { id: _id, at: _at, ...made } = tall.now().rows.tasks[0] as Record<string, unknown>;
  assert.deepEqual(made, { task: "Water plants", due: "2026-12-24", reminder: "09:30", repeat: null, priority: "High", completed: true, time: 20, notes: "Only the big ones" });
});

test("the task tracker is filtered in the widget by any of its fields, and by several", () => {
  const w = widget(tracker, { rows: { tasks: list as never }, kept: {} }, env({ width: 340, height: 700 }));
  const shown = () => w.find("row").map((r) => r.title).sort();
  const only = (...taps: string[]) => (w.tap("Filter tasks", ...taps), w.title().startsWith("Filter") || w.find("head")[0].keys.some((k) => k.act === "home") ? w.tap("Show") : undefined, shown());
  const clear = () => w.tap("Clear");
  assert.equal(shown().length, 7);
  assert.deepEqual(only("Priority", "High"), ["Call the dentist", "Plan the trip", "Taxes"]);
  assert.deepEqual(w.find("numbers")[0].items.map((i) => [i.label, i.value]), [["Found", "3"], ["Time in all", "330"]]);
  assert.deepEqual(only("Completed", "No"), ["Call the dentist", "Plan the trip"]);
  assert.ok(w.keys().some(([k]) => k === "High · Not completed"));
  assert.deepEqual(only("Priority", "Medium"), ["Call the dentist", "Plan the trip", "Wrap gifts"]);
  clear();
  assert.deepEqual(only("Due", "Overdue"), ["Call the dentist"], "what is done isn't late");
  assert.deepEqual(only("Due", "Today"), ["Buy milk", "Wrap gifts"]);
  assert.deepEqual(only("Due", "This week"), ["Book a dentist for Sam", "Buy milk", "Call the dentist", "Wrap gifts"]);
  assert.deepEqual(only("Due", "No date"), ["Clean the car"]);
  clear();
  assert.deepEqual(only("Time", "At least", "1", "0", "OK", "At most", "4", "5", "OK"), ["Buy milk", "Call the dentist", "Wrap gifts"]);
  clear();
  w.tap("Filter tasks", "Task");
  w.press("type: Dentist ");
  w.tap("OK");
  w.tap("Show");
  assert.deepEqual(shown(), ["Book a dentist for Sam", "Call the dentist"]);
  clear();
  w.tap("Filter tasks", "Notes");
  w.press("type:friday");
  w.tap("OK");
  w.tap("Show");
  assert.deepEqual(shown(), ["Call the dentist"]);
  assert.equal(w.ops.length, 0, "filtering changes nothing");
  // It stays, also after the widget was left alone, and follows what is entered.
  w.e.now += 3 * 3600_000;
  assert.deepEqual(shown(), ["Call the dentist"]);
  w.tap("Clear", "Filter tasks", "Priority", "Low", "Show", "Filter tasks", "Completed", "No", "Show", "Tick Book a dentist for Sam");
  assert.deepEqual(shown(), []);
  assert.equal(w.find("note")[0].text, "Nothing fits the filter.");
});

test("a filter on something the app no longer has is forgotten", () => {
  const place = { at: NOW, screen: "main" as const, filters: { tasks: { priority: { options: ["Someday"] }, gone: { text: "x" }, due: { when: "today" as const } } } };
  const v = widgetView(widgetApp(tracker, { rows: { tasks: list as never }, kept: {} }), [], place, env({ height: 420 }));
  assert.deepEqual(v.parts.flatMap((p) => (p.part === "row" ? [p.title] : [])), ["Wrap gifts", "Buy milk"]);
});

test("the app's own list filters like the widget", () => {
  const page = appPage(tracker, { rows: {}, kept: {} });
  const code = page.match(/\/\*fit\*\/([\s\S]*?)\/\*end\*\//)![1];
  const inPage = new Function(`${code};return fit`)() as (t: unknown, r: unknown, f: unknown, now: Date) => boolean;
  const t = tracker.tables[0];
  const now = new Date(NOW);
  const filters: Filter[] = [{}, { task: { text: "DENTIST" } }, { notes: { text: "friday" } }, { priority: { options: ["High", "Low"] } }, { completed: { yes: true } }, { completed: { yes: false } }, { time: { min: 10 } }, { time: { max: 45 } }, { time: { min: 10, max: 45 }, priority: { options: ["Low"] } }, ...(Object.keys(SPAN) as Span[]).map((when) => ({ due: { when } }))];
  for (const f of filters) {
    const want = list.map((r) => fits(t, r as never, f, now));
    assert.deepEqual(list.map((r) => inPage(t, r, f, now)), want, JSON.stringify(f));
    assert.ok(want.some(Boolean) || ["tomorrow", "yesterday"].includes(f.due?.when ?? ""), JSON.stringify(f));
  }
});

test("on Android everything is on one form: adding, changing, deleting and filtering", async () => {
  const w = widget(tracker, { rows: { tasks: list as never }, kept: {} }, env({ typing: "form", width: 338, height: 590 }));
  assert.equal(w.view().large, true);
  /** Fills in the form that a tap opens. */
  const fill = (name: string, values: Record<string, unknown>) => {
    const act = w.keys().find(([k]) => k === name)![1];
    const f = w.form(act)!;
    const had = Object.fromEntries(f.fields.map((x) => [x.name, x.picked ?? x.on ?? x.ends ?? x.value]));
    w.press(`put:${JSON.stringify({ kind: f.kind, table: f.table, row: f.row, values: { ...had, ...values } })}`);
    return f;
  };
  const added = fill("Add to tasks", { task: "Water plants", priority: ["High"], time: "7,5", notes: "All" });
  assert.deepEqual(added.fields.map((f) => [f.label, f.kind, f.value ?? f.on ?? f.picked]), [["Task", "text", ""], ["Due", "date", "2026-12-24"], ["Reminder", "time", ""], ["Repeat", "pick", []], ["Priority", "pick", []], ["Completed", "check", false], ["Time", "number", ""], ["Notes", "long", ""]]);
  assert.deepEqual(added.fields[1].near!.map((n) => n.text), ["Today", "Tomorrow"]);
  const { id: _id, at: _at, ...made } = w.now().rows.tasks.at(-1)! as Record<string, unknown>;
  assert.deepEqual(made, { task: "Water plants", due: "2026-12-24", reminder: null, repeat: null, priority: "High", completed: false, time: 7.5, notes: "All" });
  // Nothing in it: nothing is stored, and the form says so.
  assert.ok(added.empty);
  fill("Add to tasks", { task: "  " });
  assert.equal(w.ops.length, 1);

  // Only what is different is stored, all of it at once.
  const change = fill("Wrap gifts", {});
  assert.equal(change.title, "Change Wrap gifts");
  assert.equal(w.ops.length, 1);
  fill("Wrap gifts", { due: "", time: "50", completed: true });
  assert.deepEqual(w.ops[1].req, { op: "update", table: "tasks", row: "b", at: NOW, values: { due: null, completed: true, time: 50 } });

  const all = w.find("row").length;
  fill("Filter tasks", { priority: ["High", "Low"], completed: ["no"], time: ["6", ""] });
  assert.deepEqual(w.find("row").map((r) => r.title).sort(), ["Call the dentist", "Plan the trip", "Water plants"]);
  const again = w.form("sheet:filter")!;
  assert.deepEqual(again.fields.map((f) => f.picked ?? f.ends ?? f.value), ["", [], [], ["High", "Low"], ["no"], ["6", ""], ""]);
  w.press(again.remove!.act);
  assert.equal(w.find("row").length, all);

  const gone = w.form("sheet:row:b")!;
  w.press(gone.remove!.act);
  assert.ok(!w.now().rows.tasks.some((r) => r.id === "b"));
  assert.equal(w.form("sheet:row:b"), null);
  w.press("put:nonsense");
  // Left on a screen of an earlier version, it starts again.
  assert.equal(widgetView(w.given, [], { at: NOW, screen: "form", table: "tasks", draft: {} }, w.e).parts[0].part === "head" && w.title(), "Task tracker");
});

test("texts entered often are a tap away on the form", () => {
  const w = widget(tasks, { rows: { tasks: [...rows, row("d", "Bread", 3, "2026-12-20", true)] }, kept: {} }, env({ typing: "form" }));
  assert.deepEqual(w.form("sheet:add")!.fields[0].near, [{ text: "Bread", value: "Bread" }]);
  assert.equal(w.form("sheet:add")!.fields[1].label, "Cost ($)");
});

test("a chart where there is room for one and a few entries", () => {
  const spend: MiniApp = { ...tasks, id: "app_c", name: "Costs", widgets: [{ kind: "chart", table: "tasks", how: "sum", field: "cost", by: "day" }, { kind: "list", table: "tasks" }] } as MiniApp;
  const tall = env({ width: 340, height: 420 });
  const w = widget(spend, { rows: { tasks: rows }, kept: {} }, tall);
  const [chart] = w.find("chart");
  assert.equal(chart.bars.length, 7);
  const now = new Date(tall.now);
  const today = chart.bars[6];
  assert.ok(today.on);
  assert.equal(today.label, now.toLocaleDateString("en", { weekday: "short" }));
  assert.equal(chart.value, `${today.label} ${today.value}`);
  assert.equal(Math.max(...chart.bars.map((b) => b.high)), 100);
  assert.ok(w.find("row").length >= 2);
  assert.equal(widget(spend, { rows: { tasks: rows }, kept: {} }, env({ width: 340, height: 200 })).find("chart").length, 0);
  assert.equal(widget(spend, { rows: { tasks: [] }, kept: {} }, tall).find("chart").length, 0);
  // The biggest groups first, and what is left out is said.
  const by = widget({ ...spend, widgets: [{ kind: "chart", table: "tasks", how: "count", by: "task" }, spend.widgets[1]] } as MiniApp, { rows: { tasks: Array.from({ length: 21 }, (_, i) => row(`r${i}`, `T${Math.floor(Math.sqrt(i * 2))}`, null, "2026-12-24", false)) }, kept: {} }, tall).find("chart")[0];
  assert.equal(by.bars.length, 5);
  assert.match(by.title, /\(top 5\)$/);
  assert.deepEqual(by.bars.map((b) => Number(b.value)), by.bars.map((b) => Number(b.value)).sort((a, b) => b - a));
});
