import assert from "node:assert/strict";
import { test } from "node:test";
import { addSheet, appFromSheet, readCells, readSheet, toCsv } from "./sheet";
import { localDate } from "./spec";
import { readSteps, splitSaid, splitTask, spread } from "./steps";
import { MiniAppStore } from "./store";
import { putTask } from "./tasks";

const store = () => {
  const m = new Map<string, string>();
  return new MiniAppStore({ getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v) });
};
const types = (csv: string) => Object.fromEntries(readSheet(csv)!.table.fields.map((f) => [f.name, f.type]));

test("cells: separators, quotes, line ends", () => {
  assert.deepEqual(readCells('a,b\r\n"x, ""y""\nz",2\r\n\r\n'), [["a", "b"], ['x, "y"\nz', "2"]]);
  assert.deepEqual(readCells("a;b\n1,5;2\n"), [["a", "b"], ["1,5", "2"]]);
  assert.deepEqual(readCells("\uFEFFa\tb\n1, 2\t3"), [["a", "b"], ["1, 2", "3"]]);
});

test("columns are what their values are", () => {
  const csv = `My budget 2026,,,,,,,,
Date,Shop,Amount,Category,Paid,Phone,Time,Long note,Rating
03/25/2026,Rewe,"$1,234.50",Food,yes,0301234,9:30 am,${"word ".repeat(30)},4
04/02/2026,Aldi,$3,Food,no,0309999,14:05,,5
04/03/2026,Bahn,$49,Travel,yes,0307777,18:00,,3
04/04/2026,Lidl,$5,food,no,0301111,18:30,,2
04/05/2026,BVG,$3.20,Travel,,0302222,08:00,,1
04/06/2026,Edeka,$7,Food,x,0303333,09:00,,5
`;
  assert.deepEqual(types(csv), { date: "date", shop: "text", amount: "money", category: "choice", paid: "yesno", phone: "text", time: "time", "long note": "long", rating: "number" });
  const s = readSheet(csv)!;
  assert.equal(s.currency, "$");
  assert.deepEqual([s.rows[0].date, s.rows[0].amount, s.rows[0].phone, s.rows[0].time, s.rows[0].paid], ["2026-03-25", 1234.5, "0301234", "09:30", true]);
  assert.equal(s.rows[3].category, "Food");
  // Day first, told by the 25 or by the dots; decimal commas.
  assert.deepEqual(readSheet("Tag;Betrag\n25/03/2026;1.234,50\n01/04/2026;3,20")!.rows, [{ tag: "2026-03-25", betrag: 1234.5 }, { tag: "2026-04-01", betrag: 3.2 }]);
  assert.equal(readSheet("Tag;x\n01.04.2026;a")!.rows[0].tag, "2026-04-01");
  assert.equal(readSheet("day,x\n01/04/2026,a")!.rows[0].day, "2026-01-04");
  assert.equal(readSheet("day,x\n01/04/2026,a", "e", true)!.rows[0].day, "2026-04-01");
  assert.equal(readSheet("day,x\n12 March 2026,a")!.rows[0].day, "2026-03-12");
  assert.equal(readSheet("just one line"), null);
  assert.equal(readSheet(""), null);
});

test("a spreadsheet becomes an app, comes back out, and is added only once", async () => {
  const s = store();
  const csv = "Item,Price,Bought\nMilk,1.20,yes\nBread,2.50,no\n=1+1,3,no\n";
  const { app, rows } = await appFromSheet(s, "shopping_list 2026.csv", csv);
  assert.equal(app.name, "Shopping list 2026");
  assert.equal(rows, 3);
  assert.ok(app.widgets.some((w) => w.kind === "list") && app.widgets.some((w) => w.kind === "total"));
  const kept = s.dataOf(app.id).rows.entries;
  assert.equal(new Set(kept.map((r) => r.id)).size, 3);
  const out = toCsv(app.tables[0], kept);
  assert.equal(out, "\uFEFFitem,price,bought\r\nMilk,1.2,yes\r\nBread,2.5,no\r\n'=1+1,3,no\r\n");
  const again = await addSheet(s, app.id, "item;price;shop\nMilk;1,20;Aldi\nEggs;3,10;Aldi\n");
  // Milk is ticked in the app and not in the file, so it is another entry.
  assert.deepEqual(again, { added: 2, skipped: 0, ignored: ["shop"] });
  assert.deepEqual(await addSheet(s, app.id, "item,price\nEggs,3.10\n"), { added: 0, skipped: 1, ignored: [] });
  await assert.rejects(addSheet(s, app.id, "foo,bar\n1,2\n"), /None of its columns/);
  await assert.rejects(appFromSheet(s, "x.csv", "nothing here"), /There is no table/);
  assert.equal((await appFromSheet(s, "shopping_list 2026.csv", csv)).app.name, "Shopping list 2026 2");
  assert.equal(s.list().length, 2);
});

test("a big file is cut, one that doesn't fit leaves nothing behind", async () => {
  const s = store();
  const got = await appFromSheet(s, "big.csv", `n,text\n${Array.from({ length: 5200 }, (_, i) => `${i},row ${i}`).join("\n")}`);
  assert.deepEqual([got.rows, got.left], [5000, 200]);
  assert.equal(new Set(s.dataOf(got.app.id).rows.entries.map((r) => r.id)).size, 5000);
  await assert.rejects(appFromSheet(s, "huge.csv", `a,b\n${Array.from({ length: 400 }, (_, i) => `${i},${"x".repeat(6000)}`).join("\n")}`), /full/);
  assert.equal(s.list().length, 1);
});

test("asking to split a task", () => {
  const now = new Date(2026, 11, 29, 12);
  assert.deepEqual(splitSaid("Break down the garage cleanup by Sunday", now), { title: "Garage cleanup", due: "2027-01-03" });
  assert.deepEqual(splitSaid("Can you split \"plan the trip\" into small steps?", now), { title: "Plan the trip" });
  assert.deepEqual(splitSaid("break my task write the thesis into 5 manageable steps by January 20", now), { title: "Write the thesis", due: "2027-01-20" });
  for (const m of ["Break it down for me", "Split the bill", "Break down this text into parts", "Why did the car break down?", "Break down the problem", "split into teams"]) assert.equal(splitSaid(m, now), null, m);
});

test("steps are read, spread over the days and put on the list", async () => {
  const now = new Date();
  const at = (n: number) => localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  assert.deepEqual(readSteps("Sure! Here are the steps:\nSTEP 1: Measure the **walls**.\n- STEP Buy paint | 30\nSTEP Buy paint\nSTEP Paint the bedroom\nGood luck!", "Paint the bedroom"), ["Measure the walls", "Buy paint"]);
  assert.deepEqual(spread(4, at(1), now), [at(0), at(0), at(0), at(1)]);
  assert.deepEqual(spread(3, undefined, now), [at(0), at(0), at(0)]);
  assert.deepEqual(spread(3, at(20), now), [at(0), at(1), at(2)], "one a day, not weeks apart");
  assert.deepEqual(spread(3, at(-4), now), [at(0), at(0), at(0)]);
  const s = store();
  await putTask(s, { title: "Buy paint" });
  const got = await splitTask(s, { title: "Paint the bedroom", due: at(2) }, async (_r, t) => (assert.match(t, /Paint the bedroom/), "STEP Measure the walls\nSTEP Buy paint\nSTEP Paint the first coat"));
  assert.equal(got.length, 2);
  const rows = s.dataOf(got[0].app).rows[got[0].table];
  assert.deepEqual(rows.map((r) => [r.task, r.due]), [["Buy paint", at(0)], ["Paint the first coat", at(2)], ["Measure the walls", at(0)]]);
  assert.match(String(rows[1].notes), /^Step 3 of 3: Paint the bedroom$/);
  assert.deepEqual(await splitTask(s, { title: "x y" }, async () => "I can't do that."), []);
});
