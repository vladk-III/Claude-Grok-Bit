// Pairing details for the phone cluster's private network (Wi-Fi Direct),
// passed by QR code or typed code, plus the link-quality rating shown for
// each helper. Pure functions so both sides of the pairing agree.

export interface PairingInfo {
  /** Wi-Fi Direct network name, e.g. DIRECT-cb-Crewbit-ABCD. */
  name: string;
  passphrase: string;
  /** The host phone's address on that network (normally 192.168.49.1). */
  host?: string;
}

export const PAIRING_SCHEME = "crewbit-net:1";
export const PRIVATE_NET_PREFIX = "DIRECT-cb-Crewbit-";

/** What the host phone's QR code holds. */
export function encodePairing(p: PairingInfo): string {
  // Hand-rolled (not URLSearchParams): React Native's version is incomplete.
  const parts = [`n=${encodeURIComponent(p.name)}`, `p=${encodeURIComponent(p.passphrase)}`];
  if (p.host) parts.push(`h=${encodeURIComponent(p.host)}`);
  return `${PAIRING_SCHEME}?${parts.join("&")}`;
}

function parseQuery(q: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of q.split("&")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    try {
      out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1).replace(/\+/g, " "));
    } catch {
      /* skip malformed */
    }
  }
  return out;
}

/**
 * Reads a scanned QR payload or a typed code ("ABCD-k3m9x2p7qa").
 * Returns null when the text isn't a Crewbit pairing.
 */
export function decodePairing(text: string): PairingInfo | null {
  const t = text.trim();
  if (t.startsWith(`${PAIRING_SCHEME}?`)) {
    const q = parseQuery(t.slice(PAIRING_SCHEME.length + 1));
    const name = q.n ?? "";
    const passphrase = q.p ?? "";
    const host = q.h || undefined;
    if (!name.startsWith("DIRECT-") || passphrase.length < 8 || passphrase.length > 63) return null;
    if (host && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
    return { name, passphrase, host };
  }
  const m = t.replace(/\s+/g, "").match(/^([A-Za-z]{4})-([A-Za-z0-9]{8,63})$/);
  if (!m) return null;
  return { name: PRIVATE_NET_PREFIX + m[1].toUpperCase(), passphrase: m[2].toLowerCase() };
}

/**
 * Each generated token waits on about two round trips to every helper
 * (send the activations, get the result back), so the round-trip time, not
 * bandwidth, is what makes a cluster feel fast or slow.
 */
export const ROUND_TRIPS_PER_TOKEN = 2;

export function latencyRating(ms: number | null | undefined): { label: string; tone: "good" | "ok" | "bad" } {
  if (ms == null) return { label: "Unreachable", tone: "bad" };
  if (ms < 8) return { label: "Excellent", tone: "good" };
  if (ms < 20) return { label: "Good", tone: "good" };
  if (ms < 50) return { label: "Slow", tone: "ok" };
  return { label: "Very slow", tone: "bad" };
}

/** Network wait added to every token by these helpers, in ms. */
export function tokenOverheadMs(latencies: (number | null | undefined)[]): number {
  return latencies.reduce<number>((sum, ms) => sum + (ms ?? 0) * ROUND_TRIPS_PER_TOKEN, 0);
}

// ── Same Wi-Fi ──────────────────────────────────────────────────────────

/** Pairing over a Wi-Fi network both devices are already on. */
export interface WifiPairing {
  /** The main phone's address. */
  host: string;
  /** Proves the helper saw the code on the main phone's screen. */
  token: string;
}

export const WIFI_PAIRING_SCHEME = "crewbit-wifi:1";

const isIpv4 = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split(".").every((n) => Number(n) <= 255);

export const encodeWifiPairing = (p: WifiPairing) => `${WIFI_PAIRING_SCHEME}?h=${p.host}&t=${p.token}`;

/** Typed alternative to the QR code, e.g. 192.168.1.20-k3m9x2p7qa. */
export const typedWifiPairing = (p: WifiPairing) => `${p.host}-${p.token}`;

export function decodeWifiPairing(text: string): WifiPairing | null {
  const t = text.trim();
  let host = "";
  let token = "";
  if (t.startsWith(`${WIFI_PAIRING_SCHEME}?`)) {
    const q = parseQuery(t.slice(WIFI_PAIRING_SCHEME.length + 1));
    host = q.h ?? "";
    token = q.t ?? "";
  } else {
    const m = t.replace(/\s+/g, "").match(/^([\d.]+)-([A-Za-z0-9]+)$/);
    if (!m) return null;
    host = m[1];
    token = m[2].toLowerCase();
  }
  return isIpv4(host) && /^[a-z0-9]{8,32}$/.test(token) ? { host, token } : null;
}

/** Any code a main phone can show: its own private network, or the shared Wi-Fi. */
export type AnyPairing = { kind: "private"; info: PairingInfo } | { kind: "wifi"; info: WifiPairing };

export function decodeAnyPairing(text: string): AnyPairing | null {
  const wifi = decodeWifiPairing(text);
  if (wifi) return { kind: "wifi", info: wifi };
  const info = decodePairing(text);
  return info ? { kind: "private", info } : null;
}

/** Known helpers at their new addresses, matched by id; null when none moved. */
export function followMoved<W extends { host: string; port: number; id?: string | null }>(
  workers: W[],
  found: { host: string; port: number; id?: string | null }[],
): W[] | null {
  let moved = false;
  const next = workers.map((w) => {
    const now = w.id ? found.find((p) => p.id === w.id) : undefined;
    if (!now || (now.host === w.host && now.port === w.port)) return w;
    moved = true;
    return { ...w, host: now.host, port: now.port };
  });
  return moved ? next : null;
}

/** Whether a model can't sensibly run in `ramMb` of memory (all of it, not just what's free now). */
export function tooBig(modelBytes: number, ramMb: number): boolean {
  return modelBytes / 1e6 > ramMb * 0.7;
}

/**
 * Which helpers can be counted on. One that leaves once may be used again right
 * away; one that keeps leaving, or doesn't take its part, sits out for a while,
 * longer each time. The computer's program has the same rules (helper/src/health.h).
 */
export class HelperHealth {
  private failures = new Map<string, number[]>();
  private until = new Map<string, number>();

  /** `busy`: it accepted the connection but didn't take part, so trying again soon is pointless. */
  failed(helper: string, now: number, busy = false) {
    const recent = [...(this.failures.get(helper) ?? []).filter((t) => now - t <= 60 * 60_000), now];
    this.failures.set(helper, recent);
    const n = recent.length - (busy ? 0 : 1);
    this.until.set(helper, n <= 0 ? 0 : now + Math.min(30, 2 ** Math.min(n, 5)) * 60_000);
  }

  resting(helper: string, now: number): boolean {
    return now < (this.until.get(helper) ?? 0);
  }

  forget() {
    this.failures.clear();
    this.until.clear();
  }
}

/** The helper an engine error is about, as "address:port"; `busy` when it was there but didn't answer. */
export function helperInError(message: string): { endpoint: string; busy: boolean } | null {
  const m = message.match(/helper at (\d{1,3}(?:\.\d{1,3}){3}:\d+)/);
  return m && { endpoint: m[1], busy: /didn't answer/.test(message) };
}
