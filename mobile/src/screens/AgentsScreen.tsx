import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Switch, Text, View } from "react-native";
import {
  CLAUDE_MODELS,
  SCOUT_HINT,
  SCOUT_LABEL,
  blankAgent,
  connectorsFor,
  isStepwise,
  listModels,
  newId,
  webSearchHint,
  type Agent,
  type Effort,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { downloadedGguf, type GgufModel } from "../local/gguf";
import type { Nav } from "../nav";
import { AgentCreated, AgentWizard } from "../wizard/AgentWizard";
import { Button, Chip, CreateCard, Field, Input, Row, useTheme } from "../ui";

const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];
const COLORS = ["#f97316", "#3b82f6", "#a855f7", "#10b981", "#ec4899", "#eab308", "#ef4444", "#64748b"];

export function AgentsScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const [editing, setEditing] = useState<Agent | null>(null);
  const [wizard, setWizard] = useState(false);
  const [created, setCreated] = useState<Agent | null>(null);

  useEffect(() => {
    if (nav.intent?.kind === "new-agent") {
      setWizard(true);
      nav.clearIntent();
    }
  }, [nav]);

  if (wizard) {
    return (
      <AgentWizard
        app={app}
        onCancel={() => setWizard(false)}
        onCreated={(a) => {
          setWizard(false);
          setCreated(a);
        }}
      />
    );
  }
  if (created) {
    return (
      <AgentCreated
        agent={created}
        onChat={() => {
          const solo = app.crews.find((c) => c.agentIds.length === 1 && c.agentIds[0] === created.id);
          const crewId = solo?.id ?? newId("crew");
          if (!solo)
            app.saveCrew({
              id: crewId,
              name: `Just ${created.name}`,
              agentIds: [created.id],
              mode: "relay",
              rounds: 1,
            });
          app.newConversation(crewId);
          setCreated(null);
          nav.go("chat");
        }}
        onCrew={() => {
          setCreated(null);
          nav.go("crews", { kind: "new-crew", agentIds: [created.id] });
        }}
        onDone={() => setCreated(null)}
      />
    );
  }

  if (editing) {
    return (
      <AgentEditor
        app={app}
        initial={editing}
        isNew={!app.agents.some((a) => a.id === editing.id)}
        onCancel={() => setEditing(null)}
        onSave={(a) => {
          app.saveAgent(a);
          setEditing(null);
        }}
        onDelete={() => {
          app.deleteAgent(editing.id);
          setEditing(null);
        }}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: "700" }}>Agents</Text>
      <Text style={{ color: t.muted }}>Personas with their own prompt and model. Pair them up in Crews.</Text>
      <CreateCard title="New agent" subtitle="Guided setup, about 30 seconds" onPress={() => setWizard(true)} />
      {app.agents.map((a) => (
        <Pressable
          key={a.id}
          onPress={() => setEditing(a)}
          style={{
            flexDirection: "row",
            gap: 12,
            padding: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.panel,
          }}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              backgroundColor: a.color,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 18 }}>{a.emoji}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>{a.name}</Text>
            <Text style={{ color: t.muted }} numberOfLines={2}>
              {a.tagline || a.systemPrompt}
            </Text>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function AgentEditor({
  app,
  initial,
  isNew,
  onSave,
  onCancel,
  onDelete,
}: {
  app: CrewbitState;
  initial: Agent;
  isNew: boolean;
  onSave: (a: Agent) => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const t = useTheme();
  const [a, setA] = useState(initial);
  const set = <K extends keyof Agent>(k: K, v: Agent[K]) => setA((x) => ({ ...x, [k]: v }));
  const provider = app.providers.find((p) => p.id === a.provider);
  const claude = provider?.kind === "anthropic";
  const [models, setModels] = useState<string[]>([]);
  const [modelsStatus, setModelsStatus] = useState("");
  const local = provider?.kind === "local";
  const [ggufs, setGgufs] = useState<GgufModel[]>([]);
  useEffect(() => {
    if (local) void downloadedGguf().then(setGgufs);
  }, [local]);
  const loadModels = async () => {
    if (!provider) return;
    setModelsStatus("Loading…");
    try {
      setModels(await listModels(app.fetch, provider));
      setModelsStatus("");
    } catch (err) {
      setModelsStatus(err instanceof Error ? err.message : String(err));
    }
  };
  const query = a.model.toLowerCase();
  const suggestions = models.filter((m) => m.toLowerCase().includes(query) && m !== a.model).slice(0, 12);

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: t.text, fontSize: 22, fontWeight: "700", marginBottom: 16 }}>
        {isNew ? "New agent" : `Edit ${initial.name}`}
      </Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ width: 80 }}>
          <Field label="Emoji">
            <Input value={a.emoji} onChangeText={(v) => set("emoji", v)} maxLength={4} />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Name">
            <Input value={a.name} onChangeText={(v) => set("name", v)} maxLength={60} />
          </Field>
        </View>
      </View>
      <Field label="Colour">
        <Row>
          {COLORS.map((c) => (
            <Pressable
              key={c}
              onPress={() => set("color", c)}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: c,
                borderWidth: a.color === c ? 3 : 0,
                borderColor: t.text,
              }}
            />
          ))}
        </Row>
      </Field>
      <Field label="Tagline">
        <Input value={a.tagline} onChangeText={(v) => set("tagline", v)} placeholder="One line about this agent" />
      </Field>
      <Field label="System prompt">
        <Input value={a.systemPrompt} onChangeText={(v) => set("systemPrompt", v)} multiline />
      </Field>
      <Field label="Provider">
        <Row>
          {app.providers.map((p) => (
            <Chip
              key={p.id}
              label={p.name}
              selected={a.provider === p.id}
              onPress={() => {
                setModels([]);
                setA((x) => ({ ...x, provider: p.id, model: p.kind === "anthropic" ? CLAUDE_MODELS[0].id : "" }));
              }}
            />
          ))}
        </Row>
      </Field>
      {claude ? (
        <>
          <Field label="Model">
            <Row>
              {CLAUDE_MODELS.map((m) => (
                <Chip key={m.id} label={m.label} selected={a.model === m.id} onPress={() => set("model", m.id)} />
              ))}
            </Row>
          </Field>
          {a.model !== "claude-haiku-4-5" && (
            <Field label="Effort (how hard it thinks)">
              <Row>
                {EFFORTS.map((e) => (
                  <Chip key={e} label={e} selected={a.effort === e} onPress={() => set("effort", e)} />
                ))}
              </Row>
            </Field>
          )}
        </>
      ) : local ? (
        <Field label="On-device model">
          {ggufs.length ? (
            <Row>
              {ggufs.map((m) => (
                <Chip
                  key={m.file}
                  label={m.file.replace(/\.gguf$/i, "")}
                  selected={a.model === m.file}
                  onPress={() => set("model", m.file)}
                />
              ))}
            </Row>
          ) : (
            <Text style={{ color: t.muted, fontSize: 13 }}>Download a model in the Local AI tab first.</Text>
          )}
        </Field>
      ) : (
        <Field label="Model">
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Input
                value={a.model}
                onChangeText={(v) => set("model", v)}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Model id"
              />
            </View>
            <Button title="Load list" onPress={() => void loadModels()} />
          </View>
          {modelsStatus ? <Text style={{ color: t.muted, fontSize: 13 }}>{modelsStatus}</Text> : null}
          {suggestions.length > 0 && (
            <Row>
              {suggestions.map((m) => (
                <Chip key={m} label={m} onPress={() => set("model", m)} />
              ))}
            </Row>
          )}
        </Field>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text }}>🌐 Search the web and read pages</Text>
          <Text style={{ color: t.muted, fontSize: 12 }}>{webSearchHint(provider)}</Text>
        </View>
        <Switch value={a.webSearch} onValueChange={(v) => set("webSearch", v)} />
      </View>
      {(a.webSearch || a.connectors?.includes("research")) && (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text }}>{SCOUT_LABEL}</Text>
            <Text style={{ color: t.muted, fontSize: 12 }}>{SCOUT_HINT}</Text>
          </View>
          <Switch value={!!a.scout} onValueChange={(v) => set("scout", v)} />
        </View>
      )}
      <Field label="Connectors this agent may use (read-only)">
        {isStepwise(provider) && (
          <Text style={{ color: t.muted, fontSize: 12 }}>
            This model can use research tools (run step by step), but not your texts, calendar or files.
          </Text>
        )}
        <Row>
          {connectorsFor(provider).map((c) => {
            const on = a.connectors?.includes(c.id) ?? false;
            return (
              <Chip
                key={c.id}
                label={`${c.icon} ${c.name}${c.platforms.includes("android") ? "" : " (web app)"}`}
                selected={on}
                onPress={() =>
                  set(
                    "connectors",
                    on ? (a.connectors ?? []).filter((x) => x !== c.id) : [...(a.connectors ?? []), c.id],
                  )
                }
              />
            );
          })}
        </Row>
        {(a.connectors?.length ?? 0) > 0 && !isStepwise(provider) && (
          <Text style={{ color: provider?.baseUrl.includes("deepseek.com") ? t.accent : t.muted, fontSize: 12 }}>
            What these connectors read is sent to {provider?.name ?? "this agent's provider"}. Set them up in Settings →
            Connectors.
          </Text>
        )}
      </Field>
      <View style={{ gap: 10 }}>
        <Button
          title="Save"
          kind="primary"
          onPress={() => {
            if (!a.model.trim()) return Alert.alert("Pick a model for this agent.");
            onSave({ ...a, name: a.name.trim() || "Agent", model: a.model.trim() });
          }}
        />
        <Button title="Cancel" onPress={onCancel} />
        {!isNew && (
          <Button
            title="Delete"
            kind="danger"
            onPress={() =>
              Alert.alert(`Delete ${a.name}?`, undefined, [
                { text: "Cancel", style: "cancel" },
                { text: "Delete", style: "destructive", onPress: onDelete },
              ])
            }
          />
        )}
      </View>
    </ScrollView>
  );
}
