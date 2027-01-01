import assert from "node:assert/strict";
import { test } from "node:test";
import { contacts } from "./board";
import type { FetchLike } from "./engine/adapter";
import { straight } from "./engine/local";
import { guessedGbps } from "./models";
import { PRESET_AGENTS } from "./presets";
import { checkSearchKey, checkWeb, cleanKey, connectOnline, flashModels, makePals, PAL_ROLES, pickDownloaded, pickForBrowser, pickModel, readPalIds, readyAgents, readyPeople, sizeText, timeLeft, withWeb } from "./simple";
import { createResearchTools, DEFAULT_RESEARCH_CONFIG, searchLimit } from "./research";
import type { Agent, Provider } from "./types";

const phone = (gb: number, memory = 60) => ({ totalRamMb: gb * 950, gbps: guessedGbps(memory) });
const file = (p: ReturnType<typeof pickModel>) => ("offer" in p ? p.offer.model.id : p.problem);
const LOCAL: Provider = { id: "local", name: "On this device", kind: "local", baseUrl: "", apiKey: "" };
const answers = (reply: (url: string, body: string) => [number, unknown]): FetchLike =>
  (async (url: string, init?: { body?: string }) => {
    const [status, data] = reply(url, init?.body ?? "");
    return { ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) };
  }) as never;

test("picks a model that fits the phone and answers smoothly", () => {
  assert.equal(file(pickModel(phone(12), 100e9)), "gemma-4-e2b");
  // Only a phone that was seen to be quick gets the bigger download.
  assert.equal(file(pickModel({ totalRamMb: 11400, gbps: 30 }, 100e9)), "gemma-4-e4b");
  const small = pickModel(phone(4, 25), 100e9);
  assert.ok("offer" in small && small.offer.fits && small.offer.sizeBytes < 1e9);
  assert.equal(file(pickModel(phone(1), 100e9)), "memory");
});

test("takes a smaller one when storage is short, and says what is missing when none goes in", () => {
  const p = pickModel(phone(12), 2.5e9);
  assert.ok("offer" in p && p.offer.sizeBytes + 1e9 <= 2.5e9);
  const none = pickModel(phone(12), 0.9e9);
  assert.ok("problem" in none && none.problem === "storage" && none.needBytes > none.freeBytes);
  assert.ok("offer" in pickModel(phone(12), null));
});

test("one that didn't work here isn't picked again", () => {
  const first = pickModel(phone(12), null);
  assert.ok("offer" in first);
  const second = pickModel(phone(12), null, [first.offer.file]);
  assert.ok("offer" in second && second.offer.file !== first.offer.file);
});

test("uses a model that is here already, if it fits", () => {
  const have = [{ file: "strange.gguf", sizeBytes: 1e9 }, { file: "gemma-4-E2B-it-Q4_K_M.gguf", sizeBytes: 3106738272 }, { file: "huge.gguf", sizeBytes: 30e9 }];
  assert.equal(pickDownloaded(have, phone(12))?.file, "gemma-4-E2B-it-Q4_K_M.gguf");
  assert.equal(pickDownloaded(have, phone(12), ["gemma-4-E2B-it-Q4_K_M.gguf"])?.file, "strange.gguf");
  assert.equal(pickDownloaded([have[2]], phone(12)), null);
});

test("browsers without a graphics chip are too slow for any", () => {
  assert.equal(pickForBrowser(false, 8), null);
  assert.notEqual(pickForBrowser(true, 8), pickForBrowser(true, undefined));
});

test("sizes and time left in plain words", () => {
  assert.equal(sizeText(3106738272), "3.1 GB");
  assert.equal(sizeText(730895168), "731 MB");
  assert.equal(timeLeft(0.5, 360), "about 6 minutes left");
  assert.equal(timeLeft(0.9, 60), "less than a minute left");
  assert.equal(timeLeft(0.5, 65), "about 1 minute left");
  assert.equal(timeLeft(0.1, 800), "about 2 hours left");
  assert.equal(timeLeft(0.001, 60), null);
});

test("the ready-made Things: new once, then only the model changes", () => {
  const one = makePals([], {}, "local", "a.gguf");
  assert.equal(one.pals.length, PAL_ROLES.length);
  assert.ok(one.pals.every((p) => p.model === "a.gguf" && p.provider === "local"));
  const mine = one.pals.map((p) => ({ ...p, tagline: "mine" }));
  const two = makePals(mine, readPalIds(JSON.stringify(one.ids)), "local", "b.gguf");
  assert.deepEqual(two.ids, one.ids);
  assert.ok(two.pals.every((p) => p.tagline === "mine" && p.model === "b.gguf"));
  // Synced from another device: not in this one's list, so left alone.
  assert.notDeepEqual(makePals(one.pals, {}, "local", "b.gguf").ids, one.ids);
  assert.deepEqual(readPalIds("nonsense"), {});
  assert.deepEqual(readPalIds("[1]"), {});
});

test("only Things that can answer are shown, the ready-made ones first", () => {
  const { pals } = makePals([], {}, "local", "a.gguf");
  const agents: Agent[] = [...PRESET_AGENTS, ...[...pals].reverse()];
  const providers: Provider[] = [LOCAL, { id: "anthropic", name: "Claude", kind: "anthropic", baseUrl: "", apiKey: "" }];
  const crews = [
    { id: "x", name: "Ready", agentIds: [pals[0].id, pals[1].id], mode: "relay" as const, rounds: 1 },
    { id: "y", name: "Not ready", agentIds: [pals[0].id, PRESET_AGENTS[0].id], mode: "relay" as const, rounds: 1 },
  ];
  const s = { agents, providers, runMode: "direct" };
  assert.deepEqual(readyAgents(s, []), []);
  const shown = readyPeople(contacts({ agents, crews }), readyAgents(s, ["a.gguf"]));
  assert.deepEqual(shown.map((c) => c.name), [...PAL_ROLES.map((r) => r.name), "Ready"]);
  providers[1].apiKey = "k";
  assert.equal(readyAgents(s, []).length, PRESET_AGENTS.length);
});

test("web search on and off for all at once", () => {
  const { pals } = makePals([], {}, "local", "a");
  const on = pals.filter((p) => p.webSearch).map((p) => p.name);
  assert.ok(on.length && on.length < pals.length);
  const off = withWeb(pals, false);
  assert.deepEqual(off.map((p) => p.name), on);
  const all = pals.map((p) => off.find((x) => x.id === p.id) ?? p);
  assert.deepEqual(withWeb(all, true).map((p) => p.name), on);
  const writer = all.find((p) => !on.includes(p.name))!;
  assert.equal(withWeb([writer], true).length, 1, "turning it on always does something");
});

test("pasted keys", () => {
  assert.equal(cleanKey('  "tvly-dev-abcdefghijklmnop1234" \n'), "tvly-dev-abcdefghijklmnop1234");
  assert.equal(cleanKey("hello there, this is not a key"), null);
  assert.equal(cleanKey(""), null);
});

test("Google's AI: the newest model that answers this key", async () => {
  const ids = ["models/gemini-2.5-flash", "models/gemini-3.6-flash", "models/gemini-3.6-flash-lite", "models/gemini-3.8-flash", "models/gemini-3.8-flash-tts", "models/gemini-3.1-pro-preview"];
  assert.deepEqual(flashModels(ids), ["models/gemini-3.8-flash", "models/gemini-3.6-flash", "models/gemini-3.6-flash-lite", "models/gemini-2.5-flash"]);
  const fetch = answers((url, body) => (url.endsWith("/models") ? [200, { data: ids.map((id) => ({ id })) }] : body.includes("3.8") ? [429, {}] : [200, {}]));
  const got = await connectOnline(fetch, "key");
  assert.equal(got.model, "gemini-3.6-flash");
  assert.equal(got.provider.apiKey, "key");
  await assert.rejects(connectOnline(answers(() => [400, {}]), "key"), /doesn't know this key/);
  await assert.rejects(connectOnline(answers((url) => (url.endsWith("/models") ? [200, { data: ids.map((id) => ({ id })) }] : [429, {}])), "key"), /no free answers/);
  await assert.rejects(connectOnline((() => Promise.reject(new TypeError("x"))) as never, "key"), /can't be reached/);
});

test("a search key is tried before it is kept", async () => {
  await checkSearchKey(answers(() => [200, { results: [{ title: "a", url: "https://a.b", content: "c" }] }]), "k");
  await assert.rejects(checkSearchKey(answers(() => [401, {}]), "k"), /doesn't know this key/);
  await assert.rejects(checkSearchKey(answers(() => [500, {}]), "k"), /can't be reached/);
  await checkSearchKey(answers(() => [429, {}]), "k");
  searchLimit.set(null);
});

test("the web check tells a used-up allowance from no connection", async () => {
  assert.equal(await checkWeb(async () => "fine"), "ok");
  assert.equal(await checkWeb(() => Promise.reject(new Error("The free shared search allowance is used up for now."))), "limit");
  assert.equal(await checkWeb(() => Promise.reject(new TypeError("fetch failed"))), "offline");
});

test("in a browser, a used-up allowance looks like no connection", async () => {
  const tools = (online: boolean) =>
    createResearchTools({
      fetch: (async (url: string) => {
        if (!online || url.includes("tavily")) throw new TypeError("Failed to fetch");
        return { ok: true, status: 200, json: async () => ({}), text: async () => "" };
      }) as never,
      config: () => DEFAULT_RESEARCH_CONFIG,
      native: false,
    });
  searchLimit.set(null);
  assert.equal(await checkWeb(tools(false)), "offline");
  assert.equal(searchLimit.get(), null);
  assert.equal(await checkWeb(tools(true)), "limit");
  assert.ok(searchLimit.get());
  searchLimit.set(null);
});

test("small thinking models answer straight away for the ready-made Things", () => {
  const { pals } = makePals([], {}, "local", "onnx-community/Qwen3-0.6B-ONNX");
  const ask = [{ role: "user" as const, content: "Hi" }, { role: "assistant" as const, content: "Hello" }, { role: "user" as const, content: "And?" }];
  assert.deepEqual(straight(pals[0], ask).map((m) => m.content), ["Hi", "Hello", "And? /no_think"]);
  assert.deepEqual(straight({ ...pals[0], effort: "medium" }, ask), ask);
  assert.deepEqual(straight({ ...pals[0], model: "gemma-4-E2B-it-Q4_K_M.gguf" }, ask), ask);
});
