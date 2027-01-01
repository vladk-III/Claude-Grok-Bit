// Everything the phone cluster screens share: who helps, how they're linked and
// what this device is doing for others, checked every 2 seconds.
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import type { AnyPairing } from "@crewbit/shared";
import { helper, isPrivateNetAddress, llama, type ClusterPeer, type PrivateNetworkStatus, type WorkerStatus } from "../../modules/llama-cluster";
import { endpointOf, ensureNearbyPermission, loadCluster, mergeAnnounced, saveCluster, type ClusterSettings, type ClusterWorker } from "./cluster";

/** iPhone and iPad can lend themselves to a cluster, but don't run or host models. */
export const helperOnly = Platform.OS === "ios";
export const thisDevice = helperOnly ? (helper?.deviceName() ?? "device") : "phone";

export type ClusterRole = "main" | "helper";

export function useCluster() {
  const [settings, setSettings] = useState<ClusterSettings | null>(null);
  const settingsRef = useRef<ClusterSettings | null>(null);
  const [role, setRole] = useState<ClusterRole>(helperOnly ? "helper" : "main");
  const [worker, setWorker] = useState<WorkerStatus | null>(null);
  const [net, setNet] = useState<PrivateNetworkStatus | null>(null);
  const [latency, setLatency] = useState<Record<string, number | null>>({});
  const [found, setFound] = useState<ClusterPeer[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const ip = helper?.wifiAddress() ?? null;
  // Hiding the code only hides it: paired helpers keep reporting in.
  const [codeShown, setCodeShown] = useState(false);
  const pairCode = codeShown && net?.pairToken && ip ? { host: ip, token: net.pairToken } : null;

  const update = useCallback(async (next: ClusterSettings) => {
    settingsRef.current = next;
    setSettings(next);
    await saveCluster(next);
  }, []);

  useEffect(() => {
    void loadCluster().then((s) => {
      settingsRef.current = s;
      setSettings(s);
    });
    const tick = () => {
      setWorker(helper?.workerStatus() ?? null);
      const n = helper?.privateNetworkStatus() ?? null;
      setNet(n);
      // Main phone: helpers that scanned its code add themselves.
      const cur = settingsRef.current;
      if ((n?.role === "host" || n?.pairToken) && cur) {
        const workers = mergeAnnounced(cur.workers, llama?.privateNetworkPeers() ?? []);
        if (workers) void update({ ...cur, enabled: true, workers });
      }
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => clearInterval(id);
  }, [update]);

  const sharing = worker?.state === "running" || worker?.state === "starting" || worker?.state === "paused";
  useEffect(() => {
    if (sharing || net?.role === "helper") setRole("helper");
  }, [sharing, net?.role]);
  // A helper runs at full speed only while the app is on screen; overnight it may lock.
  const keepOn = sharing && !worker?.overnight;
  useEffect(() => {
    helper?.setKeepScreenOn(!!keepOn);
  }, [keepOn]);

  // Measure each helper's round trip: it, not bandwidth, sets the speed.
  const workersKey = settings?.workers.map(endpointOf).join(",") ?? "";
  const measure = useCallback(async () => {
    const list = settingsRef.current?.workers ?? [];
    if (!llama || list.length === 0) return;
    const ms = await llama.latency(list.map(endpointOf));
    setLatency(Object.fromEntries(list.map((w, i) => [endpointOf(w), ms[i]])));
  }, []);
  useEffect(() => {
    void measure();
    // Shows a helper that leaves or comes back while this screen is open.
    const id = setInterval(() => void measure(), 10_000);
    return () => clearInterval(id);
  }, [workersKey, measure]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setStatus("");
    try {
      await fn();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const hostNetwork = () =>
    run("host", async () => {
      if (!(await ensureNearbyPermission())) throw new Error("Thingkin needs the Nearby devices permission to link phones directly.");
      setNet(await llama!.hostPrivateNetwork());
      if (settingsRef.current && !settingsRef.current.enabled) await update({ ...settingsRef.current, enabled: true });
    });

  const stopNetwork = () =>
    run("stop", async () => {
      await llama!.leavePrivateNetwork();
      // Helpers on the private network are gone with it.
      const cur = settingsRef.current;
      if (cur) await update({ ...cur, workers: cur.workers.filter((w) => !isPrivateNetAddress(w.host)) });
      setNet(llama!.privateNetworkStatus());
    });

  const showWifiCode = () =>
    run("pair", async () => {
      if (!ip) throw new Error("Connect this phone to Wi-Fi first.");
      setNet(await llama!.startWifiPairing());
      setCodeShown(true);
    });

  const share = () => {
    if (llama && !worker?.batteryUnrestricted) llama.requestBatteryUnrestricted();
    helper!.startWorker();
    setWorker(helper!.workerStatus());
  };

  const join = ({ kind, info }: AnyPairing) =>
    run("join", async () => {
      if (kind === "wifi") {
        setNet(await helper!.joinWifi(info.host, info.token));
        share();
        return;
      }
      if (helperOnly) {
        setNet(await helper!.joinPrivateNetwork(info.name, info.passphrase, info.host ?? null));
        share();
        return;
      }
      if (!(await ensureNearbyPermission())) throw new Error("Thingkin needs the Nearby devices permission to link phones directly.");
      if (!worker?.batteryUnrestricted) llama!.requestBatteryUnrestricted();
      llama!.startWorker();
      setStatus("Joining the main phone's network…");
      setNet(await llama!.joinPrivateNetwork(info.name, info.passphrase, info.host ?? null));
      setStatus("✓ Joined. The main phone adds this phone automatically.");
    });

  const stopHelping = () =>
    run("stop", async () => {
      helper!.stopWorker();
      if (net?.role === "helper") await helper!.leavePrivateNetwork();
      setNet(helper!.privateNetworkStatus());
      setWorker(helper!.workerStatus());
    });

  const addWorker = async (w: ClusterWorker) => {
    const cur = settingsRef.current;
    if (!cur) return;
    if (cur.workers.some((x) => endpointOf(x) === endpointOf(w) || (w.id && x.id === w.id))) {
      setStatus(`${w.name} is already added.`);
      return;
    }
    if (!(await llama!.probe(endpointOf(w)))) {
      setStatus(`Can't reach ${endpointOf(w)}. Is it sharing, on the same Wi-Fi?`);
      return;
    }
    await update({ ...settingsRef.current, enabled: true, workers: [...cur.workers, w] });
    setStatus(`✓ Added ${w.name}.`);
  };

  const findOnWifi = () =>
    run("scan", async () => {
      const peers = await llama!.discover(4000);
      setFound(peers);
      if (!peers.length) setStatus("No sharing phones or computers found. Add one by the address it shows.");
    });

  const setOvernight = (on: boolean) => {
    llama?.setOvernight(on);
    setWorker(helper?.workerStatus() ?? null);
  };

  return {
    settings, update, role, setRole, worker, net, latency, found, busy, status, setStatus, ip, pairCode, setCodeShown, sharing,
    measure, hostNetwork, stopNetwork, showWifiCode, share, join, stopHelping, addWorker, findOnWifi, setOvernight,
  };
}

export type ClusterState = ReturnType<typeof useCluster>;
