// Guided "new crew" flow for the app: idea → members → teamwork → name → review.
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "../text";
import {
  applyCrewSuggestion,
  chainSteps,
  CREW_MODES,
  CREW_STEPS,
  crewKeysMissing,
  crewStepIssue,
  crewSuggestions,
  newId,
  suggestCrewName,
  suggestMode,
  type Agent,
  type Crew,
  CHAIN_DEPTHS,
  DEFAULT_HOURS,
  missionNote,
  missionSteps,
  WORK_HOURS,
  WORK_HOURS_HELP,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { Button, Chip, Field, Input, Row, useTheme, IconText } from "../ui";
import { CardGrid, PickCard, Wizard } from "./Wizard";

/** How far a helper chain goes. */
export function DepthPicker({ crew, onChange }: { crew: Pick<Crew, "depth">; onChange: (depth: Crew["depth"]) => void }) {
  const t = useTheme();
  const depth = crew.depth ?? "thorough";
  return (
    <Field label="How detailed?">
      <Row>
        {CHAIN_DEPTHS.map((d) => (
          <Chip key={d.id} label={d.label} selected={depth === d.id} onPress={() => onChange(d.id)} />
        ))}
      </Row>
      <Text style={{ color: t.muted, fontSize: 13, marginTop: 6 }}>{CHAIN_DEPTHS.find((d) => d.id === depth)?.help}</Text>
    </Field>
  );
}

/** How long a director crew may work on one job. */
export function HoursPicker({ crew, onChange }: { crew: Pick<Crew, "hours">; onChange: (hours: number) => void }) {
  const t = useTheme();
  return (
    <Field label="Longest working time per job">
      <Row>
        {WORK_HOURS.map((w) => (
          <Chip key={w.hours} label={w.label} selected={(crew.hours ?? DEFAULT_HOURS) === w.hours} onPress={() => onChange(w.hours)} />
        ))}
      </Row>
      <Text style={{ color: t.muted, fontSize: 13, marginTop: 6 }}>{WORK_HOURS_HELP}</Text>
    </Field>
  );
}

/** Who does which step of a helper chain. */
export function ChainSteps({ crew, agents }: { crew: Pick<Crew, "agentIds" | "synthesizerId" | "mode">; agents: Agent[] }) {
  const t = useTheme();
  const note = crew.mode === "director" ? missionNote(crew, agents) : null;
  return (
    <View style={{ gap: 10, paddingVertical: 6 }}>
      {(crew.mode === "director" ? missionSteps : chainSteps)(crew, agents).map((s, i) => (
        <View key={s.step} style={{ flexDirection: "row", gap: 10 }}>
          <Text style={{ color: t.muted, fontSize: 15, width: 16 }}>{i + 1}</Text>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12 }}>
              {s.who.map((a) => (
                <IconText key={a.id} icon={a.emoji} style={{ color: t.text, fontSize: 15 }}>
                  {a.name}
                </IconText>
              ))}
            </View>
            <Text style={{ color: t.muted, fontSize: 13 }}>{s.step}</Text>
          </View>
        </View>
      ))}
      {note && <Text style={{ color: t.muted, fontSize: 13 }}>{note}</Text>}
    </View>
  );
}

export function CrewWizard({
  app,
  initialAgentIds = [],
  onCancel,
  onCreated,
  onNewAgent,
}: {
  app: CrewbitState;
  initialAgentIds?: string[];
  onCancel: () => void;
  onCreated: (c: Crew, chat: boolean) => void;
  onNewAgent: () => void;
}) {
  const t = useTheme();
  const [c, setC] = useState<Crew>(() => ({ id: newId("crew"), name: suggestCrewName({ agentIds: initialAgentIds }, app.agents), agentIds: initialAgentIds, mode: suggestMode(initialAgentIds.length), rounds: 2 }));
  const [step, setStep] = useState(initialAgentIds.length > 1 ? CREW_STEPS.length - 1 : initialAgentIds.length ? 1 : 0);
  const [idea, setIdea] = useState<string | null>(null);
  const [touchedMode, setTouchedMode] = useState(false);
  const [touchedName, setTouchedName] = useState(false);
  const agentsById = new Map(app.agents.map((a) => [a.id, a]));

  const goTo = (i: number) => {
    setC((x) => ({
      ...x,
      mode: touchedMode ? x.mode : suggestMode(x.agentIds.length),
      name: touchedName ? x.name : suggestCrewName(x, app.agents),
    }));
    setStep(i);
  };
  const toggle = (id: string) =>
    setC((x) => ({ ...x, agentIds: x.agentIds.includes(id) ? x.agentIds.filter((a) => a !== id) : [...x.agentIds, id] }));
  const move = (id: string, dir: -1 | 1) =>
    setC((x) => {
      const ids = [...x.agentIds];
      const i = ids.indexOf(id);
      const j = i + dir;
      if (j < 0 || j >= ids.length) return x;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      return { ...x, agentIds: ids };
    });
  // A suggestion fills in everything, so it goes straight to the review; each step stays open to change.
  const start = (id: string | null) => {
    setC((x) => applyCrewSuggestion(x, id));
    setIdea(id);
    setTouchedMode(id !== null);
    setTouchedName(id !== null);
    setStep(id === null ? 1 : CREW_STEPS.length - 1);
  };
  const keysMissing = app.runMode === "direct" ? crewKeysMissing(c, app.agents, app.providers) : [];
  const create = (chat: boolean) => {
    const done = { ...c, name: c.name.trim() };
    app.saveCrew(done);
    onCreated(done, chat);
  };

  const content = () => {
    switch (CREW_STEPS[step].id) {
      case "idea":
        return (
          <>
            <PickCard wide dashed onPress={() => start(null)} icon="＋" title="Build your own" subtitle="Pick the Things and how they work together" />
            <Text style={{ color: t.muted, fontSize: 13 }}>Or start from a suggestion. You can change everything in it.</Text>
            {crewSuggestions(app.agents).map((s) => (
              <PickCard key={s.id} wide selected={idea === s.id} onPress={() => start(s.id)} icon={s.icon} title={s.name} subtitle={s.about} />
            ))}
          </>
        );
      case "members":
        return (
          <>
            <CardGrid>
              {app.agents.map((a) => {
                const pos = c.agentIds.indexOf(a.id);
                return (
                  <PickCard
                    key={a.id}
                    selected={pos >= 0}
                    onPress={() => toggle(a.id)}
                    icon={a.emoji}
                    iconBg={a.color}
                    title={a.name}
                    subtitle={a.tagline}
                    badge={pos >= 0 ? String(pos + 1) : "+"}
                  />
                );
              })}
              <PickCard dashed onPress={onNewAgent} icon="＋" title="New Thing" subtitle="Make one first" />
            </CardGrid>
            <Text style={{ color: t.muted, fontSize: 12 }}>Numbers show the speaking order. Tap again to remove.</Text>
          </>
        );
      case "mode":
        return (
          <>
            {CREW_MODES.map((m) => (
              <PickCard
                key={m.id}
                wide
                selected={c.mode === m.id}
                onPress={() => {
                  setTouchedMode(true);
                  setC({ ...c, mode: m.id });
                }}
                icon={m.icon}
                title={m.label}
                subtitle={`${m.help}\nBest for: ${m.bestFor}`}
              />
            ))}
            {c.mode === "roundtable" && (
              <Field label="Rounds">
                <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
                  <Button title="−" onPress={() => setC({ ...c, rounds: Math.max(1, c.rounds - 1) })} />
                  <Text style={{ color: t.text, fontSize: 18, fontWeight: "600" }}>{c.rounds}</Text>
                  <Button title="+" onPress={() => setC({ ...c, rounds: Math.min(5, c.rounds + 1) })} />
                </View>
              </Field>
            )}
            {c.mode === "chain" && (
              <>
                <DepthPicker crew={c} onChange={(depth) => setC({ ...c, depth })} />
                <ChainSteps crew={c} agents={app.agents} />
              </>
            )}
            {c.mode === "director" && (
              <>
                <HoursPicker crew={c} onChange={(hours) => setC({ ...c, hours })} />
                <ChainSteps crew={c} agents={app.agents} />
              </>
            )}
            {c.agentIds.length > 1 && (
              <Field label={c.mode === "director" ? "Who checks the work? (optional)" : "Who writes the final answer? (optional)"}>
                <Row>
                  <Chip label={c.mode === "director" ? "Choose for me" : c.mode === "chain" ? "The first member" : "Nobody"} selected={!c.synthesizerId} onPress={() => setC({ ...c, synthesizerId: undefined })} />
                  {app.agents.map((a) => (
                    <Chip key={a.id} label={`${a.emoji} ${a.name}`} selected={c.synthesizerId === a.id} onPress={() => setC({ ...c, synthesizerId: a.id })} />
                  ))}
                </Row>
              </Field>
            )}
          </>
        );
      case "name":
        return (
          <Field label="Kin name">
            <Input
              autoFocus
              selectTextOnFocus
              value={c.name}
              maxLength={60}
              placeholder="e.g. Fact-check squad"
              onChangeText={(v) => {
                setTouchedName(true);
                setC({ ...c, name: v });
              }}
            />
          </Field>
        );
      default:
        return (
          <View style={{ padding: 16, gap: 6, borderRadius: t.r, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
            <Input
              accessibilityLabel="Kin name"
              value={c.name}
              maxLength={60}
              onChangeText={(name) => {
                setTouchedName(true);
                setC({ ...c, name });
              }}
            />
            <Text style={{ color: t.muted, fontSize: 12 }}>
              {CREW_MODES.find((m) => m.id === c.mode)?.label}
              {c.mode === "roundtable" ? ` × ${c.rounds} rounds` : ""}
              {c.mode === "director" ? ` · up to ${WORK_HOURS.find((w) => w.hours === (c.hours ?? DEFAULT_HOURS))?.label ?? `${c.hours} hours`} per job` : ""}
              {c.mode !== "chain" && c.mode !== "director" && c.synthesizerId && agentsById.get(c.synthesizerId) ? ` · ${agentsById.get(c.synthesizerId)!.name} sums up` : ""}
            </Text>
            {(c.mode === "chain" || c.mode === "director") && <ChainSteps crew={c} agents={app.agents} />}
            {c.mode !== "chain" && c.mode !== "director" && c.agentIds.map((id, i) => {
              const a = agentsById.get(id);
              if (!a) return null;
              return (
                <View key={id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4 }}>
                  <View style={{ flex: 1 }}>
                    <IconText icon={a.emoji} style={{ color: t.text }}>
                      {`${i + 1}. ${a.name}`}
                    </IconText>
                  </View>
                  <Pressable hitSlop={10} onPress={() => move(id, -1)} accessibilityRole="button" accessibilityLabel={`Move ${a.name} up`} style={{ paddingHorizontal: 10 }}>
                    <Text style={{ color: t.muted, fontSize: 18 }}>↑</Text>
                  </Pressable>
                  <Pressable hitSlop={10} onPress={() => move(id, 1)} accessibilityRole="button" accessibilityLabel={`Move ${a.name} down`} style={{ paddingHorizontal: 10 }}>
                    <Text style={{ color: t.muted, fontSize: 18 }}>↓</Text>
                  </Pressable>
                </View>
              );
            })}
            {keysMissing.length > 0 && (
              <Text style={{ color: t.accent, fontSize: 13 }}>
                Needs your API key for {keysMissing.map((p) => p.name).join(", ")}: add it in Settings before you chat.
              </Text>
            )}
          </View>
        );
    }
  };

  return (
    <Wizard
      title="New Kin"
      steps={CREW_STEPS}
      step={step}
      setStep={goTo}
      issue={(id) => crewStepIssue(id, c, app.agents)}
      onCancel={onCancel}
      finish={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title="Just save" disabled={!c.name.trim()} onPress={() => create(false)} />
          <View style={{ flex: 1 }}>
            <Button title="Create & chat" kind="primary" disabled={!c.name.trim()} onPress={() => create(true)} />
          </View>
        </View>
      }
    >
      {content()}
    </Wizard>
  );
}
