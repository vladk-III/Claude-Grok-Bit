import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_IDEAS, readyApp } from "./apps/build";
import { MiniAppStore } from "./apps/store";
import type { DayEvent } from "./apps/today";
import { askData } from "./ask";

// A Tuesday, noon.
const NOW = new Date(2026, 11, 29, 12, 0);
const at = (d: number, h: number, min = 0) => new Date(2026, 11, d, h, min).getTime();
const EVENTS: DayEvent[] = [
  { title: "Breakfast", start: at(29, 8), end: at(29, 9) },
  { title: "Standup", start: at(29, 14), end: at(29, 14, 30) },
  { title: "Haircut", start: at(31, 13), end: at(31, 14), place: "Main St" },
  { title: "Party", start: at(31, 20), end: at(32, 2) },
  { title: "New Year", start: at(32, 0), end: at(33, 0), allDay: true },
  { title: "Workshop", start: at(35, 9), end: at(35, 18) },
];
async function filled() {
  const m = new Map<string, string>();
  const s = new MiniAppStore({ getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v) });
  await s.save(readyApp(APP_IDEAS.find((x) => x.name === "Task tracker")!));
  const app = s.list()[0];
  for (const values of [{ task: "Pay rent", due: "2026-12-31" }, { task: "Call Sam", due: "2026-12-31", reminder: "15:00" }, { task: "Old one", due: "2026-12-31", completed: true }])
    await s.handle(app.id, { op: "add", table: app.tables[0].name, values: values as never });
  return s;
}
const store = filled();
const ask = async (q: string, events: DayEvent[] | undefined = EVENTS) => askData(q, await store, { now: NOW, events });
const plain = (x: unknown) => JSON.parse(JSON.stringify(x).replace(/[\u202f\u00a0]/g, " "));
const head = async (q: string) => (await ask(q))?.head ?? null;

test("what a day has", async () => {
  const thu = plain(await ask("What do I have on Thursday?"));
  assert.equal(thu.head, "5 things on Thursday, Dec 31".replace("5", "4"));
  assert.deepEqual(thu.lines, ["1:00 PM Haircut, Main St", "3:00 PM Call Sam (task)", "8:00 PM Party", "Pay rent (task)"]);
  assert.equal(await head("what's on today"), "1 thing today");
  assert.equal(await head("what's on tomorrow?"), "Nothing tomorrow");
  assert.equal(await head("any meetings on thursday"), "2 things on Thursday, Dec 31");
  assert.deepEqual((await ask("what's happening friday"))!.lines, ["12:00 AM Party", "All day: New Year"].reverse());
  const week = plain(await ask("What does my week look like this week?"));
  assert.match(week.head, /^7 things this week$/);
  assert.match(week.lines[0], /^Today: 2:00 PM Standup/);
  assert.equal(await head("what do i have next week"), "1 thing next week");
});

test("when the user is free", async () => {
  assert.equal(await head("Am I free Thursday at 1:30pm?"), "Not free Thursday, Dec 31 at 1:30 PM");
  assert.equal(await head("am i free thursday at 4pm"), "Free Thursday, Dec 31 at 4:00 PM");
  assert.equal(await head("am I free tomorrow?"), "Tomorrow is free");
  assert.equal(await head("am i busy on thursday afternoon"), "Thursday, Dec 31 afternoon: free 12:00 PM – 1:00 PM, 2:00 PM – 6:00 PM");
  assert.equal(await head("do I have time this afternoon?"), "This afternoon: free 12:00 PM – 2:00 PM, 2:30 PM – 6:00 PM");
  assert.equal(await head("am I free this morning"), "This morning is over");
  assert.equal(await head("am i free on monday morning"), "Monday, Jan 4 morning: free 6:00 AM – 9:00 AM");
  const when = (await ask("When am I free next week?"))!;
  assert.equal(when.head, "Your free time next week");
  assert.equal(when.lines[0], "Monday, Jan 4: 8:00 AM – 9:00 AM, 6:00 PM – 8:00 PM");
});

test("no calendar to look in: says so, and never that the user is free", async () => {
  const s = await store;
  assert.equal(askData("am I free thursday?", s, { now: NOW })!.head, "I can't see your calendar here");
  assert.equal(askData("any meetings thursday?", s, { now: NOW })!.head, "I can't see your calendar here");
  const got = askData("what do i have on thursday", s, { now: NOW })!;
  assert.equal(got.head, "2 things on Thursday, Dec 31");
  assert.match(got.lines.at(-1)!, /can't see your calendar/);
});

test("other questions are left to others", async () => {
  for (const q of ["what's on the shopping list for friday", "what should I cook on friday", "is there a train tomorrow", "what is happening in Berlin tomorrow", "what's the weather tomorrow", "what do I have to pack for friday", "is the museum free on sunday", "what do I have", "what happened yesterday", "Do I have time to learn Spanish this week", "what's on tv tonight", "what day is tomorrow", "what does next week mean"])
    assert.equal(await head(q), null, q);
});
