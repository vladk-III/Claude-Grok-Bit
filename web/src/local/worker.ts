/// <reference lib="webworker" />
// Runs a Hugging Face model in the browser with transformers.js, off the main
// thread. One model is kept loaded at a time (phones have little memory).
import {
  InterruptableStoppingCriteria,
  TextStreamer,
  env,
  pipeline,
  type TextGenerationPipeline,
} from "@huggingface/transformers";
// Serve ONNX Runtime from this site rather than a CDN, so on-device models
// keep working offline in the installed app.
import ortAsyncifyMjs from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import ortAsyncifyWasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import ortPlainMjs from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import ortPlainWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type { WorkerRequest, WorkerResponse } from "./protocol";

// Safari needs the plain build (mirrors transformers.js' own choice).
const nav = navigator as WorkerNavigator;
const plain = /Safari/.test(nav.userAgent) && !/Chrome|Chromium|CriOS|Android/.test(nav.userAgent);
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = plain
    ? { mjs: new URL(ortPlainMjs, self.location.href).href, wasm: new URL(ortPlainWasm, self.location.href).href }
    : { mjs: new URL(ortAsyncifyMjs, self.location.href).href, wasm: new URL(ortAsyncifyWasm, self.location.href).href };
}

env.allowLocalModels = false;
env.useBrowserCache = true;

// transformers.js only sends a Hugging Face token under Node; add it here for gated models.
let hfToken = "";
const baseFetch = env.fetch;
env.fetch = (input: string | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  if (hfToken && (url.hostname === "huggingface.co" || url.hostname.endsWith(".huggingface.co"))) {
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${hfToken}`);
    return baseFetch(input, { ...init, headers });
  }
  return baseFetch(input, init);
};

let loaded: { key: string; pipe: TextGenerationPipeline } | null = null;
let loading: Promise<TextGenerationPipeline> | null = null;
let loadingKey = "";
const stopper = new InterruptableStoppingCriteria();

const post = (m: WorkerResponse) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

async function load(model: string, dtype: string, device: "webgpu" | "wasm", reqId: string): Promise<TextGenerationPipeline> {
  const key = `${model}|${dtype}|${device}`;
  if (loaded?.key === key) return loaded.pipe;
  if (loading && loadingKey === key) return loading;
  if (loaded) {
    await loaded.pipe.dispose();
    loaded = null;
  }
  loadingKey = key;
  loading = (async () => {
    const pipe = (await pipeline("text-generation", model, {
      dtype: dtype as "q4f16",
      device,
      progress_callback: (p) => {
        if (p.status === "progress_total") {
          post({ type: "progress", id: reqId, loaded: p.loaded, total: p.total });
        }
      },
    })) as TextGenerationPipeline;
    loaded = { key, pipe };
    return pipe;
  })();
  try {
    return await loading;
  } finally {
    loading = null;
  }
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === "interrupt") {
    stopper.interrupt();
    return;
  }
  hfToken = msg.hfToken ?? "";
  try {
    const pipe = await load(msg.model, msg.dtype, msg.device, msg.id);
    if (msg.type === "load") {
      post({ type: "done", id: msg.id, inputTokens: 0, outputTokens: 0 });
      return;
    }
    stopper.reset();
    let outputTokens = 0;
    const streamer = new TextStreamer(pipe.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (text: string) => post({ type: "token", id: msg.id, text }),
      token_callback_function: () => {
        outputTokens++;
      },
    });
    const noThink = /\/no_think\s*$/.test(msg.messages[msg.messages.length - 1]?.content ?? "");
    const prompt = pipe.tokenizer.apply_chat_template(msg.messages, { add_generation_prompt: true, tokenize: false });
    const inputTokens = typeof prompt === "string" ? pipe.tokenizer.encode(prompt).length : 0;
    await pipe(msg.messages, {
      max_new_tokens: msg.maxNewTokens,
      do_sample: false,
      streamer,
      stopping_criteria: stopper,
      // Small models overlook the written switch; the template's own one ends the thinking for them.
      ...(noThink && { tokenizer_encode_kwargs: { enable_thinking: false } }),
    });
    post({ type: "done", id: msg.id, inputTokens, outputTokens });
  } catch (err) {
    post({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
};
