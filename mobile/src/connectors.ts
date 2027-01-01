// The Android/iOS app's connectors: files the user adds, the phone's own calendars,
// connected accounts (email, Google, other apps), and on Android texts and chat apps.
import * as Calendar from "expo-calendar";
import { addEvent, calendarGranted, endOf, eventsIn, startOf } from "./dayEvents";
import * as Crypto from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { Linking, PermissionsAndroid, Platform } from "react-native";
import { fetch as expoFetch } from "expo/fetch";
import {
  GOOGLE_CLIENT,
  OAUTH_REDIRECT,
  RESEARCH_CONFIG_KEY,
  X_KEY,
  accountsHost,
  createAccounts,
  createSkills,
  createResearchTools,
  formatLocal,
  isPerson,
  parseResearchConfig,
  resolveRange,
  signInWithGoogle,
  withResearch,
  type ConnectorId,
  type FetchLike,
  type OAuthDevice,
  type ResearchConfig,
  type ToolHost,
} from "@crewbit/shared";
import { chatMessages } from "../modules/chat-messages";
import { nativeGoogle } from "../modules/google-sign-in";
import { readContacts, searchTexts, smsAvailable } from "../modules/sms-reader";
import { mailConnect } from "../modules/tls-socket";
import { storage } from "./runtime";

export interface StoredFile {
  name: string;
  text: string;
  addedAt: number;
}

const PAGE = 20_000;
const filesDir = () => new Directory(Paths.document, "crewbit-files");

// ---- files ----------------------------------------------------------------

export async function listFiles(): Promise<StoredFile[]> {
  const dir = filesDir();
  if (!dir.exists) return [];
  const out: StoredFile[] = [];
  for (const entry of dir.list()) {
    if (entry instanceof File && entry.name.endsWith(".json")) {
      try {
        out.push(JSON.parse(await entry.text()) as StoredFile);
      } catch {
        /* skip unreadable entries */
      }
    }
  }
  return out.sort((a, b) => b.addedAt - a.addedAt);
}

const safeName = (name: string) => `${name.replace(/[^\w.-]+/g, "_")}.json`;

/** Pick documents and store their text. Returns problems for files that couldn't be added. */
export async function pickAndAddFiles(): Promise<string[]> {
  const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  if (res.canceled) return [];
  const dir = filesDir();
  if (!dir.exists) dir.create({ intermediates: true });
  const problems: string[] = [];
  for (const asset of res.assets) {
    if (asset.mimeType === "application/pdf" || /\.pdf$/i.test(asset.name)) {
      problems.push(`${asset.name}: PDFs can be added in the web app; the phone app reads text files.`);
      continue;
    }
    try {
      const text = await new File(asset.uri).text();
      if (!text.trim() || text.includes("\u0000")) throw new Error("not a text file");
      const f = new File(dir, safeName(asset.name));
      if (f.exists) f.delete();
      f.create();
      f.write(JSON.stringify({ name: asset.name, text, addedAt: Date.now() } satisfies StoredFile));
    } catch {
      problems.push(`${asset.name}: only text-based files (txt, md, csv, json, code) can be added here.`);
    }
  }
  return problems;
}

export function removeFile(name: string) {
  const f = new File(filesDir(), safeName(name));
  if (f.exists) f.delete();
}

async function filesTool(name: string, input: Record<string, unknown>): Promise<string> {
  const files = await listFiles();
  if (name === "files_list") {
    if (files.length === 0) return "The user hasn't added any files yet.";
    return JSON.stringify(files.map((f) => ({ name: f.name, characters: f.text.length })));
  }
  if (name === "files_read") {
    const want = String(input.name).toLowerCase();
    const f = files.find((x) => x.name.toLowerCase() === want) ?? files.find((x) => x.name.toLowerCase().includes(want));
    if (!f) throw new Error(`No file named "${input.name}". Use files_list to see the names.`);
    const offset = Number(input.offset ?? 0);
    const part = f.text.slice(offset, offset + PAGE);
    const more = offset + PAGE < f.text.length;
    return `File: ${f.name} (characters ${offset}-${offset + part.length} of ${f.text.length})\n\n${part}${
      more ? `\n\n[More follows: call files_read with offset ${offset + PAGE}]` : ""
    }`;
  }
  const q = String(input.query).toLowerCase();
  const hits: { file: string; line: number; text: string }[] = [];
  for (const f of files) {
    f.text.split("\n").forEach((line, i) => {
      if (hits.length < 50 && line.toLowerCase().includes(q)) hits.push({ file: f.name, line: i + 1, text: line.trim().slice(0, 300) });
    });
  }
  return hits.length ? JSON.stringify(hits) : `No matches for "${input.query}".`;
}

// ---- calendar -------------------------------------------------------------

export async function requestCalendar(): Promise<boolean> {
  return (await Calendar.requestCalendarPermissions()).granted;
}

async function calendarTool(input: { start?: string; end?: string; query?: string; max?: number }): Promise<string> {
  const { from, to } = resolveRange(input.start, input.end);
  const { calendars, events } = await eventsIn(from, to);
  const names = new Map(calendars.map((c) => [c.id, c.title]));
  const q = input.query?.toLowerCase();
  const rows = events
    .filter((e) => !q || [e.title, e.location, e.notes].some((x) => x?.toLowerCase().includes(q)))
    .map((e) => ({ e, start: startOf(e), end: endOf(e) }))
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .slice(0, input.max ?? 50)
    .map(({ e, start, end }) => ({
      calendar: names.get(e.calendarId) ?? "",
      title: e.title || "(no title)",
      start: formatLocal(start),
      end: formatLocal(end),
      allDay: e.allDay,
      ...(e.location && { location: e.location }),
      ...(e.notes && { notes: e.notes.slice(0, 500) }),
    }));
  return JSON.stringify({ range: { from: formatLocal(from), to: formatLocal(to) }, count: rows.length, events: rows });
}

// ---- texts (Android) ------------------------------------------------------

export const textsSupported = Platform.OS === "android" && smsAvailable;

/** Asks for texts, and for contacts so agents can find them by name. Only the first is needed. */
export async function requestTexts(): Promise<boolean> {
  if (!textsSupported) return false;
  const { READ_SMS, READ_CONTACTS } = PermissionsAndroid.PERMISSIONS;
  const r = await PermissionsAndroid.requestMultiple([READ_SMS, READ_CONTACTS]);
  return r[READ_SMS] === PermissionsAndroid.RESULTS.GRANTED;
}
const granted = (permission: "READ_SMS" | "READ_CONTACTS") =>
  textsSupported ? PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS[permission]) : Promise.resolve(false);

/** The end of a number is the same however it's written: +1 555 010 7788 and (555) 010-7788. */
const ending = (number: string) => number.replace(/\D/g, "").slice(-8);

async function textsTool(input: { person?: string; query?: string; days?: number; max?: number }): Promise<string> {
  const since = Date.now() - (input.days ?? 30) * 24 * 3600 * 1000;
  const contacts = await readContacts();
  const person = input.person?.trim();
  const senders = person
    ? [
        ...contacts.filter((c) => isPerson(c.name, person)).map((c) => ending(c.number)),
        // A number, or a business that texts under its name.
        ...(ending(person).length >= 5 ? [ending(person)] : [person]),
      ].filter(Boolean)
    : null;
  const msgs = await searchTexts((input.query ?? "").split(/\s+/).filter(Boolean), senders, since, input.max ?? 30);
  if (msgs.length === 0) {
    const unknown = person && senders!.length === 1 && !(await granted("READ_CONTACTS"));
    return `No matching text messages.${unknown ? " Thingkin can't see contact names yet; the user can allow that in Settings → Connectors." : ""}`;
  }
  const names = new Map(contacts.map((c) => [ending(c.number), c.name]));
  return JSON.stringify(
    msgs.map((m) => ({
      [m.direction === "sent" ? "to" : "from"]: names.get(ending(m.address ?? "")) ?? m.address,
      date: formatLocal(new Date(m.date)),
      text: m.body,
    })),
  );
}

// ---- WhatsApp and other chat apps (Android) -----------------------------------

async function messagesTool(input: { person?: string; query?: string; app?: string; days?: number; max?: number }): Promise<string> {
  const since = Date.now() - (input.days ?? 30) * 24 * 3600 * 1000;
  const words = (input.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const app = input.app?.toLowerCase();
  const rows = (await chatMessages!.read(since, 5000)).filter(
    (m) =>
      (!input.person || isPerson(m.from, input.person) || isPerson(m.chat, input.person)) &&
      (!app || m.app.toLowerCase().includes(app)) &&
      words.every((w) => m.text.toLowerCase().includes(w)),
  );
  if (rows.length === 0) return "No matching chat messages. Only messages received since the user connected this are kept.";
  return JSON.stringify(
    rows.slice(0, input.max ?? 30).map((m) => ({
      from: m.from,
      app: m.app,
      ...(m.chat && m.chat !== m.from && { chat: m.chat }),
      date: formatLocal(new Date(m.date)),
      text: m.text,
    })),
  );
}

// ---- accounts: email, Google, other apps -----------------------------------------

export const accounts = createAccounts(storage);
export { chatMessages, mailConnect };
export const appFetch = ((url, init) => expoFetch(url, init)) as FetchLike;
/** The skills on this phone: the starters and the user's own (shared/src/skills.ts). */
export const skills = createSkills(storage, appFetch);

/** Signs in through the phone's browser; the website's oauth.html sends the user back here. */
export const oauthDevice: OAuthDevice = {
  fetch: appFetch,
  randomBytes: (n) => Crypto.getRandomBytes(n),
  sha256: async (text) => new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, new TextEncoder().encode(text))),
  redirect: OAUTH_REDIRECT,
  statePrefix: "app",
  authorize: (url, state) =>
    new Promise((resolve, reject) => {
      cancelSignIn();
      const back = Linking.addEventListener("url", (e) => {
        if (!/^(crewbit:\/\/|com\.googleusercontent\.apps\.[\w-]+:\/)oauth/.test(e.url) || !e.url.includes(encodeURIComponent(state))) return;
        back.remove();
        cancelSignIn = () => {};
        resolve(e.url);
      });
      cancelSignIn = () => {
        back.remove();
        reject(new Error("Sign-in was cancelled."));
      };
      Linking.openURL(url).catch(() => cancelSignIn());
    }),
};
/** How "Sign in with Google" works here without any setup; undefined until Thingkin has its own client. */
export const googleVia =
  Platform.OS === "android" && nativeGoogle && GOOGLE_CLIENT.android ? ("android" as const) : Platform.OS === "ios" && GOOGLE_CLIENT.ios ? ("ios" as const) : undefined;
export const googleSignIn = (via: "android" | "ios" | "web") => signInWithGoogle(via, oauthDevice, nativeGoogle);

/** Gives up on a sign-in that was started and never finished. */
export let cancelSignIn = () => {};

// ---- host -----------------------------------------------------------------

/** Readiness is checked asynchronously and cached, since ToolHost.available() is synchronous. */
export interface NativeConnectorState {
  fileCount: number;
  calendar: boolean;
  texts: boolean;
  /** Texts can be found by contact name. */
  contacts: boolean;
  chats: boolean;
}

// ---- web & research (settings stay on this phone, never synced) ---------------

let researchConfig: ResearchConfig = parseResearchConfig(null);
let researchLoaded: Promise<ResearchConfig> | null = null;

export function loadResearchConfig(): Promise<ResearchConfig> {
  researchLoaded ??= Promise.resolve(storage.getItem(RESEARCH_CONFIG_KEY))
    .then((raw) => (researchConfig = parseResearchConfig(raw)))
    .catch(() => researchConfig);
  return researchLoaded;
}

export async function saveResearchConfig(cfg: ResearchConfig): Promise<void> {
  researchConfig = cfg;
  researchLoaded = Promise.resolve(cfg);
  await storage.setItem(RESEARCH_CONFIG_KEY, JSON.stringify(cfg));
}

export const nativeResearch = createResearchTools({
  fetch: appFetch,
  config: loadResearchConfig,
  // The app's web preview runs in a browser, with the browser's limits.
  native: Platform.OS !== "web",
  xMeter: { get: () => storage.getItem(X_KEY), set: (v) => storage.setItem(X_KEY, v) },
});

export function createNativeToolHost(state: NativeConnectorState): ToolHost {
  return withResearch(personalHost(state), nativeResearch);
}

const accountTools = accountsHost(accounts, appFetch, mailConnect, nativeGoogle);

function personalHost(state: NativeConnectorState): ToolHost {
  return {
    ...accountTools,
    available() {
      const ready = new Set<ConnectorId>(accountTools.available());
      if (state.fileCount > 0) ready.add("files");
      if (state.calendar) ready.add("calendar");
      if (state.texts) ready.add("texts");
      if (state.chats) ready.add("messages");
      return [...ready];
    },
    supports: (name) => (name === "calendar_add" ? state.calendar : (accountTools.supports?.(name) ?? true)),
    async run(name, input) {
      const i = input as never;
      if (name.startsWith("files_")) return filesTool(name, i);
      // The phone's own calendars already include the Google ones.
      if (name === "calendar_events" && state.calendar) return calendarTool(i);
      if (name === "calendar_add") return addEvent(i);
      if (name === "texts_search") return textsTool(i);
      if (name === "messages_search") return messagesTool(i);
      return accountTools.run(name, input);
    },
  };
}

export async function readConnectorState(): Promise<NativeConnectorState> {
  const [files, calendar, texts, contacts] = await Promise.all([
    listFiles(),
    calendarGranted(),
    granted("READ_SMS"),
    granted("READ_CONTACTS"),
    accounts.load(),
    skills.load(),
  ]);
  return { fileCount: files.length, calendar, texts, contacts, chats: chatMessages?.isConnected() ?? false };
}
