// JS side of the native llama.cpp engine + phone cluster (Android only).
import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

type EventSubscription = { remove(): void };

export interface ClusterPeer {
  name: string;
  host: string;
  port: number;
  ramMb?: number | null;
  bandwidth?: number | null;
  model?: string | null;
  id?: string | null;
  version?: string | null;
  /** "computer" for the Crewbit Helper desktop program; phones leave it unset. */
  kind?: string | null;
}

export interface WorkerStatus {
  state: "stopped" | "starting" | "running" | "error";
  error?: string | null;
  peer?: string | null;
  heldMb: number;
  ramMb: number;
  bandwidth: number;
  throttled: boolean;
  port: number;
  id: string;
  batteryUnrestricted: boolean;
}

export interface PrivateNetworkStatus {
  role: "off" | "host" | "helper";
  networkName: string | null;
  passphrase: string | null;
  /** Typed alternative to the QR code (host only), e.g. ABCD-k3m9x2p7qa. */
  code: string | null;
  hostIp: string | null;
  myIp: string | null;
  band: string | null;
  /** Host: network is up. Helper: the main phone answered recently. */
  connected: boolean;
  error: string | null;
  supported: boolean;
}

interface LlamaClusterNative {
  isSupported(): boolean;
  nativeError(): string | null;
  loadedModel(): string | null;
  localFreeRamMb(): number;
  totalRamMb(): number;
  deviceName(): string;
  loadModel(path: string, contextSize: number): Promise<void>;
  unloadModel(): Promise<void>;
  generate(
    requestId: string,
    messages: { role: string; content: string }[],
    maxTokens: number,
    temperature: number,
    /** GBNF grammar the reply must match, or null for free text. */
    grammar: string | null,
  ): Promise<{ inputTokens: number; outputTokens: number }>;
  stop(): void;
  discover(timeoutMs: number): Promise<ClusterPeer[]>;
  probe(endpoint: string): Promise<boolean>;
  setCluster(endpoints: string[], weights: number[], localWeight: number): Promise<void>;
  lastLoadBuffers(): { name: string; mb: number }[];
  memBandwidth(): Promise<number>;
  latency(endpoints: string[]): Promise<(number | null)[]>;
  hostPrivateNetwork(): Promise<PrivateNetworkStatus>;
  joinPrivateNetwork(name: string, passphrase: string, hostIp: string | null): Promise<PrivateNetworkStatus>;
  leavePrivateNetwork(): Promise<void>;
  privateNetworkStatus(): PrivateNetworkStatus;
  privateNetworkPeers(): ClusterPeer[];
  startWorker(): void;
  stopWorker(): void;
  workerStatus(): WorkerStatus;
  wifiAddress(): string | null;
  requestBatteryUnrestricted(): void;
  setKeepScreenOn(on: boolean): void;
  addListener(event: "onToken", cb: (e: { id: string; text: string }) => void): EventSubscription;
  addListener(event: "onLoadProgress", cb: (e: { progress: number }) => void): EventSubscription;
}

/** Present only in the Android app build (not Expo Go, iOS or the web). */
export const llama: LlamaClusterNative | null =
  Platform.OS === "android" ? requireOptionalNativeModule<LlamaClusterNative>("LlamaCluster") : null;

let supported: boolean | null = null;
/** True when this phone can run GGUF models (arm64 and the engine loaded). */
export function llamaSupported(): boolean {
  if (supported === null) {
    try {
      supported = !!llama?.isSupported();
    } catch {
      supported = false;
    }
  }
  return supported;
}

export const WORKER_PORT = 50052;
/** Addresses on the cluster's private Wi-Fi Direct network. */
export const isPrivateNetAddress = (host: string) => host.startsWith("192.168.49.");
