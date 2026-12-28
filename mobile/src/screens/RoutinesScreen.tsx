import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { clockTime, describeDays, nextDue, parseTopics, readRuns, type Routine, type RoutineRuns } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { llama } from "../../modules/llama-cluster";
import { askForNotifications, runNow, runsInBackground, useTasks } from "../background";
import type { Nav } from "../nav";
import { storage } from "../runtime";
import { PlanSwitch, RoutineWizard, TimeAndDays } from "../wizard/RoutineWizard";
import { Button, Chip, CreateCard, Field, Input, Row, useTheme } from "../ui";

const when = (at: Date | number) => new Date(at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

export function RoutinesScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const tasks = useTasks();
  const [editing, setEditing] = useState<Routine | null>(null);
  const [creating, setCreating] = useState(false);
  const [runs, setRuns] = useState<RoutineRuns>({});
  const battery = llama?.workerStatus?.().batteryUnrestricted;

  useEffect(() => {
    void readRuns(storage).then(setRuns);
  }, [tasks.length, app.conversations.length]);

  if (creating) return <RoutineWizard app={app} onDone={() => setCreating(false)} />;
  if (editing) {
    return <RoutineEditor app={app} initial={editing} onDone={() => setEditing(null)} />;
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: "600" }}>Routines</Text>
      <Text style={{ color: t.muted }}>
        Your agents plan your day or look things up on their own, and have one report ready at the time you pick.
      </Text>
      <CreateCard title="New routine" subtitle="Like a plan for your day, or a morning report on the news" onPress={() => setCreating(true)} />
      {!runsInBackground && app.routines.length > 0 && (
        <Text style={{ color: t.muted, fontSize: 13 }}>This device can't start apps by itself, so routines run when you open Crewbit.</Text>
      )}
      {runsInBackground && battery === false && app.routines.length > 0 && (
        <Pressable onPress={() => llama!.requestBatteryUnrestricted()} style={{ padding: 12, borderRadius: 10, backgroundColor: t.warnSoft }}>
          <Text style={{ color: t.warn }}>Tap to allow unrestricted battery use, so Android doesn't hold your routines back.</Text>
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
            style={{ padding: 16, gap: 6, borderRadius: 14, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}
          >
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ flex: 1, color: t.text, fontWeight: "600", fontSize: 16 }}>{r.name}</Text>
              <Switch
                value={r.enabled}
                onValueChange={(enabled) => app.saveRoutine({ ...r, enabled, updatedAt: Date.now() })}
                trackColor={{ true: t.accentFill }}
                accessibilityLabel={`${r.name} on`}
              />
            </View>
            <Text style={{ color: t.muted }}>
              {describeDays(r.days)}, ready by {clockTime(r.minutes)}
              {next ? ` · next ${when(next)}` : ""}
            </Text>
            <Text style={{ color: t.muted, fontSize: 13 }} numberOfLines={2}>
              {[...(r.plan ? ["Plan my day"] : []), ...r.topics].join("  ·  ")}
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

function RoutineEditor({ app, initial, onDone }: { app: CrewbitState; initial: Routine; onDone: () => void }) {
  const t = useTheme();
  const [r, setR] = useState(initial);
  const [topics, setTopics] = useState(initial.topics.join("\n"));

  const save = () => {
    const list = parseTopics(topics);
    if (list.length === 0 && !r.plan) return Alert.alert("What should it look up?", "Add at least one topic.");
    if (r.days.length === 0) return Alert.alert("Pick at least one day.");
    if (!app.crews.some((c) => c.id === r.crewId)) return Alert.alert("Pick who looks it up.");
    app.saveRoutine({ ...r, name: r.name.trim() || "Report", topics: list, updatedAt: Date.now() });
    void askForNotifications();
    onDone();
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: t.text, fontSize: 22, fontWeight: "600", marginBottom: 16 }}>Edit {initial.name}</Text>
      <Field label="Name">
        <Input value={r.name} onChangeText={(name) => setR({ ...r, name })} />
      </Field>
      <PlanSwitch on={!!r.plan} onChange={(plan) => setR({ ...r, plan })} />
      <Field label="What to look up, one per line">
        <Input
          value={topics}
          onChangeText={setTopics}
          multiline
          placeholder={"ANT stock price\nLatest AI news\nWeather in my city today"}
        />
      </Field>
      <TimeAndDays r={r} onChange={setR} />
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
      </View>
    </ScrollView>
  );
}
