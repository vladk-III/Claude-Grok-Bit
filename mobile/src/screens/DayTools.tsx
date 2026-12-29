// What helps through the day beside the list itself: finding anything the user kept, the one
// thing to do now with a clock on it, and the week in numbers.
import { useDeferredValue, useMemo, useState } from "react";
import { View } from "react-native";
import { Text } from "../text";
import { askData, endFocus, findAll, localDate, startFocus, todoOf, type DayEvent, type Hit, type MiniAppStore } from "@crewbit/shared";
import { useCalendar, useEntries, useFocus, useNext, useSplit, useWeek, type CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../nav";
import { AddedRows } from "./Today";
import { Button, Input, Press, styles, useTheme } from "../ui";

const KIND: Record<Hit["kind"], string> = { task: "Task", note: "Note", entry: "Entry", chat: "Chat", memory: "Memory" };

/** Searches tasks, notes, entries, chats and memories on this phone while the user types. */
export function Finder({ app, nav, onOpen }: { app: CrewbitState; nav: Nav; onOpen: (app: string) => void }) {
  const t = useTheme();
  const [text, setText] = useState("");
  const query = useDeferredValue(text.trim());
  const entries = useEntries(app.appStore);
  const hits = useMemo(() => (query.length < 2 ? null : findAll(query, { store: app.appStore, chats: app.conversations, memories: app.memories }, { typing: true, max: 12, room: 110 })), [query, app.apps, entries, app.conversations, app.memories]);
  const events = useCalendar(app.appStore, text.length > 0);
  const answer = useMemo(() => (query.length < 8 ? null : askData(query, app.appStore, { events })), [query, app.apps, entries, events]);
  const open = (h: Hit) => {
    if (h.app) return onOpen(h.app);
    if (h.kind === "memory") return nav.go("settings");
    app.selectConversation(h.chat!);
    nav.go("chat");
  };
  return (
    <View style={{ gap: 4 }}>
      <Input value={text} onChangeText={setText} placeholder="Find something, or ask about it" accessibilityLabel="Find anything you've kept" returnKeyType="search" />
      {answer ? (
        <Press onPress={() => answer.app && onOpen(answer.app)} label={[answer.head, ...answer.lines].join(". ")} style={[styles.card, { gap: 4, marginTop: 6, borderColor: t.border, backgroundColor: t.panel2 }]}>
          <Text accessibilityLiveRegion="polite" style={{ color: t.text, fontSize: 20, fontWeight: "600" }}>{answer.head}</Text>
          {answer.lines.map((l, i) => <Text key={i} style={{ color: t.muted, fontSize: 14 }}>{l}</Text>)}
        </Press>
      ) : null}
      {hits && hits.length === 0 && !answer ? <Text style={{ color: t.muted, padding: 8 }}>Nothing found on this phone.</Text> : null}
      {(answer ? hits?.slice(0, 4) : hits)?.map((h, i) => (
        <Press key={i} onPress={() => open(h)} label={`${KIND[h.kind]}: ${h.title}`} style={{ minHeight: 52, justifyContent: "center", paddingHorizontal: 8, borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
          <Text numberOfLines={1} style={{ color: t.text, fontSize: 16 }}>{h.title}</Text>
          <Text numberOfLines={2} style={{ color: t.muted, fontSize: 13 }}>{[KIND[h.kind], new Date(h.at).toLocaleDateString(undefined, { month: "short", day: "numeric" }), h.text.toLowerCase() !== h.title.toLowerCase() && h.text].filter(Boolean).join(" · ")}</Text>
        </Press>
      ))}
    </View>
  );
}

const long = (n: number) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ""}`);

/** The one thing to do now, and the clock while the user is on it. `asked`: they tapped "What now?". */
export function FocusCard({ app, events, asked, onClose, onSaid, onOpen }: { app: CrewbitState; onOpen: (app: string) => void; events: DayEvent[]; asked: boolean; onClose: () => void; onSaid: (text: string) => void }) {
  const t = useTheme();
  const store = app.appStore;
  const { focus, minutes } = useFocus(store);
  const split = useSplit(app, onSaid);
  const [skip, setSkip] = useState<string[]>([]);
  const next = useNext(store, events, skip);
  const card = [styles.card, { gap: 6, marginVertical: 6, borderColor: t.border, backgroundColor: t.panel2 }];
  const small = { color: t.muted, fontSize: 13 } as const;
  if (focus) {
    const end = (done: boolean) => void endFocus(store, done).then((n) => (onSaid(done ? `Done${n ? ` in ${long(n)}` : ""}. The planner knows for next time.` : n ? `${long(n)} written down.` : "Stopped."), onClose()));
    return (
      <View style={card}>
        <Text style={small}>You're on it</Text>
        <Text numberOfLines={2} style={{ color: t.text, fontSize: 17, fontWeight: "600" }}>{focus.title}</Text>
        <Text style={{ color: t.accent, fontSize: 28, fontWeight: "600" }}>{minutes < 1 ? "Just started" : long(minutes)}</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title="Done" kind="primary" onPress={() => end(true)} />
          <Button title="Stop for now" onPress={() => end(false)} />
        </View>
      </View>
    );
  }
  if (!asked) return null;
  return (
    <View style={card}>
      {next ? (
        <>
          <Text style={small}>{next.why}</Text>
          <Text numberOfLines={2} style={{ color: t.text, fontSize: 17, fontWeight: "600" }}>{next.title}</Text>
          <Text style={small}>{[`About ${long(next.minutes)}`, next.free !== undefined && next.free < 240 && `${long(next.free)} until ${next.before}`].filter(Boolean).join(" · ")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button title="Start" kind="primary" onPress={() => void startFocus(store, next)} />
            <Button title="Another one" onPress={() => setSkip((s) => [...s, next.row])} />
            {split.can ? <Button title="Split it up" disabled={!!split.status} onPress={() => void split.start(next)} /> : null}
            <Button title="Not now" onPress={onClose} />
          </View>
          {split.status ? <Text style={small}>{split.status}…</Text> : null}
          {split.added.length ? <AddedRows store={store} added={split.added} onOpen={onOpen} /> : null}
        </>
      ) : (
        <>
          <Text style={{ color: t.text, lineHeight: 21 }}>{skip.length ? "That was all of them." : "Nothing is waiting for you right now."}</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {skip.length ? <Button title="From the start" onPress={() => setSkip([])} /> : null}
            <Button title="Close" onPress={onClose} />
          </View>
        </>
      )}
    </View>
  );
}

/** The last seven days: what got done, the apps' numbers, and what is left lying. */
export function WeekCard({ store, onClose, onAsk }: { store: MiniAppStore; onClose: () => void; onAsk: () => void }) {
  const t = useTheme();
  const w = useWeek(store);
  const most = Math.max(1, ...w.days.map((d) => d.done));
  const change = (l: (typeof w.late)[number], what: "today" | "done") => {
    const table = store.get(l.app)?.tables.find((x) => x.name === l.table);
    const todo = table && todoOf(table);
    if (todo) void store.handle(l.app, { op: "update", table: l.table, row: l.row, values: what === "done" ? { [todo.tick.name]: true } : { [todo.due.name]: localDate() } });
  };
  const small = { color: t.muted, fontSize: 13 } as const;
  return (
    <View style={[styles.card, { gap: 8, marginVertical: 6, borderColor: t.border, backgroundColor: t.panel2 }]}>
      <Text style={{ color: t.text, fontSize: 17, fontWeight: "600" }}>{w.done === 1 ? "1 task done in 7 days" : `${w.done} tasks done in 7 days`}</Text>
      {w.before ? <Text style={small}>{w.before} the week before</Text> : null}
      <View accessible accessibilityLabel={w.days.map((d) => `${new Date(`${d.day}T12:00`).toLocaleDateString(undefined, { weekday: "long" })}: ${d.done}`).join(", ")} style={{ flexDirection: "row", gap: 8, height: 96, alignItems: "flex-end" }}>
        {w.days.map((d) => (
          <View key={d.day} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", gap: 3 }}>
            <Text style={{ color: d.done ? t.text : t.muted, fontSize: 12 }}>{d.done || ""}</Text>
            <View style={{ width: "100%", maxWidth: 26, height: d.done ? Math.max(6, (d.done / most) * 54) : 2, borderTopLeftRadius: d.done ? 4 : 0, borderTopRightRadius: d.done ? 4 : 0, backgroundColor: d.done ? t.accentFill : t.border }} />
            <Text style={{ color: t.muted, fontSize: 12 }}>{new Date(`${d.day}T12:00`).toLocaleDateString(undefined, { weekday: "short" }).slice(0, 3)}</Text>
          </View>
        ))}
      </View>
      {w.facts.slice(0, 10).map((f) => (
        <View key={f.app + f.label} style={{ borderTopWidth: 1, borderColor: t.border, paddingTop: 8 }}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Text numberOfLines={1} style={{ flex: 1, color: t.text, fontSize: 15 }}>{f.label}</Text>
            <Text style={{ color: t.text, fontSize: 15, fontWeight: "600" }}>{f.value}</Text>
          </View>
          {f.note ? <Text style={small}>{f.note.charAt(0).toUpperCase() + f.note.slice(1)}</Text> : null}
        </View>
      ))}
      {w.late.length ? <Text style={{ color: t.muted, fontSize: 13, fontWeight: "600", marginTop: 4 }}>Left lying</Text> : null}
      {w.late.slice(0, 5).map((l) => (
        <View key={l.row} style={{ gap: 6 }}>
          <Text numberOfLines={2} style={{ color: t.text, fontSize: 15 }}>{l.title} <Text style={{ color: t.danger, fontSize: 13 }}>{l.days === 1 ? "1 day late" : `${l.days} days late`}</Text></Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title="Move to today" onPress={() => change(l, "today")} />
            <Button title="It's done" onPress={() => change(l, "done")} />
          </View>
        </View>
      ))}
      {w.late.length > 5 ? <Text style={small}>and {w.late.length - 5} more</Text> : null}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
        <Button title="Ask an agent about it" onPress={onAsk} />
        <Button title="Close" onPress={onClose} />
      </View>
    </View>
  );
}
