import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { EVERY_DAY, clockTime, describeDays, newRoutine, nextDue, readRuns, type Routine, type RoutineRuns } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { llama } from "../../modules/llama-cluster";
import { askForNotifications, runNow, runsInBackground, useTasks } from "../background";
import type { Nav } from "../nav";
import { storage } from "../runtime";
import { Button, Chip, CreateCard, Field, Input, Row, useTheme } from "../ui";

const when = (at: Date | number) => new Date(at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

export function RoutinesScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const tasks = useTasks();
  const [editing, setEditing] = useState<Routine | null>(null);
  const [runs, setRuns] = useState<RoutineRuns>({});
  const battery = llama?.workerStatus?.().batteryUnrestricted;

  useEffect(() => {
    void readRuns(storage).then(setRuns);
  }, [tasks.length, app.conversations.length]);

  if (editing) {
    return <RoutineEditor app={app} initial={editing} isNew={!app.routines.some((r) => r.id === editing.id)} onDone={() => setEditing(null)} />;
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: "700" }}>Routines</Text>
      <Text style={{ color: t.muted }}>
        Your agents look things up on their own and have one report ready at the time you pick.
      </Text>
      <CreateCard title="New routine" subtitle="Like a morning report on the news and stocks you follow" onPress={() => setEditing(newRoutine(app.crews[0]?.id ?? ""))} />
      {!runsInBackground && app.routines.length > 0 && (
        <Text style={{ color: t.muted, fontSize: 13 }}>This device can't start apps by itself, so routines run when you open Crewbit.</Text>
      )}
      {runsInBackground && battery === false && app.routines.length > 0 && (
        <Pressable onPress={() => llama!.requestBatteryUnrestricted()} style={{ padding: 12, borderRadius: 10, backgroundColor: "#f9731620" }}>
          <Text style={{ color: t.accent }}>Tap to allow unrestricted battery use, so Android doesn't hold your routines back.</Text>
        </Pressable>
      )}
      {app.routines.map((r) => {
        const task = tasks.find((x) => x.routineId === r.id);
        const run = runs[r.id];
        const report = app.conversations.find((c) => c.id === run?.conversationId);
        const next = r.enabled ? nextDue(r) : null;
        return (
          <Pressable
            key={r.id}
            onPress={() => setEditing(r)}
            style={{ padding: 14, gap: 6, borderRadius: 12, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}
          >
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ flex: 1, color: t.text, fontWeight: "700", fontSize: 16 }}>{r.name}</Text>
              <Switch
                value={r.enabled}
                onValueChange={(enabled) => app.saveRoutine({ ...r, enabled, updatedAt: Date.now() })}
                trackColor={{ true: t.accent }}
                accessibilityLabel={`${r.name} on`}
              />
            </View>
            <Text style={{ color: t.muted }}>
              {describeDays(r.days)}, ready by {clockTime(r.minutes)}
              {next ? ` · next ${when(next)}` : ""}
            </Text>
            <Text style={{ color: t.muted, fontSize: 13 }} numberOfLines={2}>
              {r.topics.join("  ·  ")}
            </Text>
            {task ? (
              <Text style={{ color: t.accent, fontSize: 13 }}>{task.status}</Text>
            ) : run?.error ? (
              <Text style={{ color: t.danger, fontSize: 13 }}>
                Last run ({when(run.startedAt)}): {run.error}
              </Text>
            ) : run?.finishedAt ? (
              <Text style={{ color: t.muted, fontSize: 13 }}>Last report: {when(run.finishedAt)}</Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
              {task ? (
                <Button title="Stop" kind="danger" onPress={task.stop} />
              ) : (
                <Button title="Run now" onPress={() => void runNow(r, app, Date.now())} />
              )}
              {report && (
                <Button
                  title="Open report"
                  kind="primary"
                  onPress={() => {
                    app.selectConversation(report.id);
                    nav.go("chat");
                  }}
                />
              )}
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function RoutineEditor({ app, initial, isNew, onDone }: { app: CrewbitState; initial: Routine; isNew: boolean; onDone: () => void }) {
  const t = useTheme();
  const [r, setR] = useState(initial);
  const [topics, setTopics] = useState(initial.topics.join("\n"));
  const move = (by: number) => setR({ ...r, minutes: (r.minutes + by + 1440) % 1440 });

  const save = () => {
    const list = topics.split("\n").map((x) => x.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
    if (list.length === 0) return Alert.alert("What should it look up?", "Add at least one topic.");
    if (r.days.length === 0) return Alert.alert("Pick at least one day.");
    if (!app.crews.some((c) => c.id === r.crewId)) return Alert.alert("Pick who looks it up.");
    app.saveRoutine({ ...r, name: r.name.trim() || "Report", topics: list, updatedAt: Date.now() });
    void askForNotifications();
    onDone();
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: t.text, fontSize: 22, fontWeight: "700", marginBottom: 16 }}>{isNew ? "New routine" : `Edit ${initial.name}`}</Text>
      <Field label="Name">
        <Input value={r.name} onChangeText={(name) => setR({ ...r, name })} />
      </Field>
      <Field label="What to look up, one per line">
        <Input
          value={topics}
          onChangeText={setTopics}
          multiline
          placeholder={"ANT stock price\nLatest AI news\nWeather in my city today"}
        />
      </Field>
      <Field label="Report ready by">
        <Row>
          <Button title="− 1h" onPress={() => move(-60)} />
          <Button title="− 5m" onPress={() => move(-5)} />
          <Text style={{ color: t.text, fontSize: 24, fontWeight: "700", minWidth: 110, textAlign: "center" }}>{clockTime(r.minutes)}</Text>
          <Button title="+ 5m" onPress={() => move(5)} />
          <Button title="+ 1h" onPress={() => move(60)} />
        </Row>
      </Field>
      <Field label="Days">
        <Row>
          <Chip label="Every day" selected={r.days.length === 7} onPress={() => setR({ ...r, days: r.days.length === 7 ? [] : EVERY_DAY })} />
          {DAYS.map((d, i) => (
            <Chip
              key={d}
              label={d}
              selected={r.days.includes(i)}
              onPress={() => setR({ ...r, days: r.days.includes(i) ? r.days.filter((x) => x !== i) : [...r.days, i].sort() })}
            />
          ))}
        </Row>
      </Field>
      <Field label="Who looks it up">
        <Row>
          {app.crews.map((c) => (
            <Chip key={c.id} label={c.name} selected={r.crewId === c.id} onPress={() => setR({ ...r, crewId: c.id })} />
          ))}
        </Row>
      </Field>
      <Text style={{ color: t.muted, fontSize: 13, marginBottom: 14 }}>
        {runsInBackground
          ? "It starts early enough to be done in time, also with the phone locked. Keep the phone on Wi-Fi, and charging if a downloaded model does the work."
          : "This device can't start apps by itself, so the report is made when you open Crewbit after this time."}
      </Text>
      <View style={{ gap: 10 }}>
        <Button title="Save" kind="primary" onPress={save} />
        <Button title="Cancel" onPress={onDone} />
        {!isNew && (
          <Button
            title="Delete"
            kind="danger"
            onPress={() =>
              Alert.alert(`Delete ${initial.name}?`, "Reports it already made stay in your chats.", [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Delete",
                  style: "destructive",
                  onPress: () => {
                    app.deleteRoutine(initial.id);
                    onDone();
                  },
                },
              ])
            }
          />
        )}
      </View>
    </ScrollView>
  );
}
