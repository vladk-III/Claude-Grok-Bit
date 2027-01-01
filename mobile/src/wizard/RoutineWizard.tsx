// Guided "new routine" flow: what → when → who → phone → review.
import { useState } from "react";
import { Switch, View } from "react-native";
import { Text } from "../text";
import {
  EVERY_DAY,
  ROUTINE_STEPS,
  ROUTINE_TOPICS,
  clockTime,
  crewKeysMissing,
  describeDays,
  newId,
  newRoutine,
  parseTopics,
  routineStepIssue,
  soloCrew,
  type Agent,
  type Crew,
  type Routine,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { runNow, runsInBackground } from "../background";
import { LOCAL_PROVIDER_ID } from "../local/gguf";
import { Button, Chip, Field, Input, Row, useTheme, IconText } from "../ui";
import { PhoneChecks } from "./PhoneChecks";
import { PickCard, Wizard } from "./Wizard";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS = [1, 2, 3, 4, 5];

/** The report time and days; also used when editing a routine. */
export function TimeAndDays({ r, onChange }: { r: Routine; onChange: (r: Routine) => void }) {
  const t = useTheme();
  const move = (by: number) => onChange({ ...r, minutes: (r.minutes + by + 1440) % 1440 });
  return (
    <>
      <Field label="Report ready by">
        <Text style={{ color: t.text, fontSize: 28, fontWeight: "600" }}>{clockTime(r.minutes)}</Text>
        <Row>
          <Button title="− 1h" onPress={() => move(-60)} />
          <Button title="− 5m" onPress={() => move(-5)} />
          <Button title="+ 5m" onPress={() => move(5)} />
          <Button title="+ 1h" onPress={() => move(60)} />
        </Row>
      </Field>
      <Field label="Days">
        <Row>
          <Chip label="Every day" selected={r.days.length === 7} onPress={() => onChange({ ...r, days: r.days.length === 7 ? [] : EVERY_DAY })} />
          <Chip label="Weekdays" selected={r.days.join() === WEEKDAYS.join()} onPress={() => onChange({ ...r, days: WEEKDAYS })} />
          {DAYS.map((d, i) => (
            <Chip
              key={d}
              label={d}
              selected={r.days.includes(i)}
              onPress={() => onChange({ ...r, days: r.days.includes(i) ? r.days.filter((x) => x !== i) : [...r.days, i].sort() })}
            />
          ))}
        </Row>
      </Field>
    </>
  );
}

/** Has the report start with the user's own day. */
export function PlanSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, marginBottom: 12, borderRadius: t.r, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: "600" }}>Plan my day</Text>
        <Text style={{ color: t.muted, fontSize: 13 }}>Your tasks and calendar, and things to do found in new email and messages, put on your list. You can undo each one.</Text>
      </View>
      <Switch value={on} onValueChange={onChange} trackColor={{ true: t.accentFill }} accessibilityLabel="Plan my day" />
    </View>
  );
}

export function RoutineWizard({ app, onDone }: { app: CrewbitState; onDone: () => void }) {
  const t = useTheme();
  const [r, setR] = useState<Routine>(() => newRoutine(""));
  const [text, setText] = useState("");
  const [step, setStep] = useState(0);
  // An agent picked on its own gets a crew of one, saved with the routine.
  const [solo, setSolo] = useState<{ agentId: string; crew: Crew } | null>(null);
  const crews = solo ? [...app.crews, solo.crew] : app.crews;
  const crew = crews.find((c) => c.id === r.crewId);
  const members = app.agents.filter((a) => crew?.agentIds.includes(a.id));

  const setTopics = (value: string) => {
    setText(value);
    setR((x) => ({ ...x, topics: parseTopics(value) }));
  };
  const pickAgent = (a: Agent) => {
    const { crew: own } = soloCrew(a, [], newId("crew"));
    setSolo({ agentId: a.id, crew: own });
    setR({ ...r, crewId: own.id });
  };
  const save = (tryNow: boolean) => {
    const done = { ...r, name: r.name.trim() || "Report", updatedAt: Date.now() };
    if (solo && solo.crew.id === r.crewId) app.saveCrew(solo.crew);
    app.saveRoutine(done);
    if (tryNow) void runNow(done, { ...app, crews }, Date.now());
    onDone();
  };

  const content = () => {
    switch (ROUTINE_STEPS[step].id) {
      case "topics":
        return (
          <>
            <PlanSwitch on={!!r.plan} onChange={(plan) => setR({ ...r, plan })} />
            <Text style={{ color: t.muted, fontSize: 13 }}>What to look up as well, or instead:</Text>
            <Input value={text} onChangeText={setTopics} multiline placeholder={"One per line, for example:\nLatest AI news\nWeather in my city today"} />
            <Text style={{ color: t.muted, fontSize: 13 }}>Tap to add:</Text>
            <Row>
              {ROUTINE_TOPICS.filter((x) => !r.topics.includes(x)).map((x) => (
                <Chip key={x} label={`＋ ${x}`} onPress={() => setTopics([...r.topics, x].join("\n"))} />
              ))}
            </Row>
          </>
        );
      case "time":
        return <TimeAndDays r={r} onChange={setR} />;
      case "who": {
        const alone = new Set(app.crews.filter((c) => c.agentIds.length === 1 && !c.synthesizerId).map((c) => c.agentIds[0]));
        const agents = app.agents.filter((a) => !alone.has(a.id)).sort((a, b) => Number(!!b.webSearch) - Number(!!a.webSearch));
        const missing = crew ? crewKeysMissing(crew, app.agents, app.providers) : [];
        return (
          <>
            {crew && !members.some((a) => a.webSearch) && (
              <Text style={{ color: t.accent, fontSize: 13 }}>{crew.name} can't search the web, so the report won't have today's facts. Turn on web search for its Thing, or pick another.</Text>
            )}
            {missing.length > 0 && (
              <Text style={{ color: t.accent, fontSize: 13 }}>Needs your API key for {missing.map((p) => p.name).join(", ")}: add it in Settings before the first report.</Text>
            )}
            {app.crews.map((c) => (
              <PickCard
                key={c.id}
                wide
                selected={r.crewId === c.id}
                onPress={() => setR({ ...r, crewId: c.id })}
                icon="👥"
                title={c.name}
                subtitle={app.agents.filter((a) => c.agentIds.includes(a.id)).map((a) => a.name).join(", ")}
              />
            ))}
            {app.crews.length > 0 && agents.length > 0 && <Text style={{ color: t.muted, fontSize: 13 }}>Or one Thing on its own:</Text>}
            {agents.map((a) => (
              <PickCard
                key={a.id}
                wide
                selected={solo?.agentId === a.id && r.crewId === solo.crew.id}
                onPress={() => pickAgent(a)}
                icon={a.emoji}
                iconBg={a.color}
                title={a.name}
                subtitle={a.webSearch ? `Searches the web${a.tagline ? ` · ${a.tagline}` : ""}` : a.tagline}
              />
            ))}
          </>
        );
      }
      case "phone":
        return runsInBackground ? (
          <>
            <PhoneChecks charging={members.some((a) => a.provider === LOCAL_PROVIDER_ID)} />
            <Text style={{ color: t.muted, fontSize: 13 }}>
              It starts early enough to be done in time, also with the phone locked. Keep the phone on Wi-Fi.
              {members.some((a) => a.provider === LOCAL_PROVIDER_ID)
                ? " If other phones or computers help run the model, set those to help overnight too."
                : ""}
            </Text>
          </>
        ) : (
          <Text style={{ color: t.muted }}>This device can't start apps by itself, so the report is made when you open Thingkin after {clockTime(r.minutes)}.</Text>
        );
      default:
        return (
          <>
            <Field label="Name">
              <Input value={r.name} maxLength={60} onChangeText={(name) => setR({ ...r, name })} />
            </Field>
            <View style={{ padding: 16, gap: 8, borderRadius: t.r, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
              <IconText icon="⏰" style={{ color: t.text }}>
                {describeDays(r.days)}, ready by {clockTime(r.minutes)}
              </IconText>
              <IconText icon="👥" style={{ color: t.text }}>{crew?.name}</IconText>
              {r.plan ? <IconText icon="✅" style={{ color: t.text }}>Plan my day</IconText> : null}
              {r.topics.map((x, i) => (
                <IconText key={i} icon="🔎" style={{ color: t.text }}>
                  {x}
                </IconText>
              ))}
            </View>
          </>
        );
    }
  };

  return (
    <Wizard
      title="New routine"
      steps={ROUTINE_STEPS}
      step={step}
      setStep={setStep}
      issue={(id) => routineStepIssue(id, r, crews)}
      onCancel={onDone}
      finish={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title="Save" onPress={() => save(false)} />
          <View style={{ flex: 1 }}>
            <Button title="Save & try it now" kind="primary" onPress={() => save(true)} />
          </View>
        </View>
      }
    >
      {content()}
    </Wizard>
  );
}
