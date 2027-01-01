import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, Platform, View } from "react-native";
import { Text } from "../text";
import { addTask, clockHere, draftDay, helperDeps, helperFor, timeText, TODAY, type Added, type DayDraft, type DayEvent, type DayLine, type Extra, type MiniAppStore } from "@crewbit/shared";
import { tickHabit, useAdded, useDay, useDayExtras, type CrewbitState } from "@crewbit/shared/react";
import { homeWidgets } from "../../modules/home-widgets";
import { requestCalendar } from "../connectors";
import { dayEvents } from "../dayEvents";
import { localRuntime, storage, streamingFetch } from "../runtime";
import type { Nav } from "../nav";
import { Button, Chip, IconButton, Input, Press, Row, styles, useTheme } from "../ui";
import { canReadPictures, openDump, pickScreenshot } from "../Screen";
import { DaySettings, DraftCard } from "./DayDraft";
import { FocusCard, WeekCard } from "./DayTools";
import { IncomingCard } from "./Incoming";
import { incoming, lookNow } from "../incoming";

const NONE: DayEvent[] = [];
const dayName = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** The day over all lists, with the calendar: what the Today widget shows, inside the app. */
export function Today({ app, nav, onOpen, planning }: { app: CrewbitState; nav: Nav; onOpen: (app: string) => void; planning: number }) {
  const t = useTheme();
  const store = app.appStore;
  /** Null while the calendar isn't connected. */
  const [events, setEvents] = useState<DayEvent[] | null | undefined>(undefined);
  const [text, setText] = useState("");
  const [added, setAdded] = useState("");
  const [more, setMore] = useState(false);
  const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState<DayDraft | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [week, setWeek] = useState(false);
  const extras = useDayExtras(store);
  const lines = useDay(store, events ?? NONE);
  const look = useCallback(() => void dayEvents().then((e) => setEvents(e ?? null)).catch(() => setEvents(NONE)), []);
  useEffect(() => {
    look();
    const sub = AppState.addEventListener("change", (s) => s === "active" && look());
    // Also while Thingkin is open: Android tells when the calendar changes.
    const changed = homeWidgets?.onTap(look);
    return () => {
      sub.remove();
      changed?.remove();
    };
  }, [look]);

  /** Takes what is in the field itself: Enter can come before `text` has the last letter. */
  const add = async (typed: string) => {
    const said = typed.trim();
    if (!said) return;
    setText("");
    try {
      const got = await addTask(store, said);
      if (got) setAdded(`Added “${got.title}” to ${got.appName}${got.detail ? `. ${got.detail.split("\n").join(" · ")}` : ""}`);
    } catch (err) {
      setText(said);
      setAdded(err instanceof Error ? err.message : String(err));
    }
  };
  /** An agent on the phone says how long things take; without one, the usual times do. */
  const plan = async () => {
    if (drafting) return;
    setDrafting(true);
    setAdded("");
    try {
      const agent = helperFor({}, app);
      const stop = new AbortController();
      // A model that has to load first may take its time, but not forever.
      const timer = setTimeout(() => stop.abort(), 60_000);
      const deps = agent && helperDeps(agent, app, { store, fetch: streamingFetch, runOptions: { local: localRuntime, storage }, signal: stop.signal, ask: () => Promise.resolve(null) });
      const got = await draftDay(store, {
        events: await dayEvents().catch(() => undefined),
        ...(deps && { ask: (rules, tasks) => deps.generate({ system: rules, messages: [{ role: "user", content: tasks + (deps.noThink ? " /no_think" : "") }], maxTokens: 600, temperature: 0.2 }).catch(() => "") }),
      }).finally(() => clearTimeout(timer));
      setDraft(got?.slots.length ? got : null);
      if (!got) setAdded("Nothing to plan: every task has its time already.");
      else if (!got.slots.length) setAdded("There's no free time left for your tasks. You can change your hours in the settings above.");
    } catch (err) {
      setAdded(err instanceof Error ? err.message : String(err));
    } finally {
      setDrafting(false);
    }
  };
  const planned = useRef(0);
  useEffect(() => {
    if (planning <= planned.current) return;
    planned.current = planning;
    void store.ready.then(plan);
  }, [planning]);
  const askWeek = () => {
    const text = "Review my week";
    if (!app.activeCrew) return nav.go("crews", { kind: "new-crew", draft: text });
    app.newConversation();
    nav.go("chat", { kind: "draft", text, send: true });
  };
  const checkMessages = async () => {
    // Its switch and what it may read are in the settings.
    if (!incoming.get().prefs.on) return nav.go("settings");
    setAdded("Checking your messages…");
    try {
      const found = await lookNow(true, setAdded);
      setAdded(!found ? "Connect texts, chat apps or email in Settings first." : found.length ? "" : "Nothing new to do in your messages.");
    } catch (err) {
      setAdded(err instanceof Error ? err.message : String(err));
    }
  };
  const connect = async () => {
    if (await requestCalendar()) return look();
    Alert.alert("The calendar wasn't allowed", "You can change that in the phone's Settings → Apps → Thingkin → Permissions.");
  };
  const pin = () => {
    if (Platform.OS !== "ios" && homeWidgets!.pin(TODAY)) return;
    Alert.alert("Put Today on your home screen", Platform.OS === "ios" ? "Hold an empty spot on the home screen, tap Edit, then Add Widget, and search for Thingkin. Hold the new widget and tap Edit Widget to choose Today." : "Hold an empty spot on the home screen, tap Widgets, and pick Thingkin. Choose Today when it asks which app to show.");
  };

  // Which list it is on only matters when there are several.
  const many = new Set(lines.flatMap((l) => l.task?.app ?? [])).size > 1;
  const now = lines.filter((l) => l.group !== "next");
  const next = lines.filter((l) => l.group === "next");
  const shown = more ? now : now.slice(0, 8);
  return (
    <View style={[styles.card, { gap: 4, borderColor: t.border, backgroundColor: t.panel }]}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 20, fontWeight: "600" }}>Today</Text>
          <Text style={{ color: t.muted, fontSize: 13 }}>{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</Text>
        </View>
        {canReadPictures ? <IconButton name="picture" label="Add from a screenshot" onPress={() => void pickScreenshot().catch((err) => setAdded(err instanceof Error ? err.message : String(err)))} /> : null}
        <IconButton name="settings" label="Day settings" onPress={() => setSettings(!settings)} />
        {homeWidgets ? <IconButton name="widget" label="Add Today to home screen" onPress={pin} /> : null}
      </View>
      {settings ? <DaySettings store={store} onClose={() => setSettings(false)} /> : null}
      <Input value={text} onChangeText={setText} placeholder="Add a task: call mom tomorrow at 3pm" accessibilityLabel="Add a task" onSubmitEditing={(e) => void add(e.nativeEvent.text)} returnKeyType="done" submitBehavior="submit" style={{ marginVertical: 6 }} />
      {added ? <Text style={{ color: t.muted, fontSize: 13, marginBottom: 4 }}>{added}</Text> : null}
      <Row>
        <Chip label="Brain dump" onPress={openDump} />
        <Chip label="What now?" selected={asking} onPress={() => setAsking(!asking)} />
        {Platform.OS !== "web" ? <Chip label="Check messages" onPress={() => void checkMessages()} /> : null}
        <Chip label="My week" selected={week} onPress={() => setWeek(!week)} />
      </Row>
      <IncomingCard />
      <FocusCard app={app} onOpen={onOpen} events={events ?? NONE} asked={asking} onClose={() => setAsking(false)} onSaid={setAdded} />
      {week ? <WeekCard store={store} onClose={() => setWeek(false)} onAsk={askWeek} /> : null}
      {now.length === 0 ? <Text style={{ color: t.muted, paddingVertical: 8 }}>Nothing due today.</Text> : null}
      {shown.map((l, i) => <Line key={l.task?.row.id ?? `e${i}`} line={l} many={many} store={store} onOpen={onOpen} />)}
      {now.length > shown.length ? (
        <Press onPress={() => setMore(true)} label="Show all" style={{ minHeight: 44, justifyContent: "center" }}>
          <Text style={{ color: t.accent, fontWeight: "600" }}>Show all {now.length}</Text>
        </Press>
      ) : null}
      {extras.map((x) => <Also key={x.app + x.table + x.title} x={x} store={store} onOpen={onOpen} />)}
      {draft ? <DraftCard key={draft.day + draft.slots.map((s) => s.row).join()} store={store} draft={draft} onClose={() => setDraft(null)} /> : lines.some((l) => l.task && (l.group === "late" || (l.group !== "done" && !l.time))) ? (
        <View style={{ marginTop: 8 }}>
          <Button title={drafting ? "Drafting…" : "Plan my day"} disabled={drafting} onPress={() => void plan()} />
        </View>
      ) : null}
      {next.length > 0 ? <Text style={{ color: t.muted, fontSize: 13, fontWeight: "600", marginTop: 10 }}>Next days</Text> : null}
      {next.slice(0, 5).map((l, i) => <Line key={l.task?.row.id ?? `n${i}`} line={l} many={many} store={store} onOpen={onOpen} />)}
      {events === null && Platform.OS !== "web" ? (
        <Press onPress={() => void connect()} label="Show my calendar here" style={{ minHeight: 44, justifyContent: "center" }}>
          <Text style={{ color: t.accent, fontWeight: "600" }}>Show my calendar here</Text>
        </Press>
      ) : null}
    </View>
  );
}

/** A habit to tick, or how much there is to buy or still to be paid. */
function Also({ x, store, onOpen }: { x: Extra; store: MiniAppStore; onOpen: (app: string) => void }) {
  const t = useTheme();
  const done = !!x.done;
  const ticks = x.kind === "habit" || x.kind === "touch";
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 50 }}>
      <Press onPress={ticks ? () => void tickHabit(store, x) : undefined} disabled={!ticks} label={ticks ? `${done ? "Untick" : "Tick"} ${x.title}` : x.appName} style={{ width: 40, height: 48, justifyContent: "center" }}>
        {ticks ? (
          <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: done ? 0 : 2, borderColor: t.muted, backgroundColor: done ? t.accentFill : "transparent", alignItems: "center", justifyContent: "center" }}>
            {done ? <Text style={{ color: t.onAccent, fontSize: 14, fontWeight: "700", lineHeight: 18 }}>✓</Text> : null}
          </View>
        ) : null}
      </Press>
      <View style={{ flex: 1 }}>
        <Press onPress={() => onOpen(x.app)} label={x.title} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 }}>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: done ? t.muted : t.text, fontSize: 16 }}>{x.title}</Text>
            {x.sub ? <Text numberOfLines={1} style={{ color: t.muted, fontSize: 13 }}>{x.sub}</Text> : null}
          </View>
          <Text style={{ color: t.muted, fontSize: 14 }}>{x.value}</Text>
        </Press>
      </View>
    </View>
  );
}

function Line({ line: { group, day, time, task, event }, many, store, onOpen }: { line: DayLine; many: boolean; store: MiniAppStore; onOpen: (app: string) => void }) {
  const t = useTheme();
  const done = group === "done";
  const title = task?.title ?? event!.title;
  const sub = [(group === "late" || group === "next") && dayName(day), task?.priority, task ? many && task.appName : event!.place].filter(Boolean).join(" · ");
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 50 }}>
      <Press
        onPress={task ? () => void store.handle(task.app, { op: "update", table: task.table, row: task.row.id, values: { [task.tick]: !done }, at: Date.now() }) : undefined}
        disabled={!task}
        label={task ? `${done ? "Untick" : "Tick"} ${title}` : "Event"}
        style={{ width: 40, height: 48, justifyContent: "center" }}
      >
        {task ? (
          <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: done ? 0 : 2, borderColor: t.muted, backgroundColor: done ? t.accentFill : "transparent", alignItems: "center", justifyContent: "center" }}>
            {done ? <Text style={{ color: t.onAccent, fontSize: 14, fontWeight: "700", lineHeight: 18 }}>✓</Text> : null}
          </View>
        ) : (
          <View style={{ width: 4, height: 30, marginLeft: 9, borderRadius: 2, backgroundColor: t.accent }} />
        )}
      </Press>
      <View style={{ flex: 1 }}>
        <Press onPress={task ? () => onOpen(task.app) : undefined} disabled={!task} label={title} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 }}>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: done ? t.muted : t.text, fontSize: 16, textDecorationLine: done ? "line-through" : "none" }}>{title}</Text>
            {sub ? <Text numberOfLines={1} style={{ color: group === "late" ? t.danger : t.muted, fontSize: 13 }}>{sub}</Text> : null}
          </View>
          <Text style={{ color: t.muted, fontSize: 14 }}>{event?.allDay ? "All day" : timeText(time, clockHere())}</Text>
        </Press>
      </View>
    </View>
  );
}

/** Under a message: what the agent put in the user's apps by itself, each with Undo. */
export function AddedRows({ store, added, onOpen }: { store: MiniAppStore; added: Added[]; onOpen: (app: string) => void }) {
  const t = useTheme();
  const rows = useAdded(store, added);
  if (rows.length === 0) return null;
  return (
    <View style={[styles.card, { marginTop: 8, gap: 6, borderColor: t.border, backgroundColor: t.panel }]}>
      {rows.map(({ entry, title, detail }) => (
        <View key={entry.row} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Press onPress={() => onOpen(entry.app)} label={`Open ${title}`} style={{ minHeight: 44, justifyContent: "center" }}>
              <Text numberOfLines={2} style={{ color: t.text, fontSize: 16, fontWeight: "600" }}>{title}</Text>
              <Text numberOfLines={2} style={{ color: t.muted, fontSize: 13 }}>{["Added by the Thing", detail].filter(Boolean).join(" · ")}</Text>
            </Press>
          </View>
          <Button title="Undo" onPress={() => void store.handle(entry.app, { op: "remove", table: entry.table, row: entry.row })} />
        </View>
      ))}
    </View>
  );
}
