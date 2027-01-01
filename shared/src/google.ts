// Google account: Gmail, Calendar and Drive (Docs, Sheets, Slides), through the
// user's own private Google sign-in client. Tokens stay on the device.
import { formatLocal, resolveRange } from "./connectors";
import type { FetchLike } from "./engine/adapter";
import { buildMessage, type EmailSearch, type OutgoingEmail } from "./mail";
import client from "./google-client.json";
import { isFresh, refresh, signIn, signInForToken, SignInExpired, type OAuthClient, type OAuthDevice, type OAuthTokens } from "./oauth";
import { htmlToText } from "./research";

const S = "https://www.googleapis.com/auth/";
export const GOOGLE_SCOPES = {
  calendar: `${S}calendar.readonly`,
  gmail: `${S}gmail.readonly`,
  send: `${S}gmail.send`,
  drive: `${S}drive.readonly`,
  docs: `${S}documents`,
};

/**
 * Thingkin's own sign-in clients, so people only tap "Sign in with Google". The IDs
 * are public; docs/google-sign-in.md says how to make them. Until they're filled in,
 * everyone uses a private client of their own.
 */
export const GOOGLE_CLIENT: { android: boolean; ios: string; web: string } = client;

/** Where an iOS client's sign-in returns to: its ID backwards, which only this app opens. */
export const iosRedirect = (clientId: string) => `${clientId.split(".").reverse().join(".")}:/oauth`;

/**
 * Google's one-page setup for personal use: it makes the project, switches the
 * services on and creates the sign-in client, with no app review.
 */
export const GOOGLE_SETUP_URL =
  "https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=web&isAgent=true";

export interface GoogleAccount {
  clientId: string;
  clientSecret: string;
  /** Thingkin's own client was used: no ID or secret of the user's. */
  via?: "android" | "ios" | "web";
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
  clientSecret: a.clientSecret || undefined,
  scope: Object.values(GOOGLE_SCOPES).join(" "),
  // Offline access is what keeps the user signed in for longer than an hour.
  params: { access_type: "offline", prompt: "consent" },
});

export async function signInToGoogle(device: OAuthDevice, account: GoogleAccount): Promise<GoogleAccount> {
  return { ...account, tokens: await signIn(device, clientOf(account)), expired: false };
}

/** Gets a Google token from the phone itself. Without `ask` it fails rather than showing anything. */
export type NativeGoogle = (scopes: string[], ask: boolean, staleToken?: string) => Promise<{ accessToken: string; scope: string }>;
/** Android renews tokens itself and doesn't say when they end, so ask it again often. */
const NATIVE_TOKEN_MS = 5 * 60_000;

/** "Sign in with Google" with Thingkin's own client. */
export async function signInWithGoogle(via: "android" | "ios" | "web", device: OAuthDevice, native?: NativeGoogle): Promise<GoogleAccount> {
  const account: GoogleAccount = { clientId: via === "android" ? "" : GOOGLE_CLIENT[via], clientSecret: "", via, expired: false };
  if (via === "android") {
    const t = await native!(Object.values(GOOGLE_SCOPES), true);
    return { ...account, tokens: { ...t, expiresAt: Date.now() + NATIVE_TOKEN_MS } };
  }
  const tokens = via === "ios" ? await signIn({ ...device, redirect: iosRedirect(account.clientId) }, clientOf(account)) : await signInForToken(device, clientOf(account));
  return { ...account, tokens };
}

export const googleCan = (a: GoogleAccount | null, what: keyof typeof GOOGLE_SCOPES) =>
  !!a?.tokens?.scope.split(" ").includes(GOOGLE_SCOPES[what]);

export interface GoogleStore {
  get(): GoogleAccount | null;
  set(a: GoogleAccount): Promise<void>;
}

export const GOOGLE_TOOLS = ["calendar_events", "email_search", "email_read", "email_send", "drive_search", "drive_read", "docs_create", "docs_append", "docs_replace"] as const;

/** Runs the Google versions of the calendar, email and Drive tools. */
export function createGoogleTools(fetchImpl: FetchLike, store: GoogleStore, native?: NativeGoogle) {
  let renewing: Promise<OAuthTokens> | null = null;

  const accessToken = async (refused = false): Promise<string> => {
    const a = store.get();
    if (!a?.tokens) throw new Error("Google isn't connected. The user can connect it in Settings → Connectors.");
    if (a.via === "android" ? a.tokens.expiresAt > Date.now() : isFresh(a.tokens)) return a.tokens.accessToken;
    const again = "The Google sign-in has ended. Ask the user to tap Sign in again in Settings → Connectors.";
    if (a.via === "android" && native) {
      try {
        const t = await native(Object.values(GOOGLE_SCOPES), false, refused ? a.tokens.accessToken : undefined);
        await store.set({ ...a, tokens: { ...t, expiresAt: Date.now() + NATIVE_TOKEN_MS }, expired: false });
        return t.accessToken;
      } catch (err) {
        if ((err as { code?: string }).code !== "ERR_GOOGLE_SIGN_IN_NEEDED") throw err;
        await store.set({ ...a, expired: true });
        throw new Error(again);
      }
    }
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
    const go = async (refused = false) =>
      fetchImpl(url, {
        ...init,
        headers: { Authorization: `Bearer ${await accessToken(refused)}`, ...(init.body && { "Content-Type": "application/json" }) },
      });
    let res = await go();
    const a = store.get();
    if (res.status === 401 && a?.via === "android" && a.tokens) {
      await store.set({ ...a, tokens: { ...a.tokens, expiresAt: 0 } });
      res = await go(true);
    }
    if (res.ok) return res;
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`Google refused the request (${res.status}): ${body.error?.message ?? "no reason given"}`);
  };
  const post = async <T>(url: string, body: unknown) => (await (await request(url, { method: "POST", body: JSON.stringify(body) })).json()) as T;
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

    async docs_create(input: { title: string; content?: string }) {
      const doc = await post<{ documentId: string }>(DOCS, { title: input.title });
      if (input.content?.trim()) await post(`${DOCS}/${doc.documentId}:batchUpdate`, { requests: docRequests(input.content, 1) });
      return `Created "${input.title}": https://docs.google.com/document/d/${doc.documentId}/edit`;
    },

    async docs_append(input: { id: string; content: string }) {
      const url = `${DOCS}/${encodeURIComponent(input.id)}`;
      const doc = await api<{ title: string; body: { content: { endIndex: number }[] } }>(`${url}?fields=title,body.content.endIndex`);
      const end = doc.body.content[doc.body.content.length - 1].endIndex - 1;
      // An empty document ends at 2, before its one line break.
      await post(`${url}:batchUpdate`, { requests: docRequests(input.content, end, end > 1) });
      return `Added to "${doc.title}": https://docs.google.com/document/d/${input.id}/edit`;
    },

    async docs_replace(input: { id: string; find: string; replace: string }) {
      const res = await post<{ replies?: { replaceAllText?: { occurrencesChanged?: number } }[] }>(`${DOCS}/${encodeURIComponent(input.id)}:batchUpdate`, {
        requests: [{ replaceAllText: { containsText: { text: input.find, matchCase: true }, replaceText: input.replace } }],
      });
      const n = res.replies?.[0]?.replaceAllText?.occurrencesChanged ?? 0;
      if (n === 0) throw new Error("That text isn't in the document. Read it again and copy the text exactly, within one paragraph.");
      return `Changed ${n} ${n === 1 ? "place" : "places"}: https://docs.google.com/document/d/${input.id}/edit`;
    },
  };
  return {
    run: (name: string, input: unknown) => tools[name as (typeof GOOGLE_TOOLS)[number]](input as never),
    /** The real name of the document a change is for, so the user isn't shown what a model calls it. */
    async docTitle(id: string): Promise<string> {
      return (await api<{ title: string }>(`${DOCS}/${encodeURIComponent(id)}?fields=title`)).title;
    },
  };
}

const DOCS = "https://docs.googleapis.com/v1/documents";

/**
 * Turns light Markdown (headings, bullets, numbers, bold) into Google Docs edits that
 * put it at `at`. Everything gets its own style, or it would copy the text before it.
 */
export function docRequests(markdown: string, at: number, onNewLine = false): unknown[] {
  const requests: unknown[] = [];
  let text = onNewLine ? "\n" : "";
  const bold: [number, number][] = [];
  const paragraphs: { from: number; to: number; style: string; list?: "bullet" | "number" }[] = [];
  for (const raw of markdown.replace(/\r/g, "").replace(/\t/g, "  ").trim().split("\n")) {
    const heading = raw.match(/^(#{1,6})\s+(.*)$/);
    const item = raw.match(/^\s*([-*•]|\d+[.)])\s+(.*)$/);
    const line = heading?.[2] ?? item?.[2] ?? raw;
    const from = text.length;
    line.split(/\*\*(.+?)\*\*/g).forEach((piece, i) => {
      if (i % 2 === 1) bold.push([text.length, text.length + piece.length]);
      text += piece;
    });
    text += "\n";
    const list = !item ? undefined : /\d/.test(item[1]) ? "number" : "bullet";
    paragraphs.push({ from, to: text.length, style: heading ? `HEADING_${Math.min(heading[1].length, 3)}` : "NORMAL_TEXT", list });
  }
  text = text.replace(/\n$/, ""); // the document's own line break ends the last line
  const range = (from: number, to: number) => ({ startIndex: at + from, endIndex: at + Math.min(to, text.length) });
  const start = onNewLine ? 1 : 0;
  requests.push({ insertText: { location: { index: at }, text } });
  if (text.length > start) {
    requests.push({ updateTextStyle: { range: range(start, text.length), textStyle: {}, fields: "bold,italic,underline,link" } });
    requests.push({ deleteParagraphBullets: { range: range(start, text.length) } });
  }
  for (const p of paragraphs) if (p.to - 1 > p.from) requests.push({ updateParagraphStyle: { range: range(p.from, p.to), paragraphStyle: { namedStyleType: p.style }, fields: "namedStyleType" } });
  for (const [from, to] of bold) requests.push({ updateTextStyle: { range: range(from, to), textStyle: { bold: true }, fields: "bold" } });
  // Lists last: neighbouring lines of one kind become one list.
  for (let i = 0; i < paragraphs.length; i++) {
    const kind = paragraphs[i].list;
    if (!kind) continue;
    const from = paragraphs[i].from;
    while (paragraphs[i + 1]?.list === kind) i++;
    requests.push({
      createParagraphBullets: { range: range(from, paragraphs[i].to), bulletPreset: kind === "bullet" ? "BULLET_DISC_CIRCLE_SQUARE" : "NUMBERED_DECIMAL_ALPHA_ROMAN" },
    });
  }
  return requests;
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
