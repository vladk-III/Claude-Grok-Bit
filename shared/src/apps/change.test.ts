import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_IDEAS, appAsk, appToolsFor, performApp, readDesign, readyApp } from "./build";
import { plainChange, wantsDesign } from "./change";
import { makeApp, type MiniApp } from "./spec";
import { MiniAppStore } from "./store";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const tasks = makeApp({ ...readDesign("NAME: Tasks\nTABLE tasks: task (text); due (date); priority (choice: High/Medium/Low); completed (yes/no); time (number); notes (long text)"), widgets: [{ kind: "total", table: "tasks", how: "sum", field: "time", when: "month" }, { kind: "chart", table: "tasks", how: "count", by: "priority" }, { kind: "list", table: "tasks" }] }).app;
const spending = makeApp(readDesign("NAME: Spending\nTABLE expenses: what (text); amount (money); date (date)")).app;
const ask = (text: string, apps: MiniApp[] = [tasks, spending], recent?: MiniApp) => appAsk([{ role: "user", text }], apps, recent);

const CHANGES = [
  "Add a field for the shop to my tasks app", "Edit the task tracker widget so it shows notes", "Can you update the task tracker widget to include a shop field?",
  "Make the tasks widget show time this week", "I'd like the tasks app to have a location field", "My tasks widget needs a location field", "In my Tasks app, add a location field",
  "Modify my tasks widget: add a location field", "add an option Urgent to priority in Tasks", "Rename the time field to minutes in my tasks app", "Give the tasks app a chart by priority",
  "Change Tasks: remove the chart", "Change priority in my task tracker to numbers from 1 to 5", "The task tracker widget should have a field for who it's for", "Please remove the notes field from the tasks widget",
];
test("asking for a change to an app or widget is understood, however it's worded, in a new chat too", () => {
  for (const text of CHANGES) {
    const a = ask(text);
    assert.deepEqual([a?.do, a && "app" in a && a.app.name], ["change", "Tasks"], text);
  }
  // "The widget": the only one there is, the one this chat is about, or else it's asked.
  for (const text of ["Remove the chart from the widget", "Can you change the widget so I can enter the shop?", "Edit my widget"]) {
    assert.equal(ask(text)?.do, "which", text);
    assert.equal(ask(text, [tasks])?.do, "change", text);
    assert.equal(ask(text, [spending, tasks], tasks)?.do, "change", text);
  }
});

test("entries, new apps and talk about other things are not changes", () => {
  for (const [text, want] of [
    ["Build a new widget for my plants", "build"], ["Make me a widget that tracks my tasks", "build"], ["add buy milk to my tasks app", "add"], ["Add milk to the tasks widget", "add"],
    ["add chart review for Monday to my tasks list", "add"], ["tick off the dentist in my tasks app", "edit"], ["what's due this week in my tasks app?", "read"],
    ["Update my resume to include my new job", undefined], ["What makes a good widget?", undefined], ["Fix the app crash in my React project", undefined], ["Add a chart to my presentation", undefined],
  ] as const) assert.equal(ask(text)?.do, want, text);
});

test("in the widget's own box, a change to the widget is told apart from something to do", () => {
  for (const text of ["add a field for the shop", "add a location field", "add fields for shop and aisle", "add urgent to priority", "remove the chart", "remove the notes field", "rename the time field to minutes", "rename time to minutes", "add a chart by priority", "show the total time this week", "change the widget: add a cost field", "rename the app to chores", "the widget should show the notes"])
    assert.ok(wantsDesign(text, tasks), text);
  for (const text of ["call the dentist", "add call the dentist", "add chart review for monday", "add fill in the tax form", "add option paper for sam", "change the oil", "change dentist to friday", "remove the dentist", "add a field trip on friday", "update the website", "add buy a table for the kitchen", "rename the photos", "add milk to the list", "show dad the new form", "change priority of dentist to high", "change notes for the dentist to bring x-rays"])
    assert.ok(!wantsDesign(text, tasks), text);
});

const fields = (a: MiniApp | null) => a?.tables[0].fields.map((f) => `${f.name}:${f.type}`).slice(6);
test("plain changes are read off the words, without a model", () => {
  for (const [text, want] of [
    ["add a field for the shop", ["shop:text"]], ["add a location field", ["location:text"]], ["add fields for shop, aisle and price", ["shop:text", "aisle:text", "price:money"]], ["add a yes/no field called urgent", ["urgent:yesno"]],
    ["Add the following fields: cost, start date and people (number)", ["cost:money", "start date:date", "people:number"]], ["to my tasks app add a comments field", ["comments:long"]], ["add a size field: S, M or L", ["size:choice"]], ["In my Tasks app, add a location field.", ["location:text"]],
    ["Can you update the task tracker widget to include a shop field", ["shop:text"]],
  ] as const) assert.deepEqual(fields(plainChange(text.replace(/^can you /i, ""), tasks)), want, text);
  const size = plainChange("add a size field with options small, medium and large", tasks)!.tables[0].fields[6];
  assert.deepEqual(size.options, ["Small", "Medium", "Large"]);
  const options = (text: string) => plainChange(text, tasks)?.tables[0].fields[2].options;
  assert.deepEqual(options("add an option urgent to priority"), ["High", "Medium", "Low", "Urgent"]);
  assert.deepEqual(options("add Urgent and Someday to the priority options"), ["High", "Medium", "Low", "Urgent", "Someday"]);
  assert.deepEqual(options("remove Low from priority"), ["High", "Medium"]);
  // What is shown of a field goes with it.
  const renamed = plainChange("rename the time field to minutes and remove the priority field", tasks)!;
  assert.deepEqual(renamed.tables[0].fields.map((f) => f.name), ["task", "due", "completed", "minutes", "notes"]);
  assert.deepEqual(renamed.widgets, [{ kind: "total", table: "tasks", how: "sum", field: "minutes", when: "month" }, { kind: "list", table: "tasks" }]);
  assert.equal(plainChange("rename the app to house chores", tasks)!.name, "House chores");
  assert.equal(plainChange("Rename my tasks app to Chores", tasks)!.name, "Chores");
  // Anything less clear is for the model.
  for (const text of ["make it nicer", "add a chart by priority", "add a field so I can see who asked me for it and why", "remove the chart", "add a mood field and a chart of it", "turn time into hours and minutes"]) assert.equal(plainChange(text, tasks), null, text);
});

test("a change is made, keeps the entries and can be undone; filtering needs none", async () => {
  const store = new MiniAppStore(memory());
  await store.save(tasks);
  await store.handle(tasks.id, { op: "add", table: "tasks", values: { task: "Dentist", time: 30 } });
  const seen: string[] = [];
  const say = (text: string) => performApp(ask(text, store.list())!, { access: { store, chatApps: [], home: true }, generate: async () => assert.fail("no model needed"), noThink: false, contextTokens: 4000, onApp: (id) => void seen.push(id) });
  assert.match((await say("Rename the time field to minutes in my tasks widget"))!, /: renamed time to minutes\. Your/);
  assert.equal(store.dataOf(tasks.id).rows.tasks[0].minutes, 30);
  await store.undo(tasks.id);
  assert.equal(store.dataOf(tasks.id).rows.tasks[0].time, 30);
  assert.match((await say("Change my tasks widget so I can filter by priority"))!, /already: tap the filter button/);
  assert.match((await say("Edit my tasks widget"))!, /What should change/);
  assert.equal(seen.length, 3);
});

test("ready-made apps come without a model, each under a name of its own", () => {
  for (const idea of APP_IDEAS) {
    const app = readyApp(idea);
    assert.ok(app.widgets.length > 0, idea.name);
    assert.equal(app.icon, idea.icon);
    assert.equal(readyApp(idea, [app.name]).name, `${app.name} 2`);
  }
  const t = readyApp(APP_IDEAS.find((x) => x.name === "Task tracker")!);
  assert.deepEqual(t.tables[0].fields.map((f) => [f.name, f.type]), [["task", "text"], ["due", "date"], ["reminder", "time"], ["repeat", "choice"], ["priority", "choice"], ["completed", "yesno"], ["time", "number"], ["notes", "long"]]);
});

test("an online agent told to change an app sees how it's made", () => {
  const store = { list: () => [tasks, spending], homeScreen: () => "" } as unknown as MiniAppStore;
  const { prompt, tools } = appToolsFor({ store, chatApps: [tasks.id], home: false }, false);
  assert.match(prompt, /Tasks \(id/);
  assert.ok(!prompt.includes("Spending"));
  assert.ok(tools.some((x) => x.name === "app_change") && !tools.some((x) => x.name === "app_data"));
});
