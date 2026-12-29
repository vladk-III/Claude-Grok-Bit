import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, View } from "react-native";
import { Text } from "../text";
import { chainIssue, CREW_MODES as MODES, newId, type Crew } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { Intent, Nav } from "../nav";
import { Button, Chip, CreateCard, Field, Input, Row, useTheme, IconText, Title } from "../ui";
import { ChainSteps, CrewWizard, DepthPicker, HoursPicker } from "../wizard/CrewWizard";

export function CrewsScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const [editing, setEditing] = useState<Crew | null>(null);
  const [wizard, setWizard] = useState<{ agentIds: string[]; draft?: string } | null>(null);
  /** Back on the team, show the one that was changed. */
  const back = useRef<Intent>(undefined);
  if (editing) back.current = { kind: "member", key: `c:${editing.id}` };

  useEffect(() => {
    if (nav.intent?.kind === "new-crew") {
      setWizard({ agentIds: nav.intent.agentIds ?? [], draft: nav.intent.draft });
      nav.clearIntent();
    } else if (nav.intent?.kind === "edit-crew") {
      const { id } = nav.intent;
      setEditing(app.crews.find((c) => c.id === id) ?? null);
      nav.clearIntent();
    } else if (!wizard && !editing) nav.go("team", back.current);
  }, [nav, wizard, editing]);

  if (wizard) {
    const draft: Intent | undefined = wizard.draft ? { kind: "draft", text: wizard.draft } : undefined;
    return (
      <CrewWizard
        app={app}
        initialAgentIds={wizard.agentIds}
        onCancel={() => {
          setWizard(null);
          if (draft) nav.go("chat", draft);
        }}
        onNewAgent={() => {
          setWizard(null);
          nav.go("agents", { kind: "new-agent" });
        }}
        onCreated={(c, chat) => {
          setWizard(null);
          if (chat) {
            app.newConversation(c.id);
            nav.go("chat", draft);
          }
        }}
      />
    );
  }

  if (editing) {
    return (
      <CrewEditor app={app} initial={editing} isNew={!app.crews.some((c) => c.id === editing.id)} onDone={() => setEditing(null)} />
    );
  }

  // The list is the Team tab.
  return null;
}

function CrewEditor({
  app,
  initial,
  isNew,
  onDone,
}: {
  app: CrewbitState;
  initial: Crew;
  isNew: boolean;
  onDone: () => void;
}) {
  const t = useTheme();
  const [c, setC] = useState(initial);
  const toggle = (id: string) =>
    setC((x) => ({
      ...x,
      agentIds: x.agentIds.includes(id) ? x.agentIds.filter((a) => a !== id) : [...x.agentIds, id],
    }));

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: t.text, fontSize: 22, fontWeight: "600", marginBottom: 16 }}>
        {isNew ? "New crew" : `Edit ${initial.name}`}
      </Text>
      <Field label="Name">
        <Input value={c.name} onChangeText={(v) => setC({ ...c, name: v })} />
      </Field>
      <Field label="Members - tap in speaking order">
        <Row>
          {app.agents.map((a) => {
            const pos = c.agentIds.indexOf(a.id);
            return (
              <Chip
                key={a.id}
                label={`${a.emoji} ${pos >= 0 ? `${pos + 1}. ` : ""}${a.name}`}
                selected={pos >= 0}
                onPress={() => toggle(a.id)}
              />
            );
          })}
        </Row>
      </Field>
      <Field label="How they take turns">
        <View style={{ gap: 8 }}>
          {MODES.map((m) => (
            <Pressable
              key={m.id}
              onPress={() => setC({ ...c, mode: m.id })}
              style={{ padding: 12, borderRadius: t.rb, borderWidth: 1, borderColor: c.mode === m.id ? t.accent : t.border }}
            >
              <Text style={{ color: t.text, fontWeight: "600" }}>{m.label}</Text>
              <Text style={{ color: t.muted, fontSize: 13 }}>{m.help}</Text>
            </Pressable>
          ))}
        </View>
      </Field>
      {c.mode === "roundtable" && (
        <Field label="Rounds">
          <Row>
            {[1, 2, 3, 4, 5].map((n) => (
              <Chip key={n} label={String(n)} selected={c.rounds === n} onPress={() => setC({ ...c, rounds: n })} />
            ))}
          </Row>
        </Field>
      )}
      {c.mode === "chain" && <DepthPicker crew={c} onChange={(depth) => setC({ ...c, depth })} />}
      {c.mode === "chain" && c.agentIds.length > 0 && (
        <Field label="Who does what">
          <ChainSteps crew={c} agents={app.agents} />
          {chainIssue(c, app.agents) && <Text style={{ color: t.muted, fontSize: 13 }}>{chainIssue(c, app.agents)}</Text>}
        </Field>
      )}
      {c.mode === "director" && <HoursPicker crew={c} onChange={(hours) => setC({ ...c, hours })} />}
      {c.mode === "director" && c.agentIds.length > 0 && (
        <Field label="Who does what">
          <ChainSteps crew={c} agents={app.agents} />
        </Field>
      )}
      <Field label={c.mode === "director" ? "Who checks the work? (optional)" : "Final answer by (optional)"}>
        <Row>
          <Chip label={c.mode === "director" ? "Choose for me" : c.mode === "chain" ? "The first member" : "Nobody"} selected={!c.synthesizerId} onPress={() => setC({ ...c, synthesizerId: undefined })} />
          {app.agents.map((a) => (
            <Chip
              key={a.id}
              label={`${a.emoji} ${a.name}`}
              selected={c.synthesizerId === a.id}
              onPress={() => setC({ ...c, synthesizerId: a.id })}
            />
          ))}
        </Row>
      </Field>
      <View style={{ gap: 10, marginTop: 8 }}>
        <Button
          title="Save"
          kind="primary"
          onPress={() => {
            if (c.agentIds.length === 0) return Alert.alert("Pick at least one agent.");
            app.saveCrew({ ...c, name: c.name.trim() || "Crew" });
            onDone();
          }}
        />
        <Button title="Cancel" onPress={onDone} />
        {!isNew && (
          <Button
            title="Delete"
            kind="danger"
            onPress={() =>
              Alert.alert(`Delete ${c.name}?`, undefined, [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Delete",
                  style: "destructive",
                  onPress: () => {
                    app.deleteCrew(c.id);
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
