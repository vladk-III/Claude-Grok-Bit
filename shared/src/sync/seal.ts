// Locks what is synced, so only the user's own devices can read it: the computer
// program that passes it on, and anyone on the Wi-Fi, see only noise.
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { sha256 } from "@noble/hashes/sha2.js";

export type RandomBytes = (n: number) => Uint8Array;

const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
/** 26 of these letters are more than 128 bits: too many to try. */
export const CODE_LENGTH = 26;

export function newCode(random: RandomBytes): string {
  let out = "";
  // 248 = 8 × 31: higher bytes would make some letters likelier.
  while (out.length < CODE_LENGTH) for (const b of random(32)) if (b < 248 && out.length < CODE_LENGTH) out += LETTERS[b % 31];
  return out;
}

const utf8 = (s: string) => new TextEncoder().encode(s);
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const derive = (code: string, use: string) => sha256(utf8(`crewbit sync 1\n${use}\n${code}`));

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function toBase64(b: Uint8Array): string {
  const parts: string[] = [];
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < b.length ? B64[n & 63] : "=");
    if (out.length > 8192) {
      parts.push(out);
      out = "";
    }
  }
  return parts.join("") + out;
}
const AT = new Uint8Array(128).fill(255);
for (let i = 0; i < 64; i++) AT[B64.charCodeAt(i)] = i;
export function fromBase64(s: string): Uint8Array {
  const end = s.endsWith("==") ? s.length - 2 : s.endsWith("=") ? s.length - 1 : s.length;
  const out = new Uint8Array(Math.floor((end * 3) / 4));
  let bits = 0;
  let have = 0;
  let at = 0;
  for (let i = 0; i < end; i++) {
    const v = AT[s.charCodeAt(i)] ?? 255;
    if (v === 255) throw new Error("Not base64");
    bits = ((bits << 6) | v) & 0xffffff;
    have += 6;
    if (have >= 8) out[at++] = (bits >> (have -= 8)) & 255;
  }
  return out;
}

export interface Seal {
  /** Where the computer keeps this user's things. */
  box: string;
  /** Shown to the computer to be let in; says nothing about the key. */
  door: string;
  /** A part's name, unreadable to others. */
  name(part: string): string;
  close(part: string, text: string): string;
  /** null: not from this user's devices, or damaged. */
  open(name: string, body: string): { part: string; text: string } | null;
}

export function sealWith(code: string, random: RandomBytes): Seal {
  const key = derive(code, "key");
  const names = hex(derive(code, "names"));
  const name = (part: string) => hex(sha256(utf8(`${names}\n${part}`))).slice(0, 32);
  return {
    box: hex(derive(code, "box")).slice(0, 32),
    door: hex(derive(code, "door")).slice(0, 32),
    name,
    close(part, text) {
      const nonce = random(24);
      // Bound to its name, so one part can't be passed off as another.
      const shut = xchacha20poly1305(key, nonce, utf8(name(part))).encrypt(utf8(JSON.stringify({ part, text })));
      const all = new Uint8Array(24 + shut.length);
      all.set(nonce);
      all.set(shut, 24);
      return toBase64(all);
    },
    open(at, body) {
      try {
        const all = fromBase64(body);
        const got = JSON.parse(new TextDecoder().decode(xchacha20poly1305(key, all.subarray(0, 24), utf8(at)).decrypt(all.subarray(24)))) as { part: string; text: string };
        return name(got.part) === at ? got : null;
      } catch {
        return null;
      }
    },
  };
}
