// Phone cluster settings for the Android app. This phone is the "master" that
// runs the model; workers (Crewbit or PrivateLM phones on the same Wi-Fi) hold
// part of its layers through llama.cpp's RPC backend.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { llama, WORKER_PORT, type ClusterPeer } from "../../modules/llama-cluster";

const KEY = "crewbit:cluster";

export interface ClusterWorker {
  name: string;
  host: string;
  port: number;
  /** Free RAM the worker reported; how much of the model it should hold. */
  ramMb?: number | null;
  id?: string | null;
}

export interface ClusterSettings {
  /** Use the workers when loading a model on this phone. */
  enabled: boolean;
  workers: ClusterWorker[];
}

export async function loadCluster(): Promise<ClusterSettings> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) return { enabled: false, workers: [], ...(JSON.parse(raw) as Partial<ClusterSettings>) };
  } catch {
    /* fall through */
  }
  return { enabled: false, workers: [] };
}

export async function saveCluster(s: ClusterSettings) {
  await AsyncStorage.setItem(KEY, JSON.stringify(s));
}

export const endpointOf = (w: { host: string; port: number }) => `${w.host}:${w.port}`;

export function fromPeer(p: ClusterPeer): ClusterWorker {
  return { name: p.model || p.name, host: p.host, port: p.port, ramMb: p.ramMb ?? null, id: p.id ?? null };
}

/** "192.168.1.20" or "192.168.1.20:50052" → a worker, or null if it doesn't look like an address. */
export function parseManual(input: string): ClusterWorker | null {
  const m = input.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{2,5}))?$/);
  if (!m) return null;
  return { name: m[1], host: m[1], port: m[2] ? Number(m[2]) : WORKER_PORT };
}

/**
 * Before a load: hand the workers to the engine (or clear them). Returns a key
 * describing the setup, so a loaded model is reloaded when the cluster changes.
 * Rejects if a worker can't be reached (llama.cpp would otherwise abort).
 */
export async function applyClusterForLoad(): Promise<string> {
  if (!llama) return "";
  const s = await loadCluster();
  const workers = s.enabled ? s.workers : [];
  if (workers.length === 0) {
    await llama.setCluster([], [], 1);
    return "local";
  }
  const localRam = Math.max(512, llama.localFreeRamMb());
  try {
    await llama.setCluster(
      workers.map(endpointOf),
      workers.map((w) => Math.max(512, w.ramMb ?? localRam)),
      localRam,
    );
  } catch (err) {
    throw new Error(
      `${err instanceof Error ? err.message : String(err)}. Check that each worker phone is sharing (Settings → Phone cluster) and on the same Wi-Fi, or turn the cluster off.`,
    );
  }
  return workers.map(endpointOf).sort().join(",");
}

/** "Pixel 8 62% · POCO F1 38%" after a cluster load, or null when not split. */
export function splitSummary(): string | null {
  if (!llama) return null;
  const buffers = llama.lastLoadBuffers().filter((b) => b.mb > 1);
  if (buffers.length < 2) return null;
  const total = buffers.reduce((n, b) => n + b.mb, 0);
  return buffers
    .map((b) => `${b.name.replace(/^RPC\[|\]$/g, "").replace(/^CPU.*/, "This phone")} ${Math.round((b.mb / total) * 100)}%`)
    .join(" · ");
}
