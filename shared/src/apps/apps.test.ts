import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFormula } from "./formula";
import { APP_IDEAS, appAsk, buildRequest, readDesign, runAppTool, withoutDerived, tableText, type AppAccess } from "./build";
import { coerce, makeApp, possibleWidgets, type MiniApp } from "./spec";
import { MiniAppStore } from "./store";
import { appPage } from "./page";
import { runCrew } from "../engine/run";
import { blankAgent } from "../presets";
import type { ChatMessage, Provider, RunEvent } from "../types";

const memory = (full = false) => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { if (full && k.startsWith("crewbit:app:")) throw new Error("quota"); m.set(k, v); }, removeItem: (k: string) => void m.delete(k) };
};
const spending = () => makeApp(readDesign("NAME: Spending\nTABLE expenses: what (text); amount (money); category (choice: Food/Fun); date (date)")).app;
const ask = (text: string, apps: MiniApp[] = [], recent?: MiniApp) => appAsk([{ role: "user", text }], apps, recent);

test("requests to build are told apart from ones that only mention an app", () => {
  for (const [text, kind] of [
    ["Build me a spending tracker with categories", "data"],
    ["can you make an app to log my workouts?", "data"],
    ["I want an app that tracks my plants", "data"],
    ["Create a tip calculator that splits the bill", "calc"],
    ["make me a snake game", "page"],
    ["Please design a simple website for my bakery", "page"],
  ]) {
    const a = ask(text);
    assert.equal(a?.do === "build" && a.kind, kind, text);
  }
  for (const text of ["Write a story about an app", "What's the best budgeting app?", "Make a marketing plan for my app", "write an email about the website", "How do I build an app?", "Give me app ideas", "make a list of game ideas", "build muscle in 3 months", "Write a review of the app"]) assert.equal(ask(text), null, text);
});

test("build requests are found wherever they stand in the message", () => {
  for (const text of [
    "Create a to-do list widget", "Make a workout plan app", "I keep forgetting my pills. Build me a widget to track them.", "Build a simple, clean widget for my expenses",
    "Hey Bit, make an app for my reading list", "Can you research good stretches and build an app to log them", "Build something that tracks my sleep",
    "I was wondering if you could create a mood widget", "Work for 2 hours and build me a budgeting app", "Go ahead and build a meal plan widget",
  ]) assert.equal(ask(text)?.do, "build", text);
  for (const text of [
    "Write a plan for an app", "Make a list of the best app ideas", "How do people make money and build an app business?", "I tried to build an app and make a website but failed. Any tips?",
    "Make something to eat with eggs", "Research the best note taking apps", "Write an app review", "Give me a report on fitness app usage", "Tell me about widget design", "Just build it",
  ]) assert.equal(ask(text), null, text);
});

test("'just build it' builds what was asked before, unless it is built already", () => {
  const chat = [{ role: "user" as const, text: "Something to log my water every day" }, { role: "agent" as const, text: "Here is what I found…" }, { role: "user" as const, text: "No, just build the widget" }];
  const a = appAsk(chat, []);
  assert.equal(a?.do, "build");
  assert.match(a!.request, /^Something to log my water/);
  assert.equal(appAsk(chat, [spending()], spending())?.do, "change");
});

test("a helper chain and a director crew build the app instead of researching it", async () => {
  for (const mode of ["chain", "director"] as const) {
    const store = new MiniAppStore(memory());
    const agents = ["Bit", "Researcher", "Skeptic"].map((name) => ({ ...blankAgent(name), name, provider: "p", webSearch: true }));
    const events: RunEvent[] = [];
    const local = { generate: async () => assert.fail("a known design needs no model") } as never;
    const history: ChatMessage[] = [{ id: "u", role: "user", text: "Hi! I spend too much. Build me a spending tracker with categories and a monthly total", createdAt: 1 }];
    const tools = { available: () => ["web" as const], run: async () => assert.fail("nothing to look up") as never };
    await runCrew({ agents, providers: [{ id: "p", name: "L", kind: "local", baseUrl: "", apiKey: "" } as Provider], crew: { agentIds: agents.map((a) => a.id), mode, rounds: 1 }, history }, (e) => events.push(e), new AbortController().signal, (async () => assert.fail("no network")) as never, { local, apps: store, tools });
    assert.deepEqual(events.filter((e) => e.type === "error"), [], mode);
    assert.equal(store.list().length, 1, mode);
    assert.equal(events.filter((e) => e.type === "app").length, 1, mode);
    assert.equal(events.filter((e) => e.type === "turn_start").length, 1, mode);
  }
});

test("everything the Apps screen sends is taken as a request to build", () => {
  for (const idea of [...APP_IDEAS.map((x) => x.ask), "a bookshelf", "tracks my plants", "an app that rolls dice", "make me something for recipes", "counts down to a list of birthdays"]) {
    assert.equal(ask(buildRequest(idea))?.do, "build", idea);
  }
});

test("changes, entries and questions find the right app", () => {
  const app = spending();
  assert.equal(ask("add a notes field", [app], app)?.do, "change");
  assert.equal(ask("add a chart by category", [app], app)?.do, "change");
  assert.equal(ask("log 12.50 for lunch", [app], app)?.do, "add");
  assert.equal(ask("add 9 euros for coffee to my spending tracker", [app])?.do, "add");
  assert.equal(ask("how much did I spend this month in my spending app?", [app])?.do, "read");
  assert.equal(ask("how much have I spent this month?", [app], app)?.do, "read");
  assert.equal(ask("what's the capital of France?", [app], app), null);
  assert.equal(ask("add a notes field", [app]), null);
  assert.equal(ask("add dinner with Sam to my calendar", [app], app), null);
});

test("formulas: names with spaces, order of operations, nothing else", () => {
  assert.deepEqual(parseFormula("bill * tip percent / 100", ["bill", "tip percent", "tip"]), ["/", ["*", ["v", "bill"], ["v", "tip percent"]], ["n", 100]]);
  for (const bad of ["alert(1)", "bill +", "constructor", "bill bill", "(bill"]) assert.throws(() => parseFormula(bad, ["bill"]));
});

test("a design is tidied: broken parts are left out and named", () => {
  const { app, problems } = makeApp({
    name: "<b>Trips</b>",
    tables: [{ name: "Trips", fields: [{ name: "Place", type: "string" }, { name: "Cost", type: "money" }, { name: "id", type: "number" }, { name: "Kind", type: "choice", options: ["Work"] }] }],
    widgets: [{ kind: "total", table: "trips", how: "sum", field: "cost" }, { kind: "total", table: "trips", how: "sum", field: "place" }, { kind: "chart", table: "hotels", by: "day" }, { kind: "dance" }],
  });
  assert.equal(/[<>]/.test(app.name), false);
  assert.deepEqual(app.tables[0].fields.map((f) => [f.name, f.type]), [["place", "text"], ["cost", "money"], ["id no", "number"], ["kind", "text"]]);
  assert.deepEqual(app.widgets.map((w) => w.kind), ["total", "chart", "list"].filter((k) => app.widgets.some((w) => w.kind === k)));
  assert.ok(problems.some((p) => p.includes("place")));
  assert.ok(problems.some((p) => p.includes("no such kind")));
});

test("every widget offered for a table survives the check", () => {
  const { tables } = spending();
  const all = possibleWidgets(tables);
  const { app, problems } = makeApp({ tables, widgets: all.slice(0, 24) as unknown as Record<string, unknown>[] });
  assert.deepEqual(problems, []);
  assert.equal(app.widgets.length, all.length + 1);
});

test("the store checks entries, keeps them, and survives a restart", async () => {
  const disk = memory();
  const store = new MiniAppStore(disk);
  const app = spending();
  await store.save(app);
  const row = await store.handle(app.id, { op: "add", table: "expenses", values: { what: "Lunch", amount: "12,50", category: "food", date: "2026-12-24", hack: 1 } });
  assert.deepEqual([row!.amount, row!.category, "hack" in row!], [12.5, "Food", false]);
  await assert.rejects(store.handle(app.id, { op: "add", table: "expenses", values: { amount: "lots" } }), /number/);
  await assert.rejects(store.handle(app.id, { op: "add", table: "expenses", values: { what: "x", date: "2026-02-31" } }), /date/);
  await assert.rejects(store.handle(app.id, { op: "add", table: "expenses", values: {} }), /something/);
  await assert.rejects(store.handle(app.id, { op: "add", table: "nope", values: {} }), /no table/);
  await store.handle(app.id, { op: "update", table: "expenses", row: row!.id, values: { amount: 13 } });
  const again = new MiniAppStore(disk);
  await again.ready;
  assert.equal(again.dataOf(app.id).rows.expenses[0].amount, 13);
  await again.remove(app.id);
  assert.equal(disk.m.has(`crewbit:app:${app.id}`), false);
});

test("a change keeps entries, also under a new field name, and undo brings the old design back", async () => {
  const store = new MiniAppStore(memory());
  const app = spending();
  await store.save(app);
  await store.handle(app.id, { op: "add", table: "expenses", values: { what: "Lunch", amount: 5 } });
  const next = makeApp({ tables: [{ name: "expenses", fields: [{ name: "shop", type: "text" }, ...app.tables[0].fields.slice(1), { name: "notes", type: "long" }] }] }, app).app;
  await store.save(next);
  // Two fields differ, so nothing is guessed; the old value is still in the entry.
  assert.equal(store.dataOf(app.id).rows.expenses[0].what, "Lunch");
  await store.undo(app.id);
  const renamed = makeApp({ tables: [{ name: "expenses", fields: [{ name: "shop", type: "text" }, ...app.tables[0].fields.slice(1)] }] }, app).app;
  await store.save(renamed);
  assert.equal(store.dataOf(app.id).rows.expenses[0].shop, "Lunch");
  await store.undo(app.id);
  assert.equal(store.get(app.id)!.tables[0].fields[0].name, "what");
  assert.equal(store.dataOf(app.id).rows.expenses[0].what, "Lunch");
});

test("a full device says so and shows what is really saved", async () => {
  const store = new MiniAppStore(memory(true));
  const app = spending();
  await store.save(app);
  await assert.rejects(store.handle(app.id, { op: "add", table: "expenses", values: { what: "x" } }), /storage is full/);
  assert.deepEqual(store.dataOf(app.id).rows, {});
});

test("nothing typed or generated can break out of the page's data", () => {
  const app = makeApp({ name: "X</script><script>alert(1)", widgets: [{ kind: "page", html: "<!doctype html><html><head><title>t</title><style>p{}</style></head><body><p>hi</p></body></html>" }] }).app;
  const html = appPage(app, { rows: {}, kept: { a: "</script><img src=x onerror=alert(1)>" } });
  assert.equal(html.match(/<\/script>/g)!.length, 2);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /<style>p\{\}<\/style><p>hi<\/p>/);
});

test("sums for the model are worked out by the app", () => {
  const t = spending().tables[0];
  const now = new Date(2026, 11, 24, 12);
  const rows = [["Food", 10, "2026-12-24"], ["Fun", 5.5, "2026-12-01"], ["Food", 100, "2026-11-30"]].map(([category, amount, date], i) => ({ id: `${i}`, at: i, what: "x", category, amount, date }) as never);
  const text = tableText(t, rows, 2, now);
  assert.match(text, /this month: 2 entries; amount sum 15\.5/);
  assert.match(text, /this month by category \(amount\): Food 10, Fun 5\.5/);
  assert.match(text, /1 older ones not shown/);
});

test("yes/no, dates and choices are read the way people write them", () => {
  assert.equal(coerce({ name: "done", type: "yesno" }, "Yes"), true);
  assert.equal(coerce({ name: "n", type: "number" }, "1,200"), 1200);
  assert.equal(coerce({ name: "n", type: "money" }, "€ 3,5"), 3.5);
  assert.throws(() => coerce({ name: "c", type: "choice", options: ["A", "B"] }, "C"), /A, B/);
});

test("what the app works out by itself isn't stored too", () => {
  const { tables } = makeApp(readDesign("NAME: S\nTABLE expenses: what (text); amount (money); date (date); month (text); year (number); total (money)\nTABLE totals: month (text); total (money)")).app;
  assert.deepEqual(withoutDerived(tables, "a spending tracker").map((t) => t.fields.map((f) => f.name)), [["what", "amount", "date"]]);
  const jobs = makeApp(readDesign("NAME: C\nTABLE clients: name (text); phone (text)\nTABLE jobs: client (text); price (money)")).app.tables;
  assert.equal(withoutDerived(jobs, "clients and jobs").length, 2);
});

// ---- through a whole run -------------------------------------------------------------

const small: Provider = { id: "p", name: "Phone", kind: "local", baseUrl: "", apiKey: "" };
const run = async (text: string, replies: string[], store: MiniAppStore, history: Partial<ChatMessage>[] = [], agents = 1) => {
  const asked: string[] = [];
  const events: RunEvent[] = [];
  const ids = Array.from({ length: agents }, (_, i) => `a${i}`);
  await runCrew(
    {
      agents: ids.map((id) => ({ ...blankAgent(id), name: id, provider: "p", model: "tiny", webSearch: false })),
      providers: [small],
      crew: { agentIds: ids, mode: "relay", rounds: 1 },
      history: [...history, { role: "user", text }].map((m, i) => ({ id: `${i}`, createdAt: 0, ...m })) as ChatMessage[],
    },
    (e) => events.push(e),
    new AbortController().signal,
    (() => Promise.reject(new Error("no network"))) as never,
    {
      apps: store,
      local: {
        async generate(o) {
          asked.push(o.messages.map((m) => m.content).join("\n"));
          o.onText(replies.shift() ?? "fine");
          return { inputTokens: 1, outputTokens: 1 };
        },
      },
    },
  );
  return { asked, events, text: events.flatMap((e) => (e.type === "text" ? [e.text] : [])).join("") };
};

test("a small model builds an app from one short design, once per crew", async () => {
  const store = new MiniAppStore(memory());
  const r = await run("Build me an app to track my plants in €", ["NAME: Plants\nTABLE plants: name (text); price (money); watered (date)", "Add photos."], store, [], 2);
  assert.equal(store.list().length, 1);
  const app = store.list()[0];
  assert.equal(app.currency, "€");
  assert.ok(app.widgets.some((w) => w.kind === "total"));
  assert.equal(r.events.filter((e) => e.type === "app").length, 1);
  assert.match(r.asked[1], /was just built/);
});

test("our own ideas are built from their known design, without the model", async () => {
  for (const idea of APP_IDEAS) {
    const store = new MiniAppStore(memory());
    const r = await run(buildRequest(idea.ask), [], store);
    assert.equal(r.asked.length, 0, idea.name);
    assert.ok(store.list()[0].widgets.length >= (idea.design.includes("INPUT") ? 1 : 2), idea.name);
  }
});

test("a garbled design is asked for again", async () => {
  const store = new MiniAppStore(memory());
  const r = await run("Build me an app to track my cat's meals", ["NAME: Cat\nTABLE meals: text ets ets w (date)", "NAME: Cat\nTABLE meals: food (text); amount (text); date (date)"], store);
  assert.equal(r.asked.length, 2);
  assert.deepEqual(store.list()[0].tables[0].fields.map((f) => `${f.name} ${f.type}`), ["food text", "amount number", "date date"]);
});

test("asking for a chart only changes what's shown", async () => {
  const store = new MiniAppStore(memory());
  const app = spending();
  await store.save(app);
  const r = await run("show a chart by category", [], store, [{ role: "agent", text: "Built.", appId: app.id }]);
  const now = store.get(app.id)!;
  assert.deepEqual(now.tables, app.tables);
  assert.deepEqual(now.widgets.map((w) => w.kind), ["chart", "list"]);
  assert.equal(r.asked.length, 0);
  assert.equal((now.widgets[0] as { by: string }).by, "category");
  await run("remove the chart", [], store, [{ role: "agent", text: "Built.", appId: app.id }]);
  assert.deepEqual(store.get(app.id)!.widgets.map((w) => w.kind), ["list"]);
});

test("entries: only what the user said is saved", async () => {
  const store = new MiniAppStore(memory());
  const app = spending();
  await store.save(app);
  const r = await run("log 12.50 for lunch yesterday", ["what: Lunch\namount: 12.50\ncategory: Food\ndate: yesterday"], store, [{ role: "user", text: "build it" }, { role: "agent", text: "Built.", appId: app.id }]);
  const row = store.dataOf(app.id).rows.expenses[0];
  const d = new Date();
  d.setDate(d.getDate() - 1);
  assert.deepEqual([row.what, row.amount, row.category, Number(String(row.date).slice(8))], ["Lunch", 12.5, "Food", d.getDate()]);
  assert.match(r.text, /Added to \*\*Spending\*\*/);
  await run("log lunch in my spending app", ["what: Lunch\namount: 99\ncategory: -\ndate: -"], store);
  assert.equal(store.dataOf(app.id).rows.expenses[1].amount, null);
});

test("questions are answered from the stored data", async () => {
  const store = new MiniAppStore(memory());
  const app = spending();
  await store.save(app);
  await store.handle(app.id, { op: "add", table: "expenses", values: { what: "Tea", amount: 4 } });
  const r = await run("how much did I spend in my spending app?", ["You spent 4."], store);
  assert.match(r.asked[0], /amount sum 4/);
});

test("online agents get the data tools only when switched on, and one app per message", async () => {
  const store = new MiniAppStore(memory());
  const app = spending();
  await store.save(app);
  const access: AppAccess = { store, chatApps: [], home: false };
  await assert.rejects(runAppTool("app_data", { app: app.id }, access, false, () => {}), /no app with that id/);
  assert.match(await runAppTool("app_data", { app: app.id }, access, true, () => {}), /0 entries/);
  await assert.rejects(runAppTool("app_add", { app: app.id, table: "expenses", entries: [{ cost: 3 }] }, access, true, () => {}), /No field cost/);
  await runAppTool("app_build", { name: "Quiz", tables: [], widgets: [{ kind: "page", html: "<p>Hi</p>" }] }, access, false, () => {});
  await assert.rejects(runAppTool("app_build", { name: "Quiz 2", tables: [], widgets: [{ kind: "page", html: "<p>Hi</p>" }] }, access, false, () => {}), /Another agent/);
});
