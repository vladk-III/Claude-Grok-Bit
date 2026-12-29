// Talks to Crewbit Helper on this computer (helper/src/host.cpp), which runs
// the model and shares it with phones. Only this computer's browser can reach it.
import { useCallback, useEffect, useState } from "react";
import { COMPUTER_URL } from "@crewbit/shared";

export interface ComputerHelperPhone {
  name: string;
  endpoint: string;
  ramMb: number;
  /** null until it's been checked. */
  online: boolean | null;
  latencyMs: number | null;
}

export interface ComputerStatus {
  app: string;
  version: string;
  name: string;
  /** Since version 1.4. */
  id?: string;
  sync?: { port: number; error: string };
  addresses: string[];
  token: string;
  helloError: string;
  memoryMb: number;
  freeDiskBytes: number;
  modelsDir: string;
  share: boolean;
  helpers: ComputerHelperPhone[];
  models: { file: string; sizeBytes: number; vision?: boolean }[];
  download: { file: string; active: boolean; doneBytes: number; totalBytes: number; error: string } | null;
  engine: {
    state: "idle" | "loading" | "ready" | "error";
    model: string;
    progress: number;
    error: string;
    split: { name: string; endpoint?: string; layers: number }[];
    busy: boolean;
    tokensPerSecond: number;
    /** What happened to a helper lately. Missing in older versions. */
    notice?: string;
  };
}

export interface FoundPhone {
  name: string;
  host: string;
  port: number;
  id: string;
  ramMb: number;
}

export async function computerCall<T = unknown>(path: string, body: unknown = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(COMPUTER_URL + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Crewbit Helper isn't answering. Is its window still open?");
  }
  const json = (await res.json()) as T & { error?: { message: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `Error ${res.status}`);
  return json;
}

/** The program's status, checked every 1.5 seconds; null while it isn't running. */
export function useComputer(): { status: ComputerStatus | null; checked: boolean; refresh: () => Promise<void> } {
  const [status, setStatus] = useState<ComputerStatus | null>(null);
  const [checked, setChecked] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const s = (await (await fetch(`${COMPUTER_URL}/api/status`)).json()) as ComputerStatus;
      setStatus(s.app === "crewbit-main-computer" ? s : null);
    } catch {
      setStatus(null);
    }
    setChecked(true);
  }, []);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    // One at a time: the browser may be asking the user for permission.
    const loop = async () => {
      if (document.visibilityState === "visible") await refresh();
      if (!stop) timer = setTimeout(() => void loop(), 1500);
    };
    void loop();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [refresh]);
  return { status, checked, refresh };
}

/** Whether the user (or a policy) told the browser not to let the site reach this computer. */
export async function accessDenied(): Promise<boolean> {
  for (const name of ["loopback-network", "local-network-access"]) {
    try {
      if ((await navigator.permissions.query({ name: name as PermissionName })).state === "denied") return true;
    } catch {
      /* this browser has no such permission */
    }
  }
  return false;
}

/** Safari doesn't let websites reach programs on the same computer. */
export const isSafari = () => /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);

// ---- models on Hugging Face ---------------------------------------------------

const HF = "https://huggingface.co";
export interface ModelChoice {
  repo: string;
  file: string;
  /** Rough size to show before asking Hugging Face. */
  about: number;
  note: string;
  /** The second file a model needs to see pictures. */
  eyes?: string;
}

/** Describes pictures to the crew's other models, and can chat too. */
export const PICTURE_READER: ModelChoice = {
  repo: "Qwen/Qwen3-VL-2B-Instruct-GGUF",
  file: "Qwen3VL-2B-Instruct-Q4_K_M.gguf",
  eyes: "mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf",
  about: 1.55e9,
  note: "Lets your agents see pictures, on this computer",
};

export const COMPUTER_MODELS: ModelChoice[] = [
  { repo: "unsloth/Qwen3-4B-GGUF", file: "Qwen3-4B-Q4_K_M.gguf", about: 2.5e9, note: "Quick; good for trying it out" },
  { repo: "unsloth/Qwen3-8B-GGUF", file: "Qwen3-8B-Q4_K_M.gguf", about: 5.0e9, note: "Good all-rounder; thinks first" },
  { repo: "bartowski/Meta-Llama-3.1-8B-Instruct-GGUF", file: "Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf", about: 4.9e9, note: "Friendly chat, answers right away" },
  { repo: "unsloth/Qwen3-14B-GGUF", file: "Qwen3-14B-Q4_K_M.gguf", about: 9.0e9, note: "Clearly better answers" },
  { repo: "unsloth/Qwen3-32B-GGUF", file: "Qwen3-32B-Q4_K_M.gguf", about: 19.8e9, note: "The best here; needs a lot of memory" },
];

export async function searchModels(query: string): Promise<string[]> {
  const params = new URLSearchParams({ filter: "gguf", pipeline_tag: "text-generation", sort: "downloads", limit: "15", search: query.trim() });
  const res = await fetch(`${HF}/api/models?${params}`);
  if (!res.ok) throw new Error(`Hugging Face search failed (${res.status}).`);
  return ((await res.json()) as { id: string; gated?: unknown }[]).filter((m) => !m.gated).map((m) => m.id);
}

/** A repo's best single file for home use (Q4_K_M: small with little loss), or the named one, with its exact size. */
export async function modelFile(repo: string, name?: string, eyes?: string): Promise<{ repo: string; file: string; sizeBytes: number; eyes?: string; eyesBytes?: number }> {
  const res = await fetch(`${HF}/api/models/${repo}/tree/main`);
  if (!res.ok) throw new Error(`Hugging Face didn't list this model's files (${res.status}).`);
  const listed = (await res.json()) as { path: string; size: number; lfs?: { size: number } }[];
  const files = listed
    .filter((f) => /^[^/]+\.gguf$/.test(f.path) && !/mmproj|-of-\d+/i.test(f.path))
    .map((f) => ({ repo, file: f.path, sizeBytes: f.lfs?.size ?? f.size }));
  const best = files.find((f) => f.file === name) ?? files.find((f) => /Q4_K_M/i.test(f.file)) ?? files.find((f) => /Q4/i.test(f.file)) ?? files[0];
  if (!best) throw new Error("This model has no file that works here.");
  if (!eyes) return best;
  const second = listed.find((f) => f.path === eyes);
  if (!second) throw new Error("This model's file for pictures isn't on Hugging Face any more.");
  return { ...best, eyes, eyesBytes: second.lfs?.size ?? second.size };
}
