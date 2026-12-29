// On-device GGUF models for the Android app: Hugging Face search, downloads,
// the list of downloaded models, and the LocalRuntime the engine calls.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FS from "expo-file-system/legacy";
import { thinkSplitter, type LocalRuntime } from "@crewbit/shared";
import { llama, PICTURE_MARK } from "../../modules/llama-cluster";
import { applyClusterForLoad, noteLostHelper } from "./cluster";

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
  note: string;
  /** The file it needs to see pictures, kept under a name of its own. */
  eyes?: { file: string; sizeBytes: number; as: string };
  /** Needs more memory than most single phones: use a cluster. */
  cluster?: boolean;
}

/** Checked on Hugging Face: ungated, Q4_K_M files and sizes as listed. */
export const SUGGESTED_GGUF: GgufChoice[] = [
  { repo: "bartowski/Llama-3.2-1B-Instruct-GGUF", file: "Llama-3.2-1B-Instruct-Q4_K_M.gguf", sizeBytes: 0.81e9, note: "Fast, fits any phone" },
  { repo: "bartowski/google_gemma-3-1b-it-GGUF", file: "google_gemma-3-1b-it-Q4_K_M.gguf", sizeBytes: 0.81e9, note: "Fast, friendly chat" },
  { repo: "unsloth/Qwen3-1.7B-GGUF", file: "Qwen3-1.7B-Q4_K_M.gguf", sizeBytes: 1.11e9, note: "Thinks first; good all-rounder" },
  { repo: "bartowski/Llama-3.2-3B-Instruct-GGUF", file: "Llama-3.2-3B-Instruct-Q4_K_M.gguf", sizeBytes: 2.02e9, note: "Better answers; 6 GB+ phones" },
  { repo: "unsloth/Qwen3-4B-GGUF", file: "Qwen3-4B-Q4_K_M.gguf", sizeBytes: 2.5e9, note: "Strong for its size; 8 GB phones" },
  { repo: "unsloth/Qwen3-8B-GGUF", file: "Qwen3-8B-Q4_K_M.gguf", sizeBytes: 5.03e9, note: "Cluster of 2+ phones", cluster: true },
  { repo: "bartowski/Meta-Llama-3.1-8B-Instruct-GGUF", file: "Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf", sizeBytes: 4.92e9, note: "Cluster of 2+ phones", cluster: true },
  { repo: "unsloth/Qwen3-14B-GGUF", file: "Qwen3-14B-Q4_K_M.gguf", sizeBytes: 9.0e9, note: "Cluster of 3+ phones", cluster: true },
];

/** Describes pictures to the crew's other models, and can chat too. */
export const PICTURE_READER: GgufChoice = {
  repo: "Qwen/Qwen3-VL-2B-Instruct-GGUF",
  file: "Qwen3VL-2B-Instruct-Q4_K_M.gguf",
  sizeBytes: 1107409952,
  eyes: { file: "mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf", sizeBytes: 445053216, as: "mmproj-Qwen3VL-2B-Instruct-Q4_K_M.gguf" },
  note: "Lets your agents see pictures, on this phone",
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

export async function downloadGguf(
  choice: Pick<GgufChoice, "repo" | "file" | "sizeBytes" | "eyes">,
  onProgress: (fraction: number) => void,
): Promise<void> {
  await FS.makeDirectoryAsync(modelsDir(), { intermediates: true }).catch(() => {});
  const total = choice.sizeBytes + (choice.eyes?.sizeBytes ?? 0);
  const free = await freeDiskBytes();
  if (free !== null && free < total * 1.05) {
    throw new Error(`Not enough storage: ${(total / 1e9).toFixed(1)} GB needed, ${(free / 1e9).toFixed(1)} GB free.`);
  }
  const parts = [...(choice.eyes ? [choice.eyes] : []), { file: choice.file, sizeBytes: choice.sizeBytes, as: choice.file }];
  let done = 0;
  try {
    for (const part of parts) {
      const url = `${HF}/${choice.repo}/resolve/main/${encodeURIComponent(part.file)}`;
      active = FS.createDownloadResumable(url, modelPath(part.as), {}, (p) => onProgress(Math.min(1, (done + p.totalBytesWritten) / total)));
      const result = await active.downloadAsync();
      if (!result || result.status >= 400) throw new Error(`Download failed (${result?.status ?? "cancelled"})`);
      done += part.sizeBytes;
    }
  } catch (err) {
    for (const part of parts) await FS.deleteAsync(modelPath(part.as), { idempotent: true });
    throw err;
  } finally {
    active = null;
  }
  const list = (await downloadedGguf()).filter((m) => m.file !== choice.file);
  await saveRegistry([...list, { file: choice.file, repo: choice.repo, sizeBytes: total, downloadedAt: Date.now(), ...(choice.eyes && { eyes: choice.eyes.as }) }]);
}

export async function cancelDownload() {
  await active?.cancelAsync().catch(() => {});
}

export async function deleteGguf(file: string) {
  if (llama?.loadedModel() === nativePath(file)) await llama.unloadModel();
  const list = await downloadedGguf();
  const eyes = list.find((m) => m.file === file)?.eyes;
  if (eyes) await FS.deleteAsync(modelPath(eyes), { idempotent: true });
  await FS.deleteAsync(modelPath(file), { idempotent: true });
  await saveRegistry(list.filter((m) => m.file !== file));
}

/** Deletes every model file, including ones left by unfinished downloads. */
export async function deleteAllGguf() {
  if (llama?.loadedModel()) await llama.unloadModel();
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
/** Serialises loads and generations: one model, one reply at a time. */
let queue: Promise<unknown> = Promise.resolve();

/** Loads `file` (with the current cluster settings) unless it's already loaded. */
export async function ensureLoaded(file: string, onProgress?: (p: number) => void, onStatus?: (text: string) => void, eyes?: string, signal?: AbortSignal): Promise<void> {
  if (!llama) throw new Error("On-device models need the Crewbit Android app.");
  const path = nativePath(file);
  const size = (await downloadedGguf()).find((m) => m.file === file)?.sizeBytes;
  // The picture reader is small and stays on this phone. It has a key of its own,
  // so that chatting with the same model afterwards uses the helpers again.
  if (eyes) await llama.setCluster([], [], 1);
  const apply = async () => (eyes ? "eyes" : applyClusterForLoad(size, onStatus, signal));
  let clusterKey = await apply();
  if (llama.loadedModel() === path && clusterKey === loadedClusterKey) return;
  const sub = onProgress ? llama.addListener("onLoadProgress", (e) => onProgress(e.progress)) : null;
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        await llama.loadModel(path, CONTEXT_SIZE, eyes ? nativePath(eyes) : null);
        break;
      } catch (err) {
        // A helper that doesn't take its part is left out, rather than failing the load.
        const who = await noteLostHelper(err instanceof Error ? err.message : String(err));
        if (!who || attempt >= MAX_TRIES || signal?.aborted) throw err;
        onStatus?.(`Lost ${who}, loading again`);
        clusterKey = await apply();
      }
    }
    loadedClusterKey = clusterKey;
  } finally {
    sub?.remove();
  }
}
let loadedClusterKey = "";
/** How often a load or a reply starts over when helpers leave. */
const MAX_TRIES = 6;

/** Runs one reply after the ones before it. */
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

/** Loads a model, telling how far it is. */
async function load(m: GgufModel, onStatus?: (text: string) => void, withEyes = false, signal?: AbortSignal) {
  let told = false;
  let loading = -1;
  const status = (text: string) => {
    told = true;
    onStatus?.(text);
  };
  await ensureLoaded(
    m.file,
    (p) => {
      const percent = Math.floor(p * 20) * 5;
      if (percent !== loading) status(`Loading ${withEyes ? "the picture reader" : "the model"} ${(loading = percent)}%`);
    },
    status,
    withEyes ? m.eyes : undefined,
    signal,
  );
  return told;
}

export function createNativeLocalRuntime(): LocalRuntime {
  const reader = async () => (await downloadedGguf()).find((m) => m.eyes);
  return {
    contextTokens: CONTEXT_SIZE,
    grammar: true,
    canLook: async () => !!(await reader()),
    look: ({ picture, system, prompt, signal, onStatus }) =>
      inTurn(async () => {
        const engine = llama;
        const model = await reader();
        if (!engine || !model) throw new Error("The picture reader isn't on this phone. Get it under Local AI.");
        if (signal.aborted) throw new Error("Stopped.");
        const file = `${FS.cacheDirectory}look-${Date.now()}.jpg`;
        const id = `l${counter++}`;
        let said = "";
        const stop = () => engine.stop();
        const sub = engine.addListener("onToken", (e) => {
          if (e.id === id) said += e.text;
        });
        signal.addEventListener("abort", stop);
        try {
          await FS.writeAsStringAsync(file, picture, { encoding: FS.EncodingType.Base64 });
          if (await load(model, onStatus, true)) onStatus?.("Looking at the picture");
          if (signal.aborted) throw new Error("Stopped.");
          const messages = [
            { role: "system", content: system },
            { role: "user", content: `${PICTURE_MARK}\n${prompt.replaceAll(PICTURE_MARK, "")}` },
          ];
          await engine.generate(id, messages, 600, 0.2, null, file.replace(/^file:\/\//, ""));
          return said;
        } finally {
          sub.remove();
          signal.removeEventListener("abort", stop);
          await FS.deleteAsync(file, { idempotent: true });
        }
      }),
    generate({ model, messages, signal, onText, onThinking, onStatus, maxTokens, temperature, grammar }) {
      return inTurn(async () => {
        const engine = llama;
        if (!engine) throw new Error("On-device models need the Crewbit Android app.");
        const entry = (await downloadedGguf()).find((m) => m.file === model);
        if (!entry) {
          throw new Error(
            `${model} isn't downloaded on this phone. Download a model in Settings → On-device models, then pick it for this agent.`,
          );
        }
        // Kept when a helper leaves mid-reply, so the reply goes on at the same word.
        const feed = thinkSplitter(onText, onThinking);
        let said = false;
        for (let attempt = 1; ; attempt++) {
          try {
            if (await load(entry, onStatus, false, signal)) onStatus?.("Thinking");
          } catch (err) {
            if (attempt === 1) throw err;
            throw new Error(`A helper left in the middle of the reply, and it couldn't go on. ${err instanceof Error ? err.message : String(err)}`);
          }
          if (signal.aborted) throw new Error("Stopped.");
          const id = `g${counter++}`;
          if (said) engine.carryOn();
          const sub = engine.addListener("onToken", (e) => {
            if (e.id !== id) return;
            said = true;
            feed(e.text);
          });
          const stop = () => engine.stop();
          signal.addEventListener("abort", stop);
          try {
            return await engine.generate(id, messages, maxTokens ?? 1024, temperature ?? 0.7, grammar ?? null, null);
          } catch (err) {
            // A helper left: carry on with the ones still there.
            if (engine.loadedModel() !== null || signal.aborted) throw err;
            const who = await noteLostHelper(err instanceof Error ? err.message : String(err));
            if (attempt >= MAX_TRIES) throw new Error("The helpers keep leaving. Check their Wi-Fi, then send your message again.");
            onStatus?.(`Lost ${who ?? "a helper"}, carrying on without it`);
          } finally {
            sub.remove();
            signal.removeEventListener("abort", stop);
          }
        }
      });
    },
  };
}
