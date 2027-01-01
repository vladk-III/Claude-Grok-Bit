// Tasks from the user's messages: the switch in Settings, and what was found on the Today page.
import { useState } from "react";
import { Switch, View } from "react-native";
import { Text } from "../text";
import { helperFor, INCOMING, type FoundTask } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { ConnectorsHandle } from "../../App";
import { askForNotifications, runsInBackground } from "../background";
import { connected, incoming, lookNow, useIncoming } from "../incoming";
import { Button, Chip, Row, styles, useTheme } from "../ui";
import { Note, Section } from "./SettingsScreen";

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const outcome = (found: FoundTask[] | null) => {
  if (!found) return "";
  const added = found.filter((f) => f.state === "added").length;
  if (!found.length) return "Nothing new to do in them.";
  return [added && `${added} added to your tasks.`, found.length > added && `${found.length - added} to decide on, on the Today page.`].filter(Boolean).join(" ");
};

export function IncomingSection({ app, connectors }: { app: CrewbitState; connectors: ConnectorsHandle }) {
  const t = useTheme();
  const { prefs, checkedAt, note } = useIncoming();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = connected(connectors.host.available());
  const agent = helperFor({}, app);
  const look = async () => {
    if (busy) return;
    setBusy(true);
    setStatus("Checking your messages…");
    try {
      setStatus(outcome(await lookNow(true, setStatus)));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const turn = async (on: boolean) => {
    await incoming.setPrefs({ on });
    if (!on) return setStatus("");
    if (runsInBackground) await askForNotifications();
    if (ready.length) await look();
  };
  return (
    <Section title="Tasks from your messages">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Text style={{ color: t.text, flex: 1, fontSize: 14, lineHeight: 20 }}>Find what people ask of me, what I promise, bills and deadlines, and put them on my list</Text>
        <Switch accessibilityLabel="Tasks from your messages" value={prefs.on} onValueChange={(v) => void turn(v)} />
      </View>
      <Note>{`Your messages are only read on this phone${agent ? `, by ${agent.name}` : ""}, or by a Thing on your own network. Never by one online.`}</Note>
      {prefs.on ? (
        <>
          {ready.length === 0 ? <Note color={t.warn}>Nothing is connected yet. Connect texts, chat apps or email under Connectors, further down.</Note> : null}
          {ready.length > 0 ? (
            <Row>
              {INCOMING.map((s) =>
                ready.includes(s) ? (
                  <Chip key={s.id} label={s.label} selected={!prefs.without.includes(s.id)} onPress={() => void incoming.setPrefs({ without: prefs.without.includes(s.id) ? prefs.without.filter((x) => x !== s.id) : [...prefs.without, s.id] })} />
                ) : null,
              )}
            </Row>
          ) : null}
          {agent ? (
            <Row>
              <Chip label="Add them for me" selected={prefs.how === "add"} onPress={() => void incoming.setPrefs({ how: "add" })} />
              <Chip label="Ask me first" selected={prefs.how === "ask"} onPress={() => void incoming.setPrefs({ how: "ask" })} />
            </Row>
          ) : (
            <Note color={t.warn}>There's no Thing on this phone yet, so only plain requests are found, and you decide on each. Download a model under Local AI for the rest.</Note>
          )}
          {runsInBackground ? (
            <Row>
              <Chip label="Every 3 hours" selected={prefs.every === 3} onPress={() => void incoming.setPrefs({ every: 3 })} />
              <Chip label="Every hour" selected={prefs.every === 1} onPress={() => void incoming.setPrefs({ every: 1 })} />
              <Chip label="When I open Thingkin" selected={prefs.every === 0} onPress={() => void incoming.setPrefs({ every: 0 })} />
            </Row>
          ) : (
            <Note>Looked at whenever you open Thingkin.</Note>
          )}
          {ready.length > 0 ? <Button title={busy ? "Checking…" : "Check now"} disabled={busy} onPress={() => void look()} /> : null}
          {status || checkedAt ? <Note>{[status || `Last checked ${clock(checkedAt!)}.`, !busy && note].filter(Boolean).join(" ")}</Note> : null}
        </>
      ) : null}
    </Section>
  );
}

/** On the Today page: what to decide on, and what was added since yesterday, with Undo. */
export function IncomingCard() {
  const t = useTheme();
  const { found } = useIncoming();
  const [more, setMore] = useState(false);
  const rows = [...found.filter((f) => f.state === "waiting"), ...found.filter((f) => f.state === "added" && Date.now() - f.at < 864e5)];
  if (!rows.length) return null;
  const when = (f: FoundTask) => [f.due && new Date(`${f.due}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }), f.time].filter(Boolean).join(" ");
  return (
    <View style={[styles.card, { marginTop: 8, gap: 10, borderColor: t.border, backgroundColor: t.bg }]}>
      <Text style={{ color: t.text, fontSize: 16, fontWeight: "600" }}>From your messages</Text>
      {(more ? rows : rows.slice(0, 4)).map((f) => (
        <View key={f.id} style={{ gap: 6 }}>
          <Text style={{ color: t.text, fontSize: 16 }}>{f.title}</Text>
          <Text numberOfLines={2} style={{ color: t.muted, fontSize: 13, lineHeight: 18 }}>{[when(f), `${f.from}: “${f.quote}”`].filter(Boolean).join(" · ")}</Text>
          <Row>
            {f.state === "waiting" ? (
              <>
                <Button title="Add" onPress={() => void incoming.decide(f.id, true)} />
                <Button title="No" onPress={() => void incoming.decide(f.id, false)} />
              </>
            ) : (
              <Button title="Undo" onPress={() => void incoming.decide(f.id, false)} />
            )}
          </Row>
        </View>
      ))}
      {rows.length > 4 && !more ? <Button title={`Show all ${rows.length}`} onPress={() => setMore(true)} /> : null}
    </View>
  );
}
