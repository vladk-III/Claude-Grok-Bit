// A task too big to start: an agent names the steps, the app spreads them over the days until
// it is due. Only lines in the asked form count, so chatter never lands on the list.
import { putTask, type Added } from "./tasks";
import { localDate } from "./spec";
import type { MiniAppStore } from "./store";
import { dateIn } from "./when";

export const STEP_RULES = [
  "You split one task into the steps to get it done.",
  "Write 3 to 6 lines, in the order to do them, and nothing else. Each line is one step:",
  "STEP <what to do, starting with a verb, at most 10 words>",
  "Each step is something one person can do in one go, in 10 to 60 minutes. The first one is small and easy to start with.",
  "Use only what the task says: no invented names, places, prices or dates.",
  "Example for \"Paint the bedroom\":",
  "STEP Measure the walls",
  "STEP Buy paint, tape and a roller",
  "STEP Cover the floor and tape the edges",
  "STEP Paint the first coat",
  "STEP Paint the second coat",
].join("\n");

const MAX_STEPS = 7;
/** The steps in a model's reply. */
export function readSteps(reply: string, title = ""): string[] {
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const out: string[] = [];
  for (const line of reply.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").split("\n")) {
    const m = line.match(/^\W*(?:STEP|TASK)\b\s*(?:\d+\s*)?[:.)|-]*\s*(.+)$/i);
    const text = m?.[1].replace(/[*_`<>]/g, "").replace(/\s*\|.*$/, "").replace(/\s+/g, " ").replace(/[\s.;,]+$/, "").trim();
    if (!text || text.length < 3 || text.length > 120 || plain(text) === plain(title) || out.some((x) => plain(x) === plain(text))) continue;
    out.push(text.charAt(0).toUpperCase() + text.slice(1));
  }
  return out.slice(0, MAX_STEPS);
}

/** One day for each step, from today to the day it is due; more than one a day when there are fewer days. */
export function spread(n: number, due: string | undefined, now = new Date()): string[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = due ? new Date(`${due}T00:00`) : today;
  const days = Math.max(0, Math.round((end.getTime() - today.getTime()) / 86_400_000));
  return Array.from({ length: n }, (_, i) => localDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + (n > 1 ? Math.min(i, Math.floor((i * days) / (n - 1))) : 0))));
}

/** Which step of which task an entry is, if it is one. */
export function stepOf(values: Record<string, unknown>): { n: number; of: string } | null {
  for (const v of Object.values(values)) {
    const m = typeof v === "string" && v.match(/^Step (\d+) of \d+: (.+)$/);
    if (m) return { n: Number(m[1]), of: m[2] };
  }
  return null;
}

/** Splits a task and puts the steps on the list. Empty when the agent named none. */
export async function splitTask(store: MiniAppStore, task: { title: string; due?: string }, ask: (rules: string, text: string) => Promise<string>, now = new Date()): Promise<Added[]> {
  const steps = readSteps(await ask(STEP_RULES, `Task: ${task.title}`), task.title);
  if (steps.length < 2) return [];
  const days = spread(steps.length, task.due, now);
  const added: Added[] = [];
  // Lists show the newest first, so the last step goes in first.
  for (const [i, title] of [...steps.entries()].reverse()) {
    const got = await putTask(store, { title, due: days[i], notes: `Step ${i + 1} of ${steps.length}: ${task.title}` }, true);
    if (!got.already) added.unshift({ app: got.app, table: got.table, row: got.row });
    await new Promise((done) => setTimeout(done, 2));
  }
  return added;
}

/** "Break down the garage cleanup by Sunday", "split \"plan the trip\" into steps". */
export function splitSaid(message: string, now = new Date()): { title: string; due?: string } | null {
  const text = message.trim().replace(/[.!?]+$/, "");
  if (text.length > 200 || /\n/.test(text)) return null;
  const POLITE = "(?:(?:please|can you|could you|help me(?: to)?)\\s+)*";
  const m =
    text.match(new RegExp(`^${POLITE}(?:break|split|divide) (?:down |up )?(.+?)(?: down| up)? (?:in|into|to) (?:\\w+ )?(?:small(?:er)? |little |single |manageable )*(?:steps|tasks|pieces|parts|chunks)(?: for me)?(?:,? (by .+))?$`, "i")) ??
    text.match(new RegExp(`^${POLITE}(?:break|split) (?:down|up) (?:(?:my |the )?(?:task|project|job|goal):? )?(.+?)(?: for me)?(?:,? (by .+))?$`, "i"));
  if (!m) return null;
  if (/^(?:it|this|that|these|them|the (?:text|code|list|sentence|paragraph|problem|bill|cost|data|numbers))\b/i.test(m[1])) return null;
  let title = m[1].replace(/^(?:my |the |this )?(?:task|project|job|goal)\b:?\s*/i, "").replace(/^["'“”]|["'“”]$/g, "").replace(/^(?:my|the) /i, "").trim();
  const day = dateIn(m[2] ?? title, true, now);
  if (day && !m[2]) title = day.rest.replace(/\s+(?:by|on|for|before)$/i, "").trim();
  if (title.length < 3) return null;
  return { title: title.charAt(0).toUpperCase() + title.slice(1), ...(day && { due: day.date }) };
}
