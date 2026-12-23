// On-device GGUF models for the Android app: Hugging Face search, downloads,
// the list of downloaded models, and the LocalRuntime the engine calls.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FS from "expo-file-system/legacy";
import { thinkSplitter, type LocalRuntime } from "@crewbit/shared";
import { llama } from "../../modules/llama-cluster";
import { applyClusterForLoad } from "./cluster";

const HF = "https://huggingface.co";
const REGISTRY_KEY = "crewbit:gguf-models";
export const LOCAL_PROVIDER_ID = "local";
const CONTEXT_SIZE = 4096;

export interface GgufModel {
  /** File name; also the agent's model id. */
  file: string;
  repo: string;
  sizeBytes: number;
  downloadedAt: number;
}

export interface GgufChoice {
  repo: string;
  file: string;
  sizeBytes: number;
  note: string;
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
  choice: { repo: string; file: string; sizeBytes: number },
  onProgress: (fraction: number) => void,
): Promise<void> {
  await FS.makeDirectoryAsync(modelsDir(), { intermediates: true }).catch(() => {});
  const free = await freeDiskBytes();
  if (free !== null && free < choice.sizeBytes * 1.05) {
    throw new Error(`Not enough storage: ${(choice.sizeBytes / 1e9).toFixed(1)} GB needed, ${(free / 1e9).toFixed(1)} GB free.`);
  }
  const url = `${HF}/${choice.repo}/resolve/main/${encodeURIComponent(choice.file)}`;
  active = FS.createDownloadResumable(url, modelPath(choice.file), {}, (p) => {
    if (p.totalBytesExpectedToWrite > 0) onProgress(p.totalBytesWritten / p.totalBytesExpectedToWrite);
  });
  try {
    const result = await active.downloadAsync();
    if (!result || result.status >= 400) throw new Error(`Download failed (${result?.status ?? "cancelled"})`);
  } catch (err) {
    await FS.deleteAsync(modelPath(choice.file), { idempotent: true });
    throw err;
  } finally {
    active = null;
  }
  const list = (await downloadedGguf()).filter((m) => m.file !== choice.file);
  await saveRegistry([...list, { file: choice.file, repo: choice.repo, sizeBytes: choice.sizeBytes, downloadedAt: Date.now() }]);
}

export async function cancelDownload() {
  await active?.cancelAsync().catch(() => {});
}

export async function deleteGguf(file: string) {
  if (llama?.loadedModel() === nativePath(file)) await llama.unloadModel();
  await FS.deleteAsync(modelPath(file), { idempotent: true });
  await saveRegistry((await downloadedGguf()).filter((m) => m.file !== file));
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
export async function ensureLoaded(file: string, onProgress?: (p: number) => void, onStatus?: (text: string) => void): Promise<void> {
  if (!llama) throw new Error("On-device models need the Crewbit Android app.");
  const path = nativePath(file);
  const size = (await downloadedGguf()).find((m) => m.file === file)?.sizeBytes;
  const clusterKey = await applyClusterForLoad(size, onStatus);
  if (llama.loadedModel() === path && clusterKey === loadedClusterKey) return;
  const sub = onProgress ? llama.addListener("onLoadProgress", (e) => onProgress(e.progress)) : null;
  try {
    await llama.loadModel(path, CONTEXT_SIZE);
    loadedClusterKey = clusterKey;
  } finally {
    sub?.remove();
  }
}
let loadedClusterKey = "";

export function createNativeLocalRuntime(): LocalRuntime {
  return {
    contextTokens: CONTEXT_SIZE,
    grammar: true,
    generate({ model, messages, signal, onText, onThinking, onStatus, maxTokens, temperature, grammar }) {
      const run = async () => {
        const engine = llama;
        if (!engine) throw new Error("On-device models need the Crewbit Android app.");
        const entry = (await downloadedGguf()).find((m) => m.file === model);
        if (!entry) {
          throw new Error(
            `${model} isn't downloaded on this phone. Download a model in Settings → On-device models, then pick it for this agent.`,
          );
        }
        for (let attempt = 1; ; attempt++) {
          let said = false;
          let told = false;
          const status = (text: string) => {
            told = true;
            onStatus?.(text);
          };
          let loading = -1;
          await ensureLoaded(
            entry.file,
            (p) => {
              const percent = Math.floor(p * 20) * 5;
              if (percent !== loading) status(`Loading the model ${(loading = percent)}%`);
            },
            status,
          );
          if (told) onStatus?.("Thinking");
          const id = `g${counter++}`;
          const feed = thinkSplitter(onText, onThinking);
          const sub = engine.addListener("onToken", (e) => {
            if (e.id !== id) return;
            said = true;
            feed(e.text);
          });
          const stop = () => engine.stop();
          signal.addEventListener("abort", stop);
          try {
            return await engine.generate(id, messages, maxTokens ?? 1024, temperature ?? 0.7, grammar ?? null);
          } catch (err) {
            // A helper left before the first word: carry on with the ones still there.
            const lostHelper = engine.loadedModel() === null;
            if (!lostHelper || said || attempt > 1 || signal.aborted) throw err;
          } finally {
            sub.remove();
            signal.removeEventListener("abort", stop);
          }
        }
      };
      const next = queue.then(run, run);
      queue = next.catch(() => {});
      return next;
    },
  };
}
