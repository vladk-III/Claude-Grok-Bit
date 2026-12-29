import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { IconName, ToolHost } from "@crewbit/shared";
import { useCrewbit } from "@crewbit/shared/react";
import { AgentsScreen } from "./src/screens/AgentsScreen";
import { AppsScreen } from "./src/screens/AppsScreen";
import { ChatScreen } from "./src/screens/ChatScreen";
import { CrewsScreen } from "./src/screens/CrewsScreen";
import { LocalScreen } from "./src/screens/LocalScreen";
import { RoutinesScreen } from "./src/screens/RoutinesScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { backgroundAgents } from "./modules/background-agents";
import { catchUp, chatWatcher, scheduleRoutines, setReportListener } from "./src/background";
import { pictures } from "./src/pictures";
import { localRuntime, storage, streamingFetch } from "./src/runtime";
import { accounts, createNativeToolHost, readConnectorState, type NativeConnectorState } from "./src/connectors";
import { appStore } from "./src/appStore";
import { deviceSync, SYNC_ROOM } from "./src/deviceSync";
import { refreshBirthdays } from "./src/birthdays";
import { lookNow, useIncoming } from "./src/incoming";
import { useHomeWidgets } from "./src/homeWidgets";
import { useKeyboardInset } from "./src/keyboard";
import { closeScreen, ScreenOverlay, useScreen } from "./src/Screen";
import { closeTalk, TalkOverlay, useTalk } from "./src/Talk";
import { Appear, Icon, useTheme } from "./src/ui";

import type { Intent, Nav, Tab } from "./src/nav";
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: "chat", label: "Chat", icon: "chat" },
  { id: "agents", label: "Agents", icon: "agents" },
  { id: "crews", label: "Crews", icon: "crews" },
  { id: "routines", label: "Routines", icon: "routines" },
  { id: "local", label: "Local AI", icon: "local" },
  { id: "settings", label: "Settings", icon: "settings" },
];

export interface ConnectorsHandle {
  state: NativeConnectorState;
  host: ToolHost;
  refresh(): Promise<void>;
}

const SYNC = { sync: deviceSync, room: SYNC_ROOM };

function Main() {
  // Connector readiness (files added, permissions granted), refreshed on demand.
  const connectorState = useRef<NativeConnectorState>({
    fileCount: 0,
    calendar: false,
    texts: false,
    contacts: false,
    chats: false,
  });
  const [connectorView, setConnectorView] = useState(connectorState.current);
  const refreshConnectors = useCallback(async () => {
    connectorState.current = await readConnectorState();
    setConnectorView(connectorState.current);
  }, []);
  useEffect(() => {
    void refreshConnectors();
    // Access may have been given or taken away in the phone's settings meanwhile.
    const sub = AppState.addEventListener("change", (s) => s === "active" && void refreshConnectors());
    const stop = accounts.subscribe(() => void refreshConnectors());
    return () => {
      sub.remove();
      stop();
    };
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
    host: runOptions.tools,
    refresh: refreshConnectors,
  };

  const app = useCrewbit({
    runOptions,
    watcher: chatWatcher,
    storage,
    pictures,
    appStore,
    deviceSync: SYNC,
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
  const { inset: keyboard, onLayout: onRootLayout } = useKeyboardInset(rootRef);

  // Pick up changes made on other devices when the app comes back to the foreground.
  useEffect(() => {
    if (!github.enabled) return;
    const sub = AppState.addEventListener("change", (s) => s === "active" && void syncNow());
    return () => sub.remove();
  }, [github.enabled, syncNow]);

  // In step with the computer while the app is in front.
  useEffect(() => {
    if (!app.loaded) return;
    let stop = deviceSync.watch(15);
    const sub = AppState.addEventListener("change", (s) => {
      stop();
      if (s === "active") stop = deviceSync.watch(15);
      // What was changed last still goes out.
      else if (s === "background") void deviceSync.sync();
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [app.loaded]);

  // Routines: keep Android's alarms in step, take in finished reports, make up for
  // missed ones, and open the chat of a notification that was tapped.
  const appRef = useRef(app);
  appRef.current = app;
  const { loaded, routines, crews, receiveInbox } = app;
  const { prefs: looks } = useIncoming();
  useEffect(() => {
    if (loaded) void scheduleRoutines(routines, crews);
  }, [loaded, routines, crews, looks]);
  useEffect(() => {
    if (!loaded) return;
    const openTapped = async () => {
      await receiveInbox();
      const chat = backgroundAgents?.takeTappedChat();
      if (!chat) return;
      appRef.current.selectConversation(chat);
      setTab("chat");
    };
    const onActive = () => {
      void openTapped();
      void catchUp(appRef.current.routines, appRef.current).then(() => lookNow()).catch(() => {});
      void refreshBirthdays().catch(() => {});
    };
    onActive();
    setReportListener(() => {
      void receiveInbox();
      // Runs get shorter or longer; start the next one accordingly.
      void scheduleRoutines(appRef.current.routines, appRef.current.crews);
    });
    const active = AppState.addEventListener("change", (s) => s === "active" && onActive());
    const tapped = backgroundAgents?.addListener("onOpenChat", () => void openTapped());
    return () => {
      setReportListener(null);
      active.remove();
      tapped?.remove();
    };
  }, [loaded, receiveInbox]);

  useHomeWidgets(app.loaded, nav);
  const talk = useTalk();
  const screen = useScreen();

  if (!app.loaded) return <View style={{ flex: 1, backgroundColor: t.bg }} />;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={["top", "left", "right"]}>
      <StatusBar style="auto" />
      {/* Measured for the keyboard: always reaches the bottom of the screen, tab bar or not. */}
      <View ref={rootRef} collapsable={false} style={{ flex: 1 }} onLayout={onRootLayout}>
        <View style={{ flex: 1, paddingBottom: keyboard }}>
          {tab === "chat" && <ChatScreen app={app} nav={nav} connectors={connectors} onOpenSettings={() => setTab("settings")} />}
          {tab !== "chat" && (
            <Appear key={tab} style={{ flex: 1 }}>
              {tab === "agents" && <AgentsScreen app={app} nav={nav} />}
              {tab === "crews" && <CrewsScreen app={app} nav={nav} />}
              {tab === "apps" && <AppsScreen app={app} nav={nav} />}
              {tab === "routines" && <RoutinesScreen app={app} nav={nav} />}
              {tab === "local" && <LocalScreen app={app} nav={nav} />}
              {tab === "settings" && <SettingsScreen app={app} nav={nav} connectors={connectors} />}
            </Appear>
          )}
        </View>
        {/* While the keyboard is up, the tab bar steps aside so the screen keeps the room. */}
        {keyboard === 0 && (
          <SafeAreaView
            edges={["bottom"]}
            style={{
              flexDirection: "row",
              borderTopWidth: 1,
              borderColor: t.border,
            }}
          >
            {TABS.map((x) => (
              <Pressable
                key={x.id}
                onPress={() => setTab(x.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === x.id }}
                style={{ flex: 1, alignItems: "center", gap: 3, paddingVertical: 9 }}
              >
                <Icon name={x.icon} color={tab === x.id ? t.accent : t.muted} />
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
    {screen && <ScreenOverlay key={screen.uri ?? "own"} shared={screen} onClose={closeScreen} />}
    {talk && <TalkOverlay key={talk.n} app={talk.app} run={talk.run} onClose={closeTalk} />}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}
