import assert from "node:assert/strict";
import { test } from "node:test";
import { runCrew } from "../engine/run";
import type { LocalRuntime } from "../engine/local";
import { planDay, readTasks } from "../plan";
import { blankAgent } from "../presets";
import { applyRunEvent } from "../client";
import type { ToolHost } from "../connectors";
import type { ChatMessage, Provider } from "../types";
import { appToolsFor, runAppTool, type AppAccess } from "./build";
import { localDate } from "./spec";
import { MiniAppStore } from "./store";
import { eventSaid, putTask, taskSaid, type Added } from "./tasks";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) };
};
const NOW = new Date(2026, 11, 28, 10, 0); // a Monday
const all = (store: MiniAppStore) => store.list().flatMap((a) => Object.values(store.dataOf(a.id).rows).flat());

test("what counts as asking for a task", () => {
  for (const x of ["Remind me to call mom tomorrow at 3pm", "please remind me tomorrow to water the plants", "Add milk to my to-do list", "add a task: renew passport", "Don't let me forget to pay rent", "remind me about the dentist on Friday"])
    assert.equal(taskSaid(x, NOW)?.sure, true, x);
  assert.equal(taskSaid("I need to call the dentist tomorrow", NOW)?.sure, false);
  for (const x of ["Remind me what we said about Rome", "remind me how to boil eggs", "build me a task tracker", "add a reminder field to my task app", "I need to know what the weather is tomorrow", "What do I have to do tomorrow?", "I have to say, tomorrow looks good", "Create a task app with due dates", "I need help. The exam is tomorrow"])
    assert.equal(taskSaid(x, NOW), null, x);
});

test("appointments are read off the words", () => {
  assert.deepEqual(eventSaid("Put lunch with Sam on my calendar on Friday from 1 to 2pm", NOW), { title: "Lunch with Sam", start: "2027-01-01T13:00", end: "2027-01-01T14:00" });
  assert.deepEqual(eventSaid("Schedule a meeting with Ann tomorrow at 3pm for 30 minutes", NOW), { title: "Meeting with Ann", start: "2026-12-29T15:00", end: "2026-12-29T15:30" });
  assert.deepEqual(eventSaid("add mom's birthday to my calendar on January 5", NOW), { title: "Mom's birthday", start: "2027-01-05" });
  assert.deepEqual(eventSaid("Add a workshop to my calendar tomorrow 11 to 1pm", NOW), { title: "Workshop", start: "2026-12-29T11:00", end: "2026-12-29T13:00" });
  assert.equal(eventSaid("add the dentist to my calendar", NOW), "when");
  for (const x of ["What's on my calendar tomorrow?", "schedule posts for tomorrow", "create a calendar app", "book a table for 4 tomorrow"]) assert.equal(eventSaid(x, NOW), null, x);
});

test("agents side by side make one list and add a thing once", async () => {
  const store = new MiniAppStore(memory());
  const got = await Promise.all([putTask(store, { title: "Call the bank", time: "09:30", repeat: "weekly", priority: "high" }, true), putTask(store, { title: "call bank" }, true)]);
  assert.equal(store.list().length, 1);
  assert.deepEqual(got.map((g) => !!g.already), [false, true]);
  const [row] = all(store);
  assert.deepEqual([row.task, row.due, row.reminder, row.repeat, row.priority], ["Call the bank", localDate(), "09:30", "Weekly", "High"]);
});

test("task_add works without access to what's stored, and says what it added", async () => {
  const store = new MiniAppStore(memory());
  const access: AppAccess = { store, chatApps: [], home: false };
  const { tools } = appToolsFor(access, false);
  assert.ok(tools.some((t) => t.name === "task_add") && !tools.some((t) => t.name === "app_data"));
  const added: Added[] = [];
  const input = { tasks: [{ title: "Book flights", due: "2027-02-01" }, { title: "Pack" }] };
  assert.ok(tools.find((t) => t.name === "task_add")!.schema.safeParse(input).success);
  await runAppTool("task_add", input, access, false, () => {}, (e) => added.push(e));
  assert.equal(added.length, 2);
  await store.handle(added[0].app, { op: "remove", table: added[0].table, row: added[0].row });
  assert.deepEqual(all(store).map((r) => r.task), ["Pack"]);
});

const local: Provider = { id: "local", name: "On this device", kind: "local", baseUrl: "", apiKey: "" };
async function chat(text: string, opts: { ok?: boolean; crew?: number } = {}) {
  const store = new MiniAppStore(memory());
  const events: unknown[] = [];
  const asked: string[] = [];
  let calls = 0;
  const tools: ToolHost = { available: () => ["calendar"], run: async (_n, i) => (events.push(i), "ok") };
  const runtime = { async generate(o: { onText(t: string): void }) { calls++; o.onText("Good luck."); return { inputTokens: 1, outputTokens: 1 }; } } as unknown as LocalRuntime;
  const agents = Array.from({ length: opts.crew ?? 1 }, (_, i) => ({ ...blankAgent(`a${i}`), name: `A${i}`, provider: "local", model: "m", webSearch: false, connectors: ["calendar"] }));
  let messages: ChatMessage[] = [{ id: "u", role: "user", text, createdAt: 0 }];
  await runCrew({ agents, providers: [local], crew: { agentIds: agents.map((a) => a.id), mode: "relay", rounds: 1 }, history: messages }, (e) => (messages = applyRunEvent(messages, e)), new AbortController().signal, async () => { throw new Error("no network"); }, {
    apps: store, tools, local: runtime, confirm: async (c) => (asked.push(c.detail), opts.ok ?? true),
  });
  return { store, events, asked, calls: () => calls, replies: messages.slice(1) };
}

test("on the phone, a reminder is added without the model, once for the whole crew", async () => {
  const r = await chat("Remind me to call mom tomorrow at 3pm", { crew: 2 });
  assert.deepEqual(all(r.store).map((x) => [x.task, x.reminder]), [["Call mom", "15:00"]]);
  assert.match(r.replies[0].text, /^Added to \*\*.+\*\*: \*\*Call mom\*\*/);
  assert.equal(r.replies[0].added?.length, 1);
  assert.equal(r.replies[1].added, undefined);
  assert.equal(r.calls(), 1);
  // Mentioned in passing: added, and the agent still answers.
  const m = await chat("I need to call the dentist tomorrow");
  assert.deepEqual(all(m.store).map((x) => x.task), ["Call the dentist"]);
  assert.equal(m.replies[0].text, "Good luck.");
  assert.equal(m.replies[0].added?.length, 1);
});

test("an event goes in the calendar only after the user's OK", async () => {
  const yes = await chat("Put lunch with Sam on my calendar tomorrow at 1pm");
  assert.equal(yes.events.length, 1);
  assert.match(yes.asked[0], /^Lunch with Sam\n/);
  assert.match(yes.replies[0].text, /^It's on your calendar: \*\*Lunch with Sam\*\*/);
  const no = await chat("Put lunch with Sam on my calendar tomorrow at 1pm", { ok: false });
  assert.deepEqual(no.events, []);
  assert.match(no.replies[0].text, /^OK, I didn't add/);
  assert.equal(all(no.store).length, 0);
});

test("only well-formed lines of a model's reply become tasks", () => {
  assert.deepEqual(readTasks("<think>TASK 1 | no</think>Sure:\n- TASK 2 | pay the bill | 2027-01-02 | 09:00\nTASK 1 | Call Sam | none | none |\nTASK 9 | Not there | none | none\nTASK 1 | none\nTASK 2 | Late thing | 2026-12-01 | 08:00", 2, "2026-12-28"), [
    { from: 2, title: "Pay the bill", due: "2027-01-02", time: "09:00" },
    { from: 1, title: "Call Sam", due: undefined },
    { from: 2, title: "Late thing", due: undefined },
  ]);
});

test("the day's plan: new messages become tasks, old ones are left alone", async () => {
  const store = new MiniAppStore(memory());
  await putTask(store, { title: "Water plants", due: "2026-12-28", time: "18:00" });
  await putTask(store, { title: "Taxes", due: "2026-12-20" });
  const agent = { ...blankAgent("a"), connectors: ["gmail"] };
  const ran: string[] = [];
  const tools: ToolHost = {
    available: () => ["gmail", "texts"],
    run: async (name) => {
      ran.push(name);
      return JSON.stringify([
        { id: "1", from: "Sam Roe <sam@x.com>", subject: "Quote", date: "Mon 2026-12-28 08:00", snippet: "Can you send the quote by Wednesday?" },
        { id: "2", from: "Old <old@x.com>", subject: "Old", date: "Fri 2026-12-25 08:00", snippet: "From last week" },
      ]);
    },
  };
  let seen = "";
  const deps = { apps: store, tools, since: new Date(2026, 11, 27, 7).getTime(), events: [{ title: "Standup", start: new Date(2026, 11, 28, 11).getTime(), end: new Date(2026, 11, 28, 12).getTime() }] };
  const ask = async (rules: string) => ((seen = rules), "TASK 1 | Send Sam the quote | 2026-12-30 | none");
  const plan = await planDay([agent], deps, ask, undefined, NOW);
  assert.deepEqual(ran, ["email_search"], "texts are switched off for this agent");
  assert.ok(seen.includes("Can you send the quote") && !seen.includes("last week"));
  assert.equal(plan.added.length, 1);
  assert.match(plan.text, /Standup[\s\S]*Water plants[\s\S]*### Overdue\n.*Taxes[\s\S]*### Next days\n.*Send Sam the quote[\s\S]*### New on your list, from your messages\n- Send Sam the quote \(Sam Roe, email\)/);
  // The same again adds nothing.
  assert.equal((await planDay([agent], deps, ask, undefined, NOW)).added.length, 0);
  const none = await planDay([blankAgent("b")], deps, ask, undefined, NOW);
  assert.match(none.text, /connect them in Settings/);
});

test("\"plan my day\" drafts it in the chat, with the model's estimates and nothing changed yet", async (t) => {
  // In the evening an hour and a half no longer fits into the day.
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const store = new MiniAppStore(memory());
  await (await import("./tasks")).addTask(store, "write the report");
  let said = "";
  const local2 = { async generate(o: { onText(t: string): void }) { said = JSON.stringify(o); o.onText("TASK 1 | 90 | any"); return { inputTokens: 1, outputTokens: 1 }; } } as unknown as LocalRuntime;
  const run = async (text: string) => {
    let messages: ChatMessage[] = [{ id: "u", role: "user", text, createdAt: 0 }];
    const agent = { ...blankAgent("a"), name: "A", provider: "local", model: "m", webSearch: false };
    await runCrew({ agents: [agent], providers: [local], crew: { agentIds: ["a"], mode: "relay", rounds: 1 }, history: messages }, (e) => (messages = applyRunEvent(messages, e)), new AbortController().signal, async () => { throw new Error("no network"); }, { apps: store, local: local2 });
    return messages[1];
  };
  const m = await run("Plan my day");
  assert.match(said, /TASK <number>/);
  assert.equal(m.draft?.slots.length, 1);
  assert.equal(m.draft?.slots[0].minutes, 90);
  assert.match(m.text, /draft for (today|tomorrow)/);
  assert.equal(all(store)[0].reminder ?? null, null);
});

test("something said in passing is written down with Undo, and the model still answers", async () => {
  const { readyApp, APP_IDEAS } = await import("./build");
  const store = new MiniAppStore(memory());
  await store.save(readyApp(APP_IDEAS.find((x) => x.name === "Workout log")!));
  let messages: ChatMessage[] = [{ id: "u", role: "user", text: "I ran 5k this morning", createdAt: 0 }];
  let calls = 0;
  const runtime = { async generate(o: { onText(t: string): void }) { calls++; o.onText("Nice run!"); return { inputTokens: 1, outputTokens: 1 }; } } as unknown as LocalRuntime;
  const agents = ["a", "b"].map((id) => ({ ...blankAgent(id), name: id, provider: "local", model: "m", webSearch: true }));
  await runCrew({ agents, providers: [local], crew: { agentIds: ["a", "b"], mode: "relay", rounds: 1 }, history: messages }, (e) => (messages = applyRunEvent(messages, e)), new AbortController().signal, async () => { throw new Error("no network"); }, { apps: store, local: runtime });
  assert.equal(messages.flatMap((m) => m.added ?? []).length, 1);
  assert.equal(calls, 2);
  assert.match(messages[1].text, /Nice run/);
});
