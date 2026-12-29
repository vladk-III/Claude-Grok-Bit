// How a device finds the computer that passes synced things on, and what it asks it.
import type { FetchLike } from "../engine/adapter";
import { CODE_LENGTH } from "./seal";

export const SYNC_PORT = 50055;
export const SYNC_SCHEME = "crewbit-sync:1";

export interface SyncLink {
  /** Shared by the user's devices; never sent anywhere. */
  code: string;
  /** The computer's addresses, the one that worked last first. */
  hosts: string[];
  port: number;
  /** The computer's own id, to find it again at another address. */
  id?: string;
  /** What the computer is called. */
  name?: string;
}

const ipv4 = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split(".").every((n) => Number(n) <= 255);
const isCode = (s: string) => new RegExp(`^[a-hj-km-np-z2-9]{${CODE_LENGTH}}$`).test(s);

/** What the QR code on the computer holds. */
export function encodeSyncLink(l: SyncLink): string {
  const parts = [`k=${l.code}`, `h=${l.hosts.join(",")}`, `p=${l.port}`];
  if (l.id) parts.push(`i=${encodeURIComponent(l.id)}`);
  if (l.name) parts.push(`n=${encodeURIComponent(l.name)}`);
  return `${SYNC_SCHEME}?${parts.join("&")}`;
}

/** The code in groups, easier to type: 192.168.1.20 abcde-fghjk-… */
export const typedSyncLink = (l: SyncLink) => `${l.hosts[0] ?? ""} ${l.code.match(/.{1,5}/g)!.join("-")}`.trim();

/** Reads a scanned or typed code; null when it is something else. */
export function decodeSyncLink(text: string): SyncLink | null {
  const t = text.trim();
  if (t.startsWith(`${SYNC_SCHEME}?`)) {
    const q: Record<string, string> = {};
    for (const part of t.slice(SYNC_SCHEME.length + 1).split("&")) {
      const i = part.indexOf("=");
      try {
        if (i > 0) q[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1));
      } catch {
        return null;
      }
    }
    const hosts = (q.h ?? "").split(",").filter(ipv4);
    const port = Number(q.p ?? SYNC_PORT);
    if (!isCode(q.k ?? "") || !hosts.length || !(port > 0 && port < 65536)) return null;
    return { code: q.k, hosts, port, ...(q.i && { id: q.i.slice(0, 80) }), ...(q.n && { name: q.n.slice(0, 60) }) };
  }
  const m = t.toLowerCase().match(/^(\d{1,3}(?:\.\d{1,3}){3})[\s-]+([a-z0-9\s-]+)$/);
  const code = m?.[2].replace(/[\s-]/g, "") ?? "";
  return m && ipv4(m[1]) && isCode(code) ? { code, hosts: [m[1]], port: SYNC_PORT } : null;
}

/** What went wrong, for the user. `away`: the computer didn't answer at all. */
export class SyncProblem extends Error {
  constructor(message: string, readonly away = false) {
    super(message);
  }
}

/** The computer's side: named, unreadable pieces, each with the version it is at. */
export interface SyncBox {
  /** null when nothing changed since `since`. */
  list(since: string): Promise<{ rev: string; parts: Record<string, string> } | null>;
  get(name: string): Promise<{ rev: string; body: string } | null>;
  /** Stores it if the version there is still `base` ("" for none); null when it isn't. */
  put(name: string, base: string, body: string): Promise<string | null>;
}

const WAIT = 8000;

export function boxAt(url: string, seal: { box: string; door: string }, fetch: FetchLike): SyncBox {
  const ask = async <T>(path: string, body: object, wait: number): Promise<{ status: number; json: T }> => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), wait);
    try {
      const res = await fetch(`${url}/sync/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ box: seal.box, door: seal.door, ...body }),
        signal: stop.signal,
      });
      const text = await res.text();
      let json: T & { error?: { message?: string } };
      try {
        json = JSON.parse(text);
      } catch {
        throw new SyncProblem("Something else answered at the computer's address.", true);
      }
      if (res.status === 403) throw new SyncProblem("The computer doesn't know this device any more. Scan its code again.");
      if (!res.ok && res.status !== 409 && res.status !== 404) throw new SyncProblem(json.error?.message ?? `The computer answered with error ${res.status}.`);
      return { status: res.status, json };
    } catch (err) {
      if (err instanceof SyncProblem) throw err;
      throw new SyncProblem("The computer doesn't answer.", true);
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    list: async (since) => {
      const { json } = await ask<{ rev: string; same?: boolean; parts?: Record<string, string> }>("list", { since }, WAIT);
      return json.same ? null : { rev: json.rev, parts: json.parts ?? {} };
    },
    get: async (name) => {
      const { status, json } = await ask<{ rev: string; body: string }>("get", { name }, WAIT * 5);
      return status === 404 ? null : json;
    },
    put: async (name, base, body) => {
      const { status, json } = await ask<{ rev: string }>("put", { name, base, body }, WAIT * 5);
      return status === 409 ? null : json.rev;
    },
  };
}
