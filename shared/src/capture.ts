// "Brain dump": whatever is on the user's mind, typed or spoken in one go, sorted into tasks,
// appointments, app entries and notes. What is clear from the words is done here at once; an
// agent only reads what is left, and nothing is ever lost: what nobody can place becomes a note.
import { eventSaid, addTask, cap, putTask, taskSaid, type Added } from "./apps/tasks";
import { keepLedger } from "./apps/ledger";
import { logAll, logSaid } from "./apps/log";
import { keepPerson, peopleSaid } from "./people";
import { noteSaid, putNote } from "./apps/keep";
import { localDate } from "./apps/spec";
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
      if (before && before !== open && (STARTS.test(part) || (comma && (named(part) || !!peopleSaid(part))))) {
        out.push(before);
        open = part;
      } else open += part;
    }
    out.push(open);
  }
  return out.map((p) => p.replace(FILLER, "").replace(/[\s,;]+$/, "").trim()).filter((p) => /[\p{L}\p{N}]{2}/u.test(p));
}

/** Over already, or only an idea: nothing to do, whoever reads it. */
const OVER = /^(?:just |already |finally )*(?:paid|spent|bought|had|went|did|saw|met|was|were|ran|got|sent|told|made|took|gave|found|came|left|(?!need|feed|speed|seed|embed)\w{2,}ed)\b(?! to\b)/i;
const IDEA = /^(?:(?:an? )?idea\b|maybe\b|perhaps\b|what if\b|i wonder\b|wouldn'?t it\b|could\b|might\b|(?:i )?(?:had|have) (?:a|an|this) (?:thought|idea)\b)/i;
/** Tells how things are, instead of what to do. */
const TELLS = /^(?!i\b|we\b|remind\b|don't\b)[^,]{1,40}? (?:will|is|are|was|were|has|had|wants|wanted|says|said|showed|thinks|thought|found|liked|likes)\b/i;

const DUTY = /\bI(?:'ll| will| need to| have to| must|'ve got to| have got to| promised to| agreed to| offered to| should|'m going to| am going to|'m supposed to| am supposed to) (?!not\b|never\b|be\b|think\b|see\b|say\b|have\b|know\b)(.+)$/;
/** What the user says they have to do, in a longer text: "I promised to send Priya the list by Wednesday and to book a room". */
export function duties(text: string): string[] {
  return text.split(/\n+|(?<=[\p{L}\p{N})][.!?;])\s+/u).flatMap((raw) => {
    const s = raw.trim().replace(/^[-*•–]\s*/, "").replace(/[.;]+$/, "");
    const m = !s.endsWith("?") && !/\b(?:if|when|unless) I\b/i.test(s) && s.match(DUTY);
    if (!m || s.length > 220) return [];
    // "I need to prepare that": what "that" is stands before it.
    if (/^\w+ (?:it|that|this|them|these|those)\b/i.test(m[1])) return [s];
    return m[1].split(new RegExp(`,? and (?:to |I(?:'ll| will| need to| have to) )?(?=(?:${DO})\\b)`, "i")).map((x) => x.trim()).filter((x) => x.length > 3);
  });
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

  const known: string[] = [];
  const add = async (what: string) => {
    const got = await addTask(store, what.replace(/^(?:(?:i|we) )?(?:really |still )?(?:need|have|got|gotta|must)(?: to)? (?=\p{L}+ \p{L})/iu, ""), true);
    if (!got) return;
    known.push(got.title);
    if (got.already) out.already.push(got.title);
    else out.added.push({ app: got.app, table: got.table, row: got.row });
  };

  // Whole sentences that tell something: minutes or a report, and not a list of things.
  const tells = pieces(body).filter((p) => p.split(" ").length >= 7 && !VERB.test(p) && !DUTY.test(p));
  if (body.length > TEXT || tells.length >= 4) {
    // First of all it's safe; what an agent makes of it comes on top.
    await keep(body);
    for (const what of duties(body).slice(0, 10)) await add(what);
    if (!o.ask) return out;
    // A title is no task.
    const title = body.split("\n")[0];
    if (body.includes("\n") && title.length < 90 && !/[.!?;]$/.test(title) && !VERB.test(title) && !/^\W*(?:[-*•–]|\d+[.)]) /.test(title)) known.push(title);
    for (const part of partsOf(body).slice(0, PARTS)) take(await readScreen(part, store, { ...o, from: "notes", known }));
    return out;
  }

  const rest: string[] = [];
  /** Where an agent would only make something up. */
  const plain: string[] = [];
  for (const piece of pieces(body)) {
    const note = noteSaid(piece);
    if (note) {
      rest.push(note);
      continue;
    }
    const person = await keepPerson(piece, store, now);
    if (person) {
      if (person.added) out.added.push(person.added);
      else out.already.push(piece);
      continue;
    }
    const kept = await keepLedger(piece, store, now);
    if (kept?.added) {
      out.added.push(kept.added);
      continue;
    }
    const lists = () => store.list().map((app) => ({ app, rows: store.dataOf(app.id).rows }));
    const buy = piece.match(/^(?:buy|get|pick up|we need|i need|need)(?: some| more)? (.+)$/i);
    const logs = logSaid(piece, lists(), now);
    if (!logs.length && OVER.test(piece)) logs.push(...logSaid(`I ${piece}`, lists(), now));
    if (!logs.length && buy) logs.push(...logSaid(`I need to buy ${buy[1]}`, lists(), now));
    if (logs.length) {
      out.added.push(...(await logAll(store, logs)));
      continue;
    }
    if (OVER.test(piece) || IDEA.test(piece)) {
      plain.push(piece);
      continue;
    }
    const event = eventSaid(piece, now);
    // "Dentist Friday 3pm": a time and a day, and nothing to do about it.
    const set = event ?? (!VERB.test(piece) && !taskSaid(piece, now) && piece.length < 120 && !/^(?:i|we|he|she|they|it|there)\b/i.test(piece) && timeIn(piece, now) && dateIn(piece, true, now) ? eventSaid(`add ${piece} to my calendar`, now) : null);
    if (set && set !== "when") {
      out.events.push(set);
      continue;
    }
    if (VERB.test(piece) || taskSaid(piece, now) || /^(?:i|we)(?:'ve got| have| need| must| gotta|'ve)(?: to)? (?:to )?\p{L}/iu.test(piece) || /^(?:need|have|got) to \p{L}/iu.test(piece) || (piece.length < 80 && dateIn(piece, true, now) && !TELLS.test(piece) && !/^(?:i|we|he|she|they|it|there)\b/i.test(piece))) {
      await add(piece);
      continue;
    }
    rest.push(piece);
  }
  if (!rest.length && !plain.length) return out;
  const left = rest.join("\n");
  let placed = 0;
  // A few words are a note; more than that, an agent may see what is in it.
  if (o.ask && left.length > 25) placed = take(await readScreen(left, store, { ...o, from: "notes", known }).catch(() => ({ added: [], events: [], already: [], suggest: [] })));
  // What was placed isn't kept twice; when in doubt it is.
  const kept = [...plain, ...(placed < rest.length ? rest : [])];
  if (kept.length) await keep(kept.join("\n"));
  return out;
}

const ASKED = "pay|reply|respond|answer|rsvp|let us know|let me know|send|return|submit|sign|confirm|bring|register|renew|complete|fill (?:in|out)|contact|call|book|cancel|collect|pick up|apply|transfer";
/** What a letter asks for by a day that is still ahead: "Please pay by January 15". */
export function requests(text: string, now: Date): { what: string; due: string }[] {
  return text.replace(/([^\n.!?:])\n(?=\p{Ll})/gu, "$1 ").split(/\n+|(?<=[\p{L}\p{N})][.!?])\s+(?=\p{Lu})/u).flatMap((raw) => {
    const m = raw.trim().replace(/[.!]+$/, "").match(new RegExp(`(?:^|\\bplease (?:do )?|\\byou (?:must|have to|need to|should) |\\bto )((?:${ASKED})\\b.*)$`, "i"));
    const by = m && /\b(?:by|before|until|no later than|not later than|on or before)\b/i.test(m[1]) && dateIn(m[1].replace(/\b(?:no|not) later than\b|\bon or before\b/i, "by"), true, now);
    if (!by || by.date < localDate(now) || raw.length > 260) return [];
    const what = by.rest.replace(/\s+(?:if|whether|and whether)\b.*$/i, "").replace(/^let (?:us|me) know\b/i, "Reply").replace(/[\s,;:]+$/, "").trim();
    return what ? [{ what: cap(what).slice(0, 120), due: by.date }] : [];
  });
}

/** A letter, a bill, an invitation: kept whole, so it can be found and asked about, and what matters goes where it belongs. */
export async function readPaper(text: string, store: MiniAppStore, o: ScreenOptions = {}): Promise<Sorted> {
  const out: Sorted = { added: [], events: [], already: [], suggest: [] };
  const body = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!body) return out;
  await store.ready;
  out.note = await putNote(store, body, o.now);
  const from = body.split("\n").map((l) => l.trim()).find((l) => /\p{L}{3}/u.test(l) && l.length <= 50);
  const known: string[] = [];
  for (const x of requests(body, o.now ?? new Date()).slice(0, 5)) {
    const short = x.what.split(" ").length < 3 && from;
    const got = await putTask(store, { title: `${x.what}${short ? `: ${from}` : ""}`.slice(0, 200), due: x.due, notes: "From a document" }, true);
    known.push(got.title);
    if (got.already) out.already.push(got.title);
    else out.added.push({ app: got.app, table: got.table, row: got.row });
  }
  // What there is to do stands on the first pages.
  for (const part of partsOf(body).slice(0, o.ask ? 3 : 1)) {
    const found = await readScreen(part, store, { ...o, from: "document", known });
    out.added.push(...found.added);
    // Mentioned again on another page: once is enough.
    out.events.push(...found.events.filter((e) => !out.events.some((x) => x.title === e.title && (x.start === e.start || e.start === x.start.slice(0, 10)))));
    out.already.push(...found.already);
    // Not what was put on the list above.
    out.suggest.push(...found.suggest.filter((x) => !requests(x, o.now ?? new Date()).length));
  }
  return out;
}
/** Pieces a small model can read, cut between lines. */
function partsOf(body: string): string[] {
  const parts: string[] = [];
  for (const line of body.split("\n").flatMap((l) => l.match(/[\s\S]{1,3000}(?:\s|$)|[\s\S]{1,3000}/g) ?? [])) {
    if (!parts.length || parts[parts.length - 1].length + line.length > PART) parts.push(line);
    else parts[parts.length - 1] += `\n${line}`;
  }
  return parts;
}

/** "Brain dump: …", "sort this out: …". */
export function dumpSaid(message: string): string | null {
  return message.trim().match(/^(?:please |can you |here'?s (?:a |my )?)*(?:brain ?dump|sort (?:this|these|it|all this)(?: out)?(?: for me)?|(?:here(?:'s| is| are) )?(?:my )?meeting notes|get (?:this|these) (?:into|on) my lists?)\s*[:\n-]\s*([\s\S]{3,})$/i)?.[1].trim() ?? null;
}
