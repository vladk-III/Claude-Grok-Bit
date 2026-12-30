import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolHost } from "./connectors";
import { IncomingTasks, lookTimes, INCOMING_PREFS, plainAsk, readFound, worthReading, type Incoming } from "./incoming";
import { MiniAppStore } from "./apps/store";
import { setClock } from "./testing-clock";

// A Tuesday, noon.
const NOW = new Date(2026, 11, 29, 12, 0);
setClock(NOW);
const msg = (text: string, o: Partial<Incoming> = {}): Incoming => ({ key: text, source: "messages", who: "Anna Berg", app: "WhatsApp", mine: false, text, at: new Date(2026, 11, 29, 9, 0), ...o });

function setup(data: Partial<Record<string, unknown[] | Error>>, bodies: Record<string, string> = {}) {
  const m = new Map<string, string>();
  const storage = { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) };
  const apps = new MiniAppStore(storage);
  const calls: string[] = [];
  const tools = {
    available: () => ["texts", "messages", "gmail"],
    run: async (name: string, input: Record<string, unknown>) => {
      calls.push(name);
      if (name === "email_read") return `From: x\nTo: y\nDate: z\nSubject: s\n\n${bodies[String(input.id)] ?? ""}`;
      const d = data[name];
      if (d instanceof Error) throw d;
      return d?.length ? JSON.stringify(d) : "No matching messages.";
    },
  } as unknown as ToolHost;
  const incoming = new IncomingTasks(storage, apps);
  const tasks = () => apps.list().flatMap((a) => Object.values(apps.dataOf(a.id).rows).flat().map((r) => [r.task, r.due] as unknown[]));
  return { storage, apps, tools, incoming, tasks, calls, data };
}

test("what is worth an agent's time, and what isn't", () => {
  for (const x of ["Can you pick up Leo at 5?", "Don't forget the forms", "Invoice 442 is due January 5. Unsubscribe", "Könntest du morgen bitte das Paket bei der Post abholen", "Your appointment is on Friday"]) assert.ok(worthReading(msg(x)), x);
  for (const x of ["Your verification code is 448213", "FLASH SALE 50% off! Buy now. Unsubscribe", "haha", "That was a lovely evening", "Did you watch the game last night?", "Who is coming tomorrow?", "Get 20% off, reply STOP to unsubscribe"]) assert.ok(!worthReading(msg(x)), x);
  assert.ok(worthReading(msg("I'll send you the photos tonight", { mine: true })));
  assert.ok(!worthReading(msg("Can you send me the photos?", { mine: true })), "what the user asks others for");
});

test("plain requests are seen without an agent", () => {
  const p = (x: string, o = {}) => plainAsk(msg(x, o), NOW);
  assert.deepEqual(p("Hey! Can you pick up milk on the way home?"), { title: "Pick up milk on the way home" });
  assert.deepEqual(p("please send me the signed form by Friday"), { title: "Send Anna the signed form", due: "2027-01-01" });
  assert.deepEqual(p("Could you call my landlord tomorrow at 3pm?"), { title: "Call Anna's landlord", due: "2026-12-30", time: "15:00" });
  // "Tomorrow" in yesterday's message is today.
  assert.deepEqual(p("can you water the plants tomorrow?", { at: new Date(2026, 11, 28, 20, 0) }), { title: "Water the plants" });
  assert.deepEqual(p("Please pay the invoice by January 15", { app: "email", who: "City Power" }), { title: "Pay the invoice", due: "2027-01-15" });
  assert.deepEqual(p("I sent you the slides. Could you review them before Thursday 4pm?"), { title: "Review them (I sent you the slides)", due: "2026-12-31", time: "16:00" });
  assert.deepEqual(p("Your bill is $84. Please pay by January 15", { who: "City Power" }), { title: "Pay (City Power)", due: "2027-01-15" });
  assert.equal(p("Dinner at ours on Sunday at 6, please bring a salad")!.due, "2027-01-03");
  for (const x of ["How are you?", "Can you believe it?", "We bought milk"]) assert.equal(p(x), null, x);
});

test("an agent's lines have to be in the words of the message", () => {
  const m = msg("I made some slides. Could you send the slides to Priya before Thursday at 4pm? See you Friday!");
  assert.deepEqual(readFound("TASK | Send the slides to Priya\nTASK | Book a flight to Rome", m, NOW), [{ title: "Send the slides to Priya", due: "2026-12-31", time: "16:00" }]);
  assert.deepEqual(readFound("TASK | Send Priya the slides by Thursday", m, NOW)[0].title, "Send Priya the slides");
  assert.deepEqual(readFound("NONE", m, NOW), []);
  const marco = msg("The contract looks good. I will send the signed copy on Monday. Could you check the address on page 2?");
  assert.deepEqual(readFound("TASK | Send the signed copy\nTASK | Check the address on page 2", marco, NOW), [{ title: "Check the address on page 2" }], "what the other one does isn't the user's");
  const bill = msg("Your December bill. Dear customer, your bill for December is $84. Please pay by January 15, 2027. Late payments cost $10.", { who: "City Power" });
  assert.deepEqual(readFound("TASK | Pay the City Power bill of $84", bill, NOW), [{ title: "Pay the City Power bill of $84", due: "2027-01-15" }]);
});

test("found by itself: on the list once, with where it's from, and undone for good", async () => {
  const s = setup({ messages_search: [{ from: "Anna Berg", app: "WhatsApp", date: "Tue 2026-12-29 09:00", text: "Can you bring the drill on Friday?" }, { from: "Ben", app: "Signal", date: "Tue 2026-12-29 08:00", text: "haha great" }], texts_search: [{ to: "Mom", date: "Mon 2026-12-28 19:00", text: "I'll book the restaurant tomorrow" }] });
  const read: string[] = [];
  const ask = async (_: string, text: string) => (read.push(text), /drill/.test(text) ? "TASK | Bring Anna the drill" : "TASK | Book the restaurant");
  const found = await s.incoming.look({ tools: s.tools, ask, now: NOW });
  assert.deepEqual(read, ["The user wrote to Mom: I'll book the restaurant tomorrow", "From Anna Berg: Can you bring the drill on Friday?"]);
  assert.deepEqual(s.tasks(), [["Book the restaurant", "2026-12-29"], ["Bring Anna the drill", "2027-01-01"]]);
  assert.deepEqual(found.map((f) => [f.from, f.state]), [["you to Mom, text", "added"], ["Anna Berg, WhatsApp", "added"]]);
  await s.incoming.decide(found[0].id, false);
  assert.deepEqual(s.tasks().length, 1);
  // Looked at again, also after a restart: nothing comes back.
  await s.incoming.look({ tools: s.tools, ask, now: new Date(NOW.getTime() + 3600_000) });
  const again = new IncomingTasks(s.storage, s.apps);
  await again.look({ tools: s.tools, ask, now: new Date(NOW.getTime() + 7200_000) });
  assert.equal(read.length, 2);
  assert.equal(s.tasks().length, 1);
  assert.equal(again.get().found.filter((f) => f.state === "added").length, 1);
});

test("without an agent, or when asked to, it only suggests", async () => {
  const s = setup({ email_search: [{ id: "9", from: "City Power <bills@power.example>", subject: "Your December bill", date: "Tue 2026-12-29 07:00", snippet: "Dear customer, your statement is ready" }] }, { 9: "Dear customer, your statement is ready. Please pay the amount of $84 by January 15." });
  const [f] = await s.incoming.look({ tools: s.tools, now: NOW });
  assert.deepEqual([f.title, f.due, f.state, f.from], ["Pay the amount of $84", "2027-01-15", "waiting", "City Power, email"]);
  assert.equal(s.tasks().length, 0);
  await s.incoming.decide(f.id, true);
  assert.deepEqual(s.tasks(), [["Pay the amount of $84", "2027-01-15"]]);
  const t = setup({ texts_search: [{ from: "Sam", date: "Tue 2026-12-29 09:00", text: "Can you call the bank today?" }] });
  await t.incoming.setPrefs({ how: "ask" });
  assert.equal((await t.incoming.look({ tools: t.tools, ask: async () => "TASK | Call the bank", now: NOW }))[0].state, "waiting");
});

test("what couldn't be read or reached is tried again", async () => {
  const s = setup({ texts_search: [{ from: "Sam", date: "Tue 2026-12-29 09:00", text: "Can you call the bank today?" }], email_search: new Error("offline") });
  await s.incoming.look({ tools: s.tools, ask: () => Promise.reject(new Error("no memory")), now: NOW });
  assert.match(s.incoming.get().note!, /Couldn't check email\..*tries again/);
  assert.equal((await s.incoming.look({ tools: s.tools, ask: async () => "TASK | Call the bank", now: NOW })).length, 1);
  await s.incoming.setPrefs({ without: ["texts", "email"] });
  s.calls.length = 0;
  await s.incoming.look({ tools: s.tools, now: NOW });
  assert.deepEqual(s.calls, ["messages_search"]);
  assert.deepEqual(lookTimes(INCOMING_PREFS), []);
  assert.deepEqual(lookTimes({ ...INCOMING_PREFS, on: true }), [8, 11, 14, 17, 20]);
});
