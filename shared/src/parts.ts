// Android's storage can hold more under one name than it can read back (about 2 MB).
// Long values are kept in parts here, so all chats of a year still open.
import type { KeyValueStorage } from "./react";

const MARK = "crewbit-parts:";
/** In characters: at most 3 bytes each, so well within what one read can hold. */
const PART = 400_000;

type Parted = KeyValueStorage & { removeItem(key: string): void | Promise<void> };

export function partedStorage(base: Parted, size = PART): Parted {
  // One thing after the other for each name: a value must not change while its parts are read.
  const chains = new Map<string, Promise<unknown>>();
  const inTurn = <T>(key: string, job: () => Promise<T>): Promise<T> => {
    const next = (chains.get(key) ?? Promise.resolve()).then(job, job);
    const settled = next.catch(() => {});
    chains.set(key, settled);
    void settled.then(() => chains.get(key) === settled && chains.delete(key));
    return next;
  };
  const partOf = (key: string, slot: string, i: number) => `${key}:part-${slot}${i}`;
  const read = (head: string | null) => {
    const m = head?.startsWith(MARK) ? /^([ab]):(\d+)$/.exec(head.slice(MARK.length)) : null;
    return m && { slot: m[1], count: Number(m[2]) };
  };
  const clear = async (key: string, old: ReturnType<typeof read>) => {
    for (let i = 0; old && i < old.count; i++) await base.removeItem(partOf(key, old.slot, i));
  };
  /** What is there now, if it is in parts; a head that can't even be read is not. */
  const now = async (key: string) => read(await Promise.resolve(base.getItem(key)).catch(() => null));

  return {
    getItem: (key) =>
      inTurn(key, async () => {
        const head = await base.getItem(key);
        const at = read(head);
        if (!at) return head;
        const parts: string[] = [];
        for (let i = 0; i < at.count; i++) {
          const part = await base.getItem(partOf(key, at.slot, i));
          if (part === null) throw new Error(`A part of ${key} is missing.`);
          parts.push(part);
        }
        return parts.join("");
      }),
    setItem: (key, value) =>
      inTurn(key, async () => {
        const old = await now(key);
        if (value.length <= size) {
          await base.setItem(key, value);
          return clear(key, old);
        }
        // Next to the old parts, which count until all new ones are there.
        const slot = old?.slot === "a" ? "b" : "a";
        const count = Math.ceil(value.length / size);
        for (let i = 0; i < count; i++) await base.setItem(partOf(key, slot, i), value.slice(i * size, (i + 1) * size));
        await base.setItem(key, `${MARK}${slot}:${count}`);
        await clear(key, old);
      }),
    removeItem: (key) =>
      inTurn(key, async () => {
        const old = await now(key);
        await base.removeItem(key);
        await clear(key, old);
      }),
  };
}
