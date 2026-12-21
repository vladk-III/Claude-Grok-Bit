// "Local AI" tab (Android app): GGUF models from Hugging Face that run on this
// phone, and the phone cluster that spreads a bigger model across phones.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { newId, normalizeAgent } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { llama, llamaSupported, type ClusterPeer, type WorkerStatus } from "../../modules/llama-cluster";
import {
  endpointOf,
  fromPeer,
  loadCluster,
  parseManual,
  saveCluster,
  splitSummary,
  type ClusterSettings,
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

export function LocalScreen({ app }: { app: CrewbitState }) {
  const t = useTheme();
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
      setStatus(split ? `✓ Loaded across the cluster: ${split}` : `✓ ${m.file} is loaded and ready.`);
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

function Cluster() {
  const t = useTheme();
  const [settings, setSettings] = useState<ClusterSettings | null>(null);
  const [worker, setWorker] = useState<WorkerStatus | null>(null);
  const [found, setFound] = useState<ClusterPeer[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [manual, setManual] = useState("");
  const [status, setStatus] = useState("");
  const ip = llama?.wifiAddress() ?? null;

  useEffect(() => {
    void loadCluster().then(setSettings);
    const tick = () => setWorker(llama?.workerStatus() ?? null);
    tick();
    const id = setInterval(tick, 2000);
    return () => clearInterval(id);
  }, []);

  const sharing = worker?.state === "running" || worker?.state === "starting";
  // A worker runs at full speed only while the app is on screen.
  useEffect(() => {
    llama?.setKeepScreenOn(!!sharing);
  }, [sharing]);

  const update = async (next: ClusterSettings) => {
    setSettings(next);
    await saveCluster(next);
  };

  const addWorker = async (w: ReturnType<typeof fromPeer>) => {
    if (!settings) return;
    if (settings.workers.some((x) => endpointOf(x) === endpointOf(w) || (w.id && x.id === w.id))) {
      setStatus(`${w.name} is already added.`);
      return;
    }
    const ok = await llama!.probe(endpointOf(w));
    if (!ok) {
      setStatus(`Can't reach ${endpointOf(w)}. Is that phone sharing, on the same Wi-Fi?`);
      return;
    }
    await update({ ...settings, workers: [...settings.workers, w] });
    setStatus(`✓ Added ${w.name}. The next model load will use it.`);
  };

  const scan = async () => {
    setScanning(true);
    setStatus("Looking for phones that are sharing…");
    try {
      const peers = await llama!.discover(4000);
      setFound(peers);
      setStatus(peers.length ? "" : "No sharing phones found. Add one by its address below.");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  };

  if (!settings) return null;
  return (
    <Section title="Phone cluster">
      <Note>
        Spread one model across several phones on the same Wi-Fi: this phone runs it, and helper phones hold part of it.
        Works with other Crewbit phones and with PrivateLM. Speed depends on your Wi-Fi.
      </Note>

      <Text style={{ color: t.text, fontWeight: "700" }}>Help another phone (worker)</Text>
      {sharing ? (
        <>
          <Note color="#10b981">
            {worker?.state === "starting"
              ? "Starting…"
              : worker?.peer
                ? `Sharing with ${worker.peer} · holding ${(worker.heldMb / 1024).toFixed(1)} GB`
                : `Ready · waiting for a phone to connect`}
          </Note>
          <Note>
            Address for the other phone: {ip ? `${ip}:${worker?.port}` : "connect to Wi-Fi"} · {Math.round(worker?.ramMb ?? 0)} MB
            free. Keep Crewbit open on this phone for full speed.
          </Note>
          {worker?.throttled && <Note color={t.accent}>Android is slowing this phone down. Allow unrestricted battery for Crewbit.</Note>}
          <Button title="Stop sharing" kind="danger" onPress={() => llama!.stopWorker()} />
        </>
      ) : (
        <>
          {worker?.state === "error" && worker.error ? <Note color={t.danger}>Last run stopped: {worker.error}</Note> : null}
          <Button
            title="Share this phone"
            onPress={() => {
              if (!worker?.batteryUnrestricted) llama!.requestBatteryUnrestricted();
              llama!.startWorker();
            }}
          />
        </>
      )}

      <Text style={{ color: t.text, fontWeight: "700", marginTop: 6 }}>Use helper phones (this phone runs the model)</Text>
      <Row>
        <Chip label="Cluster off" selected={!settings.enabled} onPress={() => void update({ ...settings, enabled: false })} />
        <Chip
          label={`Use ${settings.workers.length} helper${settings.workers.length === 1 ? "" : "s"}`}
          selected={settings.enabled}
          onPress={() => void update({ ...settings, enabled: true })}
        />
      </Row>
      {settings.workers.map((w) => (
        <View key={endpointOf(w)} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
          <Text style={{ color: t.text, flex: 1 }} numberOfLines={1}>
            {w.name} <Text style={{ color: t.muted, fontSize: 12 }}>{endpointOf(w)}{w.ramMb ? ` · ${Math.round(w.ramMb / 1024)} GB free` : ""}</Text>
          </Text>
          <Pressable hitSlop={10} onPress={() => void update({ ...settings, workers: settings.workers.filter((x) => x !== w) })}>
            <Text style={{ color: t.danger, fontSize: 18 }}>×</Text>
          </Pressable>
        </View>
      ))}
      <Button title={scanning ? "Searching…" : "Find sharing phones"} disabled={scanning} onPress={() => void scan()} />
      {found?.map((p) => (
        <View key={`${p.host}:${p.port}`} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ color: t.text, flex: 1 }} numberOfLines={1}>
            {p.model || p.name} <Text style={{ color: t.muted, fontSize: 12 }}>{p.host} · {Math.round((p.ramMb ?? 0) / 1024)} GB free</Text>
          </Text>
          <Chip label="Add" onPress={() => void addWorker(fromPeer(p))} />
        </View>
      ))}
      <Field label="Or add by address (shown on the helper phone)">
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
      </Field>
      {settings.enabled && settings.workers.length > 0 && (
        <Note>The next time an on-device model loads, its layers are split across this phone and the helpers by their free memory. Use "Load now" above to load it and see the split.</Note>
      )}
      {status ? <Note color={/^✓/.test(status) ? "#10b981" : t.accent}>{status}</Note> : null}
    </Section>
  );
}
