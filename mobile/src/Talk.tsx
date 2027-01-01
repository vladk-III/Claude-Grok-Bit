// The box where the user talks to an agent about one app: it adds or changes the entry
// and asks for what's missing. Opens over the home screen on Android (TalkActivity.kt)
// and over Thingkin's own screens everywhere else.
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, BackHandler, Keyboard, Pressable, ScrollView, View } from "react-native";
import { Text } from "./text";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { canTalk, excerpt, helperDeps, helperFor, helpsAtHome, runAppButton, talkToApp, taskLists, TODAY, type Agent, type MiniApp, type RoutineData, type TalkQuestion, type TalkResult } from "@crewbit/shared";
import { readSavedState } from "@crewbit/shared/react";
import { backgroundAgents } from "../modules/background-agents";
import { homeWidgets } from "../modules/home-widgets";
import { appStore } from "./appStore";
import { begin } from "./background";
import { VoiceAsk } from "./components/VoiceAsk";
import { createNativeToolHost, readConnectorState, skills } from "./connectors";
import { syncHomeWidgets } from "./homeWidgets";
import { useKeyboardInset } from "./keyboard";
import { localRuntime, storage, streamingFetch } from "./runtime";
import { Appear, Button, Chip, IconButton, IconText, Input, Row, useTheme } from "./ui";
import { useVoice } from "./voice";

// ---- opening it inside Thingkin -----------------------------------------------------------

interface Open {
  app: string;
  run?: string;
  /** Another one each time, so a second tap starts afresh. */
  n: number;
}
let open: Open | null = null;
let count = 0;
const watchers = new Set<() => void>();
const set = (next: Open | null) => {
  open = next;
  watchers.forEach((w) => w());
};
export const openTalk = (app: string, run?: string) => set({ app, run, n: ++count });
export const closeTalk = () => set(null);
export const useTalk = () =>
  useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => void watchers.delete(w);
    },
    () => open,
  );

/** The window a home-screen widget opens on Android; `run` is a button's id, or empty. */
export function TalkWindow({ app, run }: { app?: string; run?: string }) {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <TalkOverlay app={app ?? ""} run={run || undefined} onClose={() => BackHandler.exitApp()} />
    </SafeAreaProvider>
  );
}

export function TalkOverlay({ app, run, onClose }: { app: string; run?: string; onClose: () => void }) {
  const root = useRef<View>(null);
  const { inset, onLayout } = useKeyboardInset(root);
  const { bottom, top } = useSafeAreaInsets();
  // Android dims what's behind its own window.
  const inApp = open !== null;
  return (
    <View ref={root} collapsable={false} onLayout={onLayout} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, justifyContent: "flex-end", paddingTop: top + 12, paddingBottom: Math.max(inset + 8, bottom + 12), backgroundColor: inApp ? "rgba(0,0,0,0.45)" : "transparent" }}>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <TalkBox appId={app} run={run} onClose={onClose} />
    </View>
  );
}

// ---- the box -----------------------------------------------------------------------------

interface Line {
  who: "user" | "agent";
  text: string;
}
const asRoutineData = async (): Promise<RoutineData | null> => readSavedState(storage);

function TalkBox({ appId, run, onClose }: { appId: string; run?: string; onClose: () => void }) {
  const t = useTheme();
  const [mini, setMini] = useState<MiniApp | null>(null);
  const [data, setData] = useState<RoutineData | null>(null);
  const [agent, setAgent] = useState<Agent | null>(null);
  /** Shown instead of everything else when nothing can be done. */
  const [stuck, setStuck] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [question, setQuestion] = useState<TalkQuestion | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [undo, setUndo] = useState<TalkResult["undo"]>(undefined);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState("");
  const answer = useRef<((said: string | null) => void) | null>(null);
  const controller = useRef<AbortController | null>(null);
  /** The user is speaking: listen again after each question. */
  const spoken = useRef(false);
  const closed = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const button = mini?.help?.buttons?.find((b) => b.id === run);

  const submit = (text: string, bySpeech = false) => {
    if (!text.trim() || !mini || !agent) return;
    spoken.current = bySpeech;
    voice.drop();
    // Its box goes while the agent works, and it would stay without one.
    Keyboard.dismiss();
    setDraft("");
    setProblem("");
    setLines((all) => [...all, { who: "user", text: text.trim() }]);
    if (answer.current) {
      const give = answer.current;
      answer.current = null;
      setQuestion(null);
      setStatus("");
      give(text.trim());
    } else if (!controller.current) void work(mini, agent, text.trim());
  };
  const voice = useVoice(draft, setDraft, setProblem, (said) => submit(said, true));
  const listen = useRef(voice.start);
  listen.current = voice.start;

  /** One thing said, or the button's task, from start to end. */
  const work = async (app: MiniApp, who: Agent, text: string | null) => {
    if (!data) return;
    const stop = new AbortController();
    controller.current = stop;
    setUndo(undefined);
    setStatus("");
    const task = begin(app.name, () => stop.abort());
    let answered = true;
    let out: TalkResult | null = null;
    try {
      const deps = helperDeps(who, data, {
        store: appStore,
        fetch: streamingFetch,
        runOptions: { tools: createNativeToolHost(await readConnectorState()), local: localRuntime, storage, skills },
        signal: stop.signal,
        onStatus: (s) => {
          setStatus(s);
          task.status(s);
        },
        ask: (q) => {
          if (closed.current || stop.signal.aborted) {
            answered = false;
            return Promise.resolve(null);
          }
          setStatus(null);
          setQuestion(q);
          setLines((all) => [...all, { who: "agent", text: q.text }]);
          // Once the box has been drawn again, without the last answer in it.
          if (spoken.current) setTimeout(() => answer.current && !closed.current && void listen.current(), 80);
          return new Promise((resolve) => {
            answer.current = (said) => {
              if (said === null) answered = false;
              resolve(said);
            };
          });
        },
      });
      const chosen = app.help?.buttons?.find((b) => b.id === run);
      out = text === null && chosen ? await runAppButton(app.id, chosen, deps) : await talkToApp(app.id, text ?? "", deps);
    } catch (err) {
      out = { text: stop.signal.aborted ? "Stopped." : `That didn't work: ${err instanceof Error ? err.message : String(err)}` };
    } finally {
      controller.current = null;
      setQuestion(null);
      setStatus(null);
    }
    setLines((all) => [...all, { who: "agent", text: out!.text }]);
    setUndo(() => out!.undo);
    // The box is gone and the user is elsewhere: say what came of it, unless they left at a question.
    if (closed.current && answered && !stop.signal.aborted && AppState.currentState !== "active") backgroundAgents?.notifyAt(0, app.name, excerpt(out.text), null);
    task.end();
  };

  useEffect(() => {
    void (async () => {
      await appStore.ready;
      // What was just tapped in the widget counts too.
      await syncHomeWidgets();
      // On the widget with all lists: the busiest one.
      const app = appStore.get(appId === TODAY ? (taskLists(appStore.list().map((a) => ({ app: a, rows: appStore.dataOf(a.id).rows })))[0]?.app.id ?? "") : appId);
      if (!app) return setStuck("This app isn't there any more.");
      const saved = await asRoutineData();
      setMini(app);
      if (!saved || !saved.agents.some((a) => saved.providers.some((p) => p.id === a.provider))) return setStuck("There's no Thing to help yet. Open Thingkin and create one first.");
      setData(saved);
      setAgent(helperFor(app, saved));
    })().catch((err) => setStuck(err instanceof Error ? err.message : String(err)));
    return () => {
      closed.current = true;
      // Left at a question: what's stored stays. Work under way goes on.
      answer.current?.(null);
      answer.current = null;
    };
  }, [appId]);

  const started = useRef(false);
  useEffect(() => {
    if (!mini || !agent || started.current) return;
    started.current = true;
    if (run && button) void work(mini, agent, null);
    else if (run) setLines([{ who: "agent", text: "This button was removed." }]);
    else if (voice.supported) {
      spoken.current = true;
      void voice.start();
    }
  }, [mini, agent]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const choose = (a: Agent) => {
    void appStore.setHelp(mini!.id, { ...mini?.help, agentId: a.id });
    setAgent(a);
  };

  const busy = status !== null;
  const listening = voice.state === "listening";
  const heading = button ? button.name : mini?.name ?? "Thingkin";
  return (
    <Appear rise={24} style={{ marginHorizontal: 10, flexShrink: 1, borderRadius: 22, paddingVertical: 12, gap: 10, backgroundColor: t.panel, borderWidth: 1, borderColor: t.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8 }}>
        <View style={{ flex: 1 }}>
          <IconText icon={mini?.icon} numberOfLines={1} style={{ color: t.text, fontWeight: "600", fontSize: 17 }}>
            {heading}
          </IconText>
          {agent ? <Text style={{ color: t.muted, fontSize: 13 }}>{button ? `${mini!.name} · ${agent.name}` : `With ${agent.name}`}</Text> : null}
        </View>
        <IconButton name="close" label="Close" color={t.muted} size={20} onPress={onClose} />
      </View>

      {stuck ? <Text style={{ color: t.text, paddingHorizontal: 18, paddingBottom: 8 }}>{stuck}</Text> : null}

      {!stuck && data && !agent && (
        <View style={{ paddingHorizontal: 18, gap: 10, paddingBottom: 6 }}>
          <Text style={{ color: t.text, lineHeight: 20 }}>Which Thing should help in {mini?.name}? These run online, so the one you choose is sent what's stored in this app when you use it.</Text>
          <Row>
            {data.agents.filter((a) => data.providers.some((p) => p.id === a.provider)).map((a) => (
              <Chip key={a.id} label={a.name} onPress={() => choose(a)} />
            ))}
          </Row>
        </View>
      )}

      {agent && (
        <>
          {lines.length > 0 && (
            <ScrollView ref={scroll} style={{ flexGrow: 0, flexShrink: 1, maxHeight: 300 }} contentContainerStyle={{ paddingHorizontal: 18, gap: 8 }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
              {lines.map((l, i) =>
                l.who === "user" ? (
                  <Text key={i} style={{ alignSelf: "flex-end", maxWidth: "85%", color: t.text, backgroundColor: t.panel2, borderRadius: t.r, paddingHorizontal: 12, paddingVertical: 7, overflow: "hidden" }}>
                    {l.text}
                  </Text>
                ) : (
                  <Text key={i} selectable accessibilityLiveRegion="polite" style={{ color: t.text, fontSize: 16, lineHeight: 23 }}>
                    {l.text}
                  </Text>
                ),
              )}
            </ScrollView>
          )}
          {lines.length === 0 && !busy && <Text style={{ color: t.muted, paddingHorizontal: 18, lineHeight: 20 }}>{listening ? "Listening…" : "Say or type what to add, change, tick off or look up."}</Text>}
          {busy && (
            <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8 }}>
              <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: t.muted }}>
                {(status || "Working on it").replace(/…$/, "")}…
              </Text>
              <IconButton name="stop" label="Stop" color={t.muted} size={20} onPress={() => controller.current?.abort()} />
            </View>
          )}
          {question && (
            <View style={{ paddingHorizontal: 18 }}>
              <Row>
                {question.options.map((o) => (
                  <Chip key={o} label={o} onPress={() => submit(o)} />
                ))}
              </Row>
            </View>
          )}
          {problem ? <Text style={{ color: t.danger, paddingHorizontal: 18 }}>{problem}</Text> : null}
          <VoiceAsk voice={voice} />
          {!busy && (question || !run || lines.length === 0) && mini && (question || canTalk(mini)) && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 12, paddingRight: 6 }}>
              <Input
                value={draft}
                onChangeText={(text) => {
                  voice.typed(text);
                  setDraft(text);
                }}
                placeholder={listening ? "Listening…" : question ? "Your answer" : "Or type it here"}
                accessibilityLabel={question ? "Your answer" : "What to do"}
                onSubmitEditing={(e) => submit(e.nativeEvent.text)}
                returnKeyType="send"
                submitBehavior="submit"
                style={{ flex: 1 }}
              />
              {voice.supported && !(draft.trim() && !listening) && <IconButton name={listening ? "stop" : "mic"} label={listening ? "Stop listening" : "Speak"} color={t.accent} onPress={() => (listening ? voice.stop() : void voice.start())} />}
              {draft.trim() && !listening ? <IconButton name="send" label="Send" color={t.accent} onPress={() => submit(draft)} /> : null}
            </View>
          )}
          {!busy && !question && lines.length > 0 && (
            <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 14 }}>
              <Button title="Done" kind="primary" onPress={onClose} />
              {undo ? (
                <Button
                  title="Undo"
                  onPress={() => {
                    const back = undo;
                    setUndo(undefined);
                    void back().then(() => setLines((all) => [...all, { who: "agent", text: "Taken back." }]));
                  }}
                />
              ) : null}
            </View>
          )}
        </>
      )}
    </Appear>
  );
}
