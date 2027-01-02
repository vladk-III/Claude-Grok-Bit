// The back end of the apps agents build: keeps each app and its data on this
// device, and checks every entry against the app's tables.
import { newId } from "../ids";
import type { KeyValueStorage } from "../react";
import type { Conversation, Memory } from "../types";
import { toAccount } from "./account";
import { withNext } from "./todo";
import { DAY_PREFS, type DayEvent, type DayPrefs } from "./today";
import { coerce, type AppField, type AppHelp, type MiniApp, type Row, type Value } from "./spec";

export interface AppData {
  rows: Record<string, Row[]>;
  /** What a custom page keeps for itself. */
  kept: Record<string, string>;
}

/** What an app's page asks for. */
export type AppRequest =
  /** `id` and `at`: from a home-screen widget, which made the entry itself. Adding it twice does nothing. */
  | { op: "add"; table: string; values: Record<string, unknown>; id?: string; at?: number }
  /** `at`: when it was done, if that was earlier. */
  | { op: "update"; table: string; row: string; values: Record<string, unknown>; at?: number }
  | { op: "remove"; table: string; row: string }
  | { op: "keep"; key: string; value: string | null };

const LIST_KEY = "crewbit:apps";
const DAY_KEY = "crewbit:day";
const dataKey = (id: string) => `crewbit:app:${id}`;
/** Android's storage can't read back much more than this in one piece. */
const MAX_DATA = 1_500_000;
const EMPTY: AppData = { rows: {}, kept: {} };

/** The device couldn't store it; the same request may work later. */
export class NotSaved extends Error {}

export class MiniAppStore {
  private apps: MiniApp[] = [];
  private data = new Map<string, AppData>();
  private listeners = new Set<() => void>();
  private chain: Promise<unknown> = Promise.resolve();
  readonly ready: Promise<void>;

  constructor(private storage: KeyValueStorage) {
    this.ready = this.load();
  }

  private async load() {
    try {
      const saved = JSON.parse((await this.storage.getItem(LIST_KEY)) || "[]") as MiniApp[];
      // Connected services were once kept here too; those aren't apps.
      const apps = saved.filter((a) => a?.id && Array.isArray(a.tables) && Array.isArray(a.widgets));
      for (const a of apps) {
        try {
          this.data.set(a.id, { ...EMPTY, ...(JSON.parse((await this.storage.getItem(dataKey(a.id))) || "{}") as Partial<AppData>) });
        } catch {
          // Unreadable: show the app, but never write over what's there.
          this.broken.add(a.id);
        }
      }
      this.apps = apps.map((a) => {
        const data = this.dataOf(a.id);
        const now = this.broken.has(a.id) ? null : toAccount(a, data.rows);
        if (!now) return a;
        const next = { ...data, rows: now.rows };
        this.data.set(a.id, next);
        // The entries first: without them the app would start at nothing.
        void this.write(dataKey(a.id), JSON.stringify(next)).then(() => this.write(LIST_KEY, JSON.stringify(this.apps))).catch(() => {});
        return now.app;
      });
    } catch {
      /* no storage: start empty */
    }
    try {
      const saved = JSON.parse((await this.storage.getItem(DAY_KEY)) || "{}") as Partial<DayPrefs>;
      const merged = { ...DAY_PREFS, ...saved };
      for (const k of ["morning", "late", "evening", "events", "birthdays"] as const) merged[k] = { ...DAY_PREFS[k], ...saved[k] } as never;
      this.day = merged;
    } catch {
      /* as it comes */
    }
    this.changed();
  }
  private broken = new Set<string>();
  /** Puts an app on the phone's home screen, and says what happens next. Only set in the phone app. */
  homeScreen?: (app: MiniApp) => string;
  /** What the phone's calendar has today and in the next days, a week unless told; undefined when Thingkin may not look. Only set in the phone app. */
  events?: (days?: number) => Promise<DayEvent[] | undefined>;
  /** Chats and memories on this device, to search in. Only set while the app is open. */
  kept?: () => { chats: Conversation[]; memories: Memory[]; except?: string[] };
  day: DayPrefs = DAY_PREFS;
  async setDay(day: DayPrefs) {
    await this.ready;
    this.day = day;
    this.changed();
    await this.write(DAY_KEY, JSON.stringify(day));
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  private changed() {
    this.listeners.forEach((fn) => fn());
  }
  /** One write after the other, in order. */
  private write(key: string, value: string) {
    const next = this.chain.then(() => this.storage.setItem(key, value));
    this.chain = next.catch(() => {});
    return next;
  }

  list = () => this.apps;
  get = (id: string) => this.apps.find((a) => a.id === id);
  dataOf = (id: string): AppData => this.data.get(id) ?? EMPTY;

  private async setApps(apps: MiniApp[]) {
    this.apps = apps;
    this.changed();
    await this.write(LIST_KEY, JSON.stringify(apps));
  }

  /** Adds an app, or puts a new version of it in place (the old one stays for Undo). */
  async save(app: MiniApp) {
    await this.ready;
    const old = this.get(app.id);
    if (!old) return this.setApps([app, ...this.apps]);
    const { previous: _older, ...previous } = old;
    await this.moveRenamed(old, app);
    await this.setApps(this.apps.map((a) => (a.id === app.id ? { ...app, previous } : a)));
  }

  /** Changes who helps in an app and its buttons; the design stays as it is, and so does Undo. */
  async setHelp(id: string, help: AppHelp) {
    await this.ready;
    await this.setApps(this.apps.map((a) => (a.id === id ? { ...a, help } : a)));
  }

  /** Swaps an app with its version before the last change; doing it again brings the change back. */
  async undo(id: string) {
    const app = this.get(id);
    if (app?.previous) await this.save({ ...app.previous, help: app.help, updatedAt: Date.now() });
  }

  /** A field that took another one's place keeps its entries. */
  private async moveRenamed(old: MiniApp, app: MiniApp) {
    const data = this.dataOf(app.id);
    const rows = { ...data.rows };
    let touched = false;
    old.tables.forEach((t, i) => {
      const now = app.tables.find((x) => x.name === t.name) ?? (app.tables.length === old.tables.length && !old.tables.some((x) => x.name === app.tables[i].name) ? app.tables[i] : undefined);
      if (!now || !rows[t.name]) return;
      if (now.name !== t.name && !rows[now.name]) {
        rows[now.name] = rows[t.name];
        delete rows[t.name];
        touched = true;
      }
      const gone = t.fields.filter((f) => !now.fields.some((x) => x.name === f.name));
      const added = now.fields.filter((f) => !t.fields.some((x) => x.name === f.name));
      const samePlace = gone.length === 1 && added.length === 1 && gone[0].type === added[0].type && t.fields.indexOf(gone[0]) === now.fields.indexOf(added[0]);
      if (!samePlace) return;
      const [from, to] = [gone[0].name, added[0].name];
      touched = true;
      rows[now.name] = rows[now.name].map((r) => {
        const { [from]: value, ...rest } = r;
        return (rest[to] == null ? { ...rest, [to]: value ?? null } : r) as Row;
      });
    });
    if (touched) await this.setData(app.id, { ...data, rows });
  }

  async remove(id: string) {
    await this.setApps(this.apps.filter((a) => a.id !== id));
    this.data.delete(id);
    if (this.storage.removeItem) await this.storage.removeItem(dataKey(id));
    else await this.write(dataKey(id), "");
  }

  private async setData(id: string, data: AppData) {
    if (this.broken.has(id)) throw new NotSaved("This app's saved data can't be read, so nothing new is written over it.");
    const text = JSON.stringify(data);
    if (text.length > MAX_DATA) throw new NotSaved("This app is full. Delete some entries first.");
    const before = this.data.get(id);
    this.data.set(id, data);
    this.changed();
    try {
      await this.write(dataKey(id), text);
    } catch {
      if (this.data.get(id) === data) {
        if (before) this.data.set(id, before);
        else this.data.delete(id);
        this.changed();
      }
      throw new NotSaved("Couldn't save: this device's storage is full.");
    }
  }

  private check(fields: AppField[], values: Record<string, unknown>, all: boolean): Record<string, Value> {
    const out: Record<string, Value> = {};
    for (const f of fields) if (all || f.name in values) out[f.name] = coerce(f, values[f.name]);
    return out;
  }

  /** Carries out what an app's page, or an agent, asks for. Returns the entry added or changed. */
  async handle(id: string, req: AppRequest): Promise<Row | null> {
    await this.ready;
    const app = this.get(id);
    if (!app) throw new Error("This app was deleted.");
    const data = this.dataOf(id);
    if (req.op === "keep") {
      const kept = { ...data.kept };
      if (req.value === null) delete kept[String(req.key)];
      else kept[String(req.key)] = String(req.value);
      await this.setData(id, { ...data, kept });
      return null;
    }
    const table = app.tables.find((t) => t.name === String(req.table).toLowerCase());
    if (!table) throw new Error(`There is no table "${req.table}". Tables: ${app.tables.map((t) => t.name).join(", ") || "none"}.`);
    const rows = data.rows[table.name] ?? [];
    const put = (next: Row[]) => this.setData(id, { ...data, rows: { ...data.rows, [table.name]: next } });
    const values = "values" in req && req.values && typeof req.values === "object" ? req.values : {};
    if (req.op === "add") {
      const given = typeof req.id === "string" && /^row_\w{6,40}$/.test(req.id) ? req.id : null;
      const there = given && rows.find((r) => r.id === given);
      if (there) return there;
      const checked = this.check(table.fields, values, true);
      if (Object.values(checked).every((v) => v === null || v === false)) throw new Error("Fill in something first.");
      // Two in the same millisecond still come one after the other, or "the newest" could be the wrong one.
      const next = Math.max(Date.now(), (rows.at(-1)?.at ?? 0) + 1);
      const at = given && Number.isFinite(req.at) ? req.at : next < Date.now() + 1000 ? next : Date.now();
      const row = { ...checked, id: given ?? newId("row"), at } as Row;
      await put([...rows, row]);
      return row;
    }
    const old = rows.find((r) => r.id === req.row);
    if (!old) throw new Error("That entry is gone.");
    if (req.op === "remove") {
      await put(rows.filter((r) => r !== old));
      return null;
    }
    if (req.op !== "update") throw new Error("Unknown request.");
    const row = { ...old, ...this.check(table.fields, values, false) } as Row;
    // When it was ticked off, for looking back. Field names are lower case, so it can't be one of them.
    const box = table.fields.find((f) => f.type === "yesno" && !!old[f.name] !== !!row[f.name]);
    if (box && row[box.name]) row.doneAt = Number.isFinite(req.at) ? req.at! : Date.now();
    else if (box) delete (row as Record<string, Value>).doneAt;
    await put(withNext(table, rows.map((r) => (r === old ? row : r)), old, row, Number.isFinite(req.at) ? req.at! : Date.now()));
    return row;
  }

  /** Many entries at once, checked before: all of them, or none when they don't fit. */
  async fill(id: string, table: string, values: Record<string, unknown>[]) {
    await this.ready;
    const fields = this.get(id)?.tables.find((t) => t.name === table)?.fields;
    if (!fields) throw new Error("This app was deleted.");
    const data = this.dataOf(id);
    const at = Date.now();
    const rows = values.map((v, i) => ({ ...this.check(fields, v, true), id: `${newId("row")}${i.toString(36)}`, at: at + i }) as Row);
    if (rows.length) await this.setData(id, { ...data, rows: { ...data.rows, [table]: [...(data.rows[table] ?? []), ...rows] } });
  }

  /** False when its saved data couldn't be read. */
  readable = (id: string) => !this.broken.has(id);
  /** Puts in place what the user's devices agreed on: in memory at once, and stored when it resolves. */
  async adopt(app: MiniApp, data: AppData) {
    if (this.broken.has(app.id) || JSON.stringify(data).length > MAX_DATA) throw new NotSaved(`There is no room for ${app.name} on this device.`);
    const saved = this.setData(app.id, data);
    const old = this.get(app.id);
    const listed = this.setApps(old ? this.apps.map((a) => (a.id === app.id ? app : a)) : [...this.apps, app]);
    await Promise.all([saved, listed]);
  }

  /** Everything, for the backup file. */
  dump = () => this.apps.map((app) => ({ app, data: this.dataOf(app.id) }));
  /** Adds the apps of a backup that aren't here. */
  async restore(saved: { app: MiniApp; data: AppData }[]) {
    await this.ready;
    for (const { app, data } of saved) {
      if (this.get(app.id)) continue;
      await this.setData(app.id, { ...EMPTY, ...data });
      await this.setApps([...this.apps, app]);
    }
  }
}
