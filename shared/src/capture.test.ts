import assert from "node:assert/strict";
import { test } from "node:test";
import { runCrew } from "./engine/run";
import type { LocalRuntime } from "./engine/local";
import { applyRunEvent } from "./client";
import { blankAgent } from "./presets";
import type { ChatMessage, Provider } from "./types";
import { APP_IDEAS, readyApp } from "./apps/build";
import { endFocus, focusNow, learned, nextUp, noteSaid, nowAsked, putNote, startFocus } from "./apps/keep";
import { MiniAppStore } from "./apps/store";
import { localDate } from "./apps/spec";
import { putTask } from "./apps/tasks";
import { dayLines } from "./apps/today";
import { draftDay } from "./apps/schedule";
import { dumpSaid, duties, pieces, readPaper, sortOut } from "./capture";
import { findAll, hitText, recallAsked, recallQuery } from "./find";
import { weekAsked, weekOf, weekText } from "./week";
import { setClock } from "./testing-clock";

const store = () => {
  const m = new Map<string, string>();
  return new MiniAppStore({ getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v) });
};
const withApps = async (...names: string[]) => {
  const s = store();
  await s.ready;
  for (const n of names) await s.save(readyApp(APP_IDEAS.find((x) => x.name === n)!));
  return s;
};
const rowsOf = (s: MiniAppStore, name: string) => {
  const app = s.list().find((a) => a.name === name);
  return app ? s.dataOf(app.id).rows[app.tables[0].name] ?? [] : [];
};
const lists = (s: MiniAppStore) => s.list().map((app) => ({ app, rows: s.dataOf(app.id).rows }));
// A Tuesday, noon.
const NOW = new Date(2026, 11, 29, 12, 0);
setClock(NOW);
const back = (n: number) => localDate(new Date(2026, 11, 29 - n));

test("a brain dump is cut where something new begins", () => {
  assert.deepEqual(pieces("call mom tomorrow, buy milk and eggs, dentist friday 3pm and email Sam the report"), ["call mom tomorrow", "buy milk and eggs", "dentist friday 3pm", "email Sam the report"]);
  assert.deepEqual(pieces("- Pay rent\n- Fix the bike, the red one\n3. Book flights"), ["Pay rent", "Fix the bike, the red one", "Book flights"]);
  assert.deepEqual(pieces("I need to pay the rent on friday and i have to call the bank. Also the garage code is 4411"), ["I need to pay the rent on friday", "i have to call the bank.", "the garage code is 4411"]);
  assert.deepEqual(pieces("buy bread, milk and eggs"), ["buy bread, milk and eggs"]);
  assert.deepEqual(pieces("talk to Ann and Ben about the trip"), ["talk to Ann and Ben about the trip"]);
});

test("without a model: tasks, events, app entries and a note for the rest", async () => {
  const s = await withApps("Task tracker", "Shopping list", "Spending tracker");
  const got = await sortOut("call mom tomorrow at 3pm\ndentist friday 3pm\nbuy milk and eggs\nI spent 12 on lunch\nthe wifi password is on the fridge", s, { now: NOW });
  assert.deepEqual(rowsOf(s, "Task tracker").map((r) => r.task), ["Call mom"]);
  assert.deepEqual(rowsOf(s, "Shopping").map((r) => r.item), ["Milk", "Eggs"]);
  assert.deepEqual(rowsOf(s, "Spending").map((r) => [r.what, r.amount]), [["Lunch", 12]]);
  assert.deepEqual(got.events.map((e) => [e.title, e.start]), [["Dentist", "2027-01-01T15:00"]]);
  assert.equal(got.added.length, 4);
  assert.equal(rowsOf(s, "Notes")[0].note, "the wifi password is on the fridge");
  assert.ok(got.note);
});

test("commas alone work as well", async () => {
  const s = await withApps("Task tracker");
  const got = await sortOut("call mom tomorrow, buy milk and eggs, dentist friday 3pm, email Sam the report", s, { now: NOW });
  assert.deepEqual(rowsOf(s, "Task tracker").map((r) => r.task), ["Call mom", "Buy milk and eggs", "Email Sam the report"]);
  assert.deepEqual(got.events.map((e) => e.title), ["Dentist"]);
  assert.equal(got.note, undefined);
});

test("a long text is kept first, then an agent finds what is to do", async () => {
  const s = await withApps("Task tracker");
  const text = `Kickoff with the design team\n${"We talked about the colours and nobody agreed on anything. ".repeat(14)}\nI will send Priya the budget by Friday.`;
  let asked = "";
  const got = await sortOut(text, s, { now: NOW, ask: async (rules) => ((asked = rules), "ADD 1 | task: Send Priya the budget | day: Friday\nADD 1 | task: Paint the elephant") });
  assert.match(asked, /own|meeting/);
  assert.deepEqual(rowsOf(s, "Task tracker").map((r) => [r.task, r.due]), [["Send Priya the budget", "2027-01-01"]]);
  assert.equal(rowsOf(s, "Notes")[0].title, "Kickoff with the design team");
  assert.equal(rowsOf(s, "Notes")[0].note, text);
  assert.ok(got.note);
  // The agent failing loses nothing.
  const s2 = await withApps("Task tracker");
  await assert.rejects(sortOut(text, s2, { now: NOW, ask: () => Promise.reject(new Error("no model")) }));
  assert.equal(rowsOf(s2, "Notes").length, 1);
});

test("asking for a note or a dump", () => {
  assert.equal(noteSaid("Take a note: the gate code is 4411"), "the gate code is 4411");
  assert.equal(noteSaid("note to self: ask about the lease"), "ask about the lease");
  assert.equal(noteSaid("Write down that Ana likes tulips"), "Ana likes tulips");
  assert.equal(noteSaid("Write a note to my landlord"), null);
  assert.equal(noteSaid("What notes do I have?"), null);
  assert.equal(dumpSaid("Brain dump: pay rent, call mom"), "pay rent, call mom");
  assert.equal(dumpSaid("Sort this out:\n- a thing\n- b"), "- a thing\n- b");
  assert.equal(dumpSaid("What is a brain dump?"), null);
});

test("search finds notes, tasks, chats and memories", async () => {
  const s = await withApps("Task tracker", "Spending tracker");
  await putNote(s, "Garden plan\nTomatoes go next to the shed, watering every second day", NOW);
  await putTask(s, { title: "Order tomato seeds", due: back(0) });
  const spend = s.list().find((a) => a.name === "Spending")!;
  await s.handle(spend.id, { op: "add", table: "expenses", values: { what: "Garden hose", amount: 25, date: back(3) } });
  const chats = [{ id: "c1", title: "Trip", crewId: "x", createdAt: 1, updatedAt: 1, messages: [{ id: "m", role: "user" as const, text: "We settled on the hotel near the harbour in Lisbon", createdAt: NOW.getTime() }] }];
  const memories = [{ id: "a", kind: "fact" as const, text: "Allergic to peanuts", createdAt: 1, updatedAt: 1 }];
  const all = { store: s, chats, memories };
  assert.deepEqual(findAll("tomatoes", all).map((h) => h.kind).sort(), ["note", "task"]);
  assert.equal(findAll("garden", all).length, 2);
  assert.equal(findAll("lisbon hotels", all)[0].chat, "c1");
  assert.equal(findAll("lisbon hotels", { ...all, except: ["c1"] }).length, 0);
  assert.equal(findAll("peanut", all)[0].kind, "memory");
  assert.equal(findAll("tom", all, { typing: true }).length, 2);
  assert.equal(findAll("submarine", all).length, 0);
  assert.equal(findAll(" ", all).length, 0);
  assert.match(hitText(findAll(recallQuery("What did I note about watering the tomatoes?"), all), 900), /every second day/);
});

test("which questions look back", () => {
  for (const m of ["What did I note about the garden?", "When did I last pay the rent?", "Have I already bought paint?", "what do you know about my allergies", "Search my notes for the wifi code", "What was the hotel we talked about?", "Remind me what Sam likes"]) assert.ok(recallAsked(m), m);
  for (const m of ["What is a good garden plan?", "Write a poem about when I was young", "Remind me to call mom", "What did the president say?", "How do I grow tomatoes?"]) assert.ok(!recallAsked(m), m);
});

test("the one thing to do now", async () => {
  const s = await withApps("Task tracker");
  await putTask(s, { title: "Write the report", due: back(0) });
  await putTask(s, { title: "Pay the rent", due: back(2) });
  await putTask(s, { title: "File taxes", due: back(0), priority: "High" });
  await putTask(s, { title: "Later today", due: back(0), time: "18:00" });
  const lines = dayLines(lists(s), [{ title: "Standup", start: NOW.getTime() + 40 * 60_000, end: NOW.getTime() + 60 * 60_000 }], NOW.getTime());
  const long = (t: string) => (t === "File taxes" ? 120 : 20);
  const next = nextUp(lines, long, NOW)!;
  // Taxes matter more but don't fit before the standup.
  assert.equal(next.title, "Pay the rent");
  assert.equal(next.free, 40);
  assert.equal(next.before, "Standup");
  assert.equal(nextUp(lines, long, NOW, [next.row])!.title, "Write the report");
  assert.equal(nextUp(dayLines(lists(s), [], NOW.getTime()), long, NOW)!.title, "File taxes");
  for (const m of ["What should I do now?", "what next?", "What's the most important thing today?", "Pick a task for me"]) assert.ok(nowAsked(m), m);
  assert.ok(!nowAsked("What should I do about my landlord?"));
});

test("focus time is written down and teaches the planner", async () => {
  const s = await withApps("Task tracker");
  const t = await putTask(s, { title: "Write the weekly report", due: localDate() });
  assert.equal(focusNow(s), null);
  const at = Date.now();
  await startFocus(s, { app: t.app, table: t.table, row: t.row, title: t.title }, at - 95 * 60_000);
  assert.equal(focusNow(s)!.title, "Write the weekly report");
  assert.equal(await endFocus(s, true, at), 95);
  assert.equal(focusNow(s), null);
  assert.equal(rowsOf(s, "Task tracker")[0].completed, true);
  assert.equal(typeof rowsOf(s, "Task tracker")[0].doneAt, "number");
  assert.equal(learned(s)("Write weekly report")!.minutes, 95);
  assert.equal(learned(s)("Buy milk"), undefined);
  await putTask(s, { title: "Write the weekly report", due: "2026-12-29" });
  const draft = await draftDay(s, { now: new Date(2026, 11, 29, 9).getTime(), ask: async () => "TASK 1 | 10 | morning" });
  assert.equal(draft!.slots[0].minutes, 95);
  // Left on overnight.
  await startFocus(s, { app: t.app, table: t.table, row: t.row, title: "x" }, at - 20 * 3600_000);
  await endFocus(s, false, at);
  assert.equal(rowsOf(s, "Focus log").length, 1);
});

test("the week in numbers", async () => {
  const s = await withApps("Task tracker", "Spending tracker", "Habit tracker");
  for (const [title, n] of [["A", 1], ["B", 1], ["C", 3], ["D", 9]] as const) {
    const t = await putTask(s, { title, due: back(n) });
    await s.handle(t.app, { op: "update", table: t.table, row: t.row, values: { completed: true }, at: new Date(2026, 11, 29 - n, 10).getTime() });
  }
  await putTask(s, { title: "Old thing", due: back(5) });
  const id = (n: string) => s.list().find((a) => a.name === n)!.id;
  for (const [what, amount, category, n] of [["Lunch", 12, "Food", 1], ["Train", 40, "Transport", 2], ["Shoes", 60, "Other", 10]] as const) await s.handle(id("Spending"), { op: "add", table: "expenses", values: { what, amount, category, date: back(n) } });
  for (const n of [0, 1, 2]) await s.handle(id("Habits"), { op: "add", table: "log", values: { habit: "Read", date: back(n) } });
  const w = weekOf(lists(s), NOW);
  assert.equal(w.done, 3);
  assert.equal(w.before, 1);
  assert.equal(w.days[5].done, 2);
  assert.deepEqual(w.late.map((l) => [l.title, l.days]), [["Old thing", 5]]);
  const text = weekText(w);
  assert.match(text, /\*\*3 tasks done\*\* in the last 7 days, 1 the week before/);
  assert.match(text, /52 \(most on Transport \(.?40\), .?60 the week before\)/);
  assert.match(text, /\*\*Read\*\*: 3 of 7 days/);
  assert.match(text, /Old thing \(5 days late\)/);
  assert.match(weekText(weekOf([], NOW)), /nothing to look back/);
  for (const m of ["Review my week", "How did my week go?", "weekly review please", "sum up the last week"]) assert.ok(weekAsked(m), m);
  assert.ok(!weekAsked("Build a weekly review app"));
});

test("unticking takes the time back, and a repeating task starts afresh", async () => {
  const s = await withApps("Task tracker");
  const t = await putTask(s, { title: "Water plants", due: localDate(), repeat: "Daily" });
  await s.handle(t.app, { op: "update", table: t.table, row: t.row, values: { completed: true } });
  const [old, next] = rowsOf(s, "Task tracker");
  assert.ok(old.doneAt);
  assert.ok(!next.doneAt);
  await s.handle(t.app, { op: "update", table: t.table, row: t.row, values: { completed: false } });
  assert.equal(rowsOf(s, "Task tracker").find((r) => r.id === t.row)!.doneAt, undefined);
});

/** One message to a small model on the phone (or `online`), which answers with `say`. */
async function talk(s: MiniAppStore, text: string, opts: { say?: string; crew?: number; online?: boolean; allowed?: boolean } = {}) {
  const seen: string[] = [];
  const local: Provider = { id: "p", name: "P", kind: opts.online ? "openai-compatible" : "local", baseUrl: opts.online ? "https://api.example.com/v1" : "", apiKey: "k" };
  const runtime = { async generate(o: { onText(t: string): void }) { seen.push(JSON.stringify(o)); o.onText(opts.say ?? "Fine."); return { inputTokens: 1, outputTokens: 1 }; } } as unknown as LocalRuntime;
  const agents = Array.from({ length: opts.crew ?? 1 }, (_, i) => ({ ...blankAgent(`a${i}`), name: `A${i}`, provider: "p", model: "m", webSearch: false, connectors: opts.allowed ? ["built"] : [] }));
  let messages: ChatMessage[] = [{ id: "u", role: "user", text, createdAt: 0 }];
  const fetcher = async (_u: unknown, init?: { body?: unknown }) => {
    seen.push(String(init?.body));
    return new Response(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: opts.say ?? "Fine." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  };
  await runCrew({ agents, providers: [local], crew: { agentIds: agents.map((a) => a.id), mode: "relay", rounds: 1 }, history: messages }, (e) => (messages = applyRunEvent(messages, e)), new AbortController().signal, fetcher as never, { apps: s, local: runtime });
  return { seen, replies: messages.slice(1) };
}

test("chat: a note and a dump are kept by the app, once for the whole crew", async () => {
  const s = await withApps("Task tracker");
  const n = await talk(s, "Take a note: the gate code is 4411", { crew: 2 });
  assert.equal(rowsOf(s, "Notes").length, 1);
  assert.match(n.replies[0].text, /^Saved in \*\*Notes\*\*/);
  assert.equal(n.replies[0].added?.length, 1);
  assert.equal(n.seen.length, 1);
  const d = await talk(s, "Brain dump: call mom tomorrow, dentist friday 3pm, pay the rent");
  assert.deepEqual(rowsOf(s, "Task tracker").map((r) => r.task).sort(), ["Call mom", "Dentist", "Pay the rent"]);
  assert.match(d.replies[0].text, /^Sorted: 3 things are in your lists now/);
  assert.equal(d.replies[0].added?.length, 3);
});

test("chat: what was kept is looked up for a home agent only, or one that may", async () => {
  const s = await withApps("Task tracker");
  await putNote(s, "Wifi at the cabin is bluebird77");
  const q = "What did I note about the cabin wifi?";
  assert.match((await talk(s, q)).seen.join(), /bluebird77/);
  const online = await talk(s, q, { online: true });
  assert.ok(online.seen.length > 0 && online.seen.join().includes("cabin wifi"), "it was asked");
  assert.doesNotMatch(online.seen.join(), /bluebird77|look_back/);
  const allowed = await talk(s, q, { online: true, allowed: true });
  assert.match(allowed.seen.join(), /look_back/);
  assert.doesNotMatch((await talk(s, "What is a good name for a cabin?")).seen.join(), /bluebird77/);
});

test("chat: what now, and the week with the model's word on it", async () => {
  const s = await withApps("Task tracker");
  const t = await putTask(s, { title: "Pay the rent", due: localDate() });
  const now = await talk(s, "What should I do now?");
  assert.match(now.replies[0].text, /^\*\*Pay the rent\*\*, about \d+ minutes/);
  assert.equal(now.seen.length, 0);
  await s.handle(t.app, { op: "update", table: t.table, row: t.row, values: { completed: true } });
  const w = await talk(s, "Review my week", { say: "Good going." });
  assert.match(w.replies[0].text, /1 task done[\s\S]*Good going\.$/);
  assert.match(w.seen[0], /Don't repeat the numbers/);
});

test("chat: a big task is split into steps on the list", async () => {
  const s = await withApps("Task tracker");
  const r = await talk(s, "Break down the garage cleanup into steps", { say: "STEP Sort one shelf\nSTEP Bring the boxes to the attic\nSTEP Sweep the floor", crew: 2 });
  assert.deepEqual(rowsOf(s, "Task tracker").map((x) => x.task), ["Sweep the floor", "Bring the boxes to the attic", "Sort one shelf"]);
  const lines = dayLines(lists(s), [], Date.now());
  assert.deepEqual(lines.map((l) => l.task?.title), ["Sort one shelf", "Bring the boxes to the attic", "Sweep the floor"]);
  assert.equal(nextUp(lines, (t) => (t.startsWith("Sweep") ? 5 : 30))!.title, "Sort one shelf");
  assert.match(r.replies[0].text, /^\*\*Garage cleanup\*\* in 3 steps/);
  assert.equal(r.replies[0].added?.length, 3);
});

const MEETING = `Kickoff with the design team, Tuesday
Priya showed the new colours. Most people liked the blue, Tom found it too cold. We agreed to test two versions with customers.
Tom will build the test page by Thursday. I promised to send Priya the customer list by Wednesday and to book a room for the next meeting on January 12 at 10am.
Budget is 4,000 for now. Finance wants an overview, I need to prepare that by the end of the month.
Open question: do we need new photos? Sarah knows a photographer.`;

test("notes from a meeting: the user's own jobs, without a model or in spite of one", async () => {
  assert.deepEqual(duties(MEETING), ["send Priya the customer list by Wednesday", "book a room for the next meeting on January 12 at 10am", "Finance wants an overview, I need to prepare that by the end of the month"]);
  assert.deepEqual(duties("If I have to go, call me. Do I need to pay? I will be late. Tom said I should rest."), ["rest"]);
  const want = [["Send Priya the customer list", "2026-12-30"], ["Book a room for the next meeting", "2027-01-12"], ["Finance wants an overview, I need to prepare that", "2026-12-31"]];
  const alone = await withApps("Task tracker");
  assert.ok((await sortOut(MEETING, alone, { now: NOW })).note);
  assert.deepEqual(rowsOf(alone, "Task tracker").map((r) => [r.task, r.due]), want);
  // What a small model really wrote: the same again, someone else's job, and a time from the example.
  const s = await withApps("Task tracker");
  const reply = "ADD 1 | task: Kickoff with the design team, Tuesday | day: Tuesday\nADD 1 | task: Send the customer list to Priya | day: Wednesday | time: 3pm\nADD 1 | task: Build the test page | day: Thursday\nADD 1 | task: Ask Sarah about the photographer | time: 3pm";
  await sortOut(MEETING, s, { now: NOW, ask: async () => reply });
  assert.deepEqual(rowsOf(s, "Task tracker").map((r) => [r.task, r.due]), [...want, ["Ask Sarah about the photographer", localDate()]]);
  assert.ok(rowsOf(s, "Task tracker").every((r) => r.reminder !== "15:00"));
});

test("what is over is no task, and an idea is a note", async () => {
  const s = await withApps("Task tracker", "Shopping list", "Spending tracker");
  let asked = 0;
  const got = await sortOut("had a thought about the garden, maybe tomatoes by the shed. need to ring the plumber about the leak before thursday and we're out of coffee and dish soap. also paid 45 bucks for gas yesterday. fixed the door", s, { now: NOW, ask: async () => (asked++, "ADD 1 | task: Think about the garden") });
  assert.deepEqual(rowsOf(s, "Task tracker").map((r) => [r.task, r.due]), [["Ring the plumber about the leak", "2026-12-31"]]);
  assert.deepEqual(rowsOf(s, "Shopping").map((r) => r.item), ["Coffee", "Dish soap"]);
  assert.deepEqual(rowsOf(s, "Spending").map((r) => [r.what, r.amount, r.date]), [["Gas", 45, back(1)]]);
  assert.equal(asked, 0);
  assert.match(String(rowsOf(s, "Notes")[0].note), /tomatoes by the shed\.\nfixed the door/);
  assert.ok(got.note);
});

test("chat: a question about the user's own numbers is answered by the app, without a model", async () => {
  const s = await withApps("Spending tracker");
  const app = s.list()[0];
  for (const [what, amount] of [["Lunch", 12.5], ["Groceries", 60]] as const) await s.handle(app.id, { op: "add", table: "expenses", values: { what, amount, category: "Food", date: localDate() } });
  const q = "How much did I spend on food today?";
  const home = await talk(s, q);
  assert.match(home.replies[0].text, /^\*\*.?72\.50 on food today\*\*/);
  assert.equal(home.seen.length, 0);
  // The second of a crew adds a word instead of saying it again.
  const crew = await talk(s, q, { crew: 2 });
  assert.equal(crew.seen.length, 1);
  assert.equal(crew.replies[1].text, "Fine.");
  // Online, only an agent that may gets the tool, and one that may not learns nothing.
  const online = await talk(s, q, { online: true });
  assert.ok(online.seen.length > 0);
  assert.doesNotMatch(online.seen.join(), /72\.50|my_numbers/);
  assert.match((await talk(s, q, { online: true, allowed: true })).seen.join(), /my_numbers/);
  // Not one of theirs: the model answers.
  assert.equal((await talk(s, "How much protein should I eat per day?")).replies[0].text, "Fine.");
});

test("a letter: kept whole, and what it asks for is on the list", async () => {
  const s = await withApps("Task tracker", "Spending tracker");
  const letter = `Stadtwerke\nInvoice no. 4471\nDear customer,\nplease pay 84.20 for electricity by January 15.\nOur technician reads your meter on January 8 at 10am.\n${"General terms apply. ".repeat(400)}\nPets must be kept away from the meter.`;
  const asked: string[] = [];
  const got = await readPaper(letter, s, {
    now: NOW,
    ask: async (rules, text) => (asked.push(rules, text), "TASK | task: Pay electricity invoice | day: January 15 | time: 3pm\nEVENT | title: Technician reads your meter | day: January 8 | start: 10am"),
  });
  assert.match(asked[0], /shared a document/);
  assert.equal(asked.length / 2, 3, "a long one is read in parts");
  assert.deepEqual(rowsOf(s, "Task tracker").map((r) => [r.task, r.due, r.reminder]), [["Pay 84.20 for electricity", "2027-01-15", null]]);
  assert.deepEqual(got.events, [{ title: "Technician reads your meter", start: "2027-01-08T10:00" }]);
  assert.equal(got.note && rowsOf(s, "Notes")[0].title, "Stadtwerke");
  assert.match(hitText(findAll("pets near the meter", { store: s }), 600), /Pets must be kept away/);
  // Without an agent: the lines that name a day, to tap.
  const alone = await readPaper(letter, await withApps("Task tracker"), { now: NOW });
  assert.equal(alone.added.length, 1);
  assert.ok(alone.suggest.some((x) => /technician/i.test(x)), alone.suggest.join(" / "));
  assert.ok(!alone.suggest.some((x) => /pay 84/i.test(x)), "what is on the list isn't offered again");
});

test("notes: a budget is not an expense, a paid bill is", async () => {
  const s = await withApps("Task tracker", "Spending tracker");
  await sortOut("Kickoff notes.\nBudget is 4,000 for now. I paid 45 for the cake.\nThe new logo would cost 300.", s, {
    now: NOW,
    ask: async () => "ADD 3 | what: Budget | amount: 4,000\nADD 3 | what: Cake | amount: 45\nADD 3 | what: Logo | amount: 300",
  });
  assert.deepEqual(rowsOf(s, "Spending").map((r) => [r.what, r.amount]), [["Cake", 45]]);
});
