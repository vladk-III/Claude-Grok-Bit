// Keeps the user's keys apart from their chats, so a device with a safe place
// for keys (Android Keystore, iOS Keychain) can lock them away.
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { bytesToUtf8, utf8ToBytes } from "@noble/ciphers/utils.js";
import type { KeyValueStorage } from "./react";
import type { Provider } from "./types";

/** AI keys, the own server's access code and the GitHub token. */
export const KEYS_KEY = "crewbit:keys";

interface WithKeys {
  providers: Provider[];
  server: { token: string };
  github: { token: string };
}
interface Keys {
  providers?: Record<string, string>;
  server?: string;
  github?: string;
}

export function splitKeys<S extends WithKeys>(state: S): { open: S; keys: string } {
  const providers = Object.fromEntries(state.providers.filter((p) => p.apiKey).map((p) => [p.id, p.apiKey]));
  const keys: Keys = { providers, server: state.server.token, github: state.github.token };
  return {
    open: { ...state, providers: state.providers.map((p) => ({ ...p, apiKey: "" })), server: { ...state.server, token: "" }, github: { ...state.github, token: "" } },
    keys: JSON.stringify(keys),
  };
}

export const hasKeys = (raw: string) => {
  const k = JSON.parse(raw) as Keys;
  return !!(k.server || k.github || Object.keys(k.providers ?? {}).length);
};

/** Puts the keys back. A state from before they were kept apart still has its own. */
export function joinKeys<S extends WithKeys>(state: S, raw: string | null): S {
  let keys: Keys = {};
  try {
    keys = (JSON.parse(raw || "{}") as Keys) ?? {};
  } catch {
    /* unreadable: ask for them again */
  }
  return {
    ...state,
    providers: state.providers.map((p) => ({ ...p, apiKey: p.apiKey || keys.providers?.[p.id] || "" })),
    server: { ...state.server, token: state.server.token || keys.server || "" },
    github: { ...state.github, token: state.github.token || keys.github || "" },
  };
}

const MARK = "crewbit-sealed:";
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));

/**
 * The same storage, but what is under `names` is encrypted with a key kept
 * elsewhere. What was stored in the open before is still read, and encrypted the
 * next time it is saved. When the key is gone, those entries read as empty.
 */
export function sealedStorage(base: KeyValueStorage, names: string[], master: () => Promise<Uint8Array>, random: (n: number) => Uint8Array): KeyValueStorage {
  const sealed = new Set(names);
  return {
    async getItem(name) {
      const raw = await base.getItem(name);
      if (!raw || !sealed.has(name) || !raw.startsWith(MARK)) return raw;
      const key = await master(); // fails when the safe place can't be opened right now
      try {
        const all = fromHex(raw.slice(MARK.length));
        return bytesToUtf8(xchacha20poly1305(key, all.slice(0, 24), utf8ToBytes(name)).decrypt(all.slice(24)));
      } catch {
        return null;
      }
    },
    async setItem(name, value) {
      if (!sealed.has(name) || !value) return base.setItem(name, value);
      const nonce = random(24);
      const body = xchacha20poly1305(await master(), nonce, utf8ToBytes(name)).encrypt(utf8ToBytes(value));
      return base.setItem(name, MARK + toHex(nonce) + toHex(body));
    },
    ...(base.removeItem && { removeItem: (name: string) => base.removeItem!(name) }),
  };
}
