// Keeps prompts inside a small model's context window. On-device models
// typically have 4,096 tokens for prompt and reply together, so long chats and
// fetched pages are compacted: old turns become a short summary (made once and
// cached), and pages are cut down to the passages that matter for the question.
import type { TranscriptTurn } from "./transcript";

/** Rough characters per token for English text with small-model tokenizers. */
const CHARS_PER_TOKEN = 3.2;
export const charsFor = (tokens: number) => Math.floor(tokens * CHARS_PER_TOKEN);
export const tokensFor = (text: string) => Math.ceil(text.length / CHARS_PER_TOKEN);

/** Keeps the start and the end of a long text. */
/** Text cut through the middle of an emoji can't be sent: servers refuse the whole request. */
export function wholeCharacters(text: string): string {
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (c) => (c.length === 2 ? c : ""));
}

export function clipMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max < 40) return text.slice(0, max);
  const head = Math.floor(max * 0.6);
  return `${text.slice(0, head).trimEnd()}\n[…]\n${text.slice(text.length - (max - head - 5)).trimStart()}`;
}

/** Writes a short summary of `text` (normally the agent's own model). */
export type Summarize = (text: string) => Promise<string>;

// Summaries of conversation prefixes, keyed by a hash of the text they cover.
// Each new turn extends the previous summary instead of starting over.
const cache = new Map<string, string>();
const CACHE_LIMIT = 64;

function remember(key: string, summary: string) {
  cache.set(key, summary);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
}

/** FNV-1a, enough to tell conversation prefixes apart. */
export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + text.length.toString(36);
}

const sizeOf = (t: TranscriptTurn) => t.content.length + 16;

function asText(turns: TranscriptTurn[]): string {
  return turns.map((t) => (t.role === "assistant" ? `You: ${t.content}` : t.content)).join("\n\n");
}

/** First sentence or two of each turn: a summary that needs no model. */
export function extractiveSummary(turns: TranscriptTurn[], max: number): string {
  const lines = turns.map((t) => {
    const flat = t.content.replace(/\s+/g, " ").trim();
    const first = flat.match(/^(.{20,220}?[.!?])(\s|$)/)?.[1] ?? flat.slice(0, 160);
    return `- ${t.role === "assistant" ? "You: " : ""}${first}`;
  });
  return clipMiddle(lines.join("\n"), max);
}

/**
 * Fits a transcript into `budget` characters. The newest turns are kept word
 * for word; older ones are replaced by a summary at the start. Returns the
 * turns unchanged when they already fit.
 */
export async function compactTurns(
  turns: TranscriptTurn[],
  budget: number,
  summarize?: Summarize,
): Promise<{ turns: TranscriptTurn[]; compacted: boolean }> {
  const total = turns.reduce((n, t) => n + sizeOf(t), 0);
  if (total <= budget || turns.length === 0) return { turns, compacted: false };

  // The latest message always stays (clipped if it is huge on its own).
  const last = turns[turns.length - 1];
  const keep: TranscriptTurn[] = [{ ...last, content: clipMiddle(last.content, Math.floor(budget * 0.5)) }];
  let used = sizeOf(keep[0]);
  let i = turns.length - 2;
  for (; i >= 0; i--) {
    if (used + sizeOf(turns[i]) > budget * 0.7) break;
    keep.unshift(turns[i]);
    used += sizeOf(turns[i]);
  }
  const older = turns.slice(0, i + 1);
  if (older.length === 0) return { turns: keep, compacted: true };

  const room = Math.max(240, Math.floor(budget - used - 80));
  const summary = await summarizePrefix(older, room, budget, summarize);
  const head = `(Summary of the earlier conversation)\n${summary}`;
  if (keep[0].role === "user") keep[0] = { ...keep[0], content: `${head}\n\n${keep[0].content}` };
  else keep.unshift({ role: "user", content: head });
  return { turns: keep, compacted: true };
}

async function summarizePrefix(
  older: TranscriptTurn[],
  room: number,
  budget: number,
  summarize?: Summarize,
): Promise<string> {
  const key = (n: number) => hashText(asText(older.slice(0, n)));
  const full = key(older.length);
  const hit = cache.get(full);
  if (hit) return clipMiddle(hit, room);
  if (!summarize) return extractiveSummary(older, room);

  // Extend the longest prefix already summarised, if any.
  let base = "";
  let from = 0;
  for (let n = older.length - 1; n > 0; n--) {
    const s = cache.get(key(n));
    if (s) {
      base = s;
      from = n;
      break;
    }
  }
  const fresh = asText(older.slice(from));
  const input = base ? `Earlier summary:\n${base}\n\nThen:\n${fresh}` : fresh;
  try {
    const out = (await summarize(clipMiddle(input, Math.floor(budget * 0.8)))).trim();
    if (!out) throw new Error("empty summary");
    remember(full, out);
    return clipMiddle(out, room);
  } catch {
    return extractiveSummary(older, room);
  }
}

export const SUMMARY_PROMPT =
  "Summarize this conversation in under 120 words for someone who will continue it. " +
  "Keep names, numbers, dates, decisions and open questions. Plain sentences, no preamble.";

// ---- passages -------------------------------------------------------------------

const STOP = new Set(
  (
    "a an and are as at be been but by can could did do does for from had has have how i if in into is it its " +
    "me my of on or our so than that the their them then there these they this to was we were what when where " +
    "which who why will with would you your about tell please find show give explain latest new best vs versus"
  ).split(" "),
);

/** Lower-case words worth matching on. */
export function keywords(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'.-]*/gu) ?? [];
  return [...new Set(words.map((w) => w.replace(/[.'-]+$/, "")).filter((w) => w.length > 1 && !STOP.has(w)))];
}

/**
 * The parts of a long text that best match `query`, in their original order,
 * within `max` characters. Nothing is rewritten, so quotes and numbers stay exact.
 */
export function relevantPassages(text: string, query: string, max: number): string {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length <= max) return clean;
  const terms = keywords(query);
  const chunks = chunk(clean, 360);
  if (terms.length === 0) return clipMiddle(clean, max);
  const scored = chunks.map((c, i) => {
    const low = c.toLowerCase();
    let score = 0;
    for (const t of terms) {
      const hits = low.split(t).length - 1;
      if (hits > 0) score += 1 + Math.log(hits) + Math.min(t.length, 10) / 10;
    }
    if (/\d/.test(c)) score += 0.2;
    return { c, i, score: score - i * 0.002 };
  });
  // The opening usually says what the page is; keep a little of it.
  const picked = new Set<number>([0]);
  let used = chunks[0].length;
  for (const s of [...scored].sort((a, b) => b.score - a.score)) {
    if (s.score <= 0 || picked.has(s.i)) continue;
    if (used + s.c.length + 6 > max) continue;
    picked.add(s.i);
    used += s.c.length + 6;
  }
  const order = [...picked].sort((a, b) => a - b);
  let out = "";
  let prev = -1;
  for (const i of order) {
    out += (prev === -1 ? "" : i === prev + 1 ? " " : "\n[…]\n") + chunks[i];
    prev = i;
  }
  return out.slice(0, max);
}

/** Splits text into roughly `size`-character pieces on sentence boundaries. */
function chunk(text: string, size: number): string[] {
  // Sentence ends are punctuation followed by whitespace, so links and numbers stay whole.
  const sentences = text.split(/(?<=[.!?]["')\]]?)\s+|\n+/);
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    if (cur && cur.length + piece.length + 1 > size) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? `${cur} ${piece}` : piece;
    while (cur.length > size * 2) {
      out.push(cur.slice(0, size));
      cur = cur.slice(size);
    }
  }
  if (cur) out.push(cur);
  return out;
}
