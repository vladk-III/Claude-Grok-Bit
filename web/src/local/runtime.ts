// On-device models: Hugging Face search, download, delete, and the
// LocalRuntime the engine calls to generate text.
import type { LocalRuntime } from "@crewbit/shared";
import type { WorkerRequest, WorkerResponse } from "./protocol";

const HF = "https://huggingface.co";
const CACHE_NAME = "transformers-cache";
const REGISTRY_KEY = "crewbit:local-models";
const HF_TOKEN_KEY = "crewbit:hf-token";

function hfToken(): string {
  try {
    return localStorage.getItem(HF_TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}
export const LOCAL_PROVIDER_ID = "local";

export interface LocalModel {
  id: string;
  dtype: string;
  sizeBytes: number;
  downloadedAt: number;
}

export interface HubModel {
  id: string;
  downloads: number;
  likes: number;
  gated: boolean;
}

/**
 * Small chat models checked to have browser (ONNX) weights and no access gate.
 * Sizes are the GPU (q4f16) download; the app reads the exact size before downloading.
 */
export const SUGGESTED_MODELS: { id: string; note: string }[] = [
  { id: "onnx-community/Qwen3-0.6B-ONNX", note: "~570 MB · small, thinks first; also runs without a GPU" },
  { id: "onnx-community/gemma-3-270m-it-ONNX", note: "~270 MB · tiny and fast (needs a GPU)" },
  { id: "onnx-community/gemma-3-1b-it-ONNX", note: "~760 MB · good balance for most phones (needs a GPU)" },
  { id: "onnx-community/Llama-3.2-1B-Instruct-ONNX", note: "~1.1 GB · solid general chat" },
  { id: "onnx-community/Qwen3-1.7B-ONNX", note: "~1.4 GB · best quality that fits most phones" },
  { id: "onnx-community/Llama-3.2-3B-Instruct-ONNX", note: "~2.4 GB · high-end phones only" },
];

// ---- device ---------------------------------------------------------------

export type Device = "webgpu" | "wasm";

const CPU_ONLY_KEY = "crewbit:local-cpu-only";

/** User override for phones whose GPU driver misbehaves. */
export function cpuOnly(): boolean {
  try {
    return localStorage.getItem(CPU_ONLY_KEY) === "1";
  } catch {
    return false;
  }
}
export function setCpuOnly(on: boolean) {
  try {
    if (on) localStorage.setItem(CPU_ONLY_KEY, "1");
    else localStorage.removeItem(CPU_ONLY_KEY);
  } catch {
    /* ignore */
  }
}

/** Weights that only the GPU backend can run. */
export const gpuOnlyDtype = (dtype: string) => dtype === "q4" || dtype === "q4f16" || dtype === "fp16";

export async function detectDevice(): Promise<{ device: Device; f16: boolean }> {
  if (cpuOnly()) return { device: "wasm", f16: false };
  type Adapter = { features: Set<string>; info?: { isFallbackAdapter?: boolean } };
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
  if (gpu) {
    try {
      const adapter = await gpu.requestAdapter();
      // A software "fallback" GPU is slower than running on the CPU directly.
      if (adapter && !adapter.info?.isFallbackAdapter) return { device: "webgpu", f16: adapter.features.has("shader-f16") };
    } catch {
      /* fall through */
    }
  }
  return { device: "wasm", f16: false };
}

// ---- registry of downloaded models ----------------------------------------

export function downloadedModels(): LocalModel[] {
  try {
    return JSON.parse(localStorage.getItem(REGISTRY_KEY) ?? "[]") as LocalModel[];
  } catch {
    return [];
  }
}
function saveRegistry(list: LocalModel[]) {
  try {
    localStorage.setItem(REGISTRY_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

// ---- Hugging Face Hub -----------------------------------------------------

function hfHeaders(token: string): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Chat models on the Hub that run in transformers.js. */
export async function searchHub(query: string, token = ""): Promise<HubModel[]> {
  const params = new URLSearchParams({
    pipeline_tag: "text-generation",
    filter: "transformers.js",
    sort: "downloads",
    limit: "25",
  });
  if (query.trim()) params.set("search", query.trim());
  const res = await fetch(`${HF}/api/models?${params}`, { headers: hfHeaders(token) });
  if (!res.ok) throw new Error(`Hugging Face search failed (${res.status})`);
  const items = (await res.json()) as { id: string; downloads?: number; likes?: number; gated?: boolean | string }[];
  return items.map((m) => ({ id: m.id, downloads: m.downloads ?? 0, likes: m.likes ?? 0, gated: !!m.gated }));
}

// Weight files to try, best first. 4-bit files use an operator only the GPU
// backend implements, so the CPU (WASM) path uses 8-bit files instead.
const DTYPE_ORDER: Record<string, string[]> = {
  "webgpu-f16": ["q4f16", "q4", "int8", "q8", "uint8", "fp16", "fp32"],
  webgpu: ["q4", "int8", "q8", "uint8", "fp32"],
  wasm: ["q8", "int8", "uint8", "fp32"],
};
// transformers.js dtype → file name suffix.
const FILE_FOR: Record<string, string> = {
  q4f16: "model_q4f16.onnx",
  q4: "model_q4.onnx",
  int8: "model_int8.onnx",
  q8: "model_quantized.onnx",
  uint8: "model_uint8.onnx",
  fp16: "model_fp16.onnx",
  fp32: "model.onnx",
};

/** Pick the smallest weights this device can run and report the download size. */
export async function planDownload(
  id: string,
  target: { device: Device; f16: boolean },
  token = "",
): Promise<{ dtype: string; sizeBytes: number }> {
  const res = await fetch(`${HF}/api/models/${id}/tree/main/onnx`, { headers: hfHeaders(token) });
  if (res.status === 401 || res.status === 403) {
    throw new Error("This model is gated: accept its terms on huggingface.co and add a Hugging Face token.");
  }
  if (!res.ok) throw new Error(`This model has no ONNX weights for the browser (${res.status}).`);
  const files = (await res.json()) as { path: string; size: number; lfs?: { size: number } }[];
  const sizeOf = (f: { size: number; lfs?: { size: number } }) => f.lfs?.size ?? f.size;
  const order = DTYPE_ORDER[target.device === "webgpu" ? (target.f16 ? "webgpu-f16" : "webgpu") : "wasm"];
  for (const dtype of order) {
    const base = `onnx/${FILE_FOR[dtype]}`;
    const main = files.find((f) => f.path === base);
    if (!main) continue;
    // Big models keep their weights in companion .onnx_data files.
    const extra = files.filter((f) => f.path.startsWith(`${base}_data`)).reduce((n, f) => n + sizeOf(f), 0);
    return { dtype, sizeBytes: sizeOf(main) + extra };
  }
  throw new Error(
    target.device === "wasm"
      ? "This model has no weights that run without a GPU. Try another model, or a browser with WebGPU."
      : "No browser-compatible weights found for this model.",
  );
}

export async function deleteModel(id: string): Promise<void> {
  try {
    const cache = await caches.open(CACHE_NAME);
    for (const req of await cache.keys()) {
      if (req.url.includes(`/${id}/`)) await cache.delete(req);
    }
  } catch {
    /* Cache API unavailable */
  }
  saveRegistry(downloadedModels().filter((m) => m.id !== id));
}

/** Bytes the browser lets this site use, if it says. */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate();
    return e?.quota ? { usage: e.usage ?? 0, quota: e.quota } : null;
  } catch {
    return null;
  }
}

// ---- worker + runtime -----------------------------------------------------

let worker: Worker | null = null;
const listeners = new Map<string, (m: WorkerResponse) => void>();
let counter = 0;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => listeners.get(e.data.id)?.(e.data);
  }
  return worker;
}

function call(
  req: Exclude<WorkerRequest, { type: "interrupt" }>,
  onMessage: (m: WorkerResponse) => void,
): Promise<{ inputTokens: number; outputTokens: number }> {
  return new Promise((resolve, reject) => {
    listeners.set(req.id, (m) => {
      onMessage(m);
      if (m.type === "done" || m.type === "error") listeners.delete(req.id);
      if (m.type === "done") resolve({ inputTokens: m.inputTokens, outputTokens: m.outputTokens });
      if (m.type === "error") reject(new Error(m.message));
    });
    getWorker().postMessage(req);
  });
}

/** Download (or load from cache) a model, reporting progress 0-1. */
export async function downloadModel(
  id: string,
  dtype: string,
  sizeBytes: number,
  onProgress: (fraction: number) => void,
): Promise<void> {
  if (navigator.storage?.persist) void navigator.storage.persist();
  const { device } = await detectDevice();
  await call({ type: "load", id: `dl${counter++}`, model: id, dtype, device, hfToken: hfToken() }, (m) => {
    if (m.type === "progress" && m.total > 0) onProgress(m.loaded / m.total);
  });
  saveRegistry([
    ...downloadedModels().filter((m) => m.id !== id),
    { id, dtype, sizeBytes, downloadedAt: Date.now() },
  ]);
}

/**
 * Splits `<think>…</think>` reasoning (Qwen3 and similar) out of the reply so
 * it shows as the collapsible "Thinking" section.
 */
export function thinkSplitter(onText: (t: string) => void, onThinking: (t: string) => void) {
  let buf = "";
  let thinking = false;
  return (chunk: string) => {
    buf += chunk;
    for (;;) {
      const tag = thinking ? "</think>" : "<think>";
      const i = buf.indexOf(tag);
      if (i === -1) {
        // Hold back a possible partial tag at the end.
        const keep = Math.min(buf.length, tag.length - 1);
        let safe = buf.length - keep;
        while (safe < buf.length && !tag.startsWith(buf.slice(safe))) safe++;
        const out = buf.slice(0, safe);
        buf = buf.slice(safe);
        if (out) (thinking ? onThinking : onText)(out);
        return;
      }
      const out = buf.slice(0, i);
      if (out) (thinking ? onThinking : onText)(out);
      buf = buf.slice(i + tag.length);
      thinking = !thinking;
    }
  };
}

export function createLocalRuntime(): LocalRuntime {
  return {
    async generate({ model, messages, signal, onText, onThinking }) {
      const entry = downloadedModels().find((m) => m.id === model);
      if (!entry) throw new Error(`${model} isn't downloaded on this device. Download it in Settings → On-device models.`);
      const { device } = await detectDevice();
      if (device === "wasm" && gpuOnlyDtype(entry.dtype)) {
        throw new Error(
          `${model} was downloaded for the GPU. Re-download it for the CPU in Settings → On-device models.`,
        );
      }
      const id = `gen${counter++}`;
      const feed = thinkSplitter(onText, onThinking);
      const stop = () => getWorker().postMessage({ type: "interrupt" } satisfies WorkerRequest);
      signal.addEventListener("abort", stop);
      try {
        return await call(
          { type: "generate", id, model, dtype: entry.dtype, device, messages, maxNewTokens: 2048, hfToken: hfToken() },
          (m) => {
            if (m.type === "token") feed(m.text);
          },
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (device === "webgpu" && /OrtRun|MatMulNBits|deferred dispatch|GroupQueryAttention|GPUDevice|webgpu/i.test(msg)) {
          throw new Error(
            "This model hit a graphics (WebGPU) problem on this device. In Settings → On-device models, turn on " +
              `"Run models on the CPU" and re-download it. (Details: ${msg.slice(0, 160)})`,
          );
        }
        throw err;
      } finally {
        signal.removeEventListener("abort", stop);
      }
    },
  };
}
