// Finds things in everything Thingkin keeps on this device: tasks, notes, app entries, chats
// and memories. Plain word matching, so it works at once, offline and without a model.
// Agents on the user's own devices get the best matches when a question asks for them.
import { keywords } from "./engine/compact";
import { notesOf } from "./apps/keep";
import { localDate, type MiniApp } from "./apps/spec";
import type { MiniAppStore } from "./apps/store";
import { nameOf, sayValue } from "./apps/tasks";
import { todoOf } from "./apps/todo";
import { MEMORY_LABEL } from "./memory";
import type { Conversation, Memory } from "./types";

export interface Hit {
  kind: "task" | "note" | "entry" | "chat" | "memory";
  title: string;
  /** The part that matches. */
  text: string;
  /** Where it is: the app's name, the chat's title. */
  where: string;
  /** Milliseconds since 1970. */
  at: number;
  app?: string;
  row?: string;
  chat?: string;
}
export interface FindIn {
  store?: MiniAppStore;
  chats?: Conversation[];
  memories?: Memory[];
  /** A chat not to look in: the one the question is asked in. */
  except?: string[];
}

/** Without its ending, so "meetings" finds "meeting". */
const stem = (w: string) => {
  const s = w.replace(/['’]s$/, "");
  const cut = s.length > 5 ? s.replace(/(?:ings?|ed|es|s)$/, "") : s.length > 3 ? s.replace(/s$/, "") : s;
  return cut.length > 3 && cut[cut.length - 1] === cut[cut.length - 2] ? cut.slice(0, -1) : cut;
};
const stems = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? []).map(stem);

type Doc = Omit<Hit, "text"> & { body: string };
function docs({ store, chats = [], memories = [], except }: FindIn): Doc[] {
  const out: Doc[] = [];
  for (const app of store?.list() ?? [])
    for (const t of app.tables) {
      const note = notesOf(app, t);
      const todo = todoOf(t);
      for (const r of store!.dataOf(app.id).rows[t.name] ?? []) {
        const title = nameOf(t, r);
        const body = note
          ? String(r[note.text.name] ?? "")
          : t.fields
              .filter((f) => r[f.name] != null && r[f.name] !== "" && String(r[f.name]) !== title)
              .map((f) => (f.type === "yesno" ? (r[f.name] ? f.name : `not ${f.name}`) : `${f.name}: ${f.type === "date" ? String(r[f.name]).slice(0, 10) : sayValue(app as MiniApp, f, r[f.name])}`))
              .join(", ");
        out.push({ kind: note ? "note" : todo ? "task" : "entry", title, body, where: app.name, at: r.at, app: app.id, row: r.id });
      }
    }
  for (const c of chats)
    if (!except?.includes(c.id)) for (const m of c.messages) if (m.text.trim()) out.push({ kind: "chat", title: c.title, body: `${m.role === "user" ? "You" : (m.agentName ?? "Thing")}: ${m.text}`, where: "Chat", at: m.createdAt, chat: c.id });
  for (const m of memories) out.push({ kind: "memory", title: m.text, body: m.outline ?? "", where: `Memory, ${MEMORY_LABEL[m.kind].name.toLowerCase()}`, at: m.updatedAt });
  return out;
}

/** The part of a long text around the first word that matches. */
function around(text: string, wanted: string[], max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  // In a long text that's where most of the words are together, not where one is first.
  const places = [...flat.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu)].flatMap((m) => {
    const w = wanted.findIndex((x) => stem(m[0].toLowerCase()).startsWith(x));
    return w < 0 ? [] : [{ at: m.index, w }];
  });
  let at = 0;
  let best = 0;
  for (let i = 0; i < places.length && best < wanted.length; i++) {
    const near = new Set<number>();
    for (let j = i; j < places.length && places[j].at < places[i].at + max * 0.6; j++) near.add(places[j].w);
    if (near.size > best) (best = near.size), (at = places[i].at);
  }
  const from = at < max * 0.6 ? 0 : flat.indexOf(" ", at - Math.floor(max * 0.35)) + 1;
  return `${from ? "…" : ""}${flat.slice(from, from + max).replace(/\s+\S*$/, "")}${from + max < flat.length ? "…" : ""}`;
}

/** The best matches first. `typing`: the last word may be unfinished. */
export function findAll(query: string, where: FindIn, o: { max?: number; typing?: boolean; now?: number; room?: number } = {}): Hit[] {
  const { max = 30, typing = false, now = Date.now(), room = 160 } = o;
  const known = keywords(query);
  // Only small words, like "to do": then those count.
  const wanted = [...new Set((known.length ? known : (query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])).flatMap(stems))];
  if (!wanted.length) return [];
  const all = docs(where).map((d) => ({ d, title: stems(d.title), body: stems(d.body) }));
  const hit = (words: string[], w: string, last: boolean) => words.reduce((n, x) => n + (x === w || (last && x.startsWith(w)) || (w.length > 4 && x.startsWith(w)) ? 1 : 0), 0);
  const found = all.map((x) => ({ ...x, hits: wanted.map((w, i) => ({ title: hit(x.title, w, typing && i === wanted.length - 1), body: hit(x.body, w, typing && i === wanted.length - 1) })) }));
  const rare = wanted.map((_, i) => Math.log(1 + all.length / (1 + found.filter((x) => x.hits[i].title + x.hits[i].body > 0).length)));
  const whole = rare.reduce((a, b) => a + b, 0) || 1;
  const seen = new Set<string>();
  return found
    .map(({ d, hits, body }) => {
      const matched = hits.reduce((n, h, i) => n + (h.title + h.body > 0 ? rare[i] : 0), 0);
      // Half of what was asked for has to be there, counting rare words more.
      if (matched < whole * 0.5) return { d, score: 0 };
      const score = hits.reduce((n, h, i) => n + rare[i] * (Math.min(1, h.title) * 1.5 + (h.body * 2.2) / (h.body + 1.2 * (0.4 + (0.6 * body.length) / 60))), 0);
      const age = Math.max(0, now - d.at) / 864e5;
      // What the user wrote down counts more than what was said in a chat.
      return { d, score: score * (matched / whole) * (1 + 0.3 * Math.exp(-age / 45)) * (d.kind === "chat" ? 0.7 : 1) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .filter(({ d }) => {
      // One line per chat, and the same text once.
      const key = d.chat ?? `${d.title} ${d.body}`.toLowerCase();
      return !seen.has(key) && !!seen.add(key);
    })
    .slice(0, max)
    .map(({ d: { body, ...d } }) => ({ ...d, text: around(body, wanted, room) }));
}

const WRITING = /^\s*(?:please |can you |could you )*(?:write|draft|compose|translate|proofread)\b|\b(?:on|search|check) the (?:web|internet)\b|\bonline\b/i;
const ASKS = new RegExp(
  [
    "\\bwhat (?:did|have|had) (?:i|we) (?:say|said|write|wrote|written|note|noted|jot|save|saved|decide|decided|plan|planned|agree|agreed|talk|talked|discuss|discussed|learn|learned|tell you|told you|ask you|asked you|buy|bought)\\b",
    "\\bwhat do (?:i|you|we) (?:know|have|remember) (?:about|on|from)\\b",
    "\\b(?:did|have|had) (?:i|we) (?:ever |already |once )?(?:write|written|note|noted|save|saved|mention|mentioned|say|said|talk|talked|discuss|discussed|add|added|buy|bought|pay|paid|do|done|finish|finished)\\b",
    "\\b(?:do|did) (?:i|we) have (?:a |any |some )?(?:notes?|tasks?|anything)\\b",
    "\\bwhen (?:did|was the last time) (?:i|we)\\b",
    "\\b(?:find|search|look (?:up|for|in|through)|check|show me|go through) (?:.{0,30} )?(?:in )?my (?:notes?|tasks?|chats?|entries|lists?|memories)\\b",
    "\\b(?:in|from|according to) my (?:notes?|chats?|memories)\\b",
    "\\bwhat(?:'s| is| was| were) (?:the|that|our|my) .{2,60}\\b(?:i|we) (?:wrote|noted|saved|mentioned|talked|discussed|said|told|had|used|decided)\\b",
    "\\bmy notes? (?:on|about|from)\\b",
    "\\bremind me (?:what|when|where|who|which|how)\\b",
  ].join("|"),
  "i",
);
/** A question about something the user kept or said earlier. */
export const recallAsked = (message: string) => message.length <= 300 && !WRITING.test(message) && ASKS.test(message);

/** Words of the question itself, not of what is looked for. */
const ASKING = /\b(?:what|when|where|which|who|how|did|do|does|have|had|has|was|were|is|are|i|we|you|me|my|our|say|said|wr[io]te|written|noted?|notes|jot|saved?|decided?|planned|agreed?|talk(?:ed)?|discuss(?:ed)?|learn(?:ed)?|tell|told|ask(?:ed)?|know|remember|mention(?:ed)?|ever|already|once|last|time|find|search|look|show|check|go through|chats?|memories|entries|remind|anything|according|please)\b/gi;
export const recallQuery = (message: string) => message.replace(ASKING, " ").replace(/\s+/g, " ").trim() || message;

/** The matches as a list for an agent. */
export function hitText(hits: Hit[], max: number): string {
  let out = "";
  for (const h of hits) {
    const line = `- [${h.where}${h.kind === "chat" ? ` "${h.title}"` : ""}, ${localDate(new Date(h.at))}] ${h.kind === "chat" ? "" : h.title}${h.text && h.text !== h.title ? `${h.kind === "chat" ? "" : ": "}${h.text}` : ""}`.replace(/\s+/g, " ");
    if (out.length + line.length > max) break;
    out += `${out ? "\n" : ""}${line}`;
  }
  return out;
}
