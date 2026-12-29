// Agents, crews, providers, chats and memories, as the open app holds them.
import type { Source } from "./engine";
import { chatPart, isStatePart, patched, stateMade, stateParts, stateRecords, withStateRecords, type Shared } from "./parts";

export interface StateAccess {
  get(): Shared;
  /** Changes the state; resolves when the result is stored. */
  set(change: <S extends Shared>(s: S) => S): Promise<void>;
  memories(): boolean;
  /** An agent is writing in this chat right now. */
  busy(chatId: string): boolean;
  /** How many characters of chats fit on this device. */
  room: number;
}

export function stateSource(o: StateAccess): Source {
  let base: { of: unknown[]; ref: object } | undefined;
  const sizes = new WeakMap<object, number>();
  const size = (c: object) => {
    let n = sizes.get(c);
    if (n === undefined) sizes.set(c, (n = JSON.stringify(c).length));
    return n;
  };
  /** Chats on their way in, not yet in the state. */
  const coming = new Map<string, number>();
  const chatOf = (part: string) => o.get().conversations.find((c) => chatPart(c.id) === part);
  return {
    takes: (part) => isStatePart(part) && (part !== "memories" || o.memories()),
    parts: () => {
      const s = o.get();
      const of = [s.agents, s.crews, s.providers];
      if (!base || of.some((x, i) => x !== base!.of[i])) base = { of, ref: {} };
      const chats = new Map<string, unknown>(s.conversations.map((c) => [chatPart(c.id), c]));
      return new Map(stateParts(s, o.memories()).map((p) => [p, p === "base" ? base!.ref : p === "memories" ? s.memories : chats.get(p)]));
    },
    mark: (part) => {
      const c = chatOf(part);
      return c && `${c.updatedAt} ${c.messages.length} ${c.title}`;
    },
    records: (part, known) => (part.startsWith("chat:") && o.busy(part.slice(5)) ? "busy" : stateRecords(o.get(), part, known)),
    made: stateMade,
    async apply(part, next, before) {
      if (part.startsWith("chat:") && !chatOf(part) && Object.keys(next).length) {
        const have = o.get().conversations.reduce((n, c) => n + size(c), 0) + [...coming].reduce((n, [p, x]) => n + (chatOf(p) ? 0 : x), 0);
        const more = JSON.stringify(next).length;
        if (have + more > o.room) return "full";
        coming.set(part, more);
      }
      // Only what is new, so something changed here in the same moment stays.
      await o.set((s) => withStateRecords(s, part, patched(stateRecords(s, part, before) ?? {}, before, next))).finally(() => coming.delete(part));
    },
  };
}
