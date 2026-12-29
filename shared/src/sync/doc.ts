// What two devices agree on: small records whose fields carry the time they were
// last changed. Merging two copies gives the same result on every device, in any
// order, so edits made on both while apart are all kept.

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type Fields = Record<string, Json>;

export interface Entry {
  /** null: deleted at `t`. */
  v: Fields | null;
  /** When it was made (or deleted). */
  t: number;
  /** When a field was changed after that; also for fields taken away. */
  f?: Record<string, number>;
}
/** One thing that is synced as a whole: an app with its entries, a chat, the agents. */
export type Doc = Record<string, Entry>;

/** The record that stands for the whole: when it is deleted, so is the rest. */
export const ROOT = "*";
/** How long a deletion is remembered: a device away for longer brings the entry back. */
const KEEP_GONE = 400 * 864e5;

/** The same text for the same content, whatever order it was written in. */
export function canon(v: Json | undefined): string {
  if (v === undefined) return "";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map((x) => canon(x ?? null)).join(",")}]`;
  return `{${Object.keys(v)
    .filter((k) => v[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canon(v[k])}`)
    .join(",")}}`;
}
export const sameDoc = (a: Doc, b: Doc) => canon(a as unknown as Json) === canon(b as unknown as Json);

const timeOf = (e: Entry, k: string) => e.f?.[k] ?? e.t;
export const lastChange = (e: Entry) => Math.max(e.t, ...Object.values(e.f ?? {}));

/** Notes what changed here since `doc`. `made`: how old a record is that wasn't known yet. */
export function stamp(doc: Doc, now: Record<string, Fields>, at: number, made: (key: string, v: Fields) => number = () => at): Doc {
  const out: Doc = {};
  for (const [key, v] of Object.entries(now)) {
    const old = doc[key];
    if (!old) out[key] = { v, t: Math.min(at, made(key, v)) };
    // Back after it was deleted: it has to be newer than the deletion.
    else if (!old.v) out[key] = { v, t: Math.max(at, old.t + 1) };
    else {
      const changed = [...new Set([...Object.keys(old.v), ...Object.keys(v)])].filter((k) => canon(old.v![k]) !== canon(v[k]));
      // Later than what was known, also when this device's clock runs behind.
      const t = Math.max(at, lastChange(old) + 1);
      out[key] = changed.length ? { v, t: old.t, f: { ...old.f, ...Object.fromEntries(changed.map((k) => [k, t])) } } : old;
    }
  }
  for (const [key, old] of Object.entries(doc)) {
    if (key in now) continue;
    if (old.v) out[key] = { v: null, t: Math.max(at, lastChange(old) + 1) };
    else if (at - old.t < KEEP_GONE) out[key] = old;
  }
  return out;
}

function mergeEntry(a: Entry, b: Entry): Entry {
  if (!a.v || !b.v) {
    if (!a.v && !b.v) return a.t >= b.t ? a : b;
    const [gone, live] = a.v ? [b, a] : [a, b];
    // Changed after it was deleted elsewhere: it is still wanted.
    return gone.t >= lastChange(live) ? gone : live;
  }
  const t = Math.min(a.t, b.t);
  const v: Fields = {};
  const f: Record<string, number> = {};
  for (const k of new Set([...Object.keys(a.v), ...Object.keys(b.v), ...Object.keys(a.f ?? {}), ...Object.keys(b.f ?? {})])) {
    const [ta, tb] = [timeOf(a, k), timeOf(b, k)];
    const from = ta !== tb ? (ta > tb ? a : b) : canon(a.v[k]) >= canon(b.v[k]) ? a : b;
    if (from.v![k] !== undefined) v[k] = from.v![k];
    if (Math.max(ta, tb) !== t) f[k] = Math.max(ta, tb);
  }
  return Object.keys(f).length ? { v, t, f } : { v, t };
}

/** Both copies as one. */
export function merge(a: Doc, b: Doc): Doc {
  const [ra, rb] = [a[ROOT], b[ROOT]];
  if (ra && rb && !ra.v !== !rb.v) {
    const [gone, live] = ra.v ? [b, a] : [a, b];
    // Deleted here but used there since: it stays, with everything in it.
    return gone[ROOT].t >= Math.max(...Object.values(live).map(lastChange)) ? { [ROOT]: gone[ROOT] } : live;
  }
  const out: Doc = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    out[key] = a[key] && b[key] ? mergeEntry(a[key], b[key]) : a[key] ?? b[key];
  }
  return ra && !ra.v ? { [ROOT]: out[ROOT] } : out;
}

/** What is there, without the times. */
export const live = (doc: Doc): Record<string, Fields> => Object.fromEntries(Object.entries(doc).flatMap(([k, e]) => (e.v ? [[k, e.v]] : [])));
