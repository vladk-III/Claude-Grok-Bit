// "Local AI" tab (Android app): GGUF models from Hugging Face that run on this
// phone, and the phone cluster that spreads a bigger model across phones.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, Linking, Pressable, ScrollView, Switch, View } from "react-native";
import { Text } from "../text";
import { needMb, roomMb, tokenOverheadMs } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { helper, llama, llamaSupported } from "../../modules/llama-cluster";
import { FindHelpers, HelperList, Note, PrivateNetwork, ScanCode, WifiCode } from "../components/cluster";
import { addLocalAgent, ensureLocalProvider } from "../local/agent";
import { devicesOf, endpointOf, loadCluster, skippedHelpers, trustHelpersAgain } from "../local/cluster";
import { ModelFinder } from "../components/ModelFinder";
import {
  LOCAL_PROVIDER_ID,
  PICTURE_READER,
  cancelDownload,
  deleteAllGguf,
  deleteGguf,
  downloadGguf,
  downloadedGguf,
  warmUp,
  freeDiskBytes,
  modelsDiskBytes,
  ggufFiles,
  searchGguf,
  type GgufChoice,
  type GgufModel,
} from "../local/gguf";
import { helperOnly, thisDevice, useCluster, type ClusterRole } from "../local/useCluster";
import type { Nav } from "../nav";
import { ClusterWizard } from "../wizard/ClusterWizard";
import { PickCard } from "../wizard/Wizard";
import { Button, Chip, Input, Row, useTheme, Title } from "../ui";

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

export function LocalScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const [setup, setSetup] = useState<ClusterRole | null>(null);
  if (setup) return <ClusterWizard app={app} nav={nav} role={setup} onDone={() => setSetup(null)} />;
  if (helperOnly && helper) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Title>Local AI</Title>
        <Text style={{ color: t.muted }}>
          Lend this {thisDevice} to your Android phone, so together they can run a model too big for the phone alone. You
          chat on the Android phone.
        </Text>
        <Cluster onSetup={setSetup} />
      </ScrollView>
    );
  }
  if (!llamaSupported()) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Title>Local AI</Title>
        <Text style={{ color: t.muted }}>
          On-device models and the phone cluster need the Thingkin Android app on a 64-bit phone (see Get the app on the
          website). {llama?.nativeError() ? `Engine error: ${llama.nativeError()}` : ""}
        </Text>
      </ScrollView>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
      <Title>Local AI</Title>
      <Text style={{ color: t.muted }}>
        Run open models from Hugging Face on this phone: private, free and offline. Join phones together to run models
        too big for one.
      </Text>
      <Models app={app} />
      <Cluster onSetup={setSetup} />
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ padding: 16, gap: 10, borderRadius: t.r, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: "600" }}>{title}</Text>
      {children}
    </View>
  );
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
  const [togetherMb, setTogetherMb] = useState(0);
  const ramGb = (llama?.totalRamMb() ?? 0) / 1024;

  const reload = useCallback(async () => {
    setModels(await downloadedGguf());
    setFree(await freeDiskBytes());
    setUsed(await modelsDiskBytes());
    const cluster = await loadCluster();
    setTogetherMb(cluster.enabled && cluster.workers.length ? devicesOf(cluster.workers).reduce((mb, d) => mb + d.roomMb, 0) : 0);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const download = async (choice: Pick<GgufChoice, "repo" | "file" | "sizeBytes" | "eyes">) => {
    if (busy) return;
    setStatus("");
    setBusy({ file: choice.file, progress: 0 });
    try {
      await downloadGguf(choice, (p) => setBusy({ file: choice.file, progress: p }));
      ensureLocalProvider(app);
      setStatus(choice.eyes ? "✓ Your Things can see pictures now. Tap + next to the message box to add one." : `✓ ${choice.file} downloaded. Tap "New Thing" to chat with it.`);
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
    return names.length ? `\n\nUsed by: ${names.join(", ")}. Those Things will need another model.` : "";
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
    Alert.alert("Delete all models?", `Frees ${gb(used)}, including unfinished downloads. Things that use them will need another model.`, [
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
    const { name } = addLocalAgent(app, m.file);
    setStatus(`Added Thing "${name}". Put it in a Kin under Kins, or edit an existing Thing to use it.`);
  };

  const loadNow = async (m: GgufModel) => {
    setLoading({ file: m.file, progress: 0 });
    setStatus("");
    trustHelpersAgain();
    try {
      const { ready, shared } = await warmUp(m.file, { onProgress: (p) => setLoading({ file: m.file, progress: p }), onStatus: setStatus });
      const skipped = skippedHelpers();
      setStatus(
        (shared ? `✓ Loaded across the cluster: ${shared}` : ready.length > 1 ? `✓ ${ready.join(", ")} each have their own copy, so ${ready.length} Things can work at the same time.` : `✓ ${m.file} is loaded and ready.`) +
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

  const choiceRow = (c: GgufChoice | { repo: string; file: string; sizeBytes: number; note?: string }) => {
    const have = models.some((m) => m.file === c.file);
    const tooBig = needMb(c.file, c.sizeBytes) > Math.max(togetherMb, roomMb(ramGb * 1024));
    return (
      <View key={c.file} style={{ gap: 4, paddingVertical: 6, borderTopWidth: 1, borderColor: t.border }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text }} numberOfLines={1}>
              {c.file === PICTURE_READER.file ? "Picture reader (Qwen3-VL 2B)" : c.file.replace(/\.gguf$/i, "")}
            </Text>
            <Note>
              {gb(c.sizeBytes + ("eyes" in c && c.eyes ? c.eyes.sizeBytes : 0))}
              {"note" in c && c.note ? ` · ${c.note}` : ""}
              {tooBig ? " · too big for your memory" : ""}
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
        {used > 0 ? ` · models use ${gb(used)}` : ""}. Download on Wi-Fi.
      </Note>

      {models.length > 0 && <Text style={{ color: t.text, fontWeight: "600" }}>Downloaded</Text>}
      {models.map((m) => (
        <View key={m.file} style={{ gap: 6, paddingVertical: 6, borderTopWidth: 1, borderColor: t.border }}>
          <Text style={{ color: t.text }} numberOfLines={1}>
            {m.file.replace(/\.gguf$/i, "")} <Text style={{ color: t.muted, fontSize: 12 }}>{gb(m.sizeBytes)}</Text>
          </Text>
          {loading?.file === m.file && <ProgressBar value={loading.progress} />}
          <Row>
            <Chip label="New Thing" onPress={() => newAgent(m)} />
            <Chip label={loading?.file === m.file ? "Loading…" : "Load now"} onPress={() => void loadNow(m)} />
            <Chip label="🗑 Delete" onPress={() => confirmDelete(m)} />
          </Row>
        </View>
      ))}
      {used > 0 && !busy && (
        <Button title={`Delete all models (${gb(used)})`} kind="danger" onPress={confirmDeleteAll} />
      )}

      <Text style={{ color: t.text, fontWeight: "600", marginTop: 4 }}>For pictures</Text>
      {choiceRow(PICTURE_READER)}
      <Text style={{ color: t.text, fontWeight: "600", marginTop: 4 }}>Find a model</Text>
      <ModelFinder have={models.map((m) => m.file)} busy={busy} togetherMb={togetherMb} onGet={(c) => void download(c)} />
      {busy && <Button title="Cancel download" kind="danger" onPress={() => void cancelDownload()} />}

      <Text style={{ color: t.text, fontWeight: "600", marginTop: 4 }}>Search Hugging Face</Text>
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
      {status ? <Note color={/^✓/.test(status) ? t.ok : t.accent}>{status}</Note> : null}
    </Section>
  );
}

// ---------------------------------------------------------------------------

function Cluster({ onSetup }: { onSetup: (role: ClusterRole) => void }) {
  const t = useTheme();
  const c = useCluster();
  const { settings, update, role, setRole, worker, net, latency, busy, status, ip, sharing, measure, share, stopHelping, setOvernight } = c;
  const [showRouter, setShowRouter] = useState(false);
  const [showAll, setShowAll] = useState(false);
  if (!settings) return null;
  const lat = settings.workers.map((w) => latency[endpointOf(w)]);
  const overhead = tokenOverheadMs(lat);

  // Once something is linked, its state matters more than setting up.
  const inUse = helperOnly || settings.workers.length > 0 || sharing || (net?.role ?? "off") !== "off";
  const open = inUse || showAll;

  return (
    <Section title="Phone cluster">
      <Note>Link phones and computers, so several Things work at the same time, or to run a model too big for one.</Note>
      {!helperOnly && (
        <>
          <PickCard wide icon="📱" title="Set up this phone to run the model" subtitle="Step by step: link helpers, pick a model, let it work overnight" onPress={() => onSetup("main")} />
          <PickCard wide icon="🤝" title="Let this phone help another one" subtitle="Step by step, also overnight with the screen locked" onPress={() => onSetup("helper")} />
        </>
      )}
      {!inUse && (
        <Pressable onPress={() => setShowAll((v) => !v)} hitSlop={8}>
          <Text style={{ color: t.muted, fontSize: 13 }}>{showAll ? "▾" : "▸"} All options</Text>
        </Pressable>
      )}
      {!helperOnly && open && (
      <View style={{ flexDirection: "row", gap: 8 }}>
        {(
          [
            ["main", "This phone runs it"],
            ["helper", "Help another phone"],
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
              borderRadius: t.rb,
              borderWidth: 1,
              alignItems: "center",
              borderColor: role === id ? "transparent" : t.border,
              backgroundColor: role === id ? t.accentSoft : t.panel2,
            }}
          >
            <Text style={{ color: t.text, fontWeight: "600", fontSize: 13 }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      )}

      {!open ? null : role === "main" ? (
        <>
          <PrivateNetwork c={c} />

          <HelperList c={c} />
          {settings.workers.length > 0 && (
            <>
              <Note>
                The network adds about {Math.round(overhead)} ms to each word. Under 40 ms feels smooth.{" "}
                {overhead > 80 ? "Move the phones closer together, or use the private network." : ""}
              </Note>
              <Text style={{ color: t.text, fontWeight: "600", marginTop: 4 }}>When a model fits on one device</Text>
              <Row>
                <Chip label="A copy on each" selected={settings.sharing !== "together"} onPress={() => void update({ ...settings, sharing: "auto" })} />
                <Chip label="One copy, shared" selected={settings.sharing === "together"} onPress={() => void update({ ...settings, sharing: "together" })} />
              </Row>
              <Note>
                {settings.sharing === "together"
                  ? "Every reply uses all devices. Leaves each one more free memory, but one Thing answers at a time."
                  : "Several Things answer at the same time, each at full speed, and long jobs are divided. Models too big for one device are still shared."}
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
              <WifiCode c={c} />
              <FindHelpers c={c} />
            </>
          )}
        </>
      ) : (
        <>
          {sharing || net?.role === "helper" ? (
            <View style={{ gap: 6, padding: 12, borderRadius: t.r, backgroundColor: t.panel2 }}>
              <Text style={{ color: t.ok, fontWeight: "600" }}>
                {worker?.state === "paused"
                  ? "Paused until this phone is charging"
                  : net?.needsWifi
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
                    1. Open Settings → Wi-Fi and tap <Text style={{ fontWeight: "600" }}>{net.networkName}</Text>.{"\n"}
                    2. Paste the password (it's already copied).{"\n"}
                    3. Come back to Thingkin. It links by itself.
                  </Text>
                  <Button title="Open Settings" kind="primary" onPress={() => void Linking.openSettings()} />
                </>
              )}
              {net?.role !== "helper" && worker?.notice ? <Note color={t.accent}>{worker.notice}</Note> : null}
              {net?.role !== "helper" && <Note>Address for the main phone: {ip ? `${ip}:${worker?.port}` : "connect to Wi-Fi"}</Note>}
              {helperOnly ? (
                <Note>
                  Keep Thingkin on screen and don't lock this {thisDevice}: iOS pauses helping then, which stops the model on
                  the main phone. For helping overnight, use an Android phone or a computer. Lending up to {((worker?.ramMb ?? 0) / 1024).toFixed(1)} GB.
                </Note>
              ) : (
                <>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={{ flex: 1, color: t.text }}>Help overnight, with the screen locked</Text>
                    <Switch value={!!worker?.overnight} onValueChange={setOvernight} trackColor={{ true: t.accentFill }} accessibilityLabel="Help overnight" />
                  </View>
                  <Note>
                    {worker?.overnight
                      ? "Helps whenever this phone is charging, also after a restart. You can lock it and close Thingkin."
                      : "Keep Thingkin open on this phone for full speed. It keeps a cached copy, so the next load is quicker."}
                  </Note>
                </>
              )}
              {worker?.throttled && <Note color={t.accent}>
                  {helperOnly ? `This ${thisDevice} is hot, so it's running slower.` : "Android is slowing this phone down. Allow unrestricted battery for Thingkin."}
                </Note>}
              <Button title="Stop helping" kind="danger" disabled={!!busy} onPress={() => void stopHelping()} />
            </View>
          ) : (
            <>
              <ScanCode c={c} />
              <Pressable onPress={() => setShowRouter((v) => !v)} hitSlop={8}>
                <Text style={{ color: t.muted, fontSize: 13 }}>{showRouter ? "▾" : "▸"} Or share without a code</Text>
              </Pressable>
              {showRouter && (
                <Button title={`Share this ${thisDevice} on this Wi-Fi`} onPress={share} />
              )}
              {worker?.state === "error" && worker.error ? <Note color={t.danger}>Last run stopped: {worker.error}</Note> : null}
            </>
          )}
        </>
      )}
      {status ? <Note color={/^✓/.test(status) ? t.ok : t.accent}>{status}</Note> : null}
    </Section>
  );
}
