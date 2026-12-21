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
