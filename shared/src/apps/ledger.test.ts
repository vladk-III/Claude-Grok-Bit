import assert from "node:assert/strict";
import { test } from "node:test";
import { askData } from "../ask";
import { sortOut } from "../capture";
import { readScreen } from "../screen";
import { weekOf, weekText } from "../week";
import { readDesign, tableText } from "./build";
import { balanceOnScreen, keepLedger, ledgerSaid } from "./ledger";
import { logSaid } from "./log";
import { makeApp, possibleWidgets, widgetTitle, type MiniApp } from "./spec";
import { MiniAppStore } from "./store";
import { chartOf, widgetApp, widgetView } from "./widget";

const NOW = new Date(2026, 11, 29, 12, 0);
/** The ready-made app as it was when it kept every stake. */
export function oldApp(): MiniApp {
  const draft = readDesign("NAME: Predictions\nTABLE predictions: prediction (text); stake (money); returned (money); result (choice: Open/Won/Lost/Deposit/Withdrawal); date (date)");
  const all = possibleWidgets(makeApp(draft).app.tables);
  const widgets = [all[0], all[1], all.find((w) => w.kind === "chart")!, { kind: "list", table: "predictions" }];
  return { ...makeApp({ ...draft, widgets: widgets as never }).app, currency: "$" };
}
async function fresh() {
  const m = new Map<string, string>();
  const s = new MiniAppStore({ getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v) });
  await s.save(oldApp());
  const say = async (text: string) => (await keepLedger(text, s, NOW))?.text ?? null;
  const rows = () => Object.values(s.dataOf(s.list()[0].id).rows).flat();
  return { s, say, rows };
}

test("what is said about predictions, and what isn't", () => {
  const d = (x: string) => ledgerSaid(x, NOW);
  assert.deepEqual(d("My sports prediction balance is $1,350.50"), { do: "balance", to: 1350.5 });
  assert.deepEqual(d("set my prediction balance to 200"), { do: "balance", to: 200 });
  assert.deepEqual(d("I bet 20 on the Lakers to win today"), { do: "open", what: "Lakers to win", stake: 20 });
  assert.deepEqual(d("I put $20 on the Lakers"), { do: "open", what: "Lakers", stake: 20 });
  assert.deepEqual(d("Lakers won, paid 45"), { do: "settle", won: true, what: "Lakers", back: 45 });
  assert.deepEqual(d("I won 25 on the Lakers"), { do: "settle", won: true, what: "Lakers", profit: 25 });
  assert.deepEqual(d("the Lakers lost"), { do: "settle", won: false, what: "Lakers" });
  assert.deepEqual(d("I lost my bet on the Lakers"), { do: "settle", won: false, what: "Lakers" });
  assert.deepEqual(d("I deposited 100 to my prediction account"), { do: "move", amount: 100 });
  assert.deepEqual(d("withdrew $50 from my betting balance"), { do: "move", amount: -50 });
  for (const x of ["Should I bet 20 on the Lakers?", "I put 20 on the table", "who won?", "I deposited 100 at the bank", "What if the Lakers lost?", "I bet 20 people come", "We won", "I think the Lakers won"]) assert.equal(d(x), null, x);
});

test("a balance from the first deposit to the last result", async () => {
  const { s, say, rows } = await fresh();
  assert.match((await say("my prediction balance is $300"))!, /up to date[\s\S]*\*\*\$300\*\*/);
  assert.match((await say("I bet 20 on Lakers to beat Celtics"))!, /\*\*\$280\*\*/);
  assert.match((await say("I bet 50 on Chiefs over 24 points"))!, /\*\*\$230\*\*/);
  assert.match((await say("I bet 10 on Lakers over 110"))!, /\*\*\$220\*\*/);
  assert.match((await say("the Lakers won"))!, /Which one/);
  assert.match((await say("Lakers Celtics won"))!, /How much came back/);
  assert.match((await say("Lakers Celtics paid 45"))!, /\$45 back on \$20, \+\$25[\s\S]*\*\*\$265\*\*/);
  assert.match((await say("the Chiefs lost"))!, /−\$50[\s\S]*\*\*\$265\*\*/);
  // A film that won, or a team nobody predicted, is nothing to keep.
  assert.equal(await say("Oppenheimer won"), null);
  assert.equal(rows().length, 4);
  const ask = (x: string) => askData(x, s, { now: NOW });
  assert.equal(ask("What's my prediction balance?")!.head, "Balance: $265");
  assert.deepEqual(ask("What's my prediction balance?")!.lines, ["Open: 1, $10 at stake", "Lost $25 so far", "1 won, 1 lost (50% won)", "From Predictions"]);
  assert.equal(ask("How did my predictions do this month?")!.head, "Lost $25 this month");
  assert.equal(ask("What's my win rate on predictions?")!.head, "1 won, 1 lost (50% won)");
  assert.equal(ask("Which of my bets are open?")!.head, "Open: 1, $10 at stake");
  for (const x of ["What's my bank balance?", "Should I bet on the Lakers?", "How much did I spend this month?"]) assert.equal(ask(x), null, x);
  // Stakes aren't spending, and spending is no stake.
  assert.deepEqual(logSaid("I spent $12 on lunch", s.list().map((app) => ({ app, rows: s.dataOf(app.id).rows })), NOW), []);
  assert.match(tableText(s.list()[0].tables[0], rows(), 5, NOW), /Balance now: 265 .*Won or lost so far: -25, 1 won and 1 lost\. Open: 1, 10 at stake/);
  assert.match(weekText(weekOf(s.list().map((app) => ({ app, rows: s.dataOf(app.id).rows })), NOW)), /−\$25/);
});

test("the widget shows the balance, the month and how it went", async () => {
  const { s, say, rows } = await fresh();
  await say("my prediction balance is $300");
  await say("I bet 20 on Lakers");
  await say("Lakers paid 45");
  await say("I bet 10 on Bulls");
  const app = s.list()[0];
  assert.deepEqual(app.widgets.map(widgetTitle), ["Balance", "Won or lost this month", "Balance by day", "Predictions"]);
  const first = rows()[0] as Record<string, unknown>;
  first.date = "2026-12-26";
  const data = widgetApp(app, s.dataOf(app.id));
  const chart = chartOf(data, app.widgets.find((w) => w.kind === "chart") as never, NOW, 300)!;
  assert.deepEqual(chart.bars.map((b) => b.value), ["$0.00", "$0.00", "$0.00", "$300.00", "$300.00", "$300.00", "$315.00"]);
  const text = JSON.stringify(widgetView(data, [], null, { now: NOW.getTime(), width: 360, height: 420 } as never));
  for (const x of ["$315.00", "$25.00", "+$25.00", "−$10.00", "+$300.00"]) assert.ok(text.includes(x), x + text);
});

test("a screenshot of the site sets the balance, and adds what is open once", async () => {
  assert.equal(balanceOnScreen("9:41\nMy bets\nBalance\n$412.75\nOdds +150"), 412.75);
  assert.equal(balanceOnScreen("Checking account\nBalance $4,200.00\nTransfer"), null);
  const { s, rows } = await fresh();
  const screen = "9:41\nSportsbook\nBalance $412.75\nOpen bets\nLakers to win\nWager $20.00\nTo win $45.00";
  const ask = async () => "PREDICTIONS | prediction: Lakers to win | stake: $20.00 | result: Open";
  await readScreen(screen, s, { ask, now: NOW });
  assert.equal(askData("what's my prediction balance", s, { now: NOW })!.head, "Balance: $412.75");
  const n = rows().length;
  const again = await readScreen(screen, s, { ask, now: NOW });
  assert.equal(again.added.length, 0);
  assert.equal(rows().length, n);
  // Without any agent the balance still arrives.
  await readScreen(screen.replace("412.75", "500.00"), s, { now: NOW });
  assert.equal(askData("what's my prediction balance", s, { now: NOW })!.head, "Balance: $500");
  const got = await sortOut("I bet 15 on Bulls to win, call mom tomorrow", s, { now: NOW });
  assert.equal(got.added.length, 2);
  assert.equal(askData("what's my prediction balance", s, { now: NOW })!.head, "Balance: $485");
});
