// The Android/iOS app's connectors: files the user adds, the phone's own
// calendars, and (Android only) text messages. All read-only.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Calendar from "expo-calendar";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { PermissionsAndroid, Platform } from "react-native";
import { fetch as expoFetch } from "expo/fetch";
import {
  RESEARCH_CONFIG_KEY,
  createResearchTools,
  formatLocal,
  parseResearchConfig,
  resolveRange,
  withResearch,
  type ConnectorId,
  type FetchLike,
  type ResearchConfig,
  type ToolHost,
} from "@crewbit/shared";
import { searchTexts, smsAvailable } from "../modules/sms-reader";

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
export async function calendarGranted(): Promise<boolean> {
  try {
    return (await Calendar.getCalendarPermissions()).granted;
  } catch {
    return false;
  }
}

async function calendarTool(input: { start?: string; end?: string; query?: string; max?: number }): Promise<string> {
  const { from, to } = resolveRange(input.start, input.end);
  const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const events = await Calendar.listEvents(calendars, from, to);
  const names = new Map(calendars.map((c) => [c.id, c.title]));
  const q = input.query?.toLowerCase();
  const rows = events
    .filter((e) => !q || [e.title, e.location, e.notes].some((x) => x?.toLowerCase().includes(q)))
    .map((e) => ({ e, start: new Date(e.startDate), end: new Date(e.endDate) }))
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

export async function requestTexts(): Promise<boolean> {
  if (!textsSupported) return false;
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS, {
    title: "Let Crewbit read your texts?",
    message: "Agents you allow can search your text messages to answer your questions. Crewbit never sends or deletes texts.",
    buttonPositive: "Allow",
    buttonNegative: "Not now",
  });
  return r === PermissionsAndroid.RESULTS.GRANTED;
}
export async function textsGranted(): Promise<boolean> {
  if (!textsSupported) return false;
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS);
}

async function textsTool(input: { query?: string; days?: number; max?: number }): Promise<string> {
  const since = Date.now() - (input.days ?? 30) * 24 * 3600 * 1000;
  const msgs = await searchTexts(input.query?.trim() || null, since, input.max ?? 30);
  if (msgs.length === 0) return "No matching text messages.";
  return JSON.stringify(
    msgs.map((m) => ({ [m.direction === "sent" ? "to" : "from"]: m.address, date: formatLocal(new Date(m.date)), text: m.body })),
  );
}

// ---- host -----------------------------------------------------------------

/** Readiness is checked asynchronously and cached, since ToolHost.available() is synchronous. */
export interface NativeConnectorState {
  fileCount: number;
  calendar: boolean;
  texts: boolean;
}

// ---- web & research (settings stay on this phone, never synced) ---------------

let researchConfig: ResearchConfig = parseResearchConfig(null);
let researchLoaded: Promise<ResearchConfig> | null = null;

export function loadResearchConfig(): Promise<ResearchConfig> {
  researchLoaded ??= AsyncStorage.getItem(RESEARCH_CONFIG_KEY)
    .then((raw) => (researchConfig = parseResearchConfig(raw)))
    .catch(() => researchConfig);
  return researchLoaded;
}

export async function saveResearchConfig(cfg: ResearchConfig): Promise<void> {
  researchConfig = cfg;
  researchLoaded = Promise.resolve(cfg);
  await AsyncStorage.setItem(RESEARCH_CONFIG_KEY, JSON.stringify(cfg));
}

const nativeResearch = createResearchTools({
  fetch: ((url, init) => expoFetch(url, init)) as FetchLike,
  config: loadResearchConfig,
  // The app's web preview runs in a browser, with the browser's limits.
  native: Platform.OS !== "web",
});

export function createNativeToolHost(state: NativeConnectorState): ToolHost {
  return withResearch(personalHost(state), nativeResearch);
}

function personalHost(state: NativeConnectorState): ToolHost {
  return {
    available() {
      const ready: ConnectorId[] = [];
      if (state.fileCount > 0) ready.push("files");
      if (state.calendar) ready.push("calendar");
      if (state.texts) ready.push("texts");
      return ready;
    },
    async run(name, input) {
      const i = input as never;
      if (name.startsWith("files_")) return filesTool(name, i);
      if (name === "calendar_events") return calendarTool(i);
      if (name === "texts_search") return textsTool(i);
      throw new Error(`${name} isn't available in the phone app.`);
    },
  };
}

export async function readConnectorState(): Promise<NativeConnectorState> {
  const [files, calendar, texts] = await Promise.all([listFiles(), calendarGranted(), textsGranted()]);
  return { fileCount: files.length, calendar, texts };
}
