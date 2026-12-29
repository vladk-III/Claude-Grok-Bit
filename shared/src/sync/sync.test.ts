import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { MiniAppStore } from "../apps/store";
import type { MiniApp } from "../apps/spec";

import { COMPUTER_PROVIDER, DEFAULT_PROVIDERS, PRESET_AGENTS, normalizeAgent } from "../presets";
import type { KeyValueStorage } from "../react";
import type { FetchLike } from "../engine/adapter";
import { ROOT, canon, live, merge, stamp, type Doc, type Fields } from "./doc";
import { DeviceSync, appSource } from "./engine";
import { decodeSyncLink, encodeSyncLink, typedSyncLink } from "./link";
import type { Shared } from "./parts";
import { fromBase64, newCode, sealWith, toBase64 } from "./seal";
import { stateSource } from "./state";

const random = (n: number) => new Uint8Array(randomBytes(n));
const memory = (): KeyValueStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
};

// ---- merging ------------------------------------------------------------------------------

test("changes to different fields of one task on two devices are both kept", () => {
  const start = stamp({}, { r: { title: "Call", due: "2026-01-02" } }, 100);
  const a = stamp(start, { r: { title: "Call Sam", due: "2026-01-02" } }, 200);
  const b = stamp(start, { r: { title: "Call", due: "2026-01-05", done: true } }, 150);
  assert.deepEqual(live(merge(a, b)), { r: { title: "Call Sam", due: "2026-01-05", done: true } });
});

test("a field taken away stays away, and a later change wins over a deletion", () => {
  const start = stamp({}, { r: { a: 1, doneAt: 5 } }, 100);
  assert.deepEqual(live(merge(stamp(start, { r: { a: 1 } }, 200), start)), { r: { a: 1 } });
  const gone = stamp(start, {}, 200);
  assert.deepEqual(live(merge(gone, start)), {});
  assert.deepEqual(live(merge(gone, stamp(start, { r: { a: 2 } }, 300))), { r: { a: 2 } });
});

test("deleting the whole wins, unless it was used since", () => {
  const start = stamp({}, { [ROOT]: { n: 1 }, r: { a: 1 } }, 100);
  const gone: Doc = { [ROOT]: { v: null, t: 200 } };
  assert.deepEqual(merge(gone, start), gone);
  const used = stamp(start, { [ROOT]: { n: 1 }, r: { a: 1 }, s: { a: 2 } }, 300);
  assert.deepEqual(merge(gone, used), used);
});

test("a device whose clock runs behind still gets its change through", () => {
  const start = stamp({}, { r: { a: 1 } }, 10_000);
  assert.deepEqual(live(merge(start, stamp(start, { r: { a: 2 } }, 50))), { r: { a: 2 } });
});

test("any order of merging gives the same", () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 300; i++) {
    const base = stamp({}, { x: { a: 0, b: 0 }, y: { a: 0 } }, 1);
    const docs = [0, 1, 2].map(() => {
      let d = base;
      for (let j = 0; j < 4; j++) {
        const now = live(d) as Record<string, Fields>;
        const k = "xyz"[rnd(3)];
        if (rnd(4) === 0) delete now[k];
        else now[k] = { ...now[k], ["ab"[rnd(2)]]: rnd(5) };
        d = stamp(d, now, 2 + rnd(20));
      }
      return d;
    });
    const [a, b, c] = docs;
    const all = [merge(merge(a, b), c), merge(a, merge(b, c)), merge(merge(c, a), b)].map((d) => canon(live(d) as never));
    assert.equal(new Set(all).size, 1);
    assert.equal(canon(merge(a, a) as never), canon(a as never));
  }
});

// ---- locking and pairing --------------------------------------------------------------------

test("only the code opens a piece, and only under its own name", () => {
  const seal = sealWith(newCode(random), random);
  const body = seal.close("chat:1", "héllo 👋");
  assert.deepEqual(seal.open(seal.name("chat:1"), body), { part: "chat:1", text: "héllo 👋" });
  assert.equal(seal.open(seal.name("chat:2"), body), null);
  assert.equal(sealWith(newCode(random), random).open(seal.name("chat:1"), body), null);
  assert.equal(seal.open(seal.name("chat:1"), body.slice(0, -8) + "AAAAAAA="), null);
  for (let n = 0; n < 40; n++) assert.deepEqual(fromBase64(toBase64(random(n))).length, n);
  const big = random(20_000);
  assert.equal(toBase64(big), Buffer.from(big).toString("base64"));
});

test("the code can be scanned and typed", () => {
  const link = { code: newCode(random), hosts: ["192.168.1.20", "10.0.0.4"], port: 50055, id: "ab12", name: "Desk & PC" };
  assert.deepEqual(decodeSyncLink(encodeSyncLink(link)), link);
  assert.deepEqual(decodeSyncLink(typedSyncLink(link).toUpperCase()), { code: link.code, hosts: ["192.168.1.20"], port: 50055 });
  for (const bad of ["", "192.168.1.20-k3m9x2p7qa", "crewbit-wifi:1?h=1.2.3.4&t=abcdefghjk", encodeSyncLink(link).slice(0, 30)]) assert.equal(decodeSyncLink(bad), null);
});

// ---- whole devices --------------------------------------------------------------------------

/** What helper/src/sync.cpp does. */
function computer() {
  const boxes = new Map<string, { door: string; parts: Map<string, { rev: string; body: string }> }>();
  let n = 0;
  const c = {
    boxes,
    up: true,
    puts: 0,
    open: async ({ box, door }: { box: string; door: string }) => void (boxes.get(box)?.door === door || boxes.set(box, { door, parts: new Map() })),
    fetch: (async (url: string, init?: { body?: string }) => {
      await new Promise((r) => setTimeout(r, 1));
      if (!c.up) throw new TypeError("Network request failed");
      const q = JSON.parse(init!.body!);
      const reply = (status: number, json: object) => ({ ok: status < 300, status, text: async () => JSON.stringify(json), json: async () => json, body: null });
      const box = boxes.get(q.box);
      if (!box || box.door !== q.door) return reply(403, { error: { message: "no" } });
      const rev = () => [...box.parts].map(([k, v]) => k + v.rev).sort().join();
      if (url.endsWith("/list")) return reply(200, q.since === rev() && q.since ? { same: true, rev: rev() } : { rev: rev(), parts: Object.fromEntries([...box.parts].map(([k, v]) => [k, v.rev])) });
      const part = box.parts.get(q.name);
      if (url.endsWith("/get")) return part ? reply(200, part) : reply(404, {});
      if ((part?.rev ?? "") !== q.base) return reply(409, {});
      c.puts++;
      const next = { rev: String(++n), body: q.body as string };
      box.parts.set(q.name, next);
      return reply(200, { rev: next.rev });
    }) as unknown as FetchLike,
  };
  return c;
}

const blank = (): Shared => ({ agents: PRESET_AGENTS, crews: [], providers: DEFAULT_PROVIDERS, conversations: [], memories: [] });

function device(pc: ReturnType<typeof computer>, o: { web?: boolean; storage?: ReturnType<typeof memory>; state?: Shared; clock?: () => number; room?: number } = {}) {
  const storage = o.storage ?? memory();
  const apps = new MiniAppStore(storage);
  const box = { state: o.state ?? blank(), busy: "" };
  const sync = new DeviceSync({
    storage,
    fetch: pc.fetch,
    random,
    now: o.clock,
    ...(o.web && { home: { url: "http://127.0.0.1:50054", open: pc.open } }),
  });
  sync.attach(appSource(apps, o.web));
  sync.attach(
    stateSource({
      get: () => box.state,
      set: async (change) => {
        await new Promise((r) => setTimeout(r, 1));
        box.state = change(box.state);
      },
      memories: () => sync.sharesMemories,
      busy: (id) => id === box.busy,
      room: o.room ?? 1e6,
    }),
  );
  apps.subscribe(sync.changed);
  return { storage, apps, box, sync };
}

const tasks = (id: string): MiniApp => ({
  id,
  name: "Tasks",
  icon: "✅",
  tables: [{ name: "task", fields: [{ name: "title", type: "text" }, { name: "due", type: "date" }, { name: "done", type: "yesno" }] }],
  widgets: [],
  createdAt: 1,
  updatedAt: 1,
});
const titles = (d: ReturnType<typeof device>, id: string) => (d.apps.dataOf(id).rows.task ?? []).map((r) => r.title);

async function pair(pc = computer(), phoneState?: Shared, webState?: Shared) {
  const web = device(pc, { web: true, state: webState });
  const phone = device(pc, { state: phoneState });
  await web.sync.start({ hosts: ["192.168.1.20"], port: 50055 });
  await phone.sync.start(decodeSyncLink(encodeSyncLink(web.sync.status.link!))!);
  return { pc, web, phone };
}
const settle = async (...ds: ReturnType<typeof device>[]) => {
  for (let i = 0; i < 3; i++) for (const d of ds) await d.sync.sync();
};
const shown = (d: ReturnType<typeof device>) => canon({ a: d.apps.list().map((a) => [a.id, a.name, (d.apps.dataOf(a.id).rows.task ?? []).map((r) => canon(r)).sort()]).sort(), c: d.box.state.conversations } as never);

test("tasks go both ways, also when both were changed while apart", async () => {
  const { pc, web, phone } = await pair();
  await phone.apps.save(tasks("app_1"));
  const row = (await phone.apps.handle("app_1", { op: "add", table: "task", values: { title: "Dentist" } }))!;
  await settle(phone, web);
  assert.deepEqual(titles(web, "app_1"), ["Dentist"]);

  pc.up = false;
  await phone.apps.handle("app_1", { op: "update", table: "task", row: row.id, values: { done: true } });
  await phone.apps.handle("app_1", { op: "add", table: "task", values: { title: "From the phone" } });
  await phone.sync.sync();
  assert.equal(phone.sync.status.state, "away");
  await web.apps.handle("app_1", { op: "update", table: "task", row: row.id, values: { due: "2026-05-01" } });
  await web.apps.handle("app_1", { op: "add", table: "task", values: { title: "From the computer" } });
  pc.up = true;
  await settle(phone, web);
  assert.equal(shown(phone), shown(web));
  assert.deepEqual(titles(web, "app_1").sort(), ["Dentist", "From the computer", "From the phone"]);
  const both = web.apps.dataOf("app_1").rows.task.find((r) => r.id === row.id)!;
  assert.equal(both.done, true);
  assert.equal(both.due, "2026-05-01");
  assert.ok(both.doneAt);

  await web.apps.handle("app_1", { op: "remove", table: "task", row: row.id });
  await settle(web, phone);
  assert.deepEqual(titles(phone, "app_1").sort(), ["From the computer", "From the phone"]);

  // Nothing new: nothing is sent.
  const { puts } = pc;
  await settle(web, phone);
  assert.equal(pc.puts, puts);

  await phone.apps.remove("app_1");
  await settle(phone, web);
  assert.equal(web.apps.list().length, 0);
});

test("the computer sees nothing readable", async () => {
  const { pc, phone, web } = await pair();
  await phone.apps.save(tasks("app_1"));
  await phone.apps.handle("app_1", { op: "add", table: "task", values: { title: "Secret plan" } });
  await settle(phone, web);
  const all = JSON.stringify([...pc.boxes].map(([k, b]) => [k, b.door, [...b.parts]]));
  assert.ok(all.length > 500);
  for (const word of ["Secret", "Tasks", "app_1", web.sync.status.link!.code]) assert.ok(!all.includes(word) && !all.includes(btoa(word).slice(0, 6)), word);
});

test("the same ready-made app on both becomes one, with the entries of both", async () => {
  const pc = computer();
  const web = device(pc, { web: true });
  await web.apps.save(tasks("app_web"));
  await web.apps.handle("app_web", { op: "add", table: "task", values: { title: "On the computer" } });
  await web.sync.start({ hosts: ["192.168.1.20"], port: 50055 });
  const phone = device(pc);
  await phone.apps.save(tasks("app_phone"));
  await phone.apps.handle("app_phone", { op: "add", table: "task", values: { title: "On the phone" } });
  await phone.sync.start(web.sync.status.link!);
  await settle(web, phone);
  // The phone's stays: its home screen may show it.
  for (const d of [web, phone]) {
    assert.deepEqual(d.apps.list().map((a) => a.id), ["app_phone"]);
    assert.deepEqual(titles(d, "app_phone").sort(), ["On the computer", "On the phone"]);
  }
});

const chat = (id: string, texts: string[], at = 1000) => ({
  id,
  title: id,
  crewId: "c",
  createdAt: at,
  updatedAt: at + texts.length,
  messages: texts.map((text, i) => ({ id: `${id}${i}`, role: i % 2 ? ("agent" as const) : ("user" as const), text, createdAt: at + i })),
});

test("chats and agents are synced; keys and memories aren't, unless the user shares memories", async () => {
  const own = normalizeAgent({ ...PRESET_AGENTS[0], id: "mine", name: "Pocket", provider: "local", model: "qwen.gguf" });
  const phoneState: Shared = {
    ...blank(),
    agents: [...PRESET_AGENTS.map((a) => (a.id === "bit" ? { ...a, name: "Bitsy" } : a)), own],
    providers: [...DEFAULT_PROVIDERS.map((p) => ({ ...p, apiKey: "sk-secret" })), { id: "local", name: "On this phone", kind: "local", baseUrl: "", apiKey: "" }],
    conversations: [chat("one", ["Hi", "Hello"])],
    memories: [{ id: "m1", kind: "fact", text: "Likes tea", createdAt: 1, updatedAt: 1 }],
  };
  const webState = { ...blank(), providers: [...DEFAULT_PROVIDERS, COMPUTER_PROVIDER], agents: [...PRESET_AGENTS, normalizeAgent({ ...PRESET_AGENTS[0], id: "pc", provider: COMPUTER_PROVIDER.id, model: "big.gguf" })] };
  const { pc, web, phone } = await pair(undefined, phoneState, webState);
  await settle(phone, web);
  const w = () => web.box.state;
  assert.equal(w().agents.find((a) => a.id === "bit")?.name, "Bitsy");
  assert.deepEqual(w().conversations, phoneState.conversations);
  assert.ok(w().providers.every((p) => !p.apiKey));
  assert.ok(phone.box.state.providers.every((p) => p.apiKey === "sk-secret" || p.id === "local"));
  assert.ok(!phone.box.state.providers.some((p) => p.id === COMPUTER_PROVIDER.id));
  assert.equal(w().memories.length, 0);
  // Each device's own models stay its own.
  assert.deepEqual([w().agents.find((a) => a.id === "mine")?.model, phone.box.state.agents.find((a) => a.id === "pc")?.model], ["big.gguf", "qwen.gguf"]);
  assert.equal(phone.box.state.agents.find((a) => a.id === "mine")?.model, "qwen.gguf");
  const { puts } = pc;
  await settle(phone, web);
  assert.equal(pc.puts, puts);

  await phone.sync.shareMemories(true);
  await settle(phone, web);
  assert.equal(w().memories.length, 0);
  await web.sync.shareMemories(true);
  await settle(web);
  assert.equal(w().memories[0]?.text, "Likes tea");

  // Going on in the same chat on both.
  const say = (d: typeof web, id: string, at: number) =>
    (d.box.state = { ...d.box.state, conversations: d.box.state.conversations.map((c) => ({ ...c, updatedAt: at, messages: [...c.messages, { id, role: "user" as const, text: id, createdAt: at }] })) });
  say(web, "w", 3000);
  say(phone, "p", 2000);
  await settle(web, phone);
  for (const d of [web, phone]) assert.deepEqual(d.box.state.conversations[0].messages.map((m) => m.id), ["one0", "one1", "p", "w"]);

  phone.box.state = { ...phone.box.state, conversations: [] };
  phone.sync.changed();
  await settle(phone, web);
  assert.equal(w().conversations.length, 0);
});

test("a chat an agent is writing in waits; one that doesn't fit stays away", async () => {
  const pc = computer();
  const web = device(pc, { web: true, state: { ...blank(), conversations: [chat("a", ["x".repeat(3000)]), chat("b", ["short"])] } });
  web.box.busy = "b";
  await web.sync.start({ hosts: ["192.168.1.20"], port: 50055 });
  const phone = device(pc, { room: 2000 });
  await phone.sync.start(web.sync.status.link!);
  assert.equal(phone.box.state.conversations.length, 0);
  assert.equal(phone.sync.status.left, 1);
  web.box.busy = "";
  await settle(web, phone);
  assert.deepEqual(phone.box.state.conversations.map((c) => c.id), ["b"]);
  await settle(web, phone);
  assert.equal(web.box.state.conversations.length, 2);
});

test("a device that lost its data gets it back instead of deleting it everywhere", async () => {
  const { web, phone, pc } = await pair(undefined, { ...blank(), conversations: [chat("one", ["Hi"])] });
  await phone.apps.save(tasks("app_1"));
  for (const title of ["a", "b", "c", "d"]) await phone.apps.handle("app_1", { op: "add", table: "task", values: { title } });
  await settle(phone, web);
  for (const lost of [["crewbit:apps"], ["crewbit:app:app_1"], ["crewbit:apps", "crewbit:app:app_1"]]) {
    for (const key of lost) phone.storage.map.delete(key);
    const again = device(pc, { storage: phone.storage });
    await again.apps.ready;
    await settle(again, web);
    for (const d of [web, again]) {
      assert.deepEqual(titles(d, "app_1").sort(), ["a", "b", "c", "d"], lost.join());
      assert.equal(d.box.state.conversations.length, 1);
    }
  }
});

test("syncing while the apps are still being read doesn't undo what changed elsewhere", async () => {
  const { web, phone, pc } = await pair();
  await phone.apps.save(tasks("app_1"));
  for (const title of ["a", "b"]) await phone.apps.handle("app_1", { op: "add", table: "task", values: { title } });
  await settle(phone, web);
  await web.apps.handle("app_1", { op: "add", table: "task", values: { title: "c" } });
  await settle(web);
  // The phone's storage answers slowly after a start, with what it had when it was asked.
  const map = phone.storage.map;
  const slow = {
    map,
    getItem: async (k: string) => {
      const had = map.get(k) ?? null;
      if (k === "crewbit:app:app_1") await new Promise((r) => setTimeout(r, 60));
      return had;
    },
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
  const again = device(pc, { storage: slow as unknown as typeof phone.storage });
  await again.sync.sync();
  await again.apps.ready;
  await settle(again, web);
  for (const d of [web, again]) assert.deepEqual(titles(d, "app_1").sort(), ["a", "b", "c"]);
});

test("a computer that forgot everything is filled again", async () => {
  const { web, phone, pc } = await pair();
  await phone.apps.save(tasks("app_1"));
  await phone.apps.handle("app_1", { op: "add", table: "task", values: { title: "Kept" } });
  await settle(phone, web);
  pc.boxes.clear();
  await phone.sync.sync();
  assert.equal(phone.sync.status.state, "error");
  await settle(web, phone);
  assert.equal([...pc.boxes.values()][0].parts.size, 2);
  const third = device(pc);
  await third.sync.start(web.sync.status.link!);
  assert.deepEqual(titles(third, "app_1"), ["Kept"]);
});

test("many edits at the same moment end up the same on three devices", async () => {
  const { web, phone, pc } = await pair();
  await phone.apps.save(tasks("app_1"));
  const third = device(pc);
  await third.sync.start(web.sync.status.link!);
  await settle(phone, web, third);
  const ds = [web, phone, third];
  for (let i = 0; i < 40; i++) {
    const d = ds[i % 3];
    const rows = d.apps.dataOf("app_1").rows.task ?? [];
    const r = rows[(i * 7) % Math.max(1, rows.length)];
    if (i % 5 === 4 && r) await d.apps.handle("app_1", { op: "remove", table: "task", row: r.id });
    else if (i % 2 && r) await d.apps.handle("app_1", { op: "update", table: "task", row: r.id, values: { title: `t${i}` } });
    else await d.apps.handle("app_1", { op: "add", table: "task", values: { title: `n${i}` } });
    if (i % 4 === 0) void d.sync.sync();
  }
  await settle(...ds);
  await settle(...ds);
  assert.equal(shown(web), shown(phone));
  assert.equal(shown(web), shown(third));
  assert.ok(titles(web, "app_1").length > 5);
});
