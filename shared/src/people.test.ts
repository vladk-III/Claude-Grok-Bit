import assert from "node:assert/strict";
import { test } from "node:test";
import { askData } from "./ask";
import { sortOut } from "./capture";
import { heardFrom, importBirthdays, keepPerson, peopleAsked, peopleSaid } from "./people";
import { dayExtras } from "./apps/also";
import { APP_IDEAS, readyApp, tableText } from "./apps/build";
import { dayNotices } from "./apps/notices";
import { appPage } from "./apps/page";
import { nextBirthday, peopleOf, touchOf } from "./apps/people";
import { MiniAppStore } from "./apps/store";
import { DAY_PREFS } from "./apps/today";
import { todayApp, widgetApp, widgetView } from "./apps/widget";

// A Tuesday, noon.
const NOW = new Date(2026, 11, 29, 12, 0);
function fresh() {
  const m = new Map<string, string>();
  const s = new MiniAppStore({ getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v) });
  const say = async (text: string) => (await keepPerson(text, s, NOW))?.text ?? null;
  const rows = () => s.list().filter((a) => a.tables.some(peopleOf)).flatMap((a) => Object.values(s.dataOf(a.id).rows).flat());
  return { s, say, rows };
}

test("what is said about people, and what isn't", () => {
  const d = (x: string) => peopleSaid(x, NOW);
  assert.deepEqual(d("Sarah's birthday is March 3"), { do: "birthday", name: "Sarah", day: "1904-03-03" });
  assert.deepEqual(d("My mom’s birthday is on 14 June 1961."), { do: "birthday", name: "Mom", day: "1961-06-14" });
  assert.deepEqual(d("remember that Ben Ortiz's birthday is 2/29"), { do: "birthday", name: "Ben Ortiz", day: "1904-02-29" });
  assert.deepEqual(d("Leo was born on 25.12.1990"), { do: "birthday", name: "Leo", day: "1990-12-25" });
  assert.deepEqual(d("Tom's birthday is tomorrow"), { do: "birthday", name: "Tom", day: "1904-12-30" });
  assert.deepEqual(d("remind me to keep in touch with Ben every month"), { do: "often", name: "Ben", every: "Monthly" });
  assert.deepEqual(d("catch up with aunt Rosa every 3 months"), { do: "often", name: "Aunt Rosa", every: "Every 3 months" });
  assert.deepEqual(d("I called Ben yesterday"), { do: "talked", name: "Ben", day: "2026-12-28" });
  for (const x of ["When is Sarah's birthday?", "my birthday is March 3", "buy a cake for Sarah's birthday", "add Sarah's birthday to my calendar on March 3", "remind me to call mom every week", "Sarah's birthday party is great", "his birthday is March 3"]) assert.equal(d(x), null, x);
});

test("the next birthday, with its age, over the new year and on leap days", () => {
  const p = peopleOf(readyApp(APP_IDEAS.find((x) => x.name === "People")!).tables[0])!;
  const b = (birthday: string, now = NOW) => nextBirthday(p, { id: "a", at: 0, birthday }, now);
  assert.deepEqual(b("1990-12-29"), { day: "2026-12-29", days: 0, turns: 36 });
  assert.deepEqual(b("1904-01-05"), { day: "2027-01-05", days: 7 });
  assert.deepEqual(b("2000-02-29"), { day: "2027-02-28", days: 61, turns: 27 });
  const t = (every: string, last: string | null, at = NOW.getTime()) => touchOf(p, { id: "a", at, "keep in touch": every, "last talked": last }, NOW);
  assert.deepEqual(t("Weekly", "2026-12-20"), { days: -2, since: 9 });
  assert.deepEqual(t("Monthly", null), { days: 30 }, "counts from when they were added");
  assert.equal(t("No", "2020-01-01"), null);
});

test("kept by saying it, and asked about", async () => {
  const { s, say, rows } = fresh();
  assert.equal(await say("I called the bank"), null);
  assert.match((await say("Sarah's birthday is January 5, 1990"))!, /Sarah’s birthday\*\* is January 5, 1990\. That's in 7 days, turning 37/);
  assert.match((await say("Tom's birthday is December 29"))!, /today!/);
  await say("keep in touch with Sarah every week");
  await say("stay in touch with Ben every month");
  assert.equal(s.list().length, 1);
  assert.equal(rows().length, 3, "one entry for each person");
  assert.match((await say("I talked to Sarah 10 days ago"))!, /10 days ago/);
  const ask = (x: string) => askData(x, s, { now: NOW });
  assert.equal(ask("When is Sarah's birthday?")?.head, "Sarah’s birthday: January 5, 1990");
  assert.equal(ask("how old is Sarah?")?.head, "Sarah is 36");
  assert.equal(ask("Whose birthday is next?")?.head, "Next: Tom, today");
  assert.deepEqual(ask("any birthdays next month?")?.lines, ["Sarah: January 5, in 7 days, turns 37"]);
  assert.deepEqual(ask("who should I call?")?.lines, ["Sarah, last talked 10 days ago"]);
  assert.equal(ask("when did I last talk to Sarah?")?.head, "Sarah: 10 days ago");
  for (const x of ["When is Nadia's birthday?", "who should I vote for?", "what should I get Sarah for her birthday?"]) assert.equal(peopleAsked(x, s, NOW), null, x);
  await say("I texted Sarah");
  assert.equal(ask("who should I call?")?.head, "You're in touch with everyone");
  const app = s.list()[0];
  assert.match(tableText(app.tables[0], s.dataOf(app.id).rows.people, 20, NOW), /Next birthdays: .*Sarah/);
});

test("in Today, its widget and the notifications", async () => {
  const { s, say } = fresh();
  for (const x of ["Sarah's birthday is January 5, 1990", "Tom's birthday is December 29", "Zoe's birthday is July 1", "keep in touch with Zoe every week"]) await say(x);
  await say("I talked to Zoe 9 days ago");
  const lists = () => s.list().map((app) => ({ app, rows: s.dataOf(app.id).rows }));
  assert.deepEqual(dayExtras(lists(), NOW.getTime()).map((x) => [x.kind, x.title, x.sub, x.value]), [["birthday", "Tom’s birthday", "", "Today"], ["birthday", "Sarah’s birthday", "Turns 37", "In 7 days"], ["touch", "Catch up with Zoe", "Last talked 9 days ago", ""]]);
  // With Thingkin closed: from what the widget has, also when the rest of the day is switched off.
  for (const more of [true, false]) {
    const prefs = { ...DAY_PREFS, more };
    const { inside } = todayApp(s.list().map((a) => widgetApp(a, s.dataOf(a.id))), [], NOW.getTime(), prefs);
    const said = dayNotices(inside!, [], prefs, new Date(2026, 11, 29, 8).getTime());
    assert.deepEqual(said.map((n) => [new Date(n.at).getDate(), n.title]), [[29, "Sarah’s birthday is in 7 days"], [29, "It’s Tom’s birthday"], [5, "It’s Sarah’s birthday"]]);
  }
  assert.equal(dayNotices(lists(), [], { ...DAY_PREFS, birthdays: { on: false, at: "09:00", before: 7 } }, new Date(2026, 11, 29, 8).getTime()).length, 0);
});

test("from the contacts once, and deleted ones stay away", async () => {
  const { s, say, rows } = fresh();
  await say("keep in touch with Ben every month");
  const list = [{ name: "Ben", day: "1985-04-02" }, { name: "Dana Cole", day: "--07-19" }, { name: "Odd", day: "soon" }];
  const got = await importBirthdays(s, list, [], NOW);
  assert.equal(got.added, 2);
  assert.deepEqual(rows().map((r) => [r.name, r.birthday]).sort(), [["Ben", "1985-04-02"], ["Dana Cole", "1904-07-19"]]);
  const dana = rows().find((r) => r.name === "Dana Cole")!;
  await s.handle(got.app, { op: "remove", table: "people", row: dana.id });
  assert.equal((await importBirthdays(s, list, got.names, NOW)).added, 0);
  assert.equal(rows().length, 1);
});

test("texts count as being in touch, and a brain dump knows birthdays", async () => {
  const { s, say, rows } = fresh();
  await say("keep in touch with Ben every month");
  await heardFrom(s, [{ who: "Ben Ortiz", at: new Date(2026, 11, 27) }, { who: "Ben Ortiz", at: new Date(2026, 11, 20) }, { who: "Someone", at: NOW }]);
  assert.equal(rows()[0]["last talked"], "2026-12-27");
  await sortOut("call the bank tomorrow, Sarah's birthday is March 3", s, { now: NOW });
  assert.equal(rows().find((r) => r.name === "Sarah")?.birthday, "1904-03-03");
});

test("its own widget shows whoever is next first, and a form that doesn't guess a birthday", async () => {
  const { s, say } = fresh();
  for (const x of ["Zoe's birthday is July 1", "Tom's birthday is December 29"]) await say(x);
  const app = s.list()[0];
  const data = widgetApp(app, s.dataOf(app.id));
  const view = JSON.stringify(widgetView(data, [], null, { now: NOW.getTime(), width: 360, height: 420 } as never));
  // Told by the clock of the device, as the widget is.
  assert.match(view, /"title":"Tom".*"title":"Zoe"|"title":"Zoe".*"title":"Tom"/);
  // Agents' forms and the page as well leave it empty.
  assert.match(appPage(app, s.dataOf(app.id), {} as never), /function birthOf\(t\)\{ return t\.fields\.filter\(function\(f\)\{return f\.type==="date"&&\/\\b\(birthday/);
});
