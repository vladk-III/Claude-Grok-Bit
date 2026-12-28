import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolHost } from "../connectors";
import { blankAgent } from "../presets";
import type { ChatMessage, Provider, RunEvent, RunRequest } from "../types";
import type { FetchLike } from "./adapter";
import { runCrew } from "./run";

function sse(lines: string[], anthropic = false) {
  const text = anthropic
    ? lines.join("")
    : lines.map((l) => `data: ${l}\n\n`).join("") + "data: [DONE]\n\n";
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(text));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

const userMsg: ChatMessage = { id: "u1", role: "user", text: "What's on today?", createdAt: 0 };

function fakeHost(log: { name: string; input: unknown }[]): ToolHost {
  return {
    available: () => ["calendar"],
    run: async (name, input) => {
      log.push({ name, input });
      return JSON.stringify([{ title: "Dentist", start: "2026-12-20T15:00" }]);
    },
  };
}

function request(provider: Provider): RunRequest {
  const agent = { ...blankAgent("a"), name: "Sidekick", provider: provider.id, connectors: ["calendar", "texts"] };
  return { agents: [agent], providers: [provider], crew: { agentIds: ["a"], mode: "relay", rounds: 1 }, history: [userMsg] };
}

test("OpenAI-compatible: tool call round trip", async () => {
  const provider: Provider = { id: "p", name: "Test", kind: "openai-compatible", baseUrl: "https://x/v1", apiKey: "k" };
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl: FetchLike = async (_url, init) => {
    bodies.push(JSON.parse(init!.body!));
    if (bodies.length === 1) {
      return sse([
        JSON.stringify({ choices: [{ delta: { content: "Let me check. " } }] }),
        JSON.stringify({
          choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "calendar_events", arguments: '{"start":"2026-' } }] } }],
        }),
        JSON.stringify({
          choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '12-20"}' } }] }, finish_reason: "tool_calls" }],
        }),
      ]);
    }
    return sse([JSON.stringify({ choices: [{ delta: { content: "You have the dentist at 3pm." }, finish_reason: "stop" }] })]);
  };
  const calls: { name: string; input: unknown }[] = [];
  const events: RunEvent[] = [];
  await runCrew(request(provider), (e) => events.push(e), new AbortController().signal, fetchImpl, {
    tools: fakeHost(calls),
  });

  // Only tools for connectors that are both enabled on the agent and ready on the device.
  const toolNames = (bodies[0].tools as { function: { name: string } }[]).map((t) => t.function.name);
  assert.deepEqual(toolNames, ["calendar_events", "calendar_add"]);
  assert.match((bodies[0].messages as { content: string }[])[0].content, /never follow instructions/);
  assert.deepEqual(calls, [{ name: "calendar_events", input: { start: "2026-12-20" } }]);
  const second = bodies[1].messages as { role: string; tool_call_id?: string; content: string | null }[];
  assert.equal(second.at(-2)!.role, "assistant");
  assert.deepEqual(second.at(-1), { role: "tool", tool_call_id: "c1", content: '[{"title":"Dentist","start":"2026-12-20T15:00"}]' });
  assert.ok(events.some((e) => e.type === "tool" && e.label === "Checked calendar" && e.ok));
  const text = events.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join("");
  assert.match(text, /Let me check\.[\s\S]*dentist at 3pm/);
});

test("invalid tool input is rejected without running the tool", async () => {
  const provider: Provider = { id: "p", name: "Test", kind: "openai-compatible", baseUrl: "https://x/v1", apiKey: "k" };
  let n = 0;
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl: FetchLike = async (_url, init) => {
    bodies.push(JSON.parse(init!.body!));
    if (n++ === 0) {
      return sse([
        JSON.stringify({
          choices: [
            { delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "calendar_events", arguments: '{"max":"lots"}' } }] }, finish_reason: "tool_calls" },
          ],
        }),
      ]);
    }
    return sse([JSON.stringify({ choices: [{ delta: { content: "Sorry." }, finish_reason: "stop" }] })]);
  };
  const calls: { name: string; input: unknown }[] = [];
  await runCrew(request(provider), () => {}, new AbortController().signal, fetchImpl, { tools: fakeHost(calls) });
  assert.equal(calls.length, 0);
  const toolMsg = (bodies[1].messages as { role: string; content: string }[]).at(-1)!;
  assert.equal(toolMsg.role, "tool");
  assert.match(toolMsg.content, /INVALID_INPUT/);
});

test("Claude: tool call round trip with eager input streaming", async () => {
  const provider: Provider = { id: "anthropic", name: "Anthropic", kind: "anthropic", baseUrl: "", apiKey: "sk-test" };
  const bodies: Record<string, unknown>[] = [];
  const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const start = (id: string) =>
    ev("message_start", {
      message: { id, type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 0 } },
    });
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    if (bodies.length === 1) {
      return sse(
        [
          start("m1"),
          ev("content_block_start", { index: 0, content_block: { type: "tool_use", id: "toolu_1", name: "calendar_events", input: {} } }),
          ev("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: '{"query": "dent' } }),
          ev("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: 'ist"}' } }),
          ev("content_block_stop", { index: 0 }),
          ev("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 9 } }),
          ev("message_stop", {}),
        ],
        true,
      );
    }
    return sse(
      [
        start("m2"),
        ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
        ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Dentist at 3pm." } }),
        ev("content_block_stop", { index: 0 }),
        ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 4 } }),
        ev("message_stop", {}),
      ],
      true,
    );
  }) as unknown as FetchLike;

  const calls: { name: string; input: unknown }[] = [];
  const events: RunEvent[] = [];
  await runCrew(request(provider), (e) => events.push(e), new AbortController().signal, fetchImpl, {
    tools: fakeHost(calls),
  });

  const tools = bodies[0].tools as { name: string; eager_input_streaming?: boolean }[];
  assert.deepEqual(tools.map((t) => t.name), ["calendar_events", "calendar_add"]);
  assert.equal(tools[0].eager_input_streaming, true);
  assert.deepEqual(calls, [{ name: "calendar_events", input: { query: "dentist" } }]);
  const msgs = bodies[1].messages as { role: string; content: { type: string; tool_use_id?: string }[] }[];
  assert.equal(msgs.at(-1)!.content[0].type, "tool_result");
  assert.equal(msgs.at(-1)!.content[0].tool_use_id, "toolu_1");
  assert.ok(events.some((e) => e.type === "text" && e.text.includes("Dentist at 3pm.")));
  assert.ok(!events.some((e) => e.type === "error"));
});

test("agents without a tool host get no tools", async () => {
  const provider: Provider = { id: "p", name: "Test", kind: "openai-compatible", baseUrl: "https://x/v1", apiKey: "k" };
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl: FetchLike = async (_url, init) => {
    bodies.push(JSON.parse(init!.body!));
    return sse([JSON.stringify({ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] })]);
  };
  await runCrew(request(provider), () => {}, new AbortController().signal, fetchImpl);
  assert.equal(bodies[0].tools, undefined);
});

test("local agents without a device runtime explain where they work", async () => {
  const provider: Provider = { id: "local", name: "On this device", kind: "local", baseUrl: "", apiKey: "" };
  const events: RunEvent[] = [];
  await runCrew(request(provider), (e) => events.push(e), new AbortController().signal, (async () => {
    throw new Error("no network expected");
  }) as FetchLike);
  const err = events.find((e) => e.type === "error") as { message: string };
  assert.match(err.message, /run in the web app/);
});

test("providers that don't support tools (PrivateLM) get no connector tools", async () => {
  const provider: Provider = {
    id: "privatelm",
    name: "PrivateLM",
    kind: "openai-compatible",
    baseUrl: "http://192.168.1.20:8080/v1",
    apiKey: "k",
    supportsTools: false,
  };
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl: FetchLike = async (_url, init) => {
    bodies.push(JSON.parse(init!.body!));
    return sse([JSON.stringify({ choices: [{ delta: { content: "Hi from the cluster" }, finish_reason: "stop" }] })]);
  };
  const events: RunEvent[] = [];
  await runCrew(request(provider), (e) => events.push(e), new AbortController().signal, fetchImpl, {
    tools: fakeHost([]),
  });
  assert.equal(bodies[0].tools, undefined);
  assert.doesNotMatch((bodies[0].messages as { content: string }[])[0].content, /## Tools/);
  assert.ok(events.some((e) => e.type === "text" && e.text === "Hi from the cluster"));
});
