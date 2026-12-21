// Google Calendar + Gmail, read-only, via Google Identity Services.
//
// The user creates their own OAuth client ID once (see Settings → Connectors);
// sign-in happens in a Google popup and the access token stays in this browser.
// Tokens last about an hour; after that the user taps "Reconnect".
import { formatLocal, resolveRange } from "@crewbit/shared";

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
];

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string }): void;
}
interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type: string; message?: string }) => void;
  }): TokenClient;
  revoke(token: string, done?: () => void): void;
}
declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}

export interface GoogleToken {
  accessToken: string;
  expiresAt: number;
  scopes: string[];
}

const TOKEN_KEY = "crewbit:google-token";
const CLIENT_KEY = "crewbit:google-client-id";

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

export const getClientId = () => read<string>(CLIENT_KEY) ?? "";
export const setClientId = (id: string) => write(CLIENT_KEY, id.trim() || null);
export const getToken = () => read<GoogleToken>(TOKEN_KEY);
export const tokenValid = (t = getToken()) => !!t && t.expiresAt > Date.now() + 60_000;

let gisLoading: Promise<GoogleOAuth2> | null = null;
function loadGis(): Promise<GoogleOAuth2> {
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google.accounts.oauth2);
  gisLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => (window.google?.accounts?.oauth2 ? resolve(window.google.accounts.oauth2) : reject(new Error("Google sign-in failed to load")));
    s.onerror = () => {
      gisLoading = null;
      reject(new Error("Couldn't load Google sign-in. Check your connection or content blocker."));
    };
    document.head.appendChild(s);
  });
  return gisLoading;
}

/** Start loading Google's script early so connect() can open its popup straight from a tap. */
export function preloadGoogle() {
  if (getClientId()) void loadGis().catch(() => {});
}

/**
 * Ask Google for an access token. Must be called from a click/tap handler so
 * the browser allows the popup.
 */
export function connectGoogle(): Promise<GoogleToken> {
  const clientId = getClientId();
  if (!clientId) return Promise.reject(new Error("Add your Google OAuth client ID first."));
  return new Promise((resolve, reject) => {
    const start = (oauth2: GoogleOAuth2) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_SCOPES.join(" "),
        callback: (r) => {
          if (r.error || !r.access_token) {
            reject(new Error(r.error_description || r.error || "Google sign-in failed"));
            return;
          }
          const token: GoogleToken = {
            accessToken: r.access_token,
            expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000,
            scopes: (r.scope ?? "").split(" ").filter(Boolean),
          };
          write(TOKEN_KEY, token);
          resolve(token);
        },
        error_callback: (e) => reject(new Error(e.type === "popup_closed" ? "Sign-in window was closed." : e.message || e.type)),
      });
      client.requestAccessToken({ prompt: getToken() ? "" : "consent" });
    };
    // If the script is already here, open the popup synchronously (keeps the tap's permission).
    if (window.google?.accounts?.oauth2) start(window.google.accounts.oauth2);
    else loadGis().then(start, reject);
  });
}

export async function disconnectGoogle() {
  const t = getToken();
  write(TOKEN_KEY, null);
  if (t) {
    try {
      (await loadGis()).revoke(t.accessToken);
    } catch {
      /* already gone */
    }
  }
}

export const hasScope = (s: string, t = getToken()) => !!t?.scopes.includes(s);

// ---- API calls ------------------------------------------------------------

async function api<T>(url: string): Promise<T> {
  const t = getToken();
  if (!tokenValid(t)) {
    throw new Error("Google sign-in has expired. Ask the user to tap Reconnect in Settings → Connectors.");
  }
  const res = await fetch(url, { headers: { Authorization: `Bearer ${t!.accessToken}` } });
  if (res.status === 401) {
    write(TOKEN_KEY, null);
    throw new Error("Google sign-in has expired. Ask the user to reconnect Google in Settings → Connectors.");
  }
  if (res.status === 403) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`Google refused the request: ${body.error?.message ?? "permission denied"}. The API may need enabling in Google Cloud.`);
  }
  if (!res.ok) throw new Error(`Google API error ${res.status}`);
  return (await res.json()) as T;
}

interface CalEvent {
  summary?: string;
  location?: string;
  description?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

export async function calendarEvents(input: { start?: string; end?: string; query?: string; max?: number }): Promise<string> {
  const { from, to } = resolveRange(input.start, input.end);
  const max = input.max ?? 50;
  const cals = await api<{ items: { id: string; summary: string; selected?: boolean; primary?: boolean }[] }>(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader",
  );
  const shown = cals.items.filter((c) => c.selected || c.primary).slice(0, 10);
  const all: { calendar: string; title: string; start: string; end: string; allDay: boolean; location?: string; notes?: string; t: number }[] = [];
  await Promise.all(
    shown.map(async (cal) => {
      const params = new URLSearchParams({
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: String(max),
      });
      if (input.query) params.set("q", input.query);
      const res = await api<{ items: CalEvent[] }>(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${params}`,
      );
      for (const e of res.items ?? []) {
        if (e.status === "cancelled") continue;
        const allDay = !!e.start?.date && !e.start?.dateTime;
        const s = new Date(e.start?.dateTime ?? `${e.start?.date}T00:00`);
        const en = new Date(e.end?.dateTime ?? `${e.end?.date}T00:00`);
        all.push({
          calendar: cal.summary,
          title: e.summary ?? "(no title)",
          start: allDay ? (e.start!.date as string) : formatLocal(s),
          end: allDay ? (e.end?.date as string) : formatLocal(en),
          allDay,
          ...(e.location && { location: e.location }),
          ...(e.description && { notes: e.description.slice(0, 500) }),
          t: s.getTime(),
        });
      }
    }),
  );
  all.sort((a, b) => a.t - b.t);
  const events = all.slice(0, max).map(({ t: _t, ...e }) => e);
  return JSON.stringify({ range: { from: formatLocal(from), to: formatLocal(to) }, count: events.length, events });
}

interface GmailHeader {
  name: string;
  value: string;
}
interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
  headers?: GmailHeader[];
}
interface GmailMessage {
  id: string;
  snippet?: string;
  internalDate?: string;
  labelIds?: string[];
  payload?: GmailPart;
}

const header = (m: GmailMessage, name: string) =>
  m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

export async function gmailSearch(input: { query: string; max?: number }): Promise<string> {
  const params = new URLSearchParams({ maxResults: String(input.max ?? 10) });
  if (input.query) params.set("q", input.query);
  const list = await api<{ messages?: { id: string }[] }>(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${params}`);
  const msgs = await Promise.all(
    (list.messages ?? []).map((m) =>
      api<GmailMessage>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
      ),
    ),
  );
  if (msgs.length === 0) return `No emails match "${input.query}".`;
  return JSON.stringify(
    msgs.map((m) => ({
      id: m.id,
      from: header(m, "From"),
      subject: header(m, "Subject"),
      date: m.internalDate ? formatLocal(new Date(Number(m.internalDate))) : header(m, "Date"),
      unread: m.labelIds?.includes("UNREAD") ?? false,
      snippet: m.snippet,
    })),
  );
}

export async function gmailRead(input: { id: string }): Promise<string> {
  const m = await api<GmailMessage>(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(input.id)}?format=full`);
  const body = extractBody(m.payload) || m.snippet || "";
  return [
    `From: ${header(m, "From")}`,
    `To: ${header(m, "To")}`,
    `Date: ${m.internalDate ? formatLocal(new Date(Number(m.internalDate))) : header(m, "Date")}`,
    `Subject: ${header(m, "Subject")}`,
    "",
    body.trim(),
  ].join("\n");
}

function decode(data: string): string {
  const bin = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Prefer the plain-text part; fall back to HTML with tags stripped. */
function extractBody(part: GmailPart | undefined): string {
  if (!part) return "";
  const find = (p: GmailPart, type: string): string | null => {
    if (p.mimeType === type && p.body?.data) return decode(p.body.data);
    for (const c of p.parts ?? []) {
      const r = find(c, type);
      if (r) return r;
    }
    return null;
  };
  const plain = find(part, "text/plain");
  if (plain) return plain;
  const html = find(part, "text/html");
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style").forEach((n) => n.remove());
  return (doc.body.textContent ?? "").replace(/\n\s*\n\s*\n+/g, "\n\n");
}
