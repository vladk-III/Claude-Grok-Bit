import assert from "node:assert/strict";
import { test } from "node:test";
import { homeApp, readAppLink, storeTaps } from "./home";
import { makeApp } from "./spec";
import { MiniAppStore } from "./store";

const app = makeApp({
  name: "Tasks",
  currency: "$",
  tables: [{ name: "tasks", fields: [{ name: "task", type: "text" }, { name: "cost", type: "money" }, { name: "due", type: "date" }, { name: "done", type: "yesno" }] }],
  widgets: [
    { kind: "total", table: "tasks", how: "sum", field: "cost", when: "today" },
    { kind: "total", table: "tasks", how: "sum", field: "cost", when: "month" },
    { kind: "total", table: "tasks", how: "count", when: "all" },
  ],
}).app;
const row = (id: string, task: string, cost: number | null, due: string, done: boolean) => ({ id, at: 1, task, cost, due, done });
const rows = [row("a", "Bread", 3, "2026-12-24", true), row("b", "Gifts", 40, "2026-12-24", false), row("c", "Cake", 10.5, "2026-12-26", false)];

test("numbers are right on the days after too", () => {
  const h = homeApp(app, { rows: { tasks: rows }, kept: {} }, new Date(2026, 11, 24, 23, 50));
  const [today, month, all] = h.numbers.map((n) => n.values);
  assert.deepEqual(today.slice(0, 4), ["$43.00", "$0.00", "$10.50", "$0.00"]);
  assert.equal(month[7], "$53.50"); // Dec 31
  assert.equal(month[8], "$0.00"); // Jan 1
  assert.equal(month.at(-1), "$0.00");
  assert.deepEqual(all, ["3"]);
  assert.equal(h.from, "2026-12-24");
});

test("the list: open ones first, with a date that stays true", () => {
  const { list } = homeApp(app, { rows: { tasks: rows }, kept: {} });
  assert.equal(list!.tick, "done");
  assert.deepEqual(list!.rows.map((r) => [r.title, r.value, r.sub, r.done]), [["Cake", "$10.50", "Dec 26", false], ["Gifts", "$40.00", "Dec 24", false], ["Bread", "$3.00", "Dec 24", true]]);
  const many = Array.from({ length: 20 }, (_, i) => row(`r${i}`, `T${i}`, null, "", false));
  assert.equal(homeApp(app, { rows: { tasks: many }, kept: {} }).list!.more, 8);
});

test("calculators and pages have just their name", () => {
  const calc = makeApp({ name: "Tip", widgets: [{ kind: "calc", inputs: [{ name: "bill", value: 1 }], results: [{ name: "tip", formula: "bill / 10" }] }] }).app;
  const h = homeApp(calc, { rows: {}, kept: {} });
  assert.deepEqual([h.numbers, h.list], [[], undefined]);
});

test("ticks from the home screen are stored; those for deleted entries are dropped", async () => {
  const m = new Map<string, string>();
  const store = new MiniAppStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) });
  await store.save(app);
  const saved = (await store.handle(app.id, { op: "add", table: "tasks", values: { task: "Bread" } }))!;
  const tap = { app: app.id, table: "tasks", field: "done", value: true };
  assert.deepEqual(await storeTaps(store, [{ ...tap, key: "1", row: saved.id }, { ...tap, key: "2", row: "gone" }]), ["1", "2"]);
  assert.equal(store.dataOf(app.id).rows.tasks[0].done, true);
});

test("only a widget's address is taken as one", () => {
  assert.deepEqual(readAppLink("crewbit://app/app_1x?add=1"), { id: "app_1x", add: true });
  assert.deepEqual(readAppLink("crewbit://app/app_1x"), { id: "app_1x", add: false });
  for (const no of [null, "crewbit://connect?x=app/1", "https://x.com/app/1", "crewbit://app/a/b"]) assert.equal(readAppLink(no), null);
});
