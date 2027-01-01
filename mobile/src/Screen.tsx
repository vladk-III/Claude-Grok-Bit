// The box that takes in a screenshot, a PDF or a text: its text is read on the phone, an agent says what
// belongs where, and what was added shows with Undo. Opens over the app it was
// shared from on Android (ScreenActivity.kt), and over Thingkin's own screens otherwise.
import * as DocumentPicker from "expo-document-picker";
import * as Picker from "expo-image-picker";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BackHandler, Keyboard, Pressable, ScrollView, View } from "react-native";
import { Text } from "./text";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { addTask, clockHere, helperDeps, helperFor, putTask, readPaper, readScreen, sortOut, timeText, type Sorted, type Added, type Agent, type NewEvent, type RoutineData } from "@crewbit/shared";
import { readSavedState, useAdded } from "@crewbit/shared/react";
import { readPicture } from "../modules/read-picture";
import { appStore } from "./appStore";
import { begin } from "./background";
import { addEvent } from "./dayEvents";
import { syncHomeWidgets } from "./homeWidgets";
import { useKeyboardInset } from "./keyboard";
import { localRuntime, storage, streamingFetch } from "./runtime";
import { VoiceAsk } from "./components/VoiceAsk";
import { useVoice } from "./voice";
import { Appear, Button, Chip, IconButton, Input, Row, useTheme } from "./ui";

export interface Shared {
  uri?: string;
  /** What is at `uri` is a PDF, not a picture. */
  pdf?: boolean;
  text?: string;
}
let open: Shared | null = null;
const watchers = new Set<() => void>();
const set = (next: Shared | null) => {
  open = next;
  watchers.forEach((w) => w());
};
export const closeScreen = () => set(null);
export const useScreen = () =>
  useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => void watchers.delete(w);
    },
    () => open,
  );
/** The box for whatever is on the user's mind, empty. */
export const openDump = () => set({});
export const canReadPictures = readPicture !== null;
/** Lets the user pick a screenshot and opens the box for it. */
export async function pickScreenshot() {
  const picked = await Picker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
  const uri = picked.assets?.[0]?.uri;
  if (uri) set({ uri });
}

/** Lets the user pick a PDF and opens the box for it. */
async function pickPaper() {
  const picked = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true });
  const uri = picked.assets?.[0]?.uri;
  if (uri) set({ uri, pdf: true });
}

/** The window Android opens for something shared to Thingkin. */
export function ScreenWindow(shared: Shared) {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <ScreenOverlay shared={shared} onClose={() => BackHandler.exitApp()} />
    </SafeAreaProvider>
  );
}

export function ScreenOverlay({ shared, onClose }: { shared: Shared; onClose: () => void }) {
  const root = useRef<View>(null);
  const { inset, onLayout } = useKeyboardInset(root);
  const { bottom, top } = useSafeAreaInsets();
  return (
    <View ref={root} collapsable={false} onLayout={onLayout} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, justifyContent: "flex-end", paddingTop: top + 12, paddingBottom: Math.max(inset + 8, bottom + 12), backgroundColor: open ? "rgba(0,0,0,0.45)" : "transparent" }}>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <ScreenBox shared={shared} onClose={onClose} />
    </View>
  );
}

const whenOf = (e: NewEvent) => {
  const day = new Date(`${e.start.slice(0, 10)}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  return [day, e.start.length > 10 && timeText(e.start.slice(11), clockHere()), e.place].filter(Boolean).join(" · ");
};

/** Typed but not sorted yet: still there when the box was closed by accident. */
let unsorted = "";

function ScreenBox({ shared, onClose }: { shared: Shared; onClose: () => void }) {
  const t = useTheme();
  /** Nothing was shared: the user says or types it here. */
  const own = !shared.uri && !shared.text;
  const what = shared.pdf ? "document" : shared.uri ? "screenshot" : "text";
  const [dump, writeDump] = useState(own ? unsorted : "");
  const setDump = (text: string) => {
    if (own) unsorted = text;
    writeDump(text);
  };
  const [asked, setAsked] = useState(own);
  const [status, setStatus] = useState<string | null>(own ? null : `Reading the ${what}`);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const [added, setAdded] = useState<Added[]>([]);
  const [events, setEvents] = useState<(NewEvent & { done?: string })[]>([]);
  const [suggest, setSuggest] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  /** Agents that work online, when there is none on the phone: the user decides whether one may read it. */
  const [ask, setAsk] = useState<{ text: string; data: RoutineData; agents: Agent[] } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const rows = useAdded(appStore, added);
  const voice = useVoice(dump, setDump, setProblem);
  const listening = voice.state === "listening";

  const work = async (text: string, data: RoutineData | null, agent: Agent | null) => {
    setAsk(null);
    setNote("");
    setStatus(agent ? `${agent.name} is looking for what matters` : "Looking for what matters");
    const stop = new AbortController();
    controller.current = stop;
    const task = begin(own ? "Brain dump" : `From a ${what}`, () => stop.abort());
    try {
      const deps = agent && data && helperDeps(agent, data, { store: appStore, fetch: streamingFetch, runOptions: { local: localRuntime, storage }, signal: stop.signal, ask: () => Promise.resolve(null), onStatus: (s) => (setStatus(s), task.status(s)) });
      const found: Sorted = await (own ? sortOut : shared.pdf ? readPaper : readScreen)(text, appStore, {
        ...(deps && { ask: (rules, screen) => deps.generate({ system: rules, messages: [{ role: "user", content: `${own || shared.pdf ? "## The text" : "## Text on the screen"}\n${screen}${deps.noThink ? "\n/no_think" : ""}` }], maxTokens: 500, temperature: 0.1 }) }),
      });
      setAdded([...found.added, ...(found.note ? [found.note] : [])]);
      setEvents(found.events);
      setSuggest(found.suggest);
      if (own) return setNote([found.already.length > 0 && `Already there: ${found.already.join(", ")}.`, !agent && found.note && text.length > 700 && "With a Thing on this phone, what's to do in it is found as well."].filter(Boolean).join(" "));
      const nothing = !found.added.length && !found.events.length;
      setNote([found.already.length > 0 && `Already there: ${found.already.join(", ")}.`, shared.pdf && found.note && "The whole text is in your notes, so you can find it or ask about it.", nothing && !found.already.length && (agent ? "Nothing in it needs adding, as far as I can tell." : found.suggest.length ? "Tap what you want on your list." : "")].filter(Boolean).join(" "));
      if (!agent && !found.suggest.length && !shared.pdf) setNote("Type what you want on your list.");
    } catch (err) {
      setProblem(stop.signal.aborted ? "Stopped." : `That didn't work: ${err instanceof Error ? err.message : String(err)}`);
      if (own) {
        // A long text was kept before the agent began; what is left to say is that it's there.
        setNote(text.length > 700 ? "Your text is in your notes." : "");
        if (text.length <= 700) (setAsked(true), setDump(text));
      } else setSuggest((await readScreen(text, appStore)).suggest);
    } finally {
      controller.current = null;
      setStatus(null);
      task.end();
    }
  };

  useEffect(() => {
    void (async () => {
      await appStore.ready;
      // Brings the widgets and reminders along with what is added here.
      await syncHomeWidgets();
      if (own) return;
      if (shared.uri && !readPicture) throw new Error("This version of Thingkin can't read pictures.");
      const seen = shared.uri
        ? await (shared.pdf ? readPicture!.readPdf(shared.uri) : readPicture!.read(shared.uri)).catch((err) => {
            if (shared.pdf) throw err;
            throw new Error("This picture couldn't be opened. Share it again, or pick it with the picture button in Today.");
          })
        : "";
      const text = [shared.text, seen].filter(Boolean).join("\n").trim();
      if (!text) {
        setNote(`There's no text in this ${shared.pdf ? "document" : "picture"} that I can read. Type what you want on your list.`);
        return setStatus(null);
      }
      const data = await readSavedState(storage);
      const agent = data && helperFor({}, data);
      const online = data?.agents.filter((a) => data.providers.some((p) => p.id === a.provider)) ?? [];
      if (!agent && data && online.length) {
        setAsk({ text, data, agents: online });
        return setStatus(null);
      }
      await work(text, data, agent || null);
    })().catch((err) => {
      setStatus(null);
      setProblem(err instanceof Error ? err.message : String(err));
    });
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (onClose(), true));
    return () => sub.remove();
  }, [onClose]);

  const add = async (said: string) => {
    setProblem("");
    try {
      const got = await addTask(appStore, said);
      if (!got) return;
      setAdded((all) => [...all, { app: got.app, table: got.table, row: got.row }]);
      setSuggest((all) => all.filter((x) => x !== said));
      setTyped("");
      setNote("");
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    }
  };
  const take = async (e: NewEvent, as: "event" | "task") => {
    setProblem("");
    try {
      if (as === "event") await addEvent(e);
      else {
        const got = await putTask(appStore, { title: e.title, due: e.start.slice(0, 10), ...(e.start.length > 10 && { time: e.start.slice(11) }), ...(e.place && { notes: e.place }) }, true);
        if (!got.already) setAdded((all) => [...all, { app: got.app, table: got.table, row: got.row }]);
      }
      setEvents((all) => (as === "task" ? all.filter((x) => x !== e) : all.map((x) => (x === e ? { ...x, done: "In your calendar" } : x))));
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    }
  };

  /** The agent on this phone helps if there is one; without it, the words themselves say a lot. */
  const sort = async () => {
    const text = dump.trim();
    if (!text) return;
    voice.drop();
    Keyboard.dismiss();
    setAsked(false);
    setProblem("");
    setDump("");
    const data = await readSavedState(storage);
    await work(text, data, (data && helperFor({}, data)) || null);
  };

  const quiet = { color: t.muted, fontSize: 13 } as const;
  return (
    <Appear rise={24} style={{ marginHorizontal: 10, flexShrink: 1, borderRadius: 22, paddingVertical: 12, gap: 10, backgroundColor: t.panel, borderWidth: 1, borderColor: t.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8 }}>
        <Text style={{ flex: 1, color: t.text, fontWeight: "600", fontSize: 17 }}>{own ? "What's on your mind?" : shared.uri ? `From your ${what}` : "From what you shared"}</Text>
        <IconButton name="close" label="Close" color={t.muted} size={20} onPress={onClose} />
      </View>
      {asked && status === null ? (
        <View style={{ gap: 10, paddingHorizontal: 14 }}>
          <Input
            value={dump}
            onChangeText={(text) => (voice.typed(text), setDump(text))}
            multiline
            autoFocus
            placeholder={listening ? "Listening…" : "Everything at once: call mom tomorrow, dentist Friday 3pm, out of milk, an idea for the garden…"}
            accessibilityLabel="What's on your mind"
            style={{ minHeight: 120, maxHeight: 260, textAlignVertical: "top" }}
          />
          <VoiceAsk voice={voice} />
          {problem ? <Text style={{ color: t.danger }}>{problem}</Text> : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Button title="Sort it out" kind="primary" disabled={!dump.trim()} onPress={() => void sort()} />
            {voice.supported ? <Button title={listening ? "Stop listening" : "Speak"} onPress={() => (listening ? voice.stop() : void voice.start())} /> : null}
            {open && canReadPictures ? <Button title="Read a PDF" onPress={() => void pickPaper().catch((err) => setProblem(err instanceof Error ? err.message : String(err)))} /> : null}
          </View>
        </View>
      ) : status !== null ? (
        <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8, minHeight: 44 }}>
          <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: t.muted }}>{status.replace(/…$/, "")}…</Text>
          {controller.current ? <IconButton name="stop" label="Stop" color={t.muted} size={20} onPress={() => controller.current?.abort()} /> : null}
        </View>
      ) : (
        <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 18, gap: 8 }} keyboardShouldPersistTaps="handled">
          {ask ? (
            <>
              <Text style={{ color: t.text, lineHeight: 21 }}>None of your Things runs on this phone. Which one may read this? The text of the {what} is sent to its service.</Text>
              <Row>
                {ask.agents.map((a) => <Chip key={a.id} label={a.name} onPress={() => void work(ask.text, ask.data, a)} />)}
                <Chip label="None of them" onPress={() => void work(ask.text, null, null)} />
              </Row>
            </>
          ) : null}
          {rows.map(({ entry, title, detail }) => (
            <View key={entry.row} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52 }}>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={2} style={{ color: t.text, fontSize: 16, fontWeight: "600" }}>{title}</Text>
                <Text numberOfLines={2} style={quiet}>{[`Added to ${appStore.get(entry.app)?.name ?? "Thingkin"}`, detail].filter(Boolean).join(" · ")}</Text>
              </View>
              <Button title="Undo" onPress={() => void appStore.handle(entry.app, { op: "remove", table: entry.table, row: entry.row })} />
            </View>
          ))}
          {events.map((e) => (
            <View key={e.title + e.start} style={{ gap: 6, paddingVertical: 4 }}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: "600" }}>{e.title}</Text>
              <Text style={quiet}>{[whenOf(e), e.done].filter(Boolean).join(" · ")}</Text>
              {e.done ? null : (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button title="Add to calendar" kind="primary" onPress={() => void take(e, "event")} />
                  <Button title="Add as a task" onPress={() => void take(e, "task")} />
                </View>
              )}
            </View>
          ))}
          {note ? <Text style={{ color: t.muted, lineHeight: 20 }}>{note}</Text> : null}
          {suggest.map((s) => <Chip key={s} label={s} onPress={() => void add(s)} />)}
          {problem ? <Text style={{ color: t.danger }}>{problem}</Text> : null}
          {!ask ? <Input value={typed} onChangeText={setTyped} placeholder="Add something else" accessibilityLabel="Add something else" onSubmitEditing={({ nativeEvent: { text } }) => text.trim() && void add(text)} returnKeyType="done" submitBehavior="submit" /> : null}
          {!ask ? <Button title="Done" onPress={onClose} /> : null}
          {own && !ask ? <Button title="Something else" onPress={() => (setAdded([]), setEvents([]), setNote(""), setAsked(true))} /> : null}
        </ScrollView>
      )}
    </Appear>
  );
}
