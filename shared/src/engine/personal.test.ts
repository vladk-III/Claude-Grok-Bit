import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolHost } from "../connectors";
import { connectorOffer } from "../connect";
import { blankAgent } from "../presets";
import type { Agent, Provider, RunEvent } from "../types";
import type { LocalGenerateOptions, LocalRuntime } from "./local";
import { aboutTheUser, isPerson, personalPlan, sourcesNamed, timeRange } from "./personal";
import { runCrew } from "./run";

const now = new Date(2026, 11, 23, 10, 0); // a Wednesday
const plan = (...users: string[]) => personalPlan(users.map((text) => ({ role: "user" as const, text })), now);

test("questions about the user's life go to the right source, others to none", () => {
  const cases: [string, string][] = [
    ["Did Mom text me back?", "messages"],
    ["What did Alex say about dinner?", "messages"],
    ["any new messages from Sam?", "messages"],
    ["summarize my recent texts", "messages"],
    ["Who texted me today", "messages"],
    ["has my boss replied yet?", "messages"],
    ["what's the latest in my whatsapp", "messages"],
    ["search my messages for the wifi password", "messages"],
    ["have I heard back from the landlord?", "messages"],
    ["did my landlord agree to fix the sink?", "messages"],
    ["did the plumber confirm we are on for tomorrow?", "messages"],
    ["where did Anna say we would meet?", "messages"],
    ["what did I write about the garden project?", "files"],
    ["what time is my train?", "email"],
    ["Am I free on Friday?", "calendar"],
    ["What's on my calendar tomorrow", "calendar"],
    ["what do I have today?", "calendar"],
    ["when is my dentist appointment", "calendar"],
    ["What's happening this weekend?", "calendar"],
    ["any unread emails?", "email"],
    ["did Alex email me?", "email"],
    ["check my inbox", "email"],
    ["where's my package?", "email"],
    ["what does my lease say about pets", "files"],
    ["find the budget in my google drive", "files"],
    ["what are the latest news about Nvidia?", ""],
    ["who won the game last night", ""],
    ["write an email to my boss about vacation", ""],
    ["text me a joke", ""],
    ["fix this error message", ""],
    ["search the web for my favorite band", ""],
    ["what is the weather today", ""],
    ["write a text message for Anna's birthday", ""],
    ["hello there", ""],
    ["explain how calendars work", ""],
    ["how do I send a text file over ssh", ""],
  ];
  for (const [text, want] of cases) assert.equal(sourcesNamed(text).join("+"), want, text);
});

test("who, what and when are read from the message", () => {
  assert.deepEqual(plan("Did my mom text me back?"), { sources: ["messages"], sure: true, person: "mom", range: undefined });
  assert.equal(plan("Has Alex Smith replied?")?.person, "Alex Smith");
  assert.equal(plan("what did Sam say about the ski trip?")?.query, "ski trip");
  assert.equal(plan("when is my dentist appointment?")?.query, "dentist");
  assert.equal(plan("any emails from Delta about my flight?")?.person, "Delta");
  assert.equal(plan("who texted me today")?.person, undefined);
  assert.equal(plan("anything from Kim on WhatsApp? check my whatsapp messages from Kim")?.app?.toLowerCase(), "whatsapp");
  // Follow-ups lean on the question before.
  const next = plan("What's on my calendar today?", "and tomorrow?");
  assert.deepEqual(next?.sources, ["calendar"]);
  assert.equal(next?.range?.from.getDate(), 24);
  assert.equal(plan("Did Mom text me?", "what about Dad?")?.person, "Dad");
  assert.equal(plan("Did Mom text me?", "what did she say about Sunday?")?.person, "Mom");
  assert.equal(plan("Did Mom text me?", "thanks!"), null);
  // A public figure's words may be news.
  assert.equal(plan("What did Trudeau say yesterday")?.sure, false);
});

test("days are worked out from the message", () => {
  const days = (t: string) => {
    const r = timeRange(t, now);
    return r && [r.from, r.to].map((d) => `${d.getMonth() + 1}/${d.getDate()}`).join("-");
  };
  assert.equal(days("am I free tomorrow"), "12/24-12/24");
  assert.equal(days("free on friday?"), "12/25-12/25");
  assert.equal(days("what did he say on monday"), "12/21-12/21");
  assert.equal(days("this weekend"), "12/26-12/27");
  assert.equal(days("next week"), "12/28-1/3");
  assert.equal(days("last 3 days"), "12/20-12/23");
  assert.equal(days("no date here"), null);
});

test("contact names match the person asked about", () => {
  assert.ok(isPerson("Mum ❤️", "Mom"));
  assert.ok(isPerson("Alexander Smith", "Alex"));
  assert.ok(!isPerson("Alex", "Al"));
  assert.ok(!isPerson("Thomas", "Mom"));
});

test("asking for advice isn't asking about the user's data", () => {
  for (const t of ["give me tips for my job interview", "what should I cook for my kids tonight?", "how can I sleep better?", "what is the best phone for me?", "help me learn Spanish", "why does my laptop get hot?"])
    assert.ok(!aboutTheUser(t), t);
  for (const t of ["when are Sam and I eating together?", "what do I need to bring on Saturday?", "how much was my bill?"]) assert.ok(aboutTheUser(t), t);
});

// ---- the whole way through a run ---------------------------------------------------------

const local: Provider = { id: "local", name: "On this device", kind: "local", baseUrl: "", apiKey: "" };
const agent = (extra: Partial<Agent>): Agent => ({ ...blankAgent("a"), name: "Sage", provider: "local", model: "qwen3", webSearch: true, ...extra });

async function ask(text: string, a: Agent, available: ReturnType<ToolHost["available"]>, choose = "OTHER") {
  const calls: { name: string; input: unknown }[] = [];
  const prompts: LocalGenerateOptions[] = [];
  const tools: ToolHost = {
    available: () => [...available, "web"],
    run: async (name, input) => {
      calls.push({ name, input });
      if (name === "texts_search") {
        const person = (input as { person?: string }).person;
        return person && person !== "Mom" ? "No matching text messages." : JSON.stringify([{ from: "Mom", date: "Wed 2026-12-23 09:12", text: "Dinner at 6 on Friday?" }]);
      }
      if (name === "calendar_events") return JSON.stringify({ events: [{ title: "Dinner with Sam", start: "Fri 2026-12-25 19:00", end: "Fri 2026-12-25 21:00" }] });
      return 'Web results for "x":\n\n1. Page\n   https://example.com/\n   Text';
    },
  };
  const runtime: LocalRuntime = {
    async generate(o) {
      prompts.push(o);
      o.onText(o.grammar ? (o.grammar.includes("MESSAGES") || o.grammar.includes("CALENDAR") ? choose : "ENOUGH") : "Answer.");
      return { inputTokens: 1, outputTokens: 1 };
    },
  } as LocalRuntime;
  const events: RunEvent[] = [];
  await runCrew(
    { agents: [a], providers: [local], crew: { agentIds: ["a"], mode: "relay", rounds: 1 }, history: [{ id: "u", role: "user", text, createdAt: 0 }] },
    (e) => events.push(e),
    new AbortController().signal,
    async () => {
      throw new Error("no network in tests");
    },
    { tools, local: runtime },
  );
  return { calls, prompts, events, final: prompts[prompts.length - 1]?.messages.map((m) => m.content).join("\n") ?? "" };
}

test("an on-device agent checks texts instead of searching the web", async () => {
  const r = await ask("Did Mom text me about dinner?", agent({ connectors: ["texts"] }), ["texts"]);
  assert.deepEqual(r.calls.map((c) => c.name), ["texts_search"]);
  assert.equal((r.calls[0].input as { person: string }).person, "Mom");
  assert.match(r.final, /Mom: Dinner at 6 on Friday\?/);
  assert.equal(r.prompts.length, 1); // straight to the answer
});

test("what may be news falls back to the web; what is surely personal doesn't", async () => {
  const news = await ask("What did Trudeau say yesterday?", agent({ connectors: ["texts"] }), ["texts"]);
  assert.ok(news.calls.some((c) => c.name === "web_search"));
  const own = await ask("Did Zoe text me back?", agent({ connectors: ["texts"] }), ["texts"]);
  assert.ok(!own.calls.some((c) => c.name === "web_search"));
  assert.match(own.final, /Nothing was found for "Zoe"/);
});

test("a source that is off or missing is named instead of searching the web", async () => {
  const off = await ask("Did Mom text me?", agent({}), ["texts"]);
  assert.deepEqual(off.calls, []);
  assert.match(off.final, /Text messages is connected but switched off for you/);
  const missing = await ask("Did Mom text me?", agent({}), []);
  assert.deepEqual(missing.calls, []);
  assert.match(missing.final, /Settings → Connectors/);
});

test("when the question names no source, the model picks one", async () => {
  const r = await ask("when are Sam and I eating together", agent({ connectors: ["calendar"] }), ["calendar"], "CALENDAR");
  assert.equal(r.calls[0].name, "calendar_events");
  assert.match(r.final, /Dinner with Sam/);
});

test("the chat offers to switch on or connect what a message needs", () => {
  const host = (ids: ReturnType<ToolHost["available"]>): ToolHost => ({ available: () => ids, run: async () => "" });
  const msg = (text: string) => [{ id: "u", role: "user" as const, text, createdAt: 0 }];
  const offer = (text: string, a: Agent, ids: ReturnType<ToolHost["available"]>) => {
    const o = connectorOffer(msg(text), [a], host(ids), "android");
    return o && `${o.state} ${o.connector.id}`;
  };
  assert.equal(offer("Did Mom text me?", agent({}), ["texts"]), "off texts");
  assert.equal(offer("Did Mom text me?", agent({}), []), "missing texts");
  assert.equal(offer("Did Mom text me?", agent({ connectors: ["texts"] }), ["texts"]), null);
  assert.equal(offer("Connect my Gmail", agent({}), []), "missing gmail");
  assert.equal(offer("What's the capital of France?", agent({}), []), null);
});
