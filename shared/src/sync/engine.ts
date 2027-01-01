// Keeps this device in step with the user's others, through the Thingkin Helper on
// their computer. That holds the locked pieces, so the devices needn't be on at the
// same time. Each device merges what it finds with its own and puts the result back.
import type { FetchLike } from "../engine/adapter";
import type { KeyValueStorage } from "../react";
import type { MiniAppStore } from "../apps/store";
import { ROOT, live, lastChange, merge, sameDoc, stamp, canon, type Doc, type Fields } from "./doc";
import { SyncProblem, boxAt, type SyncBox, type SyncLink } from "./link";
import { alike, appFrom, appMade, appPart, appRecords, type Records } from "./parts";
import { newCode, sealWith, type RandomBytes, type Seal } from "./seal";

/** Some of what is synced, as this device has it. */
export interface Source {
  /** Resolves when what is stored here was read. Before that, everything would look deleted. */
  ready?: Promise<unknown>;
  takes(part: string): boolean;
  /** What is here. A part is looked at again when what stands beside it is another object. */
  parts(): Map<string, unknown>;
  /** Short text that changes with the part, to not read everything again after a start. */
  mark?(part: string): string | undefined;
  /** Its records; undefined: not here; "busy": leave it for now. */
  records(part: string, known: Records): Records | undefined | "busy";
  made(key: string, v: Fields): number;
  /** Puts records in place: in memory at once, and stored when it resolves. "full": there is no room. */
  apply(part: string, next: Records, before: Records, mine: (part: string) => boolean): Promise<void | "full">;
}

export interface SyncState {
  state: "off" | "syncing" | "ok" | "away" | "error";
  message?: string;
  /** When everything was last in step. */
  at?: number;
  link?: SyncLink;
  /** Whether this device shares its memories too. */
  memories: boolean;
  /** Chats that didn't fit on this device. */
  left: number;
}

interface Known {
  part: string;
  /** The version at the computer; "" when it isn't there. */
  rev: string;
  /** Changed here and not sent yet. */
  dirty?: boolean;
  mark?: string;
  /** Didn't fit here. */
  full?: boolean;
  /** Began on this device. */
  mine?: boolean;
}
interface Saved {
  link?: SyncLink;
  memories?: boolean;
  rev: string;
  at?: number;
  /** By the name the computer knows them by. */
  known: Record<string, Known>;
  /** Deleted here, and when. */
  removed: Record<string, number>;
}

const KEY = "crewbit:sync";
const ledgerKey = (part: string) => `crewbit:sync:${part}`;
/** The computer takes no larger pieces. */
const MAX_BODY = 24_000_000;

export interface SyncOptions {
  /** Room for a second copy of everything: files or IndexedDB. */
  storage: KeyValueStorage;
  fetch: FetchLike;
  random: RandomBytes;
  /** The browser on the computer itself: always this address, and how to be let in. */
  home?: { url: string; open(seal: { box: string; door: string }): Promise<unknown> };
  /** Looks on the Wi-Fi for the computer with this id. */
  find?(id: string): Promise<string | null>;
  now?(): number;
}

export class DeviceSync {
  status: SyncState = { state: "off", memories: false, left: 0 };
  readonly ready: Promise<void>;
  private saved: Saved = { rev: "", known: {}, removed: {} };
  private sources: Source[] = [];
  private seal?: Seal;
  /** What each part was when it was last looked at. */
  private seen = new Map<string, unknown>();
  /** Parts already compared since the start. */
  private met = new Set<string>();
  private listeners = new Set<() => void>();
  private running?: Promise<void>;
  private again = false;
  private soon?: ReturnType<typeof setTimeout>;
  private beat?: ReturnType<typeof setInterval>;
  private lookedAt = 0;
  /** Goes up when syncing is set up anew or turned off, so a round under way stops. */
  private era = 0;

  constructor(private o: SyncOptions) {
    this.ready = this.load();
  }
  private now = () => (this.o.now ?? Date.now)();

  private async load() {
    try {
      this.saved = { ...this.saved, ...(JSON.parse((await this.o.storage.getItem(KEY)) || "{}") as Partial<Saved>) };
    } catch {
      /* set up again */
    }
    if (this.saved.link) this.seal = sealWith(this.saved.link.code, this.o.random);
    this.say({ state: this.saved.link ? "ok" : "off", at: this.saved.at });
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  get = () => this.status;
  private say(s: Pick<SyncState, "state"> & Partial<SyncState>) {
    const { link, memories, known } = this.saved;
    this.status = { at: this.status.at, ...s, link, memories: !!memories, left: Object.values(known).filter((k) => k.full).length };
    this.listeners.forEach((fn) => fn());
  }
  private store = () => this.o.storage.setItem(KEY, JSON.stringify(this.saved));

  get sharesMemories() {
    return !!this.saved.memories;
  }
  async shareMemories(on: boolean) {
    await this.ready;
    this.saved.memories = on;
    this.saved.rev = "";
    await this.store();
    this.say(this.status);
    this.changed();
  }

  // ---- setting up ---------------------------------------------------------------------

  /** Starts with a new code (on the computer), or joins with one that was scanned. */
  async start(link: Omit<SyncLink, "code"> & { code?: string }): Promise<void> {
    await this.ready;
    const code = link.code ?? newCode(this.o.random);
    const seal = sealWith(code, this.o.random);
    const box = await this.reach({ ...link, code }, seal);
    // Only once it answered: a wrong scan must not end what works.
    await box.box.list("");
    if (this.saved.link?.code !== code) await this.clear();
    this.saved.link = { ...link, code, hosts: box.hosts };
    this.seal = seal;
    await this.store();
    this.say({ state: "ok" });
    await this.sync();
  }

  /** Stops syncing. What is on this device stays. */
  async stop() {
    await this.ready;
    await this.clear();
    await this.store();
    this.say({ state: "off", at: undefined });
  }
  private async clear() {
    this.era++;
    await this.running?.catch(() => {});
    const parts = Object.values(this.saved.known).map((k) => k.part);
    this.saved = { rev: "", known: {}, removed: {}, memories: this.saved.memories };
    this.seal = undefined;
    this.seen.clear();
    this.met.clear();
    for (const part of parts) await (this.o.storage.removeItem?.(ledgerKey(part)) ?? this.o.storage.setItem(ledgerKey(part), ""));
  }

  /** What the computer calls this user's things, to have it forget them. */
  get place() {
    return this.seal && { box: this.seal.box, door: this.seal.door };
  }

  attach(source: Source): () => void {
    this.sources = [...this.sources, source];
    // Everything there may be news to it.
    this.saved.rev = "";
    return () => void (this.sources = this.sources.filter((s) => s !== source));
  }

  // ---- when -----------------------------------------------------------------------------

  /** Something here changed. Notes at once what was deleted; the rest is sent a moment later. */
  changed = () => {
    if (!this.saved.link) return;
    let gone = false;
    for (const s of this.sources) {
      const parts = s.parts();
      for (const part of this.seen.keys()) {
        if (!s.takes(part) || parts.has(part) || this.saved.removed[part]) continue;
        this.saved.removed[part] = this.now();
        gone = true;
      }
    }
    if (gone) void this.store();
    clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.sync(), 1200);
  };

  /** Looks for news every `seconds` until stopped. */
  watch(seconds: number): () => void {
    clearInterval(this.beat);
    void this.sync();
    const beat = setInterval(() => void this.sync(), seconds * 1000);
    this.beat = beat;
    return () => clearInterval(beat);
  }

  /** Brings this device and the computer in step. Never fails; see `status`. */
  sync = (): Promise<void> => {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.rounds().finally(() => (this.running = undefined));
    return this.running;
  };

  private async rounds() {
    await this.ready;
    if (!this.saved.link || !this.seal) return;
    await Promise.all(this.sources.map((s) => s.ready));
    const era = this.era;
    // Saying "syncing" each time it only looks would flicker.
    if (this.status.state !== "ok") this.say({ state: "syncing" });
    try {
      const { box, hosts } = await this.reach(this.saved.link, this.seal);
      if (era !== this.era) return;
      if (hosts.join() !== this.saved.link.hosts.join()) this.saved.link = { ...this.saved.link, hosts };
      for (let i = 0; i < 6; i++) {
        this.again = false;
        const done = await this.round(box, era);
        if (era !== this.era) return;
        if (done && !this.again) break;
      }
      this.saved.at = this.now();
      await this.store();
      this.say({ state: "ok", at: this.saved.at });
    } catch (err) {
      if (era !== this.era) return;
      await Promise.resolve(this.store()).catch(() => {});
      this.say({ state: err instanceof SyncProblem && err.away ? "away" : "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  /** The computer at one of its addresses, or at a new one. */
  private async reach(link: SyncLink, seal: Seal): Promise<{ box: SyncBox; hosts: string[] }> {
    if (this.o.home) {
      const box = boxAt(this.o.home.url, seal, this.o.fetch);
      // Also after the program was installed again.
      await this.o.home.open({ box: seal.box, door: seal.door });
      return { box, hosts: link.hosts };
    }
    let last: unknown = new SyncProblem("The computer doesn't answer.", true);
    const at = async (host: string) => {
      const box = boxAt(`http://${host}:${link.port}`, seal, this.o.fetch);
      try {
        await box.list(this.saved.rev);
        return { box, hosts: [host, ...link.hosts.filter((h) => h !== host)].slice(0, 6) };
      } catch (err) {
        if (!(err instanceof SyncProblem && err.away)) throw err;
        last = err;
      }
    };
    for (const host of link.hosts) {
      const got = await at(host);
      if (got) return got;
    }
    if (link.id && this.o.find && this.now() - this.lookedAt > 60_000) {
      this.lookedAt = this.now();
      const host = await this.o.find(link.id).catch(() => null);
      const got = host && !link.hosts.includes(host) && (await at(host));
      if (got) return got;
    }
    throw last;
  }

  // ---- one round ------------------------------------------------------------------------

  private source = (part: string) => this.sources.find((s) => s.takes(part));

  private async ledger(part: string): Promise<Doc> {
    try {
      return JSON.parse((await this.o.storage.getItem(ledgerKey(part))) || "{}") as Doc;
    } catch {
      return {};
    }
  }

  /** True when all is in step; false to go again. */
  private async round(box: SyncBox, era: number): Promise<boolean> {
    const seal = this.seal!;
    const { known } = this.saved;
    const there = await box.list(this.saved.rev);
    let complete = true;
    const arrived = new Set<string>();
    if (there) {
      for (const [name, k] of Object.entries(known)) {
        // The computer lost it: send it again.
        if (k.rev && !(name in there.parts)) Object.assign(k, { rev: "", dirty: !k.full });
      }
      const news = Object.entries(there.parts).filter(([name, rev]) => known[name]?.rev !== rev);
      const take = async () => {
        for (let next = news.shift(); next && era === this.era; next = news.shift()) {
          const [name] = next;
          // Named, but for another part of this app that isn't running now.
          if (known[name] && !this.source(known[name].part)) {
            complete = false;
            continue;
          }
          const got = await box.get(name);
          const open = got && seal.open(name, got.body);
          if (!got) continue;
          if (!open) {
            // Damaged. A device that has it puts it back.
            if (known[name]) Object.assign(known[name], { rev: got.rev, dirty: !known[name].full });
            continue;
          }
          if (!this.source(open.part)) complete = false;
          else if (await this.settle(name, open.part, era, { doc: JSON.parse(open.text) as Doc, rev: got.rev })) arrived.add(open.part);
          else complete = false;
        }
      };
      await Promise.all([take(), take(), take(), take()]);
    }
    if (era !== this.era) return true;

    // What changed here.
    for (const s of this.sources) {
      const parts = s.parts();
      for (const [part, now] of parts) {
        if (arrived.has(part) || (this.seen.has(part) && this.seen.get(part) === now)) continue;
        const name = seal.name(part);
        const mark = s.mark?.(part);
        if (!this.seen.has(part) && mark !== undefined && known[name]?.mark === mark) {
          this.seen.set(part, now);
          continue;
        }
        await this.settle(name, part, era);
        if (era !== this.era) return true;
      }
      // Not here any more: deleted, or lost by this device and brought back.
      for (const [name, k] of Object.entries(known)) {
        if (!s.takes(k.part) || parts.has(k.part) || k.full || (this.met.has(k.part) && !this.saved.removed[k.part])) continue;
        await this.settle(name, k.part, era);
        if (era !== this.era) return true;
      }
    }

    let clash = false;
    for (const [name, k] of Object.entries(known)) {
      if (!k.dirty) continue;
      const doc = await this.ledger(k.part);
      const body = seal.close(k.part, JSON.stringify(doc));
      if (body.length > MAX_BODY) throw new SyncProblem("One of your apps or chats is too large to sync.");
      k.dirty = false;
      const rev = await box.put(name, k.rev, body).catch((err) => {
        k.dirty = true;
        throw err;
      });
      if (era !== this.era) return true;
      if (rev === null) {
        // Another device was faster: merge with what it sent.
        k.dirty = true;
        clash = true;
      } else k.rev = rev;
    }
    if (there && complete && !clash) this.saved.rev = there.rev;
    if (clash) this.saved.rev = "";
    await this.store();
    return !clash;
  }

  /** Merges one part's versions and puts the result in place. False: not now. */
  private async settle(name: string, part: string, era: number, there?: { doc: Doc; rev: string }): Promise<boolean> {
    const source = this.source(part)!;
    const { known, removed } = this.saved;
    const old = await this.ledger(part);
    if (era !== this.era) return false;
    // From reading what is here until the result is in place, nothing else may run.
    let here = source.records(part, live(old));
    if (here === "busy") return false;
    const ref = source.parts().get(part);
    const first = !this.met.has(part);
    let mine = old;
    if (here) {
      const was = live(old);
      const missing = Object.keys(was).filter((k) => !(k in (here as Records)));
      // Half of it gone since the last start wasn't the user: this device lost it.
      const lost = first && missing.length >= 3 && missing.length * 2 > Object.keys(was).length;
      mine = stamp(old, lost ? { ...Object.fromEntries(missing.map((k) => [k, was[k]])), ...here } : here, this.now(), source.made);
      delete removed[part];
    } else if (removed[part] && old[ROOT]?.v) mine = { [ROOT]: { v: null, t: Math.max(removed[part], lastChange(old[ROOT]) + 1) } };
    const doc = there ? merge(mine, there.doc) : mine;
    const next = live(doc);
    here ??= {};
    const same = canon(next as never) === canon(here as never);
    const applied = same ? undefined : source.apply(part, next, here, (p) => !!known[this.seal!.name(p)]?.mine);
    if (same) this.seen.set(part, ref);
    const k: Known = { ...known[name], part, rev: there?.rev ?? known[name]?.rev ?? "" };
    if ((await applied) === "full") {
      if (there) known[name] = { ...k, full: true, dirty: false };
      this.met.add(part);
      return true;
    }
    if (era !== this.era) return false;
    delete k.full;
    if (!known[name] && !there) k.mine = true;
    k.dirty = there ? !sameDoc(doc, there.doc) : !!known[name]?.dirty || !known[name]?.rev || !sameDoc(doc, old);
    await this.o.storage.setItem(ledgerKey(part), JSON.stringify(doc));
    k.mark = source.mark?.(part);
    known[name] = k;
    this.met.add(part);
    if (!same && next[ROOT]) this.seen.set(part, undefined);
    if (!next[ROOT] && doc[ROOT]) {
      this.seen.delete(part);
      delete removed[part];
    }
    return true;
  }
}

/** The apps agents built. `fold`: an app that began here gives way to the same one arriving from elsewhere. */
export function appSource(store: MiniAppStore, fold = false): Source {
  const idOf = (part: string) => part.slice("app:".length);
  const refs = new Map<string, { app: unknown; data: unknown; ref: object }>();
  return {
    ready: store.ready,
    takes: (part) => part.startsWith("app:"),
    parts: () =>
      new Map(
        store.list().map((app) => {
          const data = store.dataOf(app.id);
          let r = refs.get(app.id);
          if (r?.app !== app || r.data !== data) refs.set(app.id, (r = { app, data, ref: {} }));
          return [appPart(app.id), r!.ref];
        }),
      ),
    records: (part) => {
      const app = store.get(idOf(part));
      if (!app) return undefined;
      return store.readable(app.id) ? appRecords({ app, data: store.dataOf(app.id) }) : "busy";
    },
    made: appMade,
    async apply(part, next, _before, mine) {
      const id = idOf(part);
      const app = store.get(id);
      const got = appFrom(id, next, app && { app, data: store.dataOf(id) });
      if (!got) return store.remove(id);
      const twin = fold && !app ? store.list().find((a) => mine(appPart(a.id)) && alike(a, got.app)) : undefined;
      if (twin) {
        const own = store.dataOf(twin.id);
        for (const [table, rows] of Object.entries(own.rows)) {
          const has = new Set((got.data.rows[table] ??= []).map((r) => r.id));
          got.data.rows[table] = [...got.data.rows[table], ...rows.filter((r) => !has.has(r.id))].sort((a, b) => a.at - b.at);
        }
        got.data.kept = { ...own.kept, ...got.data.kept };
      }
      await store.adopt(got.app, got.data);
      if (twin) await store.remove(twin.id);
    },
  };
}
