// "Brain dump": whatever is on the user's mind, typed or spoken in one go, sorted into tasks,
// appointments, app entries and notes. What is clear from the words is done here at once; an
// agent only reads what is left, and nothing is ever lost: what nobody can place becomes a note.
import { eventSaid, addTask, taskSaid, type Added } from "./apps/tasks";
import { logAll, logSaid } from "./apps/log";
import { noteSaid, putNote } from "./apps/keep";
import type { MiniAppStore } from "./apps/store";
import { dateIn, timeIn } from "./apps/when";
import { readScreen, type ScreenFound, type ScreenOptions } from "./screen";

/** Longer than this it's a text, like meeting notes, and not a list of things. */
const TEXT = 700;
const PART = 4000;
const PARTS = 5;

const DO = "call|ring|phone|text|email|message|write to|reply to|answer|ask|tell|buy|get|pick up|collect|order|book|schedule|reserve|cancel|pay|send|return|renew|submit|file|finish|start|begin|prepare|plan|clean|wash|tidy|fix|repair|replace|install|update|check|review|read|watch|print|sign|sell|take|bring|drop off|make|cook|bake|water|feed|walk|visit|meet|go|register|apply|research|look (?:up|into|for)|find out|find|set up|move|organi[sz]e|sort|pack|change|talk to|follow up|remind me|don'?t forget|remember to|call back|mow|vacuum|charge|back up|cut|practi[sc]e|study|learn";
const STARTS = new RegExp(`^(?:(?:and|then|also|oh|plus|next|maybe|please|so)[, ]+)*(?:(?:i|we)(?:'ve| have|'m| am|'re| are)? |(?:need|have|got) to |note(?: to self)?:|idea:|(?:${DO})\\b)`, "i");
const FILLER = /^(?:(?:and|then|also|oh|um+|uh+|plus|next|so|ok(?:ay)?|well|yeah|right|let me think|what else)\b[, ]*)+/i;
const VERB = new RegExp(`^(?:${DO})\\b`, "i");

/** "Dentist friday 3pm": something at a set time, and not only "friday 3pm". */
const named = (part: string) => {
  const at = timeIn(part);
  const on = at && dateIn(at.rest, true);
  return !!on && (on.rest.match(/\p{L}/gu) ?? []).length >= 3;
};
/** One thing each: "call mom tomorrow, buy milk and eggs, dentist friday 3pm" are three. */
export function pieces(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\n+|;\s+|(?<=\p{L}{2}[.!?])\s+/u)) {
    let open = "";
    // At a comma or an "and" only where something new begins.
    for (const part of line.replace(/^\s*(?:[-*•–]|\d{1,2}[.)]|\[[ x]?\])\s*/i, "").split(/(,\s+(?:and |then )?|\s+and (?:then |also )?|\s+then )/i)) {
      if (/^(?:,\s+(?:and |then )?|\s+and (?:then |also )?|\s+then )$/i.test(part)) {
        open += part;
        continue;
      }
      const comma = /,\s+(?:and |then )?$/i.test(open);
      const before = open.replace(/(?:,\s+(?:and |then )?|\s+and (?:then |also )?|\s+then )$/i, "");
      if (before && before !== open && (STARTS.test(part) || (comma && named(part)))) {
        out.push(before);
        open = part;
      } else open += part;
    }
    out.push(open);
  }
  return out.map((p) => p.replace(FILLER, "").replace(/[\s,;]+$/, "").trim()).filter((p) => /[\p{L}\p{N}]{2}/u.test(p));
}

export interface Sorted extends ScreenFound {
  /** Kept as a note: the whole text, or what couldn't be placed. */
  note?: Added;
}

export async function sortOut(text: string, store: MiniAppStore, o: ScreenOptions = {}): Promise<Sorted> {
  await store.ready;
  const now = o.now ?? new Date();
  const body = text.trim();
  const out: Sorted = { added: [], events: [], already: [], suggest: [] };
  if (!body) return out;
  const take = (found: ScreenFound) => {
    out.added.push(...found.added);
    out.events.push(...found.events.filter((e) => !out.events.some((x) => x.title === e.title && x.start === e.start)));
    out.already.push(...found.already);
    return found.added.length + found.events.length + found.already.length;
  };
  const keep = async (what: string) => {
    out.note = await putNote(store, what, now);
  };

  if (body.length > TEXT) {
    // First of all it's safe; what an agent makes of it comes on top.
    await keep(body);
    if (!o.ask) return out;
    const parts: string[] = [];
    for (const line of body.split("\n").flatMap((l) => l.match(/[\s\S]{1,3000}(?:\s|$)|[\s\S]{1,3000}/g) ?? [])) {
      if (!parts.length || parts[parts.length - 1].length + line.length > PART) parts.push(line);
      else parts[parts.length - 1] += `\n${line}`;
    }
    for (const part of parts.slice(0, PARTS)) take(await readScreen(part, store, { ...o, from: "notes" }));
    return out;
  }

  const rest: string[] = [];
  for (const piece of pieces(body)) {
    const note = noteSaid(piece);
    if (note) {
      rest.push(note);
      continue;
    }
    const lists = () => store.list().map((app) => ({ app, rows: store.dataOf(app.id).rows }));
    const buy = piece.match(/^(?:buy|get|pick up|we need|i need|need)(?: some| more)? (.+)$/i);
    const logs = logSaid(piece, lists(), now);
    if (!logs.length && buy) logs.push(...logSaid(`I need to buy ${buy[1]}`, lists(), now));
    if (logs.length) {
      out.added.push(...(await logAll(store, logs)));
      continue;
    }
    const event = eventSaid(piece, now);
    // "Dentist Friday 3pm": a time and a day, and nothing to do about it.
    const set = event ?? (!VERB.test(piece) && !taskSaid(piece, now) && piece.length < 120 && !/^(?:i|we|he|she|they|it|there)\b/i.test(piece) && timeIn(piece, now) && dateIn(piece, true, now) ? eventSaid(`add ${piece} to my calendar`, now) : null);
    if (set && set !== "when") {
      out.events.push(set);
      continue;
    }
    if (VERB.test(piece) || taskSaid(piece, now) || /^(?:i|we)(?:'ve got| have| need| must| gotta|'ve)(?: to)? (?:to )?\p{L}/iu.test(piece) || (piece.length < 80 && dateIn(piece, true, now) && !/^(?:i|we|he|she|they|it|there)\b/i.test(piece))) {
      const got = await addTask(store, piece, true);
      if (got?.already) out.already.push(got.title);
      else if (got) out.added.push({ app: got.app, table: got.table, row: got.row });
      continue;
    }
    rest.push(piece);
  }
  if (!rest.length) return out;
  const left = rest.join("\n");
  let placed = 0;
  // A few words are a note; more than that, an agent may see what is in it.
  if (o.ask && left.length > 25) placed = take(await readScreen(left, store, { ...o, from: "notes" }).catch(() => ({ added: [], events: [], already: [], suggest: [] })));
  if (placed < rest.length) await keep(left);
  return out;
}

/** "Brain dump: …", "sort this out: …". */
export function dumpSaid(message: string): string | null {
  return message.trim().match(/^(?:please |can you |here'?s (?:a |my )?)*(?:brain ?dump|sort (?:this|these|it|all this)(?: out)?(?: for me)?|(?:here(?:'s| is| are) )?(?:my )?meeting notes|get (?:this|these) (?:into|on) my lists?)\s*[:\n-]\s*([\s\S]{3,})$/i)?.[1].trim() ?? null;
}
