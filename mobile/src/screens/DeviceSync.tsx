// Syncing this phone with the user's computer: scan the code there, and that's it.
import { useState } from "react";
import { Alert, Pressable, Switch, View } from "react-native";
import { Text } from "../text";
import { decodeSyncLink, encodeSyncLink, type SyncLink } from "@crewbit/shared";
import { useSyncState } from "@crewbit/shared/react";
import { QrCode } from "../components/QrCode";
import { QrScanner } from "../components/QrScanner";
import { deviceSync } from "../deviceSync";
import { Button, IconText, Input, useTheme } from "../ui";
import { Note, Section } from "./SettingsScreen";

export function DeviceSyncSection() {
  const t = useTheme();
  const sync = useSyncState(deviceSync);
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [sharing, setSharing] = useState(false);
  const on = sync.state !== "off";

  const join = async (link: SyncLink | null) => {
    if (!link) return setProblem("That code doesn't look right. Type it exactly as the computer shows it.");
    setProblem("");
    setBusy(true);
    try {
      await deviceSync.start(link);
      setCode("");
    } catch (err) {
      setProblem(`${err instanceof Error ? err.message : String(err)} Are both on the same Wi-Fi, and is Thingkin Helper open there? On Windows, its firewall has to allow Thingkin Helper on private networks.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Sync with your computer">
      <Note>Your tasks, notes, apps, Things, Kins and chats, the same here and on your computer. They go over your own Wi-Fi, locked with a key only your devices have. No account, no cloud.</Note>
      {on ? (
        <>
          <Note ok={sync.state === "ok"} color={sync.state === "ok" || sync.state === "syncing" ? undefined : t.warn}>
            {sync.state === "ok"
              ? `✓ In step with ${sync.link?.name ?? "your computer"}${sync.at ? `, ${new Date(sync.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}`
              : sync.state === "syncing"
                ? "Syncing…"
                : `${sync.message ?? ""}${sync.state === "away" ? " Changes wait here until it does. Thingkin Helper has to be open there, on the same Wi-Fi." : ""}`}
          </Note>
          {sync.left > 0 && <Note>{`${sync.left === 1 ? "1 chat doesn't" : `${sync.left} chats don't`} fit on this phone. You find ${sync.left === 1 ? "it" : "them"} on your computer.`}</Note>}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Text style={{ color: t.text, flex: 1, fontSize: 14, lineHeight: 20 }}>Share what my Things remember about me too. Both devices need this on.</Text>
            <Switch accessibilityLabel="Share memories" value={sync.memories} onValueChange={(v) => void deviceSync.shareMemories(v)} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button title="Sync now" onPress={() => void deviceSync.sync()} />
            <Button title={sharing ? "Hide the code" : "Add another device"} onPress={() => setSharing(!sharing)} />
            <Button
              title="Stop syncing"
              kind="danger"
              onPress={() =>
                Alert.alert("Stop syncing?", "Everything stays on this phone and on your computer.", [
                  { text: "Cancel", style: "cancel" },
                  { text: "Stop", style: "destructive", onPress: () => void deviceSync.stop() },
                ])
              }
            />
          </View>
          {sharing && sync.link && (
            <View style={{ alignItems: "center", gap: 8 }}>
              <QrCode value={encodeSyncLink(sync.link)} />
              <Note>Scan it in Thingkin on your other phone or tablet. Whoever has this code can read what you sync.</Note>
            </View>
          )}
        </>
      ) : (
        <>
          <Note>1. On your computer, open the Thingkin website, then Settings → Sync with your phone. It shows a code.</Note>
          <Pressable accessibilityRole="button" onPress={() => setScanning(true)} disabled={busy} style={{ padding: 16, borderRadius: t.r, backgroundColor: t.accentSoft }}>
            <IconText style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>{busy ? "Connecting…" : "📷 Scan the code"}</IconText>
          </Pressable>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Input value={code} onChangeText={setCode} placeholder="Or type the code shown there" autoCapitalize="none" autoCorrect={false} />
            </View>
            <Button title="Connect" disabled={!code.trim() || busy} onPress={() => void join(decodeSyncLink(code))} />
          </View>
        </>
      )}
      {!!problem && <Note color={t.warn}>{problem}</Note>}
      <QrScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        read={decodeSyncLink}
        where="your computer"
        onRead={(link) => {
          setScanning(false);
          void join(link);
        }}
      />
    </Section>
  );
}
