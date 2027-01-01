import assert from "node:assert/strict";
import { test } from "node:test";
import type { Agent, ChatMessage, Provider, RunEvent, RunRequest } from "../types";
import { applyRunEvent } from "../client";
import type { FetchLike } from "./adapter";
import type { LocalRuntime } from "./local";
import { NO_READER, seesPictures, withSeen } from "./look";
import { contextText, contextUse } from "./room";
import { runCrew } from "./run";

const agent = (id: string, provider: string, model = "m"): Agent => ({
  id, name: id, emoji: "🤖", color: "#000", tagline: "", systemPrompt: `You are ${id}.`, provider, model, effort: "low", webSearch: false,
});
const local: Provider = { id: "local", name: "Phone", kind: "local", baseUrl: "", apiKey: "" };
const helper: Provider = { id: "pc", name: "Computer", kind: "openai-compatible", baseUrl: "http://pc/v1", apiKey: "", supportsTools: false };
const online: Provider = { id: "web", name: "Online", kind: "openai-compatible", baseUrl: "https://ai.example/v1", apiKey: "k" };
const picture = { id: "p1", width: 4, height: 3 };
const user = (text: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: `u${text.length}`, role: "user", text, createdAt: 0, ...extra });
const request = (agents: Agent[], history: ChatMessage[], mode: RunRequest["crew"]["mode"] = "parallel"): RunRequest => ({
  agents, providers: [local, helper, online], crew: { agentIds: agents.map((a) => a.id), mode, rounds: 1 }, history, pictures: { p1: "QUJD" },
});

function phone(sees: string | null) {
  const prompts: string[] = [];
  const looks: string[] = [];
  const runtime: LocalRuntime = {
    contextTokens: 4096,
    canLook: async () => sees !== null,
    look: async ({ picture: p, prompt }) => {
      looks.push(`${p}|${prompt}`);
      return sees!;
    },
    generate: async ({ messages, onText }) => {
      prompts.push(JSON.stringify(messages));
      onText("fine");
      return { inputTokens: 1, outputTokens: 1 };
    },
  };
  return { runtime, prompts, looks };
}
/** An OpenAI-style service that keeps what it was sent. */
function service(vision?: boolean) {
  const bodies: { model: string; messages: { role: string; content: unknown }[] }[] = [];
  const fetchIt = (async (url: string, init?: { body?: string }) => {
    if (url.endsWith("/models")) return new Response(JSON.stringify({ data: [{ id: "m" }, { id: "eyes", vision }] }));
    bodies.push(JSON.parse(init!.body!));
    const reply = bodies.at(-1)!.model === "eyes" ? "A red bus" : "ok";
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  }) as unknown as FetchLike;
  return { fetchIt, bodies };
}
async function run(req: RunRequest, fetchIt: FetchLike, runtime?: LocalRuntime) {
  let messages = req.history;
  const events: RunEvent[] = [];
  await runCrew(req, (e) => {
    events.push(e);
    messages = applyRunEvent(messages, e);
  }, new AbortController().signal, fetchIt, { local: runtime });
  return { messages, events };
}
const noNet = (async () => {
  throw new Error("offline");
}) as unknown as FetchLike;

test("an on-device agent answers from the picture reader's description", async () => {
  const { runtime, prompts, looks } = phone("A receipt. TOTAL $14.53");
  const { messages } = await run(request([agent("Bit", "local")], [user("What did I pay?", { pictures: [picture] })]), noNet, runtime);
  assert.equal(looks.length, 1);
  assert.match(looks[0], /^QUJD\|They want to know: What did I pay\?/);
  assert.equal(messages[0].seen, "A receipt. TOTAL $14.53");
  assert.equal(messages[0].status, undefined);
  assert.match(prompts.at(-1)!, /TOTAL \$14\.53/);
  assert.equal(messages[1].text, "fine");
});

test("without anyone who can see, the message says what to do and nobody guesses", async () => {
  const { runtime, prompts } = phone(null);
  const { messages } = await run(request([agent("Bit", "local")], [user("What is this?", { pictures: [picture] })]), noNet, runtime);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].error, NO_READER);
  assert.equal(prompts.length, 0);
});

test("a picture isn't looked at twice, unless a later question is about it", async () => {
  const seen = user("What is this?", { pictures: [picture], seen: "A dog" });
  const reply: ChatMessage = { id: "a", role: "agent", agentId: "Bit", text: "A dog.", createdAt: 0 };
  const first = phone("Brown fur");
  await run(request([agent("Bit", "local")], [seen, reply, user("Thanks!")]), noNet, first.runtime);
  assert.equal(first.looks.length, 0);
  const again = phone("Brown fur");
  const { messages } = await run(request([agent("Bit", "local")], [seen, reply, user("What colour is it in the picture?")]), noNet, again.runtime);
  assert.equal(again.looks.length, 1);
  assert.equal(messages[2].seen, "Brown fur");
  assert.match(withSeen(messages[2]), /looked at again/);
});

test("online models that can see get the picture itself, without a description", async () => {
  const { fetchIt, bodies } = service();
  const { messages } = await run(request([agent("Ann", "web", "gpt-5")], [user("What is this?", { pictures: [picture] })]), fetchIt);
  assert.equal(bodies.length, 1);
  assert.deepEqual(bodies[0].messages.at(-1)!.content, [
    { type: "image_url", image_url: { url: "data:image/jpeg;base64,QUJD" } },
    { type: "text", text: "What is this?" },
  ]);
  assert.equal(messages[0].seen, undefined);
  assert.equal(seesPictures(agent("D", "web", "deepseek-chat"), online), false);
});

test("Thingkin Helper's seeing model describes it for its other models", async () => {
  const { fetchIt, bodies } = service(true);
  const { messages } = await run(request([agent("Pat", "pc")], [user("What is this?", { pictures: [picture] })]), fetchIt);
  assert.equal(bodies[0].model, "eyes");
  assert.ok(Array.isArray(bodies[0].messages.at(-1)!.content));
  assert.equal(messages[0].seen, "A red bus");
  assert.equal(bodies.at(-1)!.model, "m");
  assert.match(JSON.stringify(bodies.at(-1)!.messages), /A red bus/);
  // An older helper would ignore the picture and make something up.
  const old = service();
  const r = await run(request([agent("Pat", "pc")], [user("What is this?", { pictures: [picture] })]), old.fetchIt);
  assert.equal(r.messages[0].error, NO_READER);
  assert.equal(old.bodies.length, 0);
});

test("the bar follows the agent with the least room", () => {
  const long = [user("x".repeat(6000))];
  const base = { mode: "parallel" as const, providers: [local, helper, online] };
  const one = contextUse({ ...base, agents: [agent("Big", "web")], messages: long })!;
  const two = contextUse({ ...base, agents: [agent("Big", "web"), agent("Small", "local")], local: { contextTokens: 4096 }, messages: long })!;
  assert.equal(two.agent, "Small");
  assert.ok(two.left < one.left && two.left > 0 && two.sumsUp && !one.sumsUp && one.guessed);
  const full = contextUse({ ...base, agents: [agent("Small", "local")], messages: [user("x".repeat(90000))] })!;
  assert.equal(contextText(full).percent, 0);
  assert.equal(contextText(one).low, false);
  assert.equal(contextUse({ ...base, agents: [], messages: [] }), null);
});
