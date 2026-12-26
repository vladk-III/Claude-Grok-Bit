import assert from "node:assert/strict";
import { test } from "node:test";
import { makeApp, type MiniApp } from "./spec";
import { MiniAppStore } from "./store";
import { formatNumber, pressWidget, readAppLink, storeOps, widgetApp, widgetView, withOps, type Part, type WidgetApp, type WidgetEnv, type WidgetOp, type WidgetPlace } from "./widget";

const NOW = new Date(2026, 11, 24, 15, 0).getTime();
const env = (more: Partial<WidgetEnv> = {}): WidgetEnv => ({ now: NOW, width: 300, height: 320, typing: "box", ...more });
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
  const find = <K extends Part["part"]>(kind: K) => view().parts.filter((p): p is Extract<Part, { part: K }> => p.part === kind);
  return { given, ops, view, keys, press, tap, find, e, now: () => withOps(given, ops), title: () => find("head")[0].title };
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
  assert.deepEqual(w.find("row").map((r) => [r.title, r.value, r.sub, r.done]), [["Cake", "$10.50", "Dec 26", false], ["Gifts", "$40.00", "Dec 24", false], ["Bread", "$3.00", "Dec 24", true]]);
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
  assert.equal(little.find("row")[0].title, "Cake");
});

test("an entry is added without leaving the widget, and the app stores it once", async () => {
  const store = new MiniAppStore(memory());
  await store.save(tasks);
  const w = widget(tasks);
  w.tap("Add to tasks");
  assert.equal(w.title(), "Task");
  assert.deepEqual(w.view().ask, { title: "Task", value: "", long: false });
  w.press("typed:Milk: 2 litres");
  assert.equal(w.title(), "Cost");
  w.tap("1", "2", ".", "5");
  assert.equal(w.find("big")[0].text, "12.5");
  w.tap("Next", "Bath");
  assert.equal(w.title(), "Due");
  w.tap("Tomorrow");
  assert.equal(w.title(), "Tasks");
  assert.deepEqual(w.find("row").map((r) => [r.title, r.value, r.sub]), [["Milk: 2 litres", "$12.50", "Bath · Dec 25"]]);
  w.tap("Tick Milk: 2 litres");
  const keys = w.ops.map((o) => o.key);
  assert.deepEqual([...keys].sort(), keys);
  assert.deepEqual(await storeOps(store, w.ops), keys);
  await storeOps(store, w.ops); // the phone closed the app before it could say so
  const saved = store.dataOf(tasks.id).rows.tasks;
  assert.equal(saved.length, 1);
  const { id: _id, at, ...values } = saved[0];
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
  w.tap("Add to tasks", "Save");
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
  const HIGH = { normal: { head: 48, numbers: 52, row: 44, keys: 48, big: 40, note: 32, clock: 52 }, small: { head: 32, numbers: 40, row: 32, keys: 32, big: 28, note: 24, clock: 40 } };
  for (const app of [tasks, two]) {
    for (const [width, height, typing] of [[134, 134, "keys"], [314, 134, "keys"], [314, 330, "keys"], [160, 110, "box"], [250, 200, "box"], [380, 420, "box"]] as const) {
      const store = new MiniAppStore(memory());
      await store.save(app);
      const w = widget(app, app === tasks ? { rows: { tasks: rows }, kept: {} } : undefined, env({ width, height, typing }));
      for (const r of w.given.rows.tasks ?? []) await store.handle(app.id, { op: "add", table: "tasks", values: { ...r } });
      for (let i = 0; i < 400; i++) {
        const v = w.view();
        const used = v.parts.reduce((n, p) => n + HIGH[v.small ? "small" : "normal"][p.part], 0);
        assert.ok(used <= height, `${width}x${height}: ${used} high: ${JSON.stringify(v.parts).slice(0, 400)}`);
        const all = w.keys().filter(([, act]) => act && !act.startsWith("open"));
        assert.ok(all.length > 0);
        const act = all[random(all.length)][1];
        w.press(act === "type" ? `typed:Word ${random(5)}` : act);
        w.e.now += 700;
      }
      const real = new MiniAppStore(memory());
      await real.save(app);
      const start = w.given.rows.tasks ?? [];
      for (const r of start) await real.handle(app.id, { op: "add", table: "tasks", values: { ...r } });
      assert.equal((await storeOps(real, w.ops)).length, w.ops.length);
      for (const t of app.tables) {
        // The rows it began with have other ids in this store, so compare the ones made in the widget.
        const made = (list: { id: string }[]) => list.filter((r) => r.id.startsWith("row_") && w.ops.some((o) => o.req.op === "add" && o.req.id === r.id));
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
