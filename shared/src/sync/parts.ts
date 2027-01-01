// What of Thingkin is synced, as records: apps with their entries, chats, agents,
// crews and providers, and memories when the user wants. API keys never are, nor
// which of its own models a device uses.
import type { AppData } from "../apps/store";
import type { MiniApp, Row } from "../apps/spec";
import { PRESET_AGENTS, normalizeAgent } from "../presets";
import type { Agent, ChatMessage, Conversation, Crew, Memory, Provider } from "../types";
import { ROOT, canon, type Fields, type Json } from "./doc";

export type Records = Record<string, Fields>;
export interface Shared {
  agents: Agent[];
  crews: Crew[];
  providers: Provider[];
  conversations: Conversation[];
  memories: Memory[];
}

/** Only what can be written down: leaves out fields without a value. */
const plain = (v: object) => JSON.parse(JSON.stringify(v)) as Fields;
const under = <T>(records: Records, prefix: string) =>
  Object.entries(records).flatMap(([k, v]) => (k.startsWith(prefix) ? [{ ...v, id: k.slice(prefix.length) } as unknown as T] : []));
const keyed = (prefix: string, list: { id: string }[]) => Object.fromEntries(list.map(({ id, ...rest }) => [prefix + id, plain(rest)]));

/** Those here stay in their order; new ones go where `place` puts them, or last. */
function arrange<T extends { id: string }>(now: T[], next: T[], place?: (a: T, b: T) => number): T[] {
  const byId = new Map(next.map((x) => [x.id, x]));
  const kept = now.flatMap((x) => (byId.has(x.id) ? [byId.get(x.id)!] : []));
  const fresh = next.filter((x) => !now.some((y) => y.id === x.id));
  if (!fresh.length) return kept;
  return place ? [...kept, ...fresh].sort(place) : [...kept, ...fresh];
}

/** `now` with what changed between `before` and `next`. */
export function patched(now: Records, before: Records, next: Records): Records {
  const out = { ...now };
  for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
    if (canon(before[key]) === canon(next[key])) continue;
    if (next[key]) out[key] = next[key];
    else delete out[key];
  }
  return out;
}

// ---- agents, crews, providers, chats, memories --------------------------------------------

/** Works on this very device only. */
const isHere = (p: Provider | undefined) => !!p && (p.kind === "local" || /^https?:\/\/(localhost|127\.|\[::1\])/i.test(p.baseUrl));
/** An agent's settings that depend on the models a device has. */
const MODEL = ["provider", "model", "effort"] as const;

export const chatPart = (id: string) => `chat:${id}`;
export const isStatePart = (part: string) => part === "base" || part === "memories" || part.startsWith("chat:");
export const stateParts = (s: Shared, memories: boolean): string[] => [
  "base",
  ...(memories ? ["memories"] : []),
  ...s.conversations.filter((c) => c.messages.length > 0).map((c) => chatPart(c.id)),
];

/** A part of the state as records; undefined when it isn't here. `known`: what the devices agreed on last. */
export function stateRecords(s: Shared, part: string, known: Records): Records | undefined {
  if (part === "memories") return keyed("m:", s.memories);
  if (part === "base") {
    const here = new Set(s.providers.filter(isHere).map((p) => p.id));
    const agents = keyed("a:", s.agents);
    for (const [key, a] of Object.entries(agents)) {
      if (!here.has(String(a.provider))) continue;
      // Which of its own models a device uses is no news for the others.
      for (const f of MODEL) {
        if (known[key]?.[f] !== undefined) a[f] = known[key][f];
        else delete a[f];
      }
    }
    return { ...agents, ...keyed("c:", s.crews), ...keyed("p:", s.providers.filter((p) => !isHere(p)).map(({ apiKey: _key, ...p }) => p)) };
  }
  const chat = s.conversations.find((c) => chatPart(c.id) === part);
  if (!chat || !chat.messages.length) return undefined;
  const { id: _id, messages, waiting: _w, ...rest } = chat;
  return { [ROOT]: plain(rest), ...keyed("m:", messages.map(({ status: _s, ...m }) => m)) };
}

const inTurn = (a: ChatMessage, b: ChatMessage) => a.createdAt - b.createdAt || Number(a.role !== "user") - Number(b.role !== "user") || (a.id < b.id ? -1 : 1);

/** The state with a part replaced; no records: the part is gone. */
export function withStateRecords<S extends Shared>(s: S, part: string, records: Records): S {
  if (part === "memories") return { ...s, memories: arrange(s.memories, under<Memory>(records, "m:")) };
  if (part === "base") {
    const providers = under<Provider>(records, "p:").map((p) => ({ ...p, apiKey: s.providers.find((x) => x.id === p.id)?.apiKey ?? "" }));
    const allProviders = arrange(s.providers, [...s.providers.filter(isHere), ...providers.filter((p) => !isHere(p))]);
    const here = new Set(allProviders.filter(isHere).map((p) => p.id));
    // An agent of another device's own model gets one that works here.
    const like = s.agents.find((a) => here.has(a.provider)) ?? PRESET_AGENTS[0];
    const agents = under<Partial<Agent> & { id: string }>(records, "a:").map((a) => {
      const mine = s.agents.find((x) => x.id === a.id);
      const from = mine && here.has(mine.provider) ? mine : a.provider && a.model ? undefined : (mine ?? like);
      return normalizeAgent({ ...a, ...(from && { provider: from.provider, model: from.model, effort: from.effort }) } as Agent);
    });
    return { ...s, providers: allProviders, agents: arrange(s.agents, agents), crews: arrange(s.crews, under<Crew>(records, "c:")) };
  }
  const id = part.slice("chat:".length);
  const old = s.conversations.find((c) => c.id === id);
  const others = s.conversations.filter((c) => c.id !== id);
  if (!records[ROOT]) return { ...s, conversations: others };
  const chat = { ...(records[ROOT] as unknown as Conversation), id, messages: arrange(old?.messages ?? [], under<ChatMessage>(records, "m:"), inTurn), ...(old?.waiting && { waiting: old.waiting }) };
  return { ...s, conversations: old ? s.conversations.map((c) => (c.id === id ? chat : c)) : [...others, chat].sort((a, b) => b.updatedAt - a.updatedAt) };
}

/** How old something is that was here before syncing began. */
export function stateMade(key: string, v: Fields): number {
  if (typeof v.updatedAt === "number") return v.updatedAt;
  if (typeof v.createdAt === "number") return v.createdAt;
  // A built-in agent nobody touched must not win over one that was changed.
  const preset = key.startsWith("a:") && PRESET_AGENTS.find((a) => `a:${a.id}` === key);
  return preset && Object.entries(v).every(([k, x]) => canon(x) === canon((preset as unknown as Fields)[k])) ? 1 : 2;
}

// ---- apps ---------------------------------------------------------------------------------

export const appPart = (id: string) => `app:${id}`;

export function appRecords({ app, data }: { app: MiniApp; data: AppData }): Records {
  const { id: _id, previous: _p, help, createdAt, updatedAt, ...design } = app;
  const out: Records = { [ROOT]: plain({ design, help, createdAt, updatedAt }) };
  for (const [table, rows] of Object.entries(data.rows)) for (const { id, ...row } of rows) out[`r:${table}\n${id}`] = row as Fields;
  for (const [key, value] of Object.entries(data.kept)) out[`k:${key}`] = { value };
  return out;
}

export function appMade(key: string, v: Fields): number {
  if (key === ROOT) return Number(v.updatedAt) || 2;
  return Math.max(Number(v.at) || 2, Number(v.doneAt) || 0);
}

/** The app those records describe; undefined when it was deleted. */
export function appFrom(id: string, records: Records, old?: { app: MiniApp; data: AppData }): { app: MiniApp; data: AppData } | undefined {
  const root = records[ROOT] as unknown as { design: Omit<MiniApp, "id" | "createdAt" | "updatedAt">; help?: MiniApp["help"]; createdAt: number; updatedAt: number } | undefined;
  if (!root) return undefined;
  const app: MiniApp = { ...root.design, id, createdAt: root.createdAt, updatedAt: root.updatedAt, ...(root.help && { help: root.help }) };
  if (old) {
    const { previous, ...before } = old.app;
    const design = (a: MiniApp) => canon(appRecords({ app: a, data: { rows: {}, kept: {} } })[ROOT].design);
    app.previous = design(before) === design(app) ? previous : before;
    if (!app.previous) delete app.previous;
  }
  const rows: Record<string, Row[]> = {};
  const kept: Record<string, string> = {};
  for (const [key, v] of Object.entries(records)) {
    if (key.startsWith("k:")) kept[key.slice(2)] = String(v.value);
    if (!key.startsWith("r:")) continue;
    const cut = key.lastIndexOf("\n");
    (rows[key.slice(2, cut)] ??= []).push({ ...(v as Record<string, Json>), id: key.slice(cut + 1) } as Row);
  }
  for (const table of Object.keys(rows)) rows[table] = arrange(old?.data.rows[table] ?? [], rows[table], (a, b) => a.at - b.at);
  for (const table of Object.keys(old?.data.rows ?? {})) rows[table] ??= [];
  return { app, data: { rows, kept } };
}

/** Two apps made from the same idea: same name, same tables and fields. */
export const alike = (a: MiniApp, b: MiniApp) => {
  const shape = (x: MiniApp) => canon([x.name.trim().toLowerCase(), ...x.tables.map((t) => [t.name, ...t.fields.map((f) => [f.name, f.type])])]);
  return shape(a) === shape(b);
};
