// Google account: Gmail, Calendar and Drive (Docs, Sheets, Slides), through the
// user's own private Google sign-in client. Tokens stay on the device.
import { formatLocal, resolveRange } from "./connectors";
import type { FetchLike } from "./engine/adapter";
import { buildMessage, type EmailSearch, type OutgoingEmail } from "./mail";
import { isFresh, refresh, signIn, SignInExpired, type OAuthClient, type OAuthDevice, type OAuthTokens } from "./oauth";
import { htmlToText } from "./research";

const S = "https://www.googleapis.com/auth/";
export const GOOGLE_SCOPES = {
  calendar: `${S}calendar.readonly`,
  gmail: `${S}gmail.readonly`,
  send: `${S}gmail.send`,
  drive: `${S}drive.readonly`,
};

/**
 * Google's one-page setup for personal use: it makes the project, switches the
 * services on and creates the sign-in client, with no app review.
 */
export const GOOGLE_SETUP_URL =
  "https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=web&isAgent=true";

export interface GoogleAccount {
  clientId: string;
  clientSecret: string;
  tokens?: OAuthTokens;
  /** Set when Google ended the sign-in. */
  expired?: boolean;
}

/** Reads the client's ID and secret from the file Google offers, or from pasted text. */
export function parseGoogleClient(text: string): { clientId: string; clientSecret: string } | null {
  const clientId = text.match(/[\w-]+\.apps\.googleusercontent\.com/)?.[0];
  const clientSecret = text.match(/GOCSPX-[\w-]+/)?.[0] ?? text.match(/"client_secret"\s*:\s*"([^"]+)"/)?.[1];
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

const clientOf = (a: GoogleAccount): OAuthClient => ({
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  clientId: a.clientId,
  clientSecret: a.clientSecret,
  scope: Object.values(GOOGLE_SCOPES).join(" "),
  // Offline access is what keeps the user signed in for longer than an hour.
  params: { access_type: "offline", prompt: "consent" },
});

export async function signInToGoogle(device: OAuthDevice, account: GoogleAccount): Promise<GoogleAccount> {
  return { ...account, tokens: await signIn(device, clientOf(account)), expired: false };
}

export const googleCan = (a: GoogleAccount | null, what: keyof typeof GOOGLE_SCOPES) =>
  !!a?.tokens?.scope.split(" ").includes(GOOGLE_SCOPES[what]);

export interface GoogleStore {
  get(): GoogleAccount | null;
  set(a: GoogleAccount): Promise<void>;
}

export const GOOGLE_TOOLS = ["calendar_events", "email_search", "email_read", "email_send", "drive_search", "drive_read"] as const;

/** Runs the Google versions of the calendar, email and Drive tools. */
export function createGoogleTools(fetchImpl: FetchLike, store: GoogleStore) {
  let renewing: Promise<OAuthTokens> | null = null;

  const accessToken = async (): Promise<string> => {
    const a = store.get();
    if (!a?.tokens) throw new Error("Google isn't connected. The user can connect it in Settings → Connectors.");
    if (isFresh(a.tokens)) return a.tokens.accessToken;
    const again = "The Google sign-in has ended. Ask the user to tap Sign in again in Settings → Connectors.";
    if (!a.tokens.refreshToken) {
      await store.set({ ...a, expired: true });
      throw new Error(again);
    }
    renewing ??= refresh(fetchImpl, clientOf(a), a.tokens).finally(() => (renewing = null));
    try {
      const tokens = await renewing;
      await store.set({ ...a, tokens, expired: false });
      return tokens.accessToken;
    } catch (err) {
      if (!(err instanceof SignInExpired)) throw err;
      await store.set({ ...a, expired: true });
      throw new Error(again);
    }
  };

  const request = async (url: string, init: { method?: string; body?: string } = {}) => {
    const res = await fetchImpl(url, {
      ...init,
      headers: { Authorization: `Bearer ${await accessToken()}`, ...(init.body && { "Content-Type": "application/json" }) },
    });
    if (res.ok) return res;
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`Google refused the request (${res.status}): ${body.error?.message ?? "no reason given"}`);
  };
  const api = async <T>(url: string) => (await (await request(url)).json()) as T;

  const tools: Record<(typeof GOOGLE_TOOLS)[number], (input: never) => Promise<string>> = {
    async calendar_events(input: { start?: string; end?: string; query?: string; max?: number }) {
      const { from, to } = resolveRange(input.start, input.end);
      const max = input.max ?? 50;
      const list = await api<{ items: { id: string; summary: string; selected?: boolean; primary?: boolean }[] }>(
        "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader",
      );
      const all: { t: number; row: Record<string, unknown> }[] = [];
      await Promise.all(
        list.items
          .filter((c) => c.selected || c.primary)
          .slice(0, 10)
          .map(async (cal) => {
            const q = query({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: String(max), q: input.query });
            const res = await api<{ items?: CalEvent[] }>(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${q}`);
            for (const e of res.items ?? []) {
              if (e.status === "cancelled") continue;
              const allDay = !e.start?.dateTime;
              const start = new Date(e.start?.dateTime ?? `${e.start?.date}T00:00`);
              all.push({
                t: start.getTime(),
                row: {
                  calendar: cal.summary,
                  title: e.summary ?? "(no title)",
                  start: allDay ? e.start?.date : formatLocal(start),
                  end: allDay ? e.end?.date : formatLocal(new Date(e.end?.dateTime ?? start)),
                  allDay,
                  ...(e.location && { location: e.location }),
                  ...(e.description && { notes: e.description.slice(0, 500) }),
                },
              });
            }
          }),
      );
      const events = all.sort((a, b) => a.t - b.t).slice(0, max).map((e) => e.row);
      return JSON.stringify({ range: { from: formatLocal(from), to: formatLocal(to) }, count: events.length, events });
    },

    async email_search(input: EmailSearch) {
      const list = await api<{ messages?: { id: string }[] }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages?${query({ maxResults: String(input.max ?? 10), q: gmailQuery(input) })}`,
      );
      const found = await Promise.all(
        (list.messages ?? []).map((m) =>
          api<GmailMessage>(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
          ),
        ),
      );
      if (found.length === 0) return "No emails match.";
      return JSON.stringify(
        found.map((m) => ({
          id: m.id,
          from: header(m, "From"),
          subject: header(m, "Subject"),
          date: formatLocal(new Date(Number(m.internalDate))),
          unread: m.labelIds?.includes("UNREAD") ?? false,
          snippet: htmlToText(m.snippet ?? "").text,
        })),
      );
    },

    async email_read(input: { id: string }) {
      const m = await api<GmailMessage>(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(input.id)}?format=full`);
      const plain = partOf(m.payload, "text/plain");
      const body = plain ?? htmlToText(partOf(m.payload, "text/html") ?? "").text;
      return [
        `From: ${header(m, "From")}`,
        `To: ${header(m, "To")}`,
        `Date: ${formatLocal(new Date(Number(m.internalDate)))}`,
        `Subject: ${header(m, "Subject")}`,
        "",
        (body || m.snippet || "").trim(),
      ].join("\n");
    },

    async email_send(input: OutgoingEmail) {
      const raw = btoa(buildMessage(input)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      await request("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", body: JSON.stringify({ raw }) });
      return `Sent to ${input.to}.`;
    },

    async drive_search(input: { query?: string; max?: number }) {
      const words = (input.query ?? "").split(/\s+/).filter(Boolean).map((w) => w.replace(/[\\']/g, "\\$&"));
      const q = ["trashed = false", "mimeType != 'application/vnd.google-apps.folder'", ...words.map((w) => `(name contains '${w}' or fullText contains '${w}')`)].join(" and ");
      // Drive can't sort searches in the text of files, so those come by relevance.
      const res = await api<{ files?: DriveFile[] }>(
        `https://www.googleapis.com/drive/v3/files?${query({
          q,
          pageSize: String(input.max ?? 10),
          fields: "files(id,name,mimeType,modifiedTime)",
          orderBy: words.length === 0 ? "modifiedTime desc" : undefined,
        })}`,
      );
      if (!res.files?.length) return "No files match.";
      return JSON.stringify(res.files.map((f) => ({ id: f.id, name: f.name, type: typeName(f.mimeType), date: formatLocal(new Date(f.modifiedTime)) })));
    },

    async drive_read(input: { id: string; offset?: number }) {
      const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(input.id)}`;
      const f = await api<DriveFile>(`${base}?fields=id,name,mimeType,modifiedTime`);
      const google = f.mimeType.startsWith("application/vnd.google-apps.");
      if (!google && !/^text\/|json|xml|csv/.test(f.mimeType)) {
        throw new Error(`${f.name} is a ${typeName(f.mimeType)} file; only Google Docs, Sheets, Slides and text files can be read.`);
      }
      const as = f.mimeType.endsWith("spreadsheet") ? "text/csv" : "text/plain";
      const text = await (await request(google ? `${base}/export?${query({ mimeType: as })}` : `${base}?alt=media`)).text();
      const offset = input.offset ?? 0;
      const more = offset + PAGE < text.length;
      return `File: ${f.name} (${typeName(f.mimeType)}, changed ${formatLocal(new Date(f.modifiedTime))})\n\n${text.slice(offset, offset + PAGE)}${
        more ? `\n\n[More follows: call drive_read with offset ${offset + PAGE}]` : ""
      }`;
    },
  };
  return (name: string, input: unknown) => tools[name as (typeof GOOGLE_TOOLS)[number]](input as never);
}

const PAGE = 20_000;
interface CalEvent {
  summary?: string;
  location?: string;
  description?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}
interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
  headers?: { name: string; value: string }[];
}
interface GmailMessage {
  id: string;
  snippet?: string;
  internalDate?: string;
  labelIds?: string[];
  payload?: GmailPart;
}
interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
}

const query = (p: Record<string, string | undefined>) =>
  Object.entries(p)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
    .join("&");
const header = (m: GmailMessage, name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
const typeName = (mime: string) =>
  ({ document: "Google Doc", spreadsheet: "Google Sheet", presentation: "Google Slides" })[mime.split("google-apps.")[1] ?? ""] ?? mime.split("/").pop()!;

function partOf(part: GmailPart | undefined, type: string): string | null {
  if (!part) return null;
  if (part.mimeType === type && part.body?.data) return utf8(atob(part.body.data.replace(/-/g, "+").replace(/_/g, "/")));
  for (const p of part.parts ?? []) {
    const found = partOf(p, type);
    if (found !== null) return found;
  }
  return null;
}
const utf8 = (bytes: string) => new TextDecoder().decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)));

/** Gmail's search language, which its IMAP server understands too. */
export function gmailQuery(s: EmailSearch): string {
  const quote = (t: string) => t.replace(/["{}()\\\r\n]/g, " ").trim();
  return [
    s.from && `from:(${quote(s.from)})`,
    s.query && quote(s.query),
    s.days && `newer_than:${s.days}d`,
    s.unread && "is:unread",
    !s.from && !s.query && "in:inbox",
  ]
    .filter(Boolean)
    .join(" ");
}
