import { useState } from "react";
import { Platform, Switch, View } from "react-native";
import { Text } from "../text";
import { clockAt, clockHere, timeText, type DayDraft, type DayPrefs, type MiniAppStore } from "@crewbit/shared";
import { useDraft } from "@crewbit/shared/react";
import { Button, Chip, IconButton, Press, Row, styles, useTheme } from "../ui";

const long = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`);

/** A small button with a sign on it. */
function Step({ sign, label, onPress }: { sign: string; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Press onPress={onPress} label={label} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: t.text, fontSize: 22 }}>{sign}</Text>
    </Press>
  );
}

/** A schedule an agent drafted: change the times, then use it or not. */
export function DraftCard({ store, draft, onClose }: { store: MiniAppStore; draft: DayDraft; onClose?: () => void }) {
  const t = useTheme();
  const d = useDraft(store, draft);
  if (d.slots.length === 0 && !onClose) return null;
  const day = new Date(`${draft.day}T12:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return (
    <View style={[styles.card, { marginTop: 8, gap: 4, borderColor: t.border, backgroundColor: t.panel }]}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text style={{ flex: 1, color: t.text, fontSize: 16, fontWeight: "600" }}>{d.accepted ? `Your plan for ${day}` : `Draft for ${day}`}</Text>
        {onClose ? <IconButton name="close" label="Close the draft" size={18} onPress={onClose} /> : null}
      </View>
      {d.slots.map((s) => (
        <View key={s.row} style={{ minHeight: 52, flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderColor: t.border }}>
          <View style={{ flex: 1, paddingVertical: 6 }}>
            <Text numberOfLines={2} style={{ color: t.text, fontSize: 16 }}>{s.title}</Text>
            <Text style={{ color: t.muted, fontSize: 13 }}>{`${timeText(s.time, clockHere())} · ${long(s.minutes)}`}</Text>
          </View>
          {!d.accepted && !d.over ? (
            <>
              <Step sign="−" label={`${s.title} earlier`} onPress={() => d.move(s.row, -15)} />
              <Step sign="+" label={`${s.title} later`} onPress={() => d.move(s.row, 15)} />
              <IconButton name="close" label={`Leave out ${s.title}`} size={18} color={t.muted} onPress={() => d.leaveOut(s.row)} />
            </>
          ) : null}
        </View>
      ))}
      {draft.left.length > 0 && !d.accepted ? <Text style={{ color: t.muted, fontSize: 13, paddingVertical: 4 }}>{`No room for: ${draft.left.join(", ")}`}</Text> : null}
      {d.over ? null : d.accepted ? (
        <Button title="Undo" disabled={d.busy} onPress={() => void d.undo()} />
      ) : (
        <Button title="Use this plan" kind="primary" disabled={d.busy || d.slots.length === 0} onPress={() => void d.accept()} />
      )}
    </View>
  );
}

/** The hours of a day, and what the phone says by itself. */
export function DaySettings({ store, onClose }: { store: MiniAppStore; onClose: () => void }) {
  const t = useTheme();
  const [day, setDay] = useState(store.day);
  const keep = (change: Partial<DayPrefs>) => {
    const next = { ...day, ...change };
    setDay(next);
    void store.setDay(next);
  };
  const moved = (time: string, by: number) => clockAt((Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + by + 1440) % 1440);
  const time = (name: string, value: string, set: (v: string) => void) => (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Step sign="−" label={`${name} earlier`} onPress={() => set(moved(value, -30))} />
      <Text style={{ color: t.text, fontSize: 15, minWidth: 72, textAlign: "center" }}>{timeText(value, clockHere())}</Text>
      <Step sign="+" label={`${name} later`} onPress={() => set(moved(value, 30))} />
    </View>
  );
  const row = (name: string, about: string, on: boolean, set: (on: boolean) => void, more?: React.ReactNode) => (
    <View style={{ borderTopWidth: 1, borderColor: t.border, paddingVertical: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 15 }}>{name}</Text>
          <Text style={{ color: t.muted, fontSize: 13 }}>{about}</Text>
        </View>
        <Switch accessibilityLabel={name} value={on} onValueChange={set} trackColor={{ true: t.accentFill, false: t.border }} />
      </View>
      {on ? more : null}
    </View>
  );
  return (
    <View style={{ paddingVertical: 6, gap: 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: t.text, fontSize: 15 }}>Day begins</Text>
        {time("Day begins", day.from, (from) => keep({ from }))}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: t.text, fontSize: 15 }}>Day ends</Text>
        {time("Day ends", day.to, (to) => keep({ to }))}
      </View>
      {day.to <= day.from ? <Text style={{ color: t.danger, fontSize: 13 }}>The day has to end after it begins. Until then, plans use 8 AM to 8 PM.</Text> : null}
      {row("Birthdays, people, habits, shopping and unpaid jobs", "Show them in Today and in the daily report", day.more, (more) => keep({ more }))}
      {Platform.OS === "web" ? null : (
        <>
          <Text style={{ color: t.muted, fontSize: 13, fontWeight: "600", marginTop: 8 }}>Notifications</Text>
          {row("Morning tasks", "What is due today without a time", day.morning.on, (on) => keep({ morning: { ...day.morning, on } }), time("Morning tasks", day.morning.at, (at) => keep({ morning: { on: true, at } })))}
          {row("Overdue tasks", "What should have been done before today", day.late.on, (on) => keep({ late: { ...day.late, on } }), time("Overdue tasks", day.late.at, (at) => keep({ late: { on: true, at } })))}
          {row(
            "Birthdays",
            "On the day and before it, and when it's time to catch up with someone",
            day.birthdays.on,
            (on) => keep({ birthdays: { ...day.birthdays, on } }),
            <>
              {time("Birthdays", day.birthdays.at, (at) => keep({ birthdays: { ...day.birthdays, on: true, at } }))}
              <Row>
                {([[0, "On the day only"], [1, "1 day before"], [3, "3 days"], [7, "A week"], [14, "2 weeks"]] as const).map(([before, label]) => <Chip key={before} label={label} selected={day.birthdays.before === before} onPress={() => keep({ birthdays: { ...day.birthdays, on: true, before } })} />)}
              </Row>
            </>,
          )}
          {row(
            "Before calendar events",
            "Your calendar app may do this as well",
            day.events.on,
            (on) => keep({ events: { ...day.events, on } }),
            <Row>
              {[5, 10, 30, 60].map((minutes) => <Chip key={minutes} label={long(minutes)} selected={day.events.minutes === minutes} onPress={() => keep({ events: { on: true, minutes } })} />)}
            </Row>,
          )}
          {row("Evening check-in", "What is left, to move to tomorrow in one tap", day.evening.on, (on) => keep({ evening: { ...day.evening, on } }), time("Evening check-in", day.evening.at, (at) => keep({ evening: { on: true, at } })))}
        </>
      )}
      <Button title="Done" onPress={onClose} />
    </View>
  );
}
