// JS side of the native llama.cpp engine + phone cluster. Android runs models and
// hosts clusters; iPhone and iPad only help another phone (`helper`).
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
  /** "computer" (Thingkin Helper), "ipad" or "iphone"; Android phones leave it unset. */
  kind?: string | null;
}

export interface WorkerStatus {
  /** "paused": overnight mode is on and the phone isn't charging. */
  state: "stopped" | "starting" | "running" | "paused" | "error";
  error?: string | null;
  peer?: string | null;
  heldMb: number;
  ramMb: number;
  bandwidth: number;
  throttled: boolean;
  port: number;
  id: string;
  batteryUnrestricted: boolean;
  /** Android: keeps helping with the screen locked, whenever it's charging. */
  overnight?: boolean;
  charging?: boolean;
  /** iOS: why the main phone may not find this device by itself. */
  notice?: string | null;
}

export interface PrivateNetworkStatus {
  role: "off" | "host" | "helper";
  networkName: string | null;
  passphrase: string | null;
  /** Typed alternative to the QR code (host only), e.g. ABCD-k3m9x2p7qa. */
  code: string | null;
  hostIp: string | null;
  /** Main phone: set while it shows a code for helpers on the same Wi-Fi. */
  pairToken?: string | null;
  /** iOS helper: the person still has to pick the network in Settings. */
  needsWifi?: boolean;
  myIp: string | null;
  band: string | null;
  /** Host: network is up. Helper: the main phone answered recently. */
  connected: boolean;
  error: string | null;
  supported: boolean;
}

/** What every device can do: lend itself to another phone's cluster. */
interface HelperNative {
  deviceName(): string;
  startWorker(): void;
  stopWorker(): void;
  workerStatus(): WorkerStatus;
  wifiAddress(): string | null;
  setKeepScreenOn(on: boolean): void;
  joinPrivateNetwork(name: string, passphrase: string, hostIp: string | null): Promise<PrivateNetworkStatus>;
  /** Same Wi-Fi: announce this helper to the main phone whose code was scanned. */
  joinWifi(host: string, token: string): Promise<PrivateNetworkStatus>;
  leavePrivateNetwork(): Promise<void>;
  privateNetworkStatus(): PrivateNetworkStatus;
}

interface LlamaClusterNative extends HelperNative {
  isSupported(): boolean;
  nativeError(): string | null;
  /** Copies of models are kept in slots: 0 is this phone's own, alone or shared; the others are held by helpers. */
  loadedModel(slot: number): string | null;
  localFreeRamMb(): number;
  totalRamMb(): number;
  /** `eyes`: the vision file of a model that can see pictures. */
  loadModel(slot: number, path: string, contextSize: number, eyes: string | null): Promise<void>;
  unloadModel(slot: number): Promise<void>;
  generate(
    slot: number,
    requestId: string,
    messages: { role: string; content: string }[],
    maxTokens: number,
    temperature: number,
    /** GBNF grammar the reply must match, or null for free text. */
    grammar: string | null,
    /** Path of a picture, shown to the model where a message says PICTURE_MARK. */
    picture: string | null,
  ): Promise<{ inputTokens: number; outputTokens: number }>;
  /** The last reply's tokens, for carryOn() after a helper left. */
  replySoFar(slot: number): number[];
  /** The next generate() on this slot, with the same messages, goes on after `said`. */
  carryOn(slot: number, said: number[]): void;
  stop(slot: number): void;
  discover(timeoutMs: number): Promise<ClusterPeer[]>;
  probe(endpoint: string): Promise<boolean>;
  /**
   * `localWeight` 0: the helpers hold all of it. `bySpeed`: the load measures each
   * device and makes replies as fast as it can; otherwise layers go by weight.
   */
  setCluster(slot: number, endpoints: string[], weights: number[], localWeight: number, bySpeed: boolean): Promise<void>;
  /** Helpers the last load left out, because replies are faster without them. */
  leftOut(slot: number): string[];
  lastLoadBuffers(slot: number): { name: string; mb: number }[];
  memBandwidth(): Promise<number>;
  latency(endpoints: string[]): Promise<(number | null)[]>;
  hostPrivateNetwork(): Promise<PrivateNetworkStatus>;
  startWifiPairing(): Promise<PrivateNetworkStatus>;
  privateNetworkPeers(): ClusterPeer[];
  requestBatteryUnrestricted(): void;
  setOvernight(on: boolean): void;
  addListener(event: "onToken", cb: (e: { id: string; text: string }) => void): EventSubscription;
  addListener(event: "onLoadProgress", cb: (e: { slot: number; progress: number }) => void): EventSubscription;
}

/** Present only in the Android app build (not Expo Go, iOS or the web). */
export const llama: LlamaClusterNative | null =
  Platform.OS === "android" ? requireOptionalNativeModule<LlamaClusterNative>("LlamaCluster") : null;

/** Helping another phone: the Android app, and the iPhone/iPad app. */
export const helper: HelperNative | null =
  llama ?? (Platform.OS === "ios" ? requireOptionalNativeModule<HelperNative>("LlamaCluster") : null);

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

/** Stands for the picture in a message's text. */
export const PICTURE_MARK = "<__media__>";

/** Most copies of models at once: this phone's, and one per helper. */
export const SLOTS = 6;

export const WORKER_PORT = 50052;
/** Addresses on the cluster's private Wi-Fi Direct network. */
export const isPrivateNetAddress = (host: string) => host.startsWith("192.168.49.");
