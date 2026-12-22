// Phone cluster settings for the Android app. This phone is the "master" that
// runs the model; workers (Crewbit or PrivateLM phones on the same Wi-Fi) hold
// part of its layers through llama.cpp's RPC backend.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { PermissionsAndroid, Platform, type Permission } from "react-native";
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

/**
 * Adds helpers that announced themselves, and follows ones whose address
 * changed. Returns null when there's nothing new.
 */
export function mergeAnnounced(workers: ClusterWorker[], peers: ClusterPeer[]): ClusterWorker[] | null {
  let next = workers;
  for (const w of peers.map(fromPeer)) {
    if (next.some((x) => endpointOf(x) === endpointOf(w))) continue;
    const i = w.id ? next.findIndex((x) => x.id === w.id) : -1;
    next = i < 0 ? [...next, w] : next.map((x, j) => (j === i ? w : x));
  }
  return next === workers ? null : next;
}

/** "192.168.1.20" or "192.168.1.20:50052" → a worker, or null if it doesn't look like an address. */
export function parseManual(input: string): ClusterWorker | null {
  const m = input.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{2,5}))?$/);
  if (!m) return null;
  return { name: m[1], host: m[1], port: m[2] ? Number(m[2]) : WORKER_PORT };
}

/** Helpers left out of the last load because they didn't answer. */
let skipped: string[] = [];

/**
 * Before a load: hand the reachable workers to the engine (or clear them).
 * Helpers that don't answer are left out rather than failing the load
 * (llama.cpp would abort on them). Returns a key describing the setup, so a
 * loaded model is reloaded when the cluster changes.
 */
export async function applyClusterForLoad(): Promise<string> {
  if (!llama) return "";
  const engine = llama;
  const s = await loadCluster();
  const all = s.enabled ? s.workers : [];
  const ok = await Promise.all(all.map((w) => engine.probe(endpointOf(w)).catch(() => false)));
  const workers = all.filter((_, i) => ok[i]);
  skipped = all.filter((_, i) => !ok[i]).map((w) => w.name);
  if (workers.length === 0) {
    await engine.setCluster([], [], 1);
    return "local";
  }
  const localRam = Math.max(512, engine.localFreeRamMb());
  try {
    await engine.setCluster(
      workers.map(endpointOf),
      workers.map((w) => Math.max(512, w.ramMb ?? localRam)),
      localRam,
    );
  } catch (err) {
    throw new Error(
      `${err instanceof Error ? err.message : String(err)}. Check that the helper is still running and on the same Wi-Fi, or turn the cluster off.`,
    );
  }
  return workers.map(endpointOf).sort().join(",");
}

/** Names of helpers that were unreachable at the last load. */
export const skippedHelpers = () => skipped;

/** Asks for what Wi-Fi Direct needs: "Nearby devices" (Android 13+) or location (older). */
export async function ensureNearbyPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  const perm = (Platform.Version as number) >= 33 ? "android.permission.NEARBY_WIFI_DEVICES" : PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
  const result = await PermissionsAndroid.request(perm as Permission, {
    title: "Connect phones directly",
    message: "Crewbit uses Wi-Fi Direct to link your phones without a router. It doesn't track your location.",
    buttonPositive: "OK",
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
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
