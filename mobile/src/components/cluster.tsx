// Building blocks of the phone cluster screens, used by the full screen and the step-by-step setup.
import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { decodeAnyPairing, encodePairing, encodeWifiPairing, latencyRating, typedWifiPairing } from "@crewbit/shared";
import { endpointOf, fromPeer, parseManual } from "../local/cluster";
import { helperOnly, type ClusterState } from "../local/useCluster";
import { Button, Chip, Input, useTheme } from "../ui";
import { QrCode } from "./QrCode";
import { QrScanner } from "./QrScanner";

export function Note({ children, color }: { children: ReactNode; color?: string }) {
  const t = useTheme();
  return <Text style={{ color: color ?? t.muted, fontSize: 13 }}>{children}</Text>;
}

/** Main phone: make a private network, or its code once it's on. */
export function PrivateNetwork({ c: { net, busy, hostNetwork, stopNetwork } }: { c: ClusterState }) {
  const t = useTheme();
  return (
    <>
      {net?.role === "host" ? (
        <View style={{ alignItems: "center", gap: 8, padding: 12, borderRadius: 12, backgroundColor: t.panel2 }}>
          <Text style={{ color: "#10b981", fontWeight: "700" }}>
            ✓ Private network on{net.band ? ` (${net.band})` : ""}
          </Text>
          <QrCode value={encodePairing({ name: net.networkName ?? "", passphrase: net.passphrase ?? "", host: net.hostIp ?? undefined })} />
          <Text style={{ color: t.text, textAlign: "center" }}>
            On each helper phone: Local AI → Let this phone help another one → <Text style={{ fontWeight: "700" }}>Scan</Text>
          </Text>
          {net.code && (
            <Text style={{ color: t.muted, fontSize: 13 }} selectable>
              Or type: <Text style={{ color: t.text, fontWeight: "700", letterSpacing: 1 }}>{net.code}</Text>
            </Text>
          )}
          <Note>iPhone or iPad: scanning works too, but you then pick this network yourself in Settings → Wi-Fi. Using your home Wi-Fi is easier.</Note>
          <Button title="Stop private network" kind="danger" disabled={!!busy} onPress={() => void stopNetwork()} />
        </View>
      ) : (
        <Pressable
          onPress={() => void hostNetwork()}
          disabled={!!busy}
          style={{ padding: 14, borderRadius: 12, borderWidth: 2, borderColor: t.accent, backgroundColor: "#f9731614", gap: 4 }}
        >
          <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>
            {busy === "host" ? "Starting…" : "📡 Start a private network"}
          </Text>
          <Text style={{ color: t.muted, fontSize: 13 }}>
            This phone makes its own fast Wi-Fi link. No router needed: helpers scan a code and join. Phones keep their internet.
          </Text>
        </Pressable>
      )}
    </>
  );
}

/** Main phone: the helpers, how fast they answer, and removing them. */
export function HelperList({ c: { settings, latency, update } }: { c: ClusterState }) {
  const t = useTheme();
  if (!settings) return null;
  const toneColor = (tone: "good" | "ok" | "bad") => (tone === "good" ? "#10b981" : tone === "ok" ? t.accent : t.danger);
  return (
    <>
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
    </>
  );
}

/** Main phone: a code for helpers on the same Wi-Fi. */
export function WifiCode({ c: { pairCode, net, busy, setCodeShown, showWifiCode } }: { c: ClusterState }) {
  const t = useTheme();
  return (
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
          <Button title="Hide code" onPress={() => setCodeShown(false)} />
        </View>
      ) : (
        net?.role !== "host" && (
          <Button title="📷 Show a code for helpers to scan" kind="primary" disabled={!!busy} onPress={() => void showWifiCode()} />
        )
      )}
    </>
  );
}

/** Main phone: search the Wi-Fi for phones and computers that share, or type an address. */
export function FindHelpers({ c: { busy, found, findOnWifi, addWorker, setStatus } }: { c: ClusterState }) {
  const t = useTheme();
  const [manual, setManual] = useState("");
  return (
    <>
      <Button
        title={busy === "scan" ? "Searching…" : "Find sharing phones and computers on this Wi-Fi"}
        disabled={!!busy}
        onPress={() => void findOnWifi()}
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
  );
}

/** Helper: scan or type the main phone's code. */
export function ScanCode({ c: { busy, join, setStatus } }: { c: ClusterState }) {
  const t = useTheme();
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setScanning(true)}
        disabled={!!busy}
        style={{ padding: 14, borderRadius: 12, borderWidth: 2, borderColor: t.accent, backgroundColor: "#f9731614", gap: 4 }}
      >
        <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>{busy === "join" ? "Joining…" : "📷 Scan the main phone's code"}</Text>
        <Text style={{ color: t.muted, fontSize: 13 }}>{helperOnly
            ? "On the Android phone: Local AI → Set up this phone to run the model → Home Wi-Fi. Both need the same Wi-Fi."
            : "Your main phone shows it: Local AI → Set up this phone to run the model."}</Text>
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
      <QrScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onPaired={(info) => {
          setScanning(false);
          void join(info);
        }}
      />
    </>
  );
}
