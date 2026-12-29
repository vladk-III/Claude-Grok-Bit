// How fast each device answers, learned from the replies it gives.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { guessedGbps, HERE, readGb, speedOf, type Device, type LaneDevice } from "@crewbit/shared";
import { llama } from "../../modules/llama-cluster";

const KEY = "crewbit:speeds";

interface Speeds {
  /** GB of model read per second while answering, by device. */
  measured: Record<string, number>;
  /** This phone's memory speed, for a guess before its first reply. */
  memory?: number;
}

let known: Speeds | null = null;
async function speeds(): Promise<Speeds> {
  if (known) return known;
  try {
    known = { measured: {}, ...(JSON.parse((await AsyncStorage.getItem(KEY)) ?? "{}") as Partial<Speeds>) };
  } catch {
    known = { measured: {} };
  }
  return known;
}
const save = (s: Speeds) => AsyncStorage.setItem(KEY, JSON.stringify(s));

/** After a reply of `tokens` words in `ms`; short ones say too little. */
export async function noteSpeed(device: string, m: { file: string; sizeBytes: number }, tokens: number, ms: number) {
  if (tokens < 24 || ms < 500) return;
  const s = await speeds();
  const gbps = (tokens / (ms / 1000)) * readGb(m.file, m.sizeBytes);
  const before = s.measured[device];
  s.measured[device] = before ? before * 0.6 + gbps * 0.4 : gbps;
  await save(s);
}

/** Adds the speed each device is known to have with this model. */
export async function withSpeeds(devices: LaneDevice[], m: { file: string; sizeBytes: number }): Promise<LaneDevice[]> {
  const { measured } = await speeds();
  return devices.map((d) => (measured[d.id] ? { ...d, speed: speedOf(m.file, m.sizeBytes, measured[d.id]) } : d));
}

/** This phone, for telling which models suit it. */
export async function thisPhone(): Promise<Device & { measured: boolean }> {
  const s = await speeds();
  const measured = s.measured[HERE];
  if (!measured && !s.memory) {
    s.memory = (await llama?.memBandwidth().catch(() => 0)) || 30;
    await save(s);
  }
  return { totalRamMb: llama?.totalRamMb() ?? 0, gbps: measured ?? guessedGbps(s.memory!), measured: !!measured };
}
