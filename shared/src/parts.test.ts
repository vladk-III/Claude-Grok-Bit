import assert from "node:assert/strict";
import { test } from "node:test";
import { partedStorage } from "./parts";

const memory = (max = Infinity) => {
  const m = new Map<string, string>();
  let left = Infinity;
  return {
    m,
    failAfter: (n: number) => void (left = n),
    getItem: async (k: string) => {
      const v = m.get(k) ?? null;
      if (v && v.length > max) throw new Error("Row too big to fit into CursorWindow");
      return v;
    },
    setItem: async (k: string, v: string) => {
      if (left-- <= 0) throw new Error("full");
      m.set(k, v);
    },
    removeItem: async (k: string) => void m.delete(k),
  };
};

test("long values come back whole, short ones are stored as they are", async () => {
  const base = memory(20);
  const s = partedStorage(base, 20);
  const long = "0123456789abcdefghij-x😀y";
  await s.setItem("k", long);
  assert.equal(await s.getItem("k"), long);
  await s.setItem("k", long + long);
  assert.equal(await s.getItem("k"), long + long);
  await s.setItem("k", "short");
  assert.deepEqual([...base.m], [["k", "short"]]);
  await s.setItem("k", long);
  await s.removeItem("k");
  assert.equal(base.m.size, 0);
  assert.equal(await s.getItem("k"), null);
});

test("when the device is full halfway, the old value is still there", async () => {
  const base = memory(20);
  const s = partedStorage(base, 20);
  const old = "a".repeat(35);
  await s.setItem("k", old);
  base.failAfter(2);
  await assert.rejects(Promise.resolve(s.setItem("k", "b".repeat(35))), /full/);
  assert.equal(await s.getItem("k"), old);
});

test("reading and writing at the same time never mixes two values", async () => {
  const s = partedStorage(memory(20), 20);
  await s.setItem("k", "0".repeat(40));
  const reads: Promise<string | null>[] = [];
  for (let i = 1; i < 9; i++) {
    void s.setItem("k", String(i).repeat(40 + i));
    reads.push(Promise.resolve(s.getItem("k")));
  }
  (await Promise.all(reads)).forEach((v, i) => assert.equal(v, String(i + 1).repeat(41 + i)));
});

test("a missing part is an error, not an empty value", async () => {
  const base = memory(20);
  const s = partedStorage(base, 20);
  await s.setItem("k", "c".repeat(25));
  base.m.delete([...base.m.keys()].find((k) => k.includes("part"))!);
  await assert.rejects(Promise.resolve(s.getItem("k")), /missing/);
});
