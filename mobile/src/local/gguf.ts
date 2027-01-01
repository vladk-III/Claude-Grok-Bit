// On-device GGUF models for the Android app: Hugging Face search, downloads,
// the list of downloaded models, and the LocalRuntime the engine calls.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FS from "expo-file-system/legacy";
import { Platform } from "react-native";
import { HERE, LaneDesk, needMb, planLanes, thinkSplitter, type Lane, type LocalRuntime, type Sharing } from "@crewbit/shared";
import { llama, PICTURE_MARK, SLOTS } from "../../modules/llama-cluster";
import { devicesOf, helpersFor, laneKey, noteLostHelper, splitSummary, useLane, type ClusterWorker } from "./cluster";
import { noteSpeed, withSpeeds } from "./speed";

const HF = "https://huggingface.co";
const REGISTRY_KEY = "crewbit:gguf-models";
export const LOCAL_PROVIDER_ID = "local";
const CONTEXT_SIZE = 4096;

export interface GgufModel {
  /** File name; also the agent's model id. */
  file: string;
  repo: string;
  /** With the vision file, if it has one. */
  sizeBytes: number;
  downloadedAt: number;
  /** The file it needs to see pictures. */
  eyes?: string;
}

export interface GgufChoice {
  repo: string;
  file: string;
  sizeBytes: number;
  note?: string;
  /** The file it needs to see pictures, kept under a name of its own. */
  eyes?: { file: string; sizeBytes: number; as: string };
}

/** Describes pictures to the crew's other models, and can chat too. */
export const PICTURE_READER: GgufChoice = {
  repo: "Qwen/Qwen3-VL-2B-Instruct-GGUF",
  file: "Qwen3VL-2B-Instruct-Q4_K_M.gguf",
  sizeBytes: 1107409952,
  eyes: { file: "mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf", sizeBytes: 445053216, as: "mmproj-Qwen3VL-2B-Instruct-Q4_K_M.gguf" },
  note: "Lets your Things see pictures, on this phone",
};

const modelsDir = () => `${FS.documentDirectory}models/`;
export const modelPath = (file: string) => `${modelsDir()}${file}`;
/** The native engine wants a plain filesystem path, not a file:// URI. */
const nativePath = (file: string) => modelPath(file).replace(/^file:\/\//, "");

export async function downloadedGguf(): Promise<GgufModel[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(REGISTRY_KEY)) ?? "[]") as GgufModel[];
  } catch {
    return [];
  }
}
async function saveRegistry(list: GgufModel[]) {
  await AsyncStorage.setItem(REGISTRY_KEY, JSON.stringify(list));
}

export async function freeDiskBytes(): Promise<number | null> {
  try {
    return await FS.getFreeDiskStorageAsync();
  } catch {
    return null;
  }
}

/** GGUF chat models on the Hub, most downloaded first. */
export async function searchGguf(query: string): Promise<{ repo: string; downloads: number }[]> {
  const params = new URLSearchParams({ filter: "gguf", pipeline_tag: "text-generation", sort: "downloads", limit: "25" });
  if (query.trim()) params.set("search", query.trim());
  const res = await fetch(`${HF}/api/models?${params}`);
  if (!res.ok) throw new Error(`Hugging Face search failed (${res.status})`);
  const items = (await res.json()) as { id: string; downloads?: number; gated?: unknown }[];
  return items.filter((m) => !m.gated).map((m) => ({ repo: m.id, downloads: m.downloads ?? 0 }));
}

/** A repo's single-file GGUF downloads, Q4_K_M first (the usual best size/quality trade-off). */
export async function ggufFiles(repo: string): Promise<{ file: string; sizeBytes: number }[]> {
  const res = await fetch(`${HF}/api/models/${repo}/tree/main`);
  if (!res.ok) throw new Error(`Couldn't list files (${res.status})`);
  const files = (await res.json()) as { path: string; size: number; lfs?: { size: number } }[];
  const rank = (p: string) => (/Q4_K_M/i.test(p) ? 0 : /Q4_0|Q4_K_S/i.test(p) ? 1 : /Q5_K_M/i.test(p) ? 2 : 3);
  return files
    .filter((f) => f.path.endsWith(".gguf") && !f.path.includes("/") && !/mmproj|-of-\d+/i.test(f.path))
    .map((f) => ({ file: f.path, sizeBytes: f.lfs?.size ?? f.size }))
    .sort((a, b) => rank(a.file) - rank(b.file) || a.sizeBytes - b.sizeBytes);
}

let active: FS.DownloadResumable | null = null;
/** The running download was stopped for now: what is here already stays. */
let paused = false;

const sizeNow = async (path: string) => {
  const info = await FS.getInfoAsync(path).catch(() => null);
  return info?.exists ? (info.size ?? 0) : 0;
};
/** How much of a model an earlier try left here. */
export const partOf = (file: string) => sizeNow(modelPath(file));

/** Goes on where an earlier try stopped, when there is one. */
async function fetchPart(url: string, path: string, sizeBytes: number, onBytes: (n: number) => void) {
  let from = Platform.OS === "android" ? await sizeNow(path) : 0;
  if (from === sizeBytes) return;
  if (from > sizeBytes) {
    await FS.deleteAsync(path, { idempotent: true });
    from = 0;
  }
  active = FS.createDownloadResumable(url, path, {}, (p) => onBytes(p.totalBytesWritten), from ? String(from) : undefined);
  const result = await (from ? active.resumeAsync() : active.downloadAsync());
  // Part of an error page, or of another version of the file, is of no use.
  const wrong = !!result && (result.status >= 400 || (from > 0 && (await sizeNow(path)) !== sizeBytes));
  if (wrong || (!result && !paused)) await FS.deleteAsync(path, { idempotent: true });
  if (!result) throw new Error("Download stopped");
  if (wrong) throw new Error(result.status >= 400 ? `Download failed (${result.status})` : "The download didn't arrive whole. Try again.");
}

export async function downloadGguf(
  choice: Pick<GgufChoice, "repo" | "file" | "sizeBytes" | "eyes">,
  onProgress: (fraction: number) => void,
): Promise<void> {
  await FS.makeDirectoryAsync(modelsDir(), { intermediates: true }).catch(() => {});
  const total = choice.sizeBytes + (choice.eyes?.sizeBytes ?? 0);
  const parts = [...(choice.eyes ? [choice.eyes] : []), { file: choice.file, sizeBytes: choice.sizeBytes, as: choice.file }];
  const here = (await Promise.all(parts.map((p) => partOf(p.as)))).reduce((a, b) => a + b, 0);
  const free = await freeDiskBytes();
  if (free !== null && free < total * 1.05 - here) {
    throw new Error(`Not enough storage: ${((total - here) / 1e9).toFixed(1)} GB needed, ${(free / 1e9).toFixed(1)} GB free.`);
  }
  paused = false;
  let done = 0;
  try {
    for (const part of parts) {
      const url = `${HF}/${choice.repo}/resolve/main/${encodeURIComponent(part.file)}`;
      await fetchPart(url, modelPath(part.as), part.sizeBytes, (n) => onProgress(Math.min(1, (done + n) / total)));
      done += part.sizeBytes;
    }
  } finally {
    active = null;
  }
  const list = (await downloadedGguf()).filter((m) => m.file !== choice.file);
  await saveRegistry([...list, { file: choice.file, repo: choice.repo, sizeBytes: total, downloadedAt: Date.now(), ...(choice.eyes && { eyes: choice.eyes.as }) }]);
}

/** `keep`: what has arrived stays, for the next try. */
export async function cancelDownload(keep = false) {
  paused = keep;
  await active?.cancelAsync().catch(() => {});
}

export async function deleteGguf(file: string) {
  await unload((path) => path === nativePath(file));
  const list = await downloadedGguf();
  const eyes = list.find((m) => m.file === file)?.eyes;
  if (eyes) await FS.deleteAsync(modelPath(eyes), { idempotent: true });
  await FS.deleteAsync(modelPath(file), { idempotent: true });
  await saveRegistry(list.filter((m) => m.file !== file));
}

/** Deletes every model file, including ones left by unfinished downloads. */
export async function deleteAllGguf() {
  await unload(() => true);
  await FS.deleteAsync(modelsDir(), { idempotent: true });
  await saveRegistry([]);
}

/** Bytes used by everything in the models folder (finished or not). */
export async function modelsDiskBytes(): Promise<number> {
  try {
    const names = await FS.readDirectoryAsync(modelsDir());
    let total = 0;
    for (const n of names) {
      const info = await FS.getInfoAsync(modelsDir() + n);
      if (info.exists && !info.isDirectory) total += info.size ?? 0;
    }
    return total;
  } catch {
    return 0;
  }
}

// ---- runtime --------------------------------------------------------------

let counter = 0;
/** How often a load or a reply starts over when helpers leave. */
const MAX_TRIES = 6;

/** Gives out the lanes: which device answers what (see planLanes). */
const desk = new LaneDesk();

/** What each of the engine's slots has: one copy of a model, on one lane. */
interface Held {
  lane: string;
  devices: string[];
  /** Who holds it, from laneKey; "" until it's loaded. */
  key: string;
}
const held: (Held | null)[] = Array.from({ length: SLOTS }, () => null);
/** Slots with a job in them. */
const inUse = new Set<number>();

async function unload(which: (path: string) => boolean) {
  for (let slot = 0; slot < SLOTS; slot++) {
    const path = llama?.loadedModel(slot);
    if (!path || !which(path)) continue;
    await llama!.unloadModel(slot);
    held[slot] = null;
  }
  desk.forget();
}

/** The slot for a lane, after freeing copies that use the same devices. */
async function slotFor(lane: Lane): Promise<number> {
  const ids = lane.devices.map((d) => d.id);
  const same = held.findIndex((h) => h?.lane === lane.id);
  // This phone's own copy is always in slot 0, alone or shared.
  const slot = same >= 0 ? same : ids.includes(HERE) ? 0 : [1, 2, 3, 4, 5].find((i) => !held[i]) ?? [1, 2, 3, 4, 5].find((i) => !inUse.has(i))!;
  const others = held.flatMap((h, i) => (i !== slot && h?.devices.some((d) => ids.includes(d)) ? [i] : []));
  if (same < 0) held[slot] = { lane: lane.id, devices: ids, key: "" };
  inUse.add(slot);
  for (const i of others) {
    held[i] = null;
    await llama!.unloadModel(i);
  }
  return slot;
}

interface Seat {
  lane: Lane;
  slot: number;
  workers: ClusterWorker[];
  sharing: Sharing;
  done(): void;
}

interface Watch {
  onStatus?(text: string): void;
  onProgress?(fraction: number): void;
  signal?: AbortSignal;
}

/** The lanes a downloaded model can use now, fastest first. */
async function lanesFor(m: GgufModel, { onStatus, signal }: Watch) {
  const { workers, sharing } = await helpersFor(m.sizeBytes, onStatus, signal);
  return { workers, sharing, lanes: planLanes(needMb(m.file, m.sizeBytes), await withSpeeds(devicesOf(workers), m), sharing, SLOTS) };
}

/** Waits for a device that can answer with this model. The picture reader is small and stays on this phone. */
async function sit(m: GgufModel, watch: Watch, eyes: boolean, first: boolean): Promise<Seat> {
  const { workers, sharing, lanes } = eyes ? { workers: [], sharing: "together" as const, lanes: planLanes(0, devicesOf([]), "together") } : await lanesFor(m, watch);
  const turn = await desk.take(m.file, lanes, { signal: watch.signal, first, onWait: () => watch.onStatus?.("Waiting for a free device") });
  try {
    const slot = await slotFor(turn.lane);
    return {
      lane: turn.lane,
      slot,
      workers,
      sharing,
      done: () => {
        inUse.delete(slot);
        turn.done();
      },
    };
  } catch (err) {
    turn.done();
    throw err;
  }
}

/** Loads a model into its seat unless it's there already. Says whether that was needed. */
async function load(m: GgufModel, seat: Seat, watch: Watch, eyes: boolean): Promise<boolean> {
  const engine = llama!;
  const path = nativePath(m.file);
  const key = eyes ? "eyes" : laneKey(seat.lane, seat.workers);
  if (engine.loadedModel(seat.slot) === path && held[seat.slot]?.key === key) return false;
  await useLane(seat.slot, seat.lane, seat.workers, seat.sharing);
  let shown = -1;
  const sub = engine.addListener("onLoadProgress", (e) => {
    if (e.slot !== seat.slot) return;
    watch.onProgress?.(e.progress);
    const percent = Math.floor(e.progress * 20) * 5;
    if (percent !== shown) watch.onStatus?.(`Loading ${eyes ? "the picture reader" : "the model"} ${(shown = percent)}%`);
  });
  try {
    await engine.loadModel(seat.slot, path, CONTEXT_SIZE, eyes ? nativePath(m.eyes!) : null);
    held[seat.slot] = { lane: seat.lane.id, devices: seat.lane.devices.map((d) => d.id), key };
    return true;
  } catch (err) {
    desk.forget(seat.lane.id);
    throw err;
  } finally {
    sub.remove();
  }
}

const textOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Gets a model ready wherever it can answer, so the next messages start at
 * once. Tells what each device has, e.g. ["This phone", "Pixel 8"], or how one
 * copy is shared.
 */
export async function warmUp(file: string, watch: Watch): Promise<{ ready: string[]; shared: string | null }> {
  const m = (await downloadedGguf()).find((x) => x.file === file);
  if (!llama || !m) throw new Error(`${file} isn't downloaded on this phone.`);
  for (let attempt = 1; ; attempt++) {
    const { workers, sharing, lanes } = await lanesFor(m, watch);
    const ready: string[] = [];
    let shared: string | null = null;
    let lost: string | null = null;
    for (const lane of lanes) {
      const turn = await desk.take(file, [lane], { signal: watch.signal, onWait: () => watch.onStatus?.("Waiting for a free device") });
      let slot = -1;
      try {
        slot = await slotFor(lane);
        if (lanes.length > 1) watch.onStatus?.(`Loading on ${lane.devices[0].name}`);
        await load(m, { lane, slot, workers, sharing, done: turn.done }, { ...watch, onStatus: undefined }, false);
        ready.push(...lane.devices.map((d) => d.name));
        if (lane.devices.length > 1) shared = splitSummary(slot, workers);
      } catch (err) {
        // A helper that doesn't take its part is left out, rather than failing the load.
        lost = await noteLostHelper(textOf(err));
        if (!lost || attempt >= MAX_TRIES || watch.signal?.aborted) throw err;
        watch.onStatus?.(`Lost ${lost}, loading again`);
        break;
      } finally {
        if (slot >= 0) inUse.delete(slot);
        turn.done();
      }
    }
    if (!lost) return { ready, shared };
  }
}

/** One answer from a model, on whichever device is free. Goes on elsewhere, at the same word, when a helper leaves. */
async function answer(
  m: GgufModel,
  ask: { messages: { role: string; content: string }[]; maxTokens: number; temperature: number; grammar: string | null; picture: string | null },
  watch: Watch & { signal: AbortSignal },
  feed: (text: string) => void,
) {
  const engine = llama!;
  const eyes = !!ask.picture;
  let said: number[] = [];
  for (let attempt = 1; ; attempt++) {
    let seat: Seat | null = null;
    let sub: { remove(): void } | null = null;
    let started = false;
    const stop = () => void (seat && engine.stop(seat.slot));
    try {
      seat = await sit(m, watch, eyes, attempt > 1);
      const loaded = await load(m, seat, watch, eyes);
      if (watch.signal.aborted) throw new Error("Stopped.");
      const away = seat.lane.devices.every((d) => d.id !== HERE);
      if (away) watch.onStatus?.(`Thinking on ${seat.lane.devices.map((d) => d.name).join(" and ")}`);
      else if (loaded || attempt > 1) watch.onStatus?.(eyes ? "Looking at the picture" : "Thinking");
      const id = `g${counter++}`;
      if (said.length) engine.carryOn(seat.slot, said);
      let first = 0;
      let last = 0;
      let count = 0;
      sub = engine.addListener("onToken", (e) => {
        if (e.id !== id) return;
        last = Date.now();
        first ||= last;
        count++;
        feed(e.text);
      });
      watch.signal.addEventListener("abort", stop);
      started = true;
      const usage = await engine.generate(seat.slot, id, ask.messages, ask.maxTokens, ask.temperature, ask.grammar, ask.picture);
      if (seat.lane.devices.length === 1 && !eyes) void noteSpeed(seat.lane.devices[0].id, m, count - 1, last - first);
      return usage;
    } catch (err) {
      const alive = !seat || (started && engine.loadedModel(seat.slot) !== null);
      const who = alive || watch.signal.aborted ? null : await noteLostHelper(textOf(err));
      if (!who) {
        if (!said.length || watch.signal.aborted) throw err;
        throw new Error(`A helper left in the middle of the reply, and it couldn't go on. ${textOf(err)}`);
      }
      // A helper left: carry on with the ones still there.
      if (started) said = engine.replySoFar(seat!.slot);
      desk.forget(seat!.lane.id);
      if (attempt >= MAX_TRIES) throw new Error("The helpers keep leaving. Check their Wi-Fi, then send your message again.");
      watch.onStatus?.(`Lost ${who}, carrying on without it`);
    } finally {
      sub?.remove();
      watch.signal.removeEventListener("abort", stop);
      seat?.done();
    }
  }
}

export function createNativeLocalRuntime(): LocalRuntime {
  const reader = async () => (await downloadedGguf()).find((m) => m.eyes);
  return {
    contextTokens: CONTEXT_SIZE,
    grammar: true,
    atOnce: async (model) => {
      const m = (await downloadedGguf()).find((x) => x.file === model);
      return m && llama ? (await lanesFor(m, {}).catch(() => ({ lanes: [] }))).lanes.length || 1 : 1;
    },
    canLook: async () => !!(await reader()),
    look: async ({ picture, system, prompt, signal, onStatus }) => {
      const model = await reader();
      if (!llama || !model) throw new Error("The picture reader isn't on this phone. Get it under Local AI.");
      const file = `${FS.cacheDirectory}look-${counter++}-${Date.now()}.jpg`;
      let said = "";
      try {
        await FS.writeAsStringAsync(file, picture, { encoding: FS.EncodingType.Base64 });
        const messages = [
          { role: "system", content: system },
          { role: "user", content: `${PICTURE_MARK}\n${prompt.replaceAll(PICTURE_MARK, "")}` },
        ];
        await answer(model, { messages, maxTokens: 600, temperature: 0.2, grammar: null, picture: file.replace(/^file:\/\//, "") }, { signal, onStatus }, (text) => (said += text));
        return said;
      } finally {
        await FS.deleteAsync(file, { idempotent: true });
      }
    },
    async generate({ model, messages, signal, onText, onThinking, onStatus, maxTokens, temperature, grammar }) {
      if (!llama) throw new Error("On-device models need the Thingkin Android app.");
      const entry = (await downloadedGguf()).find((m) => m.file === model);
      if (!entry) {
        throw new Error(
          `${model} isn't downloaded on this phone. Download a model in Settings → On-device models, then pick it for this Thing.`,
        );
      }
      return answer(
        entry,
        { messages, maxTokens: maxTokens ?? 1024, temperature: temperature ?? 0.7, grammar: grammar ?? null, picture: null },
        { signal, onStatus },
        thinkSplitter(onText, onThinking),
      );
    },
  };
}
