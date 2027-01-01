// Which addresses are on the user's own devices and network.

/** The host of an address, in small letters, without the brackets of IPv6. */
export function hostOf(url: string): string {
  const at = url.match(/^[a-z][a-z0-9+.-]*:\/\/(?:[^/?#]*@)?(\[[^\]]*\]|[^/:?#]*)/i)?.[1] ?? "";
  return at.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

/** This device, the home network, or a private network such as Tailscale's. */
export function isLocalHost(host: string): boolean {
  if (host.includes(":")) return /^(::1?$|f[cd]|fe[89ab]|::ffff:)/.test(host);
  // A name ending in a number is an address, however it is written: 127.1, 0x7f.1.
  const parts = host.split(".");
  if (/^(\d+|0x[0-9a-f]*)$/.test(parts[parts.length - 1])) {
    if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || parts.some((p) => p.length > 1 && p.startsWith("0"))) return true;
    const [a, b] = parts.map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) || (a === 100 && b >= 64 && b < 128);
  }
  return !host.includes(".") || /\.(localhost|local|internal|lan|home|home\.arpa)$/.test(host);
}

/** Why a key may not be sent there, or null. Without https, everyone on the way can read it. */
export function keyInTheOpen(url: string): string | null {
  return /^http:\/\//i.test(url.trim()) && !isLocalHost(hostOf(url.trim()))
    ? `Your key wasn't sent: ${hostOf(url.trim())} is on the internet and its address starts with http://, so others could read the key on the way. Change the address to https://.`
    : null;
}

const APP = "AssistantApp/1.0";
/** Says that an app is asking, without naming anybody: Wikimedia refuses requests that don't. Browsers don't let a page say it in the usual header. */
export const appHeaders = (): Record<string, string> => (typeof document === "undefined" ? { "User-Agent": APP, "Api-User-Agent": APP } : {});
/** The same for Wikimedia, which has a header of its own for browsers. */
export const wikiHeaders = (): Record<string, string> => ({ "Api-User-Agent": APP, ...appHeaders() });
