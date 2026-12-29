import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_IDEAS, readyApp } from "./apps/build";
import { MiniAppStore } from "./apps/store";
import { readScreen } from "./screen";

const now = new Date(2026, 11, 28, 10); // a Monday
const memory = () => {
  const kept = new Map<string, string>();
  return { getItem: async (k: string) => kept.get(k) ?? null, setItem: async (k: string, v: string) => void kept.set(k, v), removeItem: async (k: string) => void kept.delete(k) };
};
async function withApps(...names: string[]) {
  const store = new MiniAppStore(memory());
  for (const n of names) await store.save(readyApp(APP_IDEAS.find((x) => x.name === n)!));
  return store;
}
const rows = (store: MiniAppStore) => store.list().flatMap((a) => Object.values(store.dataOf(a.id).rows).flat()) as Record<string, unknown>[];
const tag = (rules: string, name: string) => rules.match(new RegExp(`^- (${name}) \\|`, "m"))![1];

const CHAT = "10:41\nSam\nHey! Can you send me the signed lease by Friday?\nAlso dinner on Jan 5 at 7pm at Luigi's?\nMessage";

test("a chat: a task with its day, and an appointment that waits for a yes", async () => {
  const store = await withApps("Task tracker");
  let read = "";
  const got = await readScreen(CHAT, store, { now, ask: async (rules, text) => ((read = text), `ADD ${tag(rules, "TASK")} | task: Send the signed lease to Sam | day: by Friday\nADD ${tag(rules, "EVENT")} | title: Dinner with Sam | day: Jan 5 | start: 7pm | end: none | place: Luigi's`) });
  assert.match(read, /signed lease/);
  assert.equal(got.added.length, 1);
  assert.deepEqual(rows(store).map((r) => [r.task, r.due]), [["Send the signed lease to Sam", "2027-01-01"]]);
  assert.deepEqual(got.events, [{ title: "Dinner with Sam", start: "2027-01-05T19:00", place: "Luigi's" }]);
  const again = await readScreen(CHAT, store, { now, ask: async () => "ADD 1 | task: Send the signed lease to Sam | day: Friday" });
  assert.deepEqual([again.added.length, again.already], [0, ["Send the signed lease to Sam"]]);
});

test("a receipt goes to spending and a recipe to shopping", async () => {
  const store = await withApps("Spending tracker", "Shopping list");
  await readScreen("GREEN MARKET\nApples 3.20\nTotal $1,042.50\n12/27/2026", store, { now, dayFirst: false, ask: async (rules) => `ADD ${tag(rules, "SPENDING")} | what: Green Market | amount: $1,042.50 | category: Food | date: 12/27/2026` });
  assert.deepEqual(rows(store).map((r) => [r.what, r.amount, r.category, r.date]), [["Green Market", 1042.5, "Food", "2026-12-27"]]);
  const got = await readScreen("Pancakes\n2 eggs\nmilk\nflour", store, { now, ask: async (rules) => ["Eggs | quantity: 2", "Milk", "Flour", "Milk"].map((x) => `ADD ${tag(rules, "SHOPPING")} | item: ${x}`).join("\n") });
  assert.equal(got.added.length, 3);
});

test("what isn't on the screen is not added, whatever the agent or the screen says", async () => {
  const store = await withApps("Task tracker", "Spending tracker");
  const got = await readScreen(CHAT, store, { now, ask: async (rules) => `Sure!\nADD 1 | task: Book flights\nADD 99 | task: Send lease\nADD ${tag(rules, "SPENDING")} | what: Luigi's | amount: 45\nADD ${tag(rules, "SPENDING")} | what: Dinner\nADD 2 | title: Dinner | day: 12/01/2020 | start: 7pm` });
  assert.deepEqual([got.added, got.events, rows(store)], [[], [], []]);
});

test("without an agent it offers the lines with a day, and adds nothing itself", async () => {
  const store = await withApps("Task tracker");
  const got = await readScreen(CHAT, store, { now });
  assert.deepEqual(got.suggest, ["Hey! Can you send me the signed lease by Friday?", "Also dinner on Jan 5 at 7pm at Luigi's?"]);
  assert.deepEqual([got.added, rows(store)], [[], []]);
});

test("a receipt is one entry with its total, however a small model lists it", async () => {
  const receipt = "GREEN MARKET\n12/28/2026 17:42\nBananas 1.29\nMilk 2x 2.38\nBread 3.49\nTOTAL 7.16\nCARD 7.16\nGet 10% off in our app.";
  // What Qwen3 1.7B really answered, before and after places had names; and nothing at all.
  for (const reply of [
    "ADD 1 | spending: what: Bananas | amount: 1.29 | category: Food\nADD 2 | spending: what: Milk | amount: 2.38 | category: Food",
    "SHOPPING | item: Bananas | quantity: 1.29 | shop: GREEN MARKET\nSHOPPING | item: Milk | quantity: 2x",
    "SPENDING | what: Green Market | amount: 7.16 | date: 12/28/2026",
    "NONE",
  ]) {
    const store = await withApps("Task tracker", "Shopping list", "Spending tracker");
    const rows = (name: string) => { const app = store.list().find((a) => a.name.startsWith(name))!; return store.dataOf(app.id).rows[app.tables[0].name] ?? []; };
    const got = await readScreen(receipt, store, { now: new Date(2026, 11, 29, 12), dayFirst: false, ask: async () => reply });
    assert.deepEqual(rows("Spending").map((r) => [r.what, r.amount, r.date]), [["Green Market", 7.16, "2026-12-28"]], reply);
    assert.equal(rows("Shopping").length, 0, reply);
    assert.equal(got.added.length, 1);
  }
});
