import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { createAccounts } from "./accounts";
import { MiniAppStore } from "./apps/store";
import { hostOf, isLocalHost, keyInTheOpen } from "./net";
import { joinKeys, KEYS_KEY, sealedStorage, splitKeys } from "./secrets";

const memory = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const state = {
  providers: [{ id: "a", name: "A", kind: "openai-compatible" as never, baseUrl: "https://a.example/v1", apiKey: "key-one" }],
  server: { url: "", token: "server-code" },
  github: { token: "gh-code", repo: "x" },
};

test("keys are saved apart from the chats, and come back", () => {
  const { open, keys } = splitKeys(state);
  assert.doesNotMatch(JSON.stringify(open), /key-one|server-code|gh-code/);
  assert.deepEqual(joinKeys(open, keys), state);
  assert.deepEqual(joinKeys(state, null), state, "a state saved by an older version keeps its keys");
  assert.equal(joinKeys(open, "nonsense").providers[0].apiKey, "");
});

test("locked entries can only be read with the key, under their own name", async () => {
  const base = memory();
  const random = (n: number) => new Uint8Array(randomBytes(n));
  const key = random(32);
  const store = sealedStorage(base, [KEYS_KEY, "other"], async () => key, random);
  base.m.set(KEYS_KEY, "from before");
  assert.equal(await store.getItem(KEYS_KEY), "from before");
  await store.setItem(KEYS_KEY, "sécret 🔑");
  await store.setItem("chat", "hello");
  assert.equal(await store.getItem(KEYS_KEY), "sécret 🔑");
  assert.equal(base.m.get("chat"), "hello");
  assert.doesNotMatch(base.m.get(KEYS_KEY)!, /cret/);
  base.m.set("other", base.m.get(KEYS_KEY)!);
  assert.equal(await store.getItem("other"), null, "swapped entries don't open");
  assert.equal(await sealedStorage(base, [KEYS_KEY], async () => random(32), random).getItem(KEYS_KEY), null);
});

test("connected services and built apps don't overwrite each other", async () => {
  const s = memory();
  const service = { id: "notion", name: "Notion", icon: "📓", url: "https://mcp.example/mcp", tools: [] };
  // As an older version left it: the service took the place of the apps.
  s.m.set("crewbit:apps", JSON.stringify([service]));
  const accounts = createAccounts(s);
  await accounts.load();
  assert.equal(accounts.get().apps.length, 1);
  const apps = new MiniAppStore(s);
  await apps.ready;
  assert.deepEqual(apps.list(), []);
  await apps.save({ id: "app1", name: "Water", icon: "💧", tables: [], widgets: [], createdAt: 1, updatedAt: 1 } as never);
  await accounts.saveApp({ ...service, id: "two" });
  const again = new MiniAppStore(s);
  await again.ready;
  assert.deepEqual(again.list().map((a) => a.id), ["app1"]);
  await accounts.load(true);
  assert.deepEqual(accounts.get().apps.map((a) => a.id), ["notion", "two"]);
});

test("a key only goes over https, or to the user's own network", () => {
  for (const url of ["http://192.168.1.20:8080/v1", "http://localhost:11434/v1", "http://100.80.1.2/v1", "http://nas.local/v1", "http://[::1]:80/", "https://api.example.com"]) assert.equal(keyInTheOpen(url), null, url);
  for (const url of ["http://api.example.com/v1", "HTTP://8.8.8.8/v1", "http://192.168.1.1@evil.example/", "http://192.168.1.1.evil.example/", "http://172.32.0.1/"]) assert.match(keyInTheOpen(url) ?? "", /wasn't sent/, url);
});

test("addresses of the home network are known in every spelling", () => {
  for (const h of ["127.1", "0x7f.0.0.1", "2130706433", "010.0.0.1", "router", "fd00::1", "fe80::1", "169.254.169.254"]) assert.ok(isLocalHost(h), h);
  for (const h of ["1.1.1.1", "example.com", "2606:4700::1111"]) assert.ok(!isLocalHost(h), h);
  assert.equal(hostOf("https://user:pw@Example.com:80/x?y"), "example.com");
});
