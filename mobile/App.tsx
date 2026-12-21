import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";
import { fetch as expoFetch } from "expo/fetch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { FetchLike } from "@crewbit/shared";
import { useCrewbit, type KeyValueStorage } from "@crewbit/shared/react";
import { AgentsScreen } from "./src/screens/AgentsScreen";
import { ChatScreen } from "./src/screens/ChatScreen";
import { CrewsScreen } from "./src/screens/CrewsScreen";
import { LocalScreen } from "./src/screens/LocalScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { llamaSupported } from "./modules/llama-cluster";
import { createNativeLocalRuntime } from "./src/local/gguf";
import { createNativeToolHost, readConnectorState, type NativeConnectorState } from "./src/connectors";
import { useTheme } from "./src/ui";

import type { Intent, Nav, Tab } from "./src/nav";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "chat", label: "Chat", icon: "💬" },
  { id: "agents", label: "Agents", icon: "🤖" },
  { id: "crews", label: "Crews", icon: "👥" },
  { id: "local", label: "Local AI", icon: "📱" },
  { id: "settings", label: "Settings", icon: "⚙️" },
];

const storage: KeyValueStorage = AsyncStorage;
// On-device GGUF models (Android app only; null elsewhere).
const localRuntime = llamaSupported() ? createNativeLocalRuntime() : undefined;
// expo/fetch supports streaming response bodies, which the chat stream needs.
const streamingFetch = ((url, init) => expoFetch(url, init)) as FetchLike;

export interface ConnectorsHandle {
  state: NativeConnectorState;
  refresh(): Promise<void>;
}

function Main() {
  // Connector readiness (files added, permissions granted), refreshed on demand.
  const connectorState = useRef<NativeConnectorState>({ fileCount: 0, calendar: false, texts: false });
  const [connectorView, setConnectorView] = useState(connectorState.current);
  const refreshConnectors = useCallback(async () => {
    connectorState.current = await readConnectorState();
    setConnectorView(connectorState.current);
  }, []);
  useEffect(() => {
    void refreshConnectors();
  }, [refreshConnectors]);
  const runOptions = useMemo(() => ({ tools: createNativeToolHost(connectorState.current), local: localRuntime }), [connectorView]);
  const connectors: ConnectorsHandle = { state: connectorView, refresh: refreshConnectors };

  const app = useCrewbit({
    runOptions,
    storage,
    fetch: streamingFetch,
    defaultRunMode: "direct",
    defaultServerUrl: process.env.EXPO_PUBLIC_CREWBIT_SERVER_URL ?? "",
  });
  const [tab, setTab] = useState<Tab>("chat");
  const [intent, setIntent] = useState<Intent | null>(null);
  const nav: Nav = useMemo(
    () => ({
      go: (to, i) => {
        setIntent(i ?? null);
        setTab(to);
      },
      intent,
      clearIntent: () => setIntent(null),
    }),
    [intent],
  );
  const t = useTheme();
  const { syncNow, github } = app;

  // Pick up changes made on other devices when the app comes back to the foreground.
  useEffect(() => {
    if (!github.enabled) return;
    const sub = AppState.addEventListener("change", (s) => s === "active" && void syncNow());
    return () => sub.remove();
  }, [github.enabled, syncNow]);

  if (!app.loaded) return <View style={{ flex: 1, backgroundColor: t.bg }} />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={["top", "left", "right"]}>
      <StatusBar style="auto" />
      <View style={{ flex: 1 }}>
        {tab === "chat" && <ChatScreen app={app} nav={nav} onOpenSettings={() => setTab("settings")} />}
        {tab === "agents" && <AgentsScreen app={app} nav={nav} />}
        {tab === "crews" && <CrewsScreen app={app} nav={nav} />}
        {tab === "local" && <LocalScreen app={app} />}
        {tab === "settings" && <SettingsScreen app={app} connectors={connectors} />}
      </View>
      <SafeAreaView
        edges={["bottom"]}
        style={{ flexDirection: "row", borderTopWidth: 1, borderColor: t.border, backgroundColor: t.panel }}
      >
        {TABS.map((x) => (
          <Pressable key={x.id} onPress={() => setTab(x.id)} style={{ flex: 1, alignItems: "center", paddingVertical: 8 }}>
            <Text style={{ fontSize: 20, opacity: tab === x.id ? 1 : 0.5 }}>{x.icon}</Text>
            <Text style={{ fontSize: 11, color: tab === x.id ? t.accent : t.muted }}>{x.label}</Text>
          </Pressable>
        ))}
      </SafeAreaView>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}
