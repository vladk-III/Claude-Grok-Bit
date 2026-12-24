import assert from "node:assert/strict";
import { test } from "node:test";
import { blankAgent } from "../presets";
import type { ToolHost } from "../connectors";
import type { Provider, RunRequest } from "../types";
import type { FetchLike } from "./adapter";
import { runCrew } from "./run";
import { clearOldResults, Results } from "./trim";

const tool = (n: number, size: number) => ({ role: "tool", tool_call_id: `c${n}`, content: `Page ${n}. ${"x".repeat(size)}` });

test("clearOldResults keeps the newest results and the start of the others", () => {
  const messages = [{ role: "user", content: "hi" }, tool(1, 20_000), tool(2, 200), tool(3, 20_000)];
  assert.ok(clearOldResults(messages, 3) > 19_000);
  assert.match(String(messages[1].content), /^Page 1\. x+ \[…\]\n\n\[The rest of this result \(20008 characters\) was cleared/);
  assert.equal(String(messages[2].content).length, 208);
  assert.equal(String(messages[3].content).length, 20_008);
  // Nothing more to gain: left alone, so the provider's cache of the prompt stays good.
  assert.equal(clearOldResults(messages, 3), 0);
});

test("clearOldResults leaves short work alone", () => {
  const messages = [tool(1, 9000), tool(2, 9000)];
  assert.equal(clearOldResults(messages, 1), 0);
  assert.equal(clearOldResults([tool(1, 5000), tool(2, 28_000)], 1), 0);
});

test("Results gives back what a tool returned until something changes", () => {
  const r = new Results();
  r.add("web_read", { url: "a" }, "page a");
  assert.equal(r.get("web_read", { url: "a" }), "page a");
  assert.equal(r.get("web_read", { url: "b" }), undefined);
  r.forget();
  assert.equal(r.get("web_read", { url: "a" }), undefined);
});

// ---- a whole turn ------------------------------------------------------------------

const sse = (events: unknown[], named = false) =>
  new Response(events.map((e) => `${named ? `event: ${(e as { type: string }).type}\n` : ""}data: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
const request = (provider: Partial<Provider>, model: string): RunRequest => ({
  agents: [{ ...blankAgent("a"), provider: "p", model, connectors: ["web"], webSearch: false }],
  providers: [{ id: "p", name: "P", kind: "openai-compatible", baseUrl: "http://x/v1", apiKey: "k", ...provider }],
  crew: { agentIds: ["a"], mode: "relay", rounds: 1 },
  history: [{ id: "u", role: "user", text: "Compare the pages", createdAt: 0 }],
});
async function run(req: RunRequest, fetchImpl: FetchLike) {
  let lookups = 0;
  let text = "";
  const errors: string[] = [];
  const tools = { available: () => ["web"], run: async (_n, input) => (lookups++, `Page ${(input as { url: string }).url} ${"y".repeat(20_000)}`) } satisfies ToolHost as ToolHost;
  await runCrew(req, (e) => (e.type === "text" ? (text += e.text) : e.type === "error" && errors.push(e.message)), new AbortController().signal, fetchImpl, { tools });
  return { lookups, text: text.trim(), errors };
}

test("a long tool run sheds old pages, and reads one again without a second lookup", async () => {
  const sizes: number[] = [];
  const bodies: string[] = [];
  const urls = ["1", "2", "3", "1"];
  const { lookups, text, errors } = await run(request({}, "some-model"), async (_u, init) => {
    bodies.push(init!.body!);
    sizes.push(init!.body!.length);
    const url = urls[sizes.length - 1];
    return sse([
      url
        ? { choices: [{ delta: { tool_calls: [{ index: 0, id: `c${sizes.length}`, function: { name: "web_read", arguments: JSON.stringify({ url: `https://a.org/${url}` }) } }] }, finish_reason: "tool_calls" }] }
        : { choices: [{ delta: { content: "Done." }, finish_reason: "stop" }] },
    ]);
  });
  assert.deepEqual(errors, []);
  assert.equal(text, "Done.");
  assert.equal(lookups, 3, "page 1 came back from what was kept");
  assert.match(bodies[4], /Page https:\/\/a\.org\/1 y{10000}/);
  assert.ok(Math.max(...sizes) < 45_000, `longest request ${Math.max(...sizes)}`);
});

test("Claude clears old results itself, and works without that where it isn't offered", async () => {
  const sent: { body: Record<string, unknown>; beta: string }[] = [];
  const { text, errors } = await run(request({ kind: "anthropic", baseUrl: "" }, "claude-opus-5-5"), async (_u, init) => {
    sent.push({ body: JSON.parse(init!.body!), beta: new Headers(init!.headers).get("anthropic-beta") ?? "" });
    if (sent.length === 1)
      return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "context_management: not available" } }), { status: 400, headers: { "content-type": "application/json" } });
    return sse(
      [
        { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done." } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
        { type: "message_stop" },
      ],
      true,
    );
  });
  assert.deepEqual(errors, []);
  assert.equal(text, "Done.");
  assert.match(sent[0].beta, /context-management-2025-06-27/);
  assert.ok(sent[0].body.context_management);
  assert.equal(sent[1].body.context_management, undefined);
  assert.equal(sent[1].beta, "server-side-fallback-2026-07-01");
});
