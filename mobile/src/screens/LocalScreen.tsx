// "Local AI" tab (Android app): GGUF models from Hugging Face that run on this
// phone, and the phone cluster that spreads a bigger model across phones.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Linking, Platform, Pressable, ScrollView, Text, View } from "react-native";
import {
  decodeAnyPairing,
  encodePairing,
  encodeWifiPairing,
  latencyRating,
  newId,
  normalizeAgent,
  tokenOverheadMs,
  typedWifiPairing,
  type AnyPairing,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { helper, isPrivateNetAddress, llama, llamaSupported, type ClusterPeer, type PrivateNetworkStatus, type WorkerStatus } from "../../modules/llama-cluster";
import { QrCode } from "../components/QrCode";
import { QrScanner } from "../components/QrScanner";
import {
  endpointOf,
  ensureNearbyPermission,
  fromPeer,
  loadCluster,
  mergeAnnounced,
  parseManual,
  saveCluster,
  skippedHelpers,
  splitSummary,
  type ClusterSettings,
  type ClusterWorker,
} from "../local/cluster";
import {
  LOCAL_PROVIDER_ID,
  SUGGESTED_GGUF,
  cancelDownload,
  deleteAllGguf,
  deleteGguf,
  downloadGguf,
  downloadedGguf,
  ensureLoaded,
  freeDiskBytes,
  modelsDiskBytes,
  ggufFiles,
  searchGguf,
  type GgufChoice,
  type GgufModel,
} from "../local/gguf";
import { Button, Chip, Field, Input, Row, useTheme } from "../ui";

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

/** iPhone and iPad can lend themselves to a cluster, but don't run or host models. */
const helperOnly = Platform.OS === "ios";
const thisDevice = helperOnly ? (helper?.deviceName() ?? "device") : "phone";

export function LocalScreen({ app }: { app: CrewbitState }) {
  const t = useTheme();
  if (helperOnly && helper) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: t.text, fontSize: 24, fontWeight: "700" }}>Local AI</Text>
        <Text style={{ color: t.muted }}>
          Lend this {thisDevice} to your Android phone, so together they can run a model too big for the phone alone. You
          chat on the Android phone.
        </Text>
        <Cluster />
      </ScrollView>
    );
  }
  if (!llamaSupported()) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Text style={{ color: t.text, fontSize: 24, fontWeight: "700" }}>Local AI</Text>
        <Text style={{ color: t.muted }}>
          On-device models and the phone cluster need the Crewbit Android app on a 64-bit phone (see Get the app on the
          website). {llama?.nativeError() ? `Engine error: ${llama.nativeError()}` : ""}
        </Text>
      </ScrollView>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: t.text, fontSize: 24, fontWeight: "700" }}>Local AI</Text>
      <Text style={{ color: t.muted }}>
        Run open models from Hugging Face on this phone: private, free and offline. Join phones together to run models
        too big for one.
      </Text>
      <Models app={app} />
      <Cluster />
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ padding: 14, gap: 10, borderRadius: 12, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: "700" }}>{title}</Text>
      {children}
    </View>
  );
}

function Note({ children, color }: { children: ReactNode; color?: string }) {
  const t = useTheme();
  return <Text style={{ color: color ?? t.muted, fontSize: 13 }}>{children}</Text>;
}

function ProgressBar({ value }: { value: number }) {
  const t = useTheme();
  return (
    <View style={{ height: 4, backgroundColor: t.panel2, borderRadius: 2, overflow: "hidden" }}>
      <View style={{ width: `${Math.round(value * 100)}%`, height: 4, backgroundColor: t.accent }} />
    </View>
  );
}

// ---------------------------------------------------------------------------

function Models({ app }: { app: CrewbitState }) {
  const t = useTheme();
  const [models, setModels] = useState<GgufModel[]>([]);
  const [busy, setBusy] = useState<{ file: string; progress: number } | null>(null);
  const [loading, setLoading] = useState<{ file: string; progress: number } | null>(null);
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ repo: string; downloads: number }[] | null>(null);
  const [picking, setPicking] = useState<{ repo: string; files: { file: string; sizeBytes: number }[] } | null>(null);
  const [free, setFree] = useState<number | null>(null);
  const [used, setUsed] = useState(0);
  const ramGb = (llama?.totalRamMb() ?? 0) / 1024;

  const reload = useCallback(async () => {
    setModels(await downloadedGguf());
    setFree(await freeDiskBytes());
    setUsed(await modelsDiskBytes());
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const ensureProvider = () => {
    if (!app.providers.some((p) => p.id === LOCAL_PROVIDER_ID)) {
      app.saveProvider({ id: LOCAL_PROVIDER_ID, name: "On this device", kind: "local", baseUrl: "", apiKey: "" });
    }
  };

  const download = async (choice: { repo: string; file: string; sizeBytes: number }) => {
    if (busy) return;
    setStatus("");
    setBusy({ file: choice.file, progress: 0 });
    try {
      await downloadGguf(choice, (p) => setBusy({ file: choice.file, progress: p }));
      ensureProvider();
      setStatus(`✓ ${choice.file} downloaded. Tap "New agent" to chat with it.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatus(/cancel/i.test(msg) ? "Download cancelled." : msg);
    } finally {
      setBusy(null);
      void reload();
    }
  };

  const usedBy = (file: string) => {
    const names = app.agents.filter((a) => a.provider === LOCAL_PROVIDER_ID && a.model === file).map((a) => a.name);
    return names.length ? `\n\nUsed by: ${names.join(", ")}. Those agents will need another model.` : "";
  };

  const confirmDelete = (m: GgufModel) =>
    Alert.alert(`Delete ${m.file.replace(/\.gguf$/i, "")}?`, `Frees ${gb(m.sizeBytes)}. You can download it again later.${usedBy(m.file)}`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void deleteGguf(m.file)
            .then(() => setStatus(`✓ Deleted ${m.file}.`))
            .catch((e) => setStatus(String(e)))
            .finally(reload),
      },
    ]);

  const confirmDeleteAll = () =>
    Alert.alert("Delete all models?", `Frees ${gb(used)}, including unfinished downloads. Agents that use them will need another model.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete all",
        style: "destructive",
        onPress: () =>
          void deleteAllGguf()
            .then(() => setStatus("✓ All on-device models deleted."))
            .catch((e) => setStatus(String(e)))
            .finally(reload),
      },
    ]);

  const newAgent = (m: GgufModel) => {
    ensureProvider();
    const name = m.file.replace(/\.gguf$/i, "").replace(/[-_]Q\d.*$/i, "").slice(0, 40);
    app.saveAgent(
      normalizeAgent({
        id: newId("agent"),
        name,
        emoji: "📱",
        color: "#14b8a6",
        tagline: "Runs on this phone",
        systemPrompt: "You are a concise, helpful assistant running privately on the user's phone.",
        provider: LOCAL_PROVIDER_ID,
        model: m.file,
      }),
    );
    setStatus(`Added agent "${name}". Put it in a crew under Crews, or edit an existing agent to use it.`);
  };

  const warmUp = async (m: GgufModel) => {
    setLoading({ file: m.file, progress: 0 });
    setStatus("");
    try {
      await ensureLoaded(m.file, (p) => setLoading({ file: m.file, progress: p }));
      const split = splitSummary();
      const skipped = skippedHelpers();
      setStatus(
        (split ? `✓ Loaded across the cluster: ${split}` : `✓ ${m.file} is loaded and ready.`) +
          (skipped.length ? ` (${skipped.join(", ")} didn't answer, so this load skipped them.)` : ""),
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(null);
    }
  };

  const openRepo = async (repo: string) => {
    setStatus("Listing files…");
    try {
      const files = (await ggufFiles(repo)).slice(0, 8);
      setPicking({ repo, files });
      setStatus(files.length ? "" : "That repo has no single-file GGUF models.");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const choiceRow = (c: GgufChoice | { repo: string; file: string; sizeBytes: number; note?: string; cluster?: boolean }) => {
    const have = models.some((m) => m.file === c.file);
    const tooBig = !c.cluster && c.sizeBytes / 1e9 > ramGb * 0.45;
    return (
      <View key={c.file} style={{ gap: 4, paddingVertical: 6, borderTopWidth: 1, borderColor: t.border }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text }} numberOfLines={1}>
              {c.file.replace(/\.gguf$/i, "")}
            </Text>
            <Note color={c.cluster ? t.accent : undefined}>
              {gb(c.sizeBytes)}
              {"note" in c && c.note ? ` · ${c.note}` : ""}
              {tooBig ? " · may not fit this phone's memory" : ""}
            </Note>
          </View>
          <Button title={have ? "Downloaded" : busy?.file === c.file ? `${Math.round(busy.progress * 100)}%` : "Download"} disabled={have || !!busy} onPress={() => void download(c)} />
        </View>
        {busy?.file === c.file && <ProgressBar value={busy.progress} />}
      </View>
    );
  };

  return (
    <Section title="On-device models">
      <Note>
        This phone: {ramGb.toFixed(0)} GB memory{free !== null ? ` · ${gb(free)} free storage` : ""}
        {used > 0 ? ` · models use ${gb(used)}` : ""}. Models up to about
        a third of the phone's memory run well; bigger ones need the cluster below. Download on Wi-Fi.
      </Note>

      {models.length > 0 && <Text style={{ color: t.text, fontWeight: "700" }}>Downloaded</Text>}
      {models.map((m) => (
        <View key={m.file} style={{ gap: 6, paddingVertical: 6, borderTopWidth: 1, borderColor: t.border }}>
          <Text style={{ color: t.text }} numberOfLines={1}>
            {m.file.replace(/\.gguf$/i, "")} <Text style={{ color: t.muted, fontSize: 12 }}>{gb(m.sizeBytes)}</Text>
          </Text>
          {loading?.file === m.file && <ProgressBar value={loading.progress} />}
          <Row>
            <Chip label="New agent" onPress={() => newAgent(m)} />
            <Chip label={loading?.file === m.file ? "Loading…" : "Load now"} onPress={() => void warmUp(m)} />
            <Chip label="🗑 Delete" onPress={() => confirmDelete(m)} />
          </Row>
        </View>
      ))}
      {used > 0 && !busy && (
        <Button title={`Delete all models (${gb(used)})`} kind="danger" onPress={confirmDeleteAll} />
      )}

      <Text style={{ color: t.text, fontWeight: "700", marginTop: 4 }}>Suggested</Text>
      {SUGGESTED_GGUF.map(choiceRow)}
      {busy && <Button title="Cancel download" kind="danger" onPress={() => void cancelDownload()} />}

      <Text style={{ color: t.text, fontWeight: "700", marginTop: 4 }}>Search Hugging Face</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input value={query} onChangeText={setQuery} placeholder="e.g. qwen, llama, gemma, mistral" autoCapitalize="none" onSubmitEditing={() => void searchGguf(query).then(setResults, (e) => setStatus(String(e)))} />
        </View>
        <Button title="Search" onPress={() => void searchGguf(query).then(setResults, (e) => setStatus(String(e)))} />
      </View>
      {picking ? (
        <>
          <Note>Files in {picking.repo} (Q4_K_M is usually the best balance):</Note>
          {picking.files.map((f) => choiceRow({ repo: picking.repo, ...f }))}
          <Button title="Back to results" onPress={() => setPicking(null)} />
        </>
      ) : (
        results?.map((r) => (
          <Pressable key={r.repo} onPress={() => void openRepo(r.repo)} style={{ paddingVertical: 8, borderTopWidth: 1, borderColor: t.border }}>
            <Text style={{ color: t.text }}>{r.repo}</Text>
            <Note>{r.downloads.toLocaleString()} downloads · tap to see files</Note>
          </Pressable>
        ))
      )}
      {status ? <Note color={/^✓/.test(status) ? "#10b981" : t.accent}>{status}</Note> : null}
    </Section>
  );
}

// ---------------------------------------------------------------------------

type ClusterRole = "main" | "helper";

function Cluster() {
  const t = useTheme();
  const [settings, setSettings] = useState<ClusterSettings | null>(null);
  const settingsRef = useRef<ClusterSettings | null>(null);
  const [role, setRole] = useState<ClusterRole>(helperOnly ? "helper" : "main");
  const [worker, setWorker] = useState<WorkerStatus | null>(null);
  const [net, setNet] = useState<PrivateNetworkStatus | null>(null);
  const [latency, setLatency] = useState<Record<string, number | null>>({});
  const [found, setFound] = useState<ClusterPeer[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [showRouter, setShowRouter] = useState(false);
  const [status, setStatus] = useState("");
  const ip = helper?.wifiAddress() ?? null;
  const pairCode = net?.pairToken && ip ? { host: ip, token: net.pairToken } : null;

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
        if (workers) void update({ enabled: true, workers });
      }
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => clearInterval(id);
  }, [update]);

  const sharing = worker?.state === "running" || worker?.state === "starting";
  useEffect(() => {
    if (sharing || net?.role === "helper") setRole("helper");
  }, [sharing, net?.role]);
  // A helper runs at full speed only while the app is on screen.
  useEffect(() => {
    helper?.setKeepScreenOn(!!sharing);
  }, [sharing]);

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
      if (!(await ensureNearbyPermission())) throw new Error("Crewbit needs the Nearby devices permission to link phones directly.");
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
    });

  const hideWifiCode = () =>
    run("pair", async () => {
      await llama!.leavePrivateNetwork();
      setNet(llama!.privateNetworkStatus());
    });

  const share = () => {
    if (llama && !worker?.batteryUnrestricted) llama.requestBatteryUnrestricted();
    helper!.startWorker();
    setWorker(helper!.workerStatus());
  };

  const join = ({ kind, info }: AnyPairing) =>
    run("join", async () => {
      setScanning(false);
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
      if (!(await ensureNearbyPermission())) throw new Error("Crewbit needs the Nearby devices permission to link phones directly.");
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
      setStatus(`Can't reach ${endpointOf(w)}. Is that phone sharing, on the same Wi-Fi?`);
      return;
    }
    await update({ enabled: true, workers: [...cur.workers, w] });
    setStatus(`✓ Added ${w.name}.`);
  };

  if (!settings) return null;
  const lat = settings.workers.map((w) => latency[endpointOf(w)]);
  const overhead = tokenOverheadMs(lat);
  const toneColor = (tone: "good" | "ok" | "bad") => (tone === "good" ? "#10b981" : tone === "ok" ? t.accent : t.danger);

  return (
    <Section title="Phone cluster">
      <Note>Link phones to run a model too big for one. The main phone runs the model; helpers each hold part of it.</Note>
      {!helperOnly && (
      <View style={{ flexDirection: "row", gap: 8 }}>
        {(
          [
            ["main", "📱 This phone runs it"],
            ["helper", "🤝 Help another phone"],
          ] as const
        ).map(([id, label]) => (
          <Pressable
            key={id}
            onPress={() => setRole(id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: role === id }}
            style={{
              flex: 1,
              padding: 12,
              borderRadius: 10,
              borderWidth: 2,
              alignItems: "center",
              borderColor: role === id ? t.accent : t.border,
              backgroundColor: role === id ? "#f9731619" : t.panel2,
            }}
          >
            <Text style={{ color: t.text, fontWeight: "700", fontSize: 13 }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      )}

      {role === "main" ? (
        <>
          {net?.role === "host" ? (
            <View style={{ alignItems: "center", gap: 8, padding: 12, borderRadius: 12, backgroundColor: t.panel2 }}>
              <Text style={{ color: "#10b981", fontWeight: "700" }}>
                ✓ Private network on{net.band ? ` (${net.band})` : ""}
              </Text>
              <QrCode value={encodePairing({ name: net.networkName ?? "", passphrase: net.passphrase ?? "", host: net.hostIp ?? undefined })} />
              <Text style={{ color: t.text, textAlign: "center" }}>
                On each helper phone: Local AI → Help another phone → <Text style={{ fontWeight: "700" }}>Scan code</Text>
              </Text>
              {net.code && (
                <Text style={{ color: t.muted, fontSize: 13 }} selectable>
                  Or type: <Text style={{ color: t.text, fontWeight: "700", letterSpacing: 1 }}>{net.code}</Text>
                </Text>
              )}
              <Note>iPhone or iPad: scanning works too, but you then pick this network yourself in Settings → Wi-Fi. Sharing a Wi-Fi router (below) is easier.</Note>
              <Button title="Stop private network" kind="danger" disabled={!!busy} onPress={() => void stopNetwork()} />
            </View>
          ) : (
            <Pressable
              onPress={() => void hostNetwork()}
              disabled={!!busy}
              style={{ padding: 14, borderRadius: 12, borderWidth: 2, borderColor: t.accent, backgroundColor: "#f9731614", gap: 4 }}
            >
              <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>
                {busy === "host" ? "Starting…" : "📡 Start a private network (recommended)"}
              </Text>
              <Text style={{ color: t.muted, fontSize: 13 }}>
                This phone makes its own fast Wi-Fi link. No router needed: helpers scan a code and join. Phones keep their internet.
              </Text>
            </Pressable>
          )}

          <Text style={{ color: t.text, fontWeight: "700", marginTop: 4 }}>
            Helpers {settings.workers.length ? `(${settings.workers.length})` : ""}
          </Text>
          {settings.workers.length === 0 && <Note>None yet. Helpers appear here as they join.</Note>}
          {settings.workers.map((w) => {
            const ms = latency[endpointOf(w)];
            const r = latencyRating(ms);
            return (
              <View key={endpointOf(w)} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text }} numberOfLines={1}>
                    {w.name}
                  </Text>
                  <Text style={{ color: t.muted, fontSize: 12 }}>
                    {endpointOf(w)}
                    {w.ramMb ? ` · ${Math.round(w.ramMb / 1024)} GB free` : ""}
                  </Text>
                </View>
                {endpointOf(w) in latency && (
                  <Text style={{ color: toneColor(r.tone), fontSize: 12, fontWeight: "600" }}>
                    {ms != null ? `${Math.round(ms)} ms · ` : ""}
                    {r.label}
                  </Text>
                )}
                <Pressable hitSlop={10} onPress={() => void update({ ...settings, workers: settings.workers.filter((x) => x !== w) })}>
                  <Text style={{ color: t.danger, fontSize: 18 }}>×</Text>
                </Pressable>
              </View>
            );
          })}
          {settings.workers.length > 0 && (
            <>
              <Note>
                The network adds about {Math.round(overhead)} ms to each word. Under 40 ms feels smooth.{" "}
                {overhead > 80 ? "Move the phones closer together, or use the private network." : ""}
              </Note>
              <Row>
                <Chip label="Re-check speed" onPress={() => void measure()} />
                <Chip label="Cluster off" selected={!settings.enabled} onPress={() => void update({ ...settings, enabled: false })} />
                <Chip label="Cluster on" selected={settings.enabled} onPress={() => void update({ ...settings, enabled: true })} />
              </Row>
            </>
          )}

          <Pressable onPress={() => setShowRouter((v) => !v)} hitSlop={8}>
            <Text style={{ color: t.muted, fontSize: 13 }}>{showRouter ? "▾" : "▸"} Or use your Wi-Fi router</Text>
          </Pressable>
          {showRouter && (
            <>
              {pairCode ? (
                <View style={{ alignItems: "center", gap: 8, padding: 12, borderRadius: 12, backgroundColor: t.panel2 }}>
                  <QrCode value={encodeWifiPairing(pairCode)} />
                  <Text style={{ color: t.text, textAlign: "center" }}>
                    On each phone, iPhone or iPad on this Wi-Fi: Crewbit → Local AI →{" "}
                    <Text style={{ fontWeight: "700" }}>Scan the main phone's code</Text>. It adds itself here.
                  </Text>
                  <Text style={{ color: t.muted, fontSize: 13 }} selectable>
                    Or type: <Text style={{ color: t.text, fontWeight: "700" }}>{typedWifiPairing(pairCode)}</Text>
                  </Text>
                  <Button title="Hide code" disabled={!!busy} onPress={() => void hideWifiCode()} />
                </View>
              ) : (
                net?.role !== "host" && (
                  <Button title="📷 Show a code for helpers to scan" kind="primary" disabled={!!busy} onPress={() => void showWifiCode()} />
                )
              )}
              <Button
                title={busy === "scan" ? "Searching…" : "Find sharing phones and computers on this Wi-Fi"}
                disabled={!!busy}
                onPress={() =>
                  void run("scan", async () => {
                    const peers = await llama!.discover(4000);
                    setFound(peers);
                    if (!peers.length) setStatus("No sharing phones or computers found. Add one by the address it shows.");
                  })
                }
              />
              {found?.map((p) => (
                <View key={`${p.host}:${p.port}`} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text style={{ color: t.text, flex: 1 }} numberOfLines={1}>
                    {p.kind === "computer" ? "💻 " : "📱 "}
                    {p.model || p.name}{" "}
                    <Text style={{ color: t.muted, fontSize: 12 }}>
                      {p.host} · {Math.round((p.ramMb ?? 0) / 1024)} GB free
                    </Text>
                  </Text>
                  <Chip label="Add" onPress={() => void addWorker(fromPeer(p))} />
                </View>
              ))}
              <Note>
                Computers can help too: run the free Crewbit Helper on a Windows PC, Mac or Linux machine on the same Wi-Fi
                (download it from the Crewbit website, under Get the app). It shows up here with a 💻.
              </Note>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Input value={manual} onChangeText={setManual} placeholder="192.168.1.20:50052" autoCapitalize="none" keyboardType="numbers-and-punctuation" />
                </View>
                <Button
                  title="Add"
                  onPress={() => {
                    const w = parseManual(manual);
                    if (!w) setStatus("Enter an address like 192.168.1.20 or 192.168.1.20:50052.");
                    else void addWorker(w).then(() => setManual(""));
                  }}
                />
              </View>
            </>
          )}
        </>
      ) : (
        <>
          {sharing || net?.role === "helper" ? (
            <View style={{ gap: 6, padding: 12, borderRadius: 12, backgroundColor: t.panel2 }}>
              <Text style={{ color: "#10b981", fontWeight: "700" }}>
                {net?.needsWifi
                  ? "One more step: join the main phone's Wi-Fi"
                  : worker?.peer
                  ? `✓ Helping ${worker.peer} · holding ${((worker.heldMb ?? 0) / 1024).toFixed(1)} GB`
                  : net?.role === "helper"
                    ? net.connected
                      ? "✓ Linked to the main phone. Waiting for it to load a model."
                      : "Linking to the main phone…"
                    : "✓ Sharing on this Wi-Fi. Waiting for the main phone."}
              </Text>
              {net?.needsWifi && (
                <>
                  <Text style={{ color: t.text }}>
                    1. Open Settings → Wi-Fi and tap <Text style={{ fontWeight: "700" }}>{net.networkName}</Text>.{"\n"}
                    2. Paste the password (it's already copied).{"\n"}
                    3. Come back to Crewbit. It links by itself.
                  </Text>
                  <Button title="Open Settings" kind="primary" onPress={() => void Linking.openSettings()} />
                </>
              )}
              {net?.role !== "helper" && worker?.notice ? <Note color={t.accent}>{worker.notice}</Note> : null}
              {net?.role !== "helper" && <Note>Address for the main phone: {ip ? `${ip}:${worker?.port}` : "connect to Wi-Fi"}</Note>}
              {helperOnly ? (
                <Note>
                  Keep Crewbit open and on screen: iOS pauses helping when you switch apps, which stops the model on
                  the main phone. Lending up to {((worker?.ramMb ?? 0) / 1024).toFixed(1)} GB.
                </Note>
              ) : (
                <Note>Keep Crewbit open on this phone for full speed. It keeps a cached copy, so the next load is quicker.</Note>
              )}
              {worker?.throttled && <Note color={t.accent}>
                  {helperOnly ? `This ${thisDevice} is hot, so it's running slower.` : "Android is slowing this phone down. Allow unrestricted battery for Crewbit."}
                </Note>}
              <Button title="Stop helping" kind="danger" disabled={!!busy} onPress={() => void stopHelping()} />
            </View>
          ) : (
            <>
              <Pressable
                onPress={() => setScanning(true)}
                disabled={!!busy}
                style={{ padding: 14, borderRadius: 12, borderWidth: 2, borderColor: t.accent, backgroundColor: "#f9731614", gap: 4 }}
              >
                <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>{busy === "join" ? "Joining…" : "📷 Scan the main phone's code"}</Text>
                <Text style={{ color: t.muted, fontSize: 13 }}>{helperOnly
                    ? "On the Android phone: Local AI → Phone cluster → Or use your Wi-Fi router → Show a code. Both need the same Wi-Fi."
                    : "On the main phone, start a private network or show a Wi-Fi code."}</Text>
              </Pressable>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Input value={code} onChangeText={setCode} placeholder="Or type the code shown there" autoCapitalize="none" autoCorrect={false} />
                </View>
                <Button
                  title="Join"
                  disabled={!code.trim() || !!busy}
                  onPress={() => {
                    const info = decodeAnyPairing(code);
                    if (!info) setStatus("That code doesn't look right. Copy it exactly as the main phone shows it, including the dash.");
                    else void join(info);
                  }}
                />
              </View>
              <Pressable onPress={() => setShowRouter((v) => !v)} hitSlop={8}>
                <Text style={{ color: t.muted, fontSize: 13 }}>{showRouter ? "▾" : "▸"} Or share without a code</Text>
              </Pressable>
              {showRouter && (
                <Button title={`Share this ${thisDevice} on this Wi-Fi`} onPress={share} />
              )}
              {worker?.state === "error" && worker.error ? <Note color={t.danger}>Last run stopped: {worker.error}</Note> : null}
            </>
          )}
          <QrScanner visible={scanning} onClose={() => setScanning(false)} onPaired={(info) => void join(info)} />
        </>
      )}
      {status ? <Note color={/^✓/.test(status) ? "#10b981" : t.accent}>{status}</Note> : null}
    </Section>
  );
}
