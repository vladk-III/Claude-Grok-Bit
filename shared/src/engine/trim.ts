// Old tool results are what fills an agent's context: every search result and page is
// sent again with each further step. Once they add up, all but the newest are replaced
// by a line saying what was there. Asking again brings one back at once (`Results`).
import { hashText } from "./compact";

/** Characters of tool results a turn carries along before old ones are cleared. */
export const KEEP_RESULTS = 30_000;
/** Less than this isn't worth it: the provider's cache of the prompt starts over each time. */
const WORTH_CLEARING = 10_000;

export const CLEARED_NOTE =
  "To save room, older tool results are cleared as you go on. Note what matters from a result before your next call. " +
  "To see a cleared result again, call the tool again with the same input.";

export interface ToolMessage {
  role: string;
  content?: unknown;
  tool_call_id?: string;
}

/**
 * Clears tool results before index `newest` when all of them are more than `limit`
 * characters. The start of each stays, so the model remembers what it was.
 */
export function clearOldResults(messages: ToolMessage[], newest: number, limit = KEEP_RESULTS): number {
  const size = (m: ToolMessage) => (m.role === "tool" && typeof m.content === "string" ? m.content.length : 0);
  if (messages.reduce((n, m) => n + size(m), 0) <= limit) return 0;
  const old = messages.slice(0, newest).filter((m) => size(m) > 1000);
  const freed = old.reduce((n, m) => n + size(m) - 500, 0);
  if (freed < WORTH_CLEARING) return 0;
  for (const m of old) {
    const text = m.content as string;
    m.content = `${text.slice(0, 300).trimEnd()} […]\n\n[The rest of this result (${text.length} characters) was cleared to save room. Call the tool again with the same input to see it.]`;
  }
  return freed;
}

/** What read-only tools returned in this turn, so that asking again costs no second lookup. */
export class Results {
  private kept = new Map<string, string>();
  private key = (name: string, input: unknown) => `${name} ${hashText(JSON.stringify(input) ?? "")}`;
  get(name: string, input: unknown): string | undefined {
    return this.kept.get(this.key(name, input));
  }
  add(name: string, input: unknown, result: string): void {
    this.kept.set(this.key(name, input), result);
  }
  /** Something was changed: what was read before may be out of date. */
  forget(): void {
    this.kept.clear();
  }
}
