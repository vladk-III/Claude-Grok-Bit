import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Dimensions, Keyboard, Platform, Pressable, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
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
import { useHomeWidgets } from "./src/homeWidgets";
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

  // Routines: keep Android's alarms in step, take in finished reports, make up for
  // missed ones, and open the chat of a notification that was tapped.
  const appRef = useRef(app);
  appRef.current = app;
  const { loaded, routines, crews, receiveInbox } = app;
  useEffect(() => {
    if (loaded) void scheduleRoutines(routines, crews);
  }, [loaded, routines, crews]);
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
      void catchUp(appRef.current.routines, appRef.current);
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

  useHomeWidgets(app.loaded ? app.appStore : null, nav);

  if (!app.loaded) return <View style={{ flex: 1, backgroundColor: t.bg }} />;

  return (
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
  );
}

/**
 * How much of the screen content the on-screen keyboard covers, in points.
 *
 * Android apps now draw edge to edge, so the window often no longer shrinks when
 * the keyboard opens and the message box ends up behind it. We measure where the
 * content ends and pad it by the overlap. Some phones still shrink the window, a
 * moment after the keyboard event; the root's onLayout re-measures then, so the
 * padding drops back to 0 instead of squeezing the screen twice. The padding is
 * never more than the keyboard itself and always leaves room for the message box.
 *
 * Android reports the keyboard's height without the navigation bar below it, so
 * that bar is added back; otherwise the box sits partly behind the keyboard.
 */
const MIN_CONTENT = 180;

function useKeyboardInset(rootRef: React.RefObject<View | null>): { inset: number; onLayout: () => void } {
  const [inset, setInset] = useState(0);
  const kb = useRef<{ top: number; height: number } | null>(null);
  const navBar = useRef(0);
  const { bottom } = useSafeAreaInsets();
  navBar.current = Platform.OS === "android" ? bottom : 0;

  const measure = useCallback(() => {
    const k = kb.current;
    const root = rootRef.current;
    if (!k || !root) return setInset(0);
    root.measureInWindow((_x, y, _w, h) => {
      if (!kb.current || !h) return;
      const overlap = Math.round(y + h - k.top);
      setInset(Math.max(0, Math.min(overlap, k.height, h - MIN_CONTENT)));
    });
  }, [rootRef]);

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const timers: ReturnType<typeof setTimeout>[] = [];
    const show = Keyboard.addListener(showEvent, (e) => {
      const { screenY } = e.endCoordinates;
      const height = e.endCoordinates.height + navBar.current;
      const screen = Dimensions.get("screen").height;
      // Some versions report screenY as 0; work it out from the height then.
      kb.current = { height, top: screenY > 0 && screenY < screen ? screenY : screen - height };
      measure();
      // Catch a window resize that lands after the event.
      timers.push(setTimeout(measure, 150), setTimeout(measure, 400));
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      kb.current = null;
      setInset(0);
    });
    return () => {
      show.remove();
      hide.remove();
      timers.forEach(clearTimeout);
    };
  }, [measure]);

  return { inset, onLayout: measure };
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}
