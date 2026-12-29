import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_IDEAS, readyApp } from "./apps/build";
import { makeApp } from "./apps/spec";
import { MiniAppStore } from "./apps/store";
import { askData, spanIn } from "./ask";

// A Tuesday, noon.
const NOW = new Date(2026, 11, 29, 12, 0);

async function filled() {
  const m = new Map<string, string>();
  const s = new MiniAppStore({ getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v) });
  await s.ready;
  const add = async (name: string, rows: Record<string, unknown>[], table = 0) => {
    const app = s.list().find((a) => a.name === name)!;
    for (const values of rows) await s.handle(app.id, { op: "add", table: app.tables[table].name, values: values as never });
  };
  for (const n of ["Spending tracker", "Habit tracker", "Workout log", "Task tracker", "Client list", "Notes"]) await s.save({ ...readyApp(APP_IDEAS.find((x) => x.name === n)!), currency: "$" });
  await s.save(makeApp({ name: "Running", tables: [{ name: "runs", fields: [{ name: "km", type: "number" }, { name: "minutes", type: "number" }, { name: "date", type: "date" }] }] }).app);
  await add("Spending", [
    { what: "Groceries", amount: 60, category: "Food", date: "2026-12-28" },
    { what: "Lunch", amount: 12.5, category: "Food", date: "2026-12-10" },
    { what: "Gas", amount: 45, category: "Transport", date: "2026-12-27" },
    { what: "Groceries", amount: 50, category: "Food", date: "2026-11-12" },
    { what: "Groceries", amount: 30, category: "Food", date: "2026-11-30" },
    { what: "Cinema", amount: 20, category: "Fun", date: "2026-10-03" },
  ]);
  await add("Habits", [{ habit: "Exercise", date: "2026-12-29" }, { habit: "Read", date: "2026-12-28" }, { habit: "Read", date: "2026-12-22" }, { habit: "Read", date: "2026-12-21" }]);
  await add("Workouts", [{ exercise: "Bench press", sets: 3, reps: 8, weight: 60, date: "2026-12-20" }, { exercise: "Bench press", sets: 3, reps: 8, weight: 65, date: "2026-12-27" }, { exercise: "Squat", sets: 3, reps: 5, weight: 90, date: "2026-12-27" }]);
  await add("Clients", [{ client: "Zoe", what: "Website", price: 1200, date: "2026-12-05", paid: false }, { client: "Ben", what: "Logo", price: 300, date: "2026-12-06", paid: true }], 1);
  await add("Running", [{ km: 5, minutes: 30, date: "2026-12-28" }, { km: 7.5, minutes: 44, date: "2026-12-29" }, { km: 10, minutes: 61, date: "2026-12-20" }]);
  await add("Task tracker", [{ task: "Change the oil", due: "2026-11-03", completed: true }, { task: "Pay rent", due: "2026-12-29" }, { task: "Dentist", due: "2027-01-08", reminder: "15:00" }, { task: "Call Sam", due: "2026-12-20" }]);
  // Ticked by the app at the time; here it was long ago.
  const tasks = s.list().find((a) => a.name === "Task tracker")!;
  const oil = s.dataOf(tasks.id).rows[tasks.tables[0].name].find((r) => r.task === "Change the oil")! as Record<string, unknown>;
  oil.doneAt = new Date(2026, 10, 4, 9).getTime();
  return s;
}
const store = filled();
const ask = async (q: string) => askData(q, await store, { now: NOW, events: [{ title: "Haircut with Lea", start: new Date(2026, 11, 31, 10, 30).getTime(), end: new Date(2026, 11, 31, 11).getTime(), place: "Main St" }] });
const head = async (q: string) => (await ask(q))?.head ?? null;

test("the time a question is about", () => {
  const span = (q: string) => (({ span }) => span && [span.from, span.to, span.before?.from, span.before?.to])(spanIn(q, NOW));
  assert.deepEqual(span("this month"), ["2026-12-01", "2026-12-31", "2026-11-01", "2026-11-29"]);
  assert.deepEqual(span("last week"), ["2026-12-21", "2026-12-27", "2026-12-14", "2026-12-20"]);
  assert.deepEqual(span("in the last 7 days"), ["2026-12-23", "2026-12-29", "2026-12-16", "2026-12-22"]);
  assert.deepEqual(span("in november"), ["2026-11-01", "2026-11-30", undefined, undefined]);
  assert.deepEqual(span("since march 2025"), ["2025-03-01", "2026-12-29", undefined, undefined]);
  assert.deepEqual(span("in the last three months"), ["2026-09-30", "2026-12-29", "2026-06-30", "2026-09-29"]);
  // February has no 31st: the time before never reaches into the time itself.
  assert.deepEqual((({ span: s }) => [s!.before!.from, s!.before!.to])(spanIn("this month", new Date(2026, 2, 31))), ["2026-02-01", "2026-02-28"]);
  assert.equal(span("ever"), null);
});

test("money: sums, groups, the biggest, and what is owed", async () => {
  const food = (await ask("How much did I spend on food this month?"))!;
  assert.equal(food.head, "$72.50 on food this month");
  assert.equal(food.lines[0], "$22.50 more than by this point last month ($50.00)");
  assert.equal(await head("hey, how much have I spent this month so far?"), "$117.50 this month");
  assert.equal(await head("what did I spend on gas last week"), "$45.00 on gas last week");
  assert.equal(await head("How much money did I spend on groceries in November?"), "$80.00 on groceries in November");
  assert.equal(await head("what do I spend the most on?"), "Food: $152.50 of $217.50");
  assert.equal(await head("what was my biggest expense this month?"), "Groceries, $60.00, yesterday");
  assert.equal(await head("how much do clients owe me?"), "$1,200.00 unpaid");
  // It says so, instead of a sum of something else.
  assert.equal(await head("how much did I spend on pizza this month?"), "Nothing on pizza this month in Spending");
  assert.equal(await head("how much do I spend on food per month on average?"), "$96.58 a month on food");
});

test("how often, how far, and how much of anything", async () => {
  assert.equal(await head("How many times did I read last week?"), "Read: 2 times last week");
  assert.equal(await head("how often did I exercise this month"), "Exercise: 1 time this month");
  assert.equal(await head("how far did I run this week?"), "12.5 km this week");
  assert.equal(await head("how many km did I run in december?"), "22.5 km in December");
  assert.equal(await head("how many minutes did I run this week"), "74 minutes this week");
  assert.equal(await head("what's my heaviest bench press?"), "Bench press, 65 weight, Sunday, Dec 27");
});

test("tasks", async () => {
  assert.equal(await head("how many tasks do I have open?"), "3 tasks open");
  assert.equal(await head("how many overdue tasks do I have?"), "1 task overdue");
  assert.equal(await head("how many tasks are due today for me?"), "1 task due today");
  assert.equal(await head("how many tasks did I finish in november?"), "1 task done in November");
});

test("when something was, and when it is", async () => {
  const oil = (await ask("when did I last change the oil?"))!;
  assert.equal(oil.head, "Nov 4: Change the oil");
  assert.equal(oil.lines[0], "8 weeks ago");
  assert.match((await head("when was the last time I did bench press?"))!, /^Sunday, Dec 27: Bench press$/);
  assert.match((await head("When is my dentist appointment?")) ?? "", /^Jan 8 at (3:00 PM|15:00): Dentist$/);
  assert.match((await head("when is my haircut")) ?? "", /^Thursday, Dec 31 at 10:30( AM)?: Haircut with Lea$/);
});

test("what isn't about the user's entries is left to others", async () => {
  for (const q of [
    "How much protein should I eat per day?",
    "how many calories are in my banana",
    "How long did the war last?",
    "how much does my iPhone cost",
    "When did I last see the northern lights?",
    "how far is my office from the station",
    "what's the best way to organize my week?",
    "why do I spend so much on food",
    "How many people live in our city?",
    "I spent 12 on lunch",
    "What is the total population of Japan",
    "how much time do I need to run 5 km",
    "how many tasks can a manager handle",
    "what's my best option here",
  ])
    assert.equal(await head(q), null, q);
});
