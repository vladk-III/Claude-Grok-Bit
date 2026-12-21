import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";
import { fetch as expoFetch } from "expo/fetch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Keyboard, Platform, Pressable, Text, View } from "react-native";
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
  const connectorState = useRef<NativeConnectorState>({
    fileCount: 0,
    calendar: false,
    texts: false,
  });
  const [connectorView, setConnectorView] = useState(connectorState.current);
  const refreshConnectors = useCallback(async () => {
    connectorState.current = await readConnectorState();
    setConnectorView(connectorState.current);
  }, []);
  useEffect(() => {
    void refreshConnectors();
  }, [refreshConnectors]);
  const runOptions = useMemo(
    () => ({
      tools: createNativeToolHost(connectorState.current),
      local: localRuntime,
    }),
    [connectorView],
  );
  const connectors: ConnectorsHandle = {
    state: connectorView,
    refresh: refreshConnectors,
  };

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
  const rootRef = useRef<View>(null);
  const keyboard = useKeyboardInset(rootRef);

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
      {/* Measured for the keyboard: always reaches the bottom of the screen, tab bar or not. */}
      <View ref={rootRef} collapsable={false} style={{ flex: 1 }}>
        <View style={{ flex: 1, paddingBottom: keyboard }}>
          {tab === "chat" && <ChatScreen app={app} nav={nav} onOpenSettings={() => setTab("settings")} />}
          {tab === "agents" && <AgentsScreen app={app} nav={nav} />}
          {tab === "crews" && <CrewsScreen app={app} nav={nav} />}
          {tab === "local" && <LocalScreen app={app} />}
          {tab === "settings" && <SettingsScreen app={app} connectors={connectors} />}
        </View>
        {/* While the keyboard is up, the tab bar steps aside so the screen keeps the room. */}
        {keyboard === 0 && (
          <SafeAreaView
            edges={["bottom"]}
            style={{
              flexDirection: "row",
              borderTopWidth: 1,
              borderColor: t.border,
              backgroundColor: t.panel,
            }}
          >
            {TABS.map((x) => (
              <Pressable
                key={x.id}
                onPress={() => setTab(x.id)}
                style={{ flex: 1, alignItems: "center", paddingVertical: 8 }}
              >
                <Text style={{ fontSize: 20, opacity: tab === x.id ? 1 : 0.5 }}>{x.icon}</Text>
                <Text
                  style={{
                    fontSize: 11,
                    color: tab === x.id ? t.accent : t.muted,
                  }}
                >
                  {x.label}
                </Text>
              </Pressable>
            ))}
          </SafeAreaView>
        )}
      </View>
    </SafeAreaView>
  );
}

/**
 * How much of the screen content the on-screen keyboard covers, in points.
 *
 * Android apps now draw edge to edge, so the window no longer shrinks when the
 * keyboard opens and anything at the bottom (the message box) ends up behind
 * it. We measure where the content ends and pad it by the overlap; measuring
 * (instead of using the keyboard height as-is) stays right on devices that do
 * still resize the window, and on iOS.
 */
function useKeyboardInset(rootRef: React.RefObject<View | null>): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, (e) => {
      const keyboardTop = e.endCoordinates.screenY;
      const root = rootRef.current;
      if (!root) return setInset(e.endCoordinates.height);
      root.measureInWindow((_x, y, _w, h) => {
        const overlap = Math.max(0, Math.round(y + h - keyboardTop));
        setInset(overlap > 0 ? overlap : 0);
      });
    });
    const hide = Keyboard.addListener(hideEvent, () => setInset(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [rootRef]);
  return inset;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}
