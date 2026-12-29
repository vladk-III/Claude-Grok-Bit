import assert from "node:assert/strict";
import { test } from "node:test";
import { COMPUTER_PROVIDER, DEFAULT_PROVIDERS } from "../presets";
import type { FetchLike } from "./adapter";
import { copiesOf, isAtHome } from "./local";

const answers = (body: string) => (async () => ({ ok: true, status: 200, text: async () => body })) as unknown as FetchLike;
const phone = { ...DEFAULT_PROVIDERS[0], id: "local", kind: "local" as const };

test("the computer says how many replies fit at once; an older or closed program means one", async () => {
  assert.equal(await copiesOf(COMPUTER_PROVIDER, "m", undefined, answers('{"engine":{"atOnce":3}}')), 3);
  assert.equal(await copiesOf(COMPUTER_PROVIDER, "m", undefined, answers('{"engine":{}}')), 1);
  assert.equal(await copiesOf(COMPUTER_PROVIDER, "m", undefined, (async () => { throw new Error("closed"); }) as FetchLike), 1);
});

test("a phone asks its own runtime, and online services are never counted", async () => {
  const runtime = { atOnce: async () => 2, generate: async () => ({ inputTokens: 0, outputTokens: 0 }) };
  assert.equal(await copiesOf(phone, "m", runtime), 2);
  assert.equal(await copiesOf(phone, "m"), 1);
  assert.equal(await copiesOf(DEFAULT_PROVIDERS[0], "m", runtime), 1);
  assert.deepEqual([phone, COMPUTER_PROVIDER, DEFAULT_PROVIDERS[0]].map(isAtHome), [true, true, false]);
});
