import assert from "node:assert/strict";
import { test } from "node:test";
import { askData } from "../ask";
import { readScreen } from "../screen";
import { weekOf, weekText } from "../week";
import { APP_IDEAS, readyApp, tableText } from "./build";
import { keepLedger } from "./ledger";
import { makeApp, type MiniApp } from "./spec";
import { MiniAppStore } from "./store";
import { logSaid } from "./log";
import { pressWidget, widgetApp, widgetForm, widgetView, type WidgetOp, type WidgetPlace } from "./widget";

const NOW = new Date(2026, 11, 29, 12, 0);
const on = (m = new Map<string, string>()) => ({ m, s: new MiniAppStore({ getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v) }) });
const ready = () => ({ ...readyApp(APP_IDEAS.find((x) => x.name === "Prediction balance")!), currency: "$" });
const seen = (s: MiniAppStore, height = 300) => JSON.stringify(widgetView(widgetApp(s.list()[0], s.dataOf(s.list()[0].id)), [], null, { now: NOW.getTime(), width: 360, height } as never));

test("the prediction app keeps one number: the account total", async () => {
  const { s } = on();
  await s.save(ready());
  const [app] = s.list();
  assert.deepEqual(app.widgets.map((w) => w.kind), ["total", "list"]);
  assert.match(seen(s), /Tap \+ to enter your total/);
  const say = async (x: string) => (await keepLedger(x, s, NOW))?.text ?? null;
  assert.match((await say("my prediction balance is $300"))!, /Updated[\s\S]*Account total: \*\*\$300\*\*/);
  assert.match((await say("my account total is 412.75"))!, /\*\*\$412\.75\*\*/);
  assert.match((await say("my account total is 412.75"))!, /as well/);
  assert.match((await say("I deposited 100 to my prediction account"))!, /\*\*\$512\.75\*\*/);
  // Single predictions aren't kept any more.
  for (const x of ["I bet 20 on the Lakers", "Lakers won, paid 45", "my credit card account balance is 90"]) assert.equal(await say(x), null, x);
  const rows = s.dataOf(app.id).rows.updates;
  assert.equal(rows.length, 3);
  const view = seen(s);
  assert.ok(view.includes("$512.75") && view.includes("Account total") && view.includes("Updated"), view);
  for (const x of ["$300", "$412", "Filter"]) assert.ok(!view.includes(x), x + view);
  assert.ok(seen(s, 120).includes("$512.75"));
  const ask = (x: string) => askData(x, s, { now: NOW });
  for (const x of ["What's my prediction balance?", "what's my account total?", "How are my predictions doing?"]) assert.equal(ask(x)?.head, "Account total: $512.75", x);
  assert.equal(ask("How much did I spend this month?"), null);
  assert.match(tableText(app.tables[0], rows, 5, NOW), /Account total now: 512\.75/);
  assert.doesNotMatch(tableText(app.tables[0], rows, 5, NOW), / sum /);
  const lists = s.list().map((a) => ({ app: a, rows: s.dataOf(a.id).rows }));
  assert.deepEqual(logSaid("I spent $12 on lunch", lists, NOW), []);
  assert.match(weekText(weekOf(lists, NOW)), /\$512\.75/);
  await readScreen("Sportsbook\nBalance $600.00\nOpen bets\nWager $20.00", s, { now: NOW, ask: async () => "" });
  assert.equal(ask("what's my account total?")!.head, "Account total: $600");
});

test("typing a new total in the widget", async () => {
  const { s } = on();
  await s.save(ready());
  const [app] = s.list();
  const env = { now: NOW.getTime(), width: 360, height: 300 } as never;
  const data = widgetApp(app, s.dataOf(app.id));
  let place: WidgetPlace | null = null;
  let ops: WidgetOp[] = [];
  for (const act of ["add", "type:3", "type:5", "type:0", "save"]) {
    const got = pressWidget(data, ops, place, act, NOW.getTime());
    place = got.place;
    ops = [...ops, ...got.ops.filter((o) => !ops.some((x) => x.key === o.key))];
  }
  // The phone's own form, with the day filled in.
  assert.deepEqual(widgetForm(data, [], null, "sheet:add", NOW.getTime())?.fields.map((f) => f.label), ["Account total ($)", "Date"]);
  assert.match(JSON.stringify(widgetView(widgetApp(app, s.dataOf(app.id)), ops, place, env)), /\$350\.00/);
});

test("an app that kept every stake turns into the total, once, and Undo brings it back", async () => {
  const { m, s } = on();
  const table = { name: "predictions", fields: [{ name: "prediction", type: "text" }, { name: "stake", type: "money" }, { name: "returned", type: "money" }, { name: "result", type: "choice", options: ["Open", "Won", "Lost", "Deposit", "Withdrawal"] }, { name: "date", type: "date" }] };
  const old = { ...makeApp({ name: "Predictions", tables: [table] as never }).app, currency: "$" } as MiniApp;
  await s.save(old);
  const add = (values: Record<string, unknown>) => s.handle(old.id, { op: "add", table: "predictions", values });
  await add({ prediction: "Starting balance", returned: 300, result: "Deposit", date: "2026-12-26" });
  await add({ prediction: "Lakers", stake: 20, returned: 45, result: "Won", date: "2026-12-28" });
  await add({ prediction: "Bulls", stake: 10, result: "Open", date: "2026-12-28" });
  const next = on(m).s;
  await next.ready;
  assert.deepEqual(next.list()[0].tables.map((t) => t.name), ["updates"]);
  assert.deepEqual(next.dataOf(old.id).rows.updates.map((r) => [r.date, r["account total"]]), [["2026-12-26", 300], ["2026-12-28", 315]]);
  assert.ok(seen(next).includes("$315.00"));
  assert.equal(next.dataOf(old.id).rows.predictions.length, 3);
  await new Promise((r) => setTimeout(r, 5));
  await next.undo(old.id);
  const again = on(m).s;
  await again.ready;
  assert.deepEqual(again.list()[0].tables.map((t) => t.name), ["predictions"]);
  assert.equal(again.dataOf(old.id).rows.predictions.length, 3);
});
