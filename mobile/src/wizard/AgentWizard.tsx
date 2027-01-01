// Guided "new agent" flow for the app: role → name → personality → model → review.
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "../text";
import {
  AGENT_COLORS,
  AGENT_ROLES,
  AGENT_STEPS,
  CLAUDE_MODELS,
  MIN_PROMPT_LENGTH,
  agentStepIssue,
  applyRole,
  blankAgent,
  defaultModelFor,
  newId,
  providerNeedsKey,
  type Agent,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { downloadedGguf } from "../local/gguf";
import { Avatar, Button, Chip, Field, Input, Row, useTheme, IconPicker } from "../ui";
import { SkillPicker } from "../screens/SkillPicker";
import { CardGrid, PickCard, Wizard } from "./Wizard";

export function AgentWizard({
  app,
  onCancel,
  onCreated,
}: {
  app: CrewbitState;
  onCancel: () => void;
  onCreated: (a: Agent) => void;
}) {
  const t = useTheme();
  const [a, setA] = useState<Agent>(() => applyRole(blankAgent(newId("agent")), null));
  const [role, setRole] = useState<string | null | undefined>(undefined);
  const [step, setStep] = useState(0);
  const [keyDraft, setKeyDraft] = useState("");
  const [localIds, setLocalIds] = useState<string[]>([]);
  const set = <K extends keyof Agent>(k: K, v: Agent[K]) => setA((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    void downloadedGguf().then((list) => setLocalIds(list.map((m) => m.file)));
  }, []);

  const provider = app.providers.find((p) => p.id === a.provider);
  const claude = provider?.kind === "anthropic";
  const needsKey = app.runMode === "direct" && providerNeedsKey(provider);
  const issue = (id: string) => {
    if (id === "role" && role === undefined) return "Pick a role, or start from scratch.";
    if (id === "brain" && needsKey) return `Paste your ${provider!.name} API key, or pick another provider.`;
    return agentStepIssue(id, a, app.providers, localIds);
  };
  const pickRole = (id: string | null) => {
    setRole(id);
    setA((x) => applyRole(x, id));
    setStep(1);
  };
  const promptLen = a.systemPrompt.trim().length;

  const content = () => {
    switch (AGENT_STEPS[step].id) {
      case "role":
        return (
          <CardGrid>
            {AGENT_ROLES.map((r) => (
              <PickCard
                key={r.id}
                selected={role === r.id}
                onPress={() => pickRole(r.id)}
                icon={r.emoji}
                iconBg={r.color}
                title={r.name}
                subtitle={r.tagline}
              />
            ))}
            <PickCard
              dashed
              selected={role === null}
              onPress={() => pickRole(null)}
              icon="✏️"
              title="From scratch"
              subtitle="Write your own"
            />
          </CardGrid>
        );
      case "identity":
        return (
          <>
            <Field label="Name">
              <Input
                autoFocus
                value={a.name}
                maxLength={60}
                placeholder="e.g. Trip Planner"
                onChangeText={(v) => set("name", v)}
              />
            </Field>
            <IconPicker value={a.emoji} color={a.color} onChange={(v) => set("emoji", v)} />
            <Field label="Colour">
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {AGENT_COLORS.map((c) => (
                  <Pressable
                    key={c}
                    accessibilityRole="button"
                    accessibilityLabel={`Colour ${c}`}
                    onPress={() => set("color", c)}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      backgroundColor: c,
                      borderWidth: a.color === c ? 3 : 0,
                      borderColor: t.text,
                    }}
                  />
                ))}
              </View>
            </Field>
            <Field label="One-line description (optional)">
              <Input
                value={a.tagline}
                maxLength={200}
                placeholder="Shown under its name"
                onChangeText={(v) => set("tagline", v)}
              />
            </Field>
          </>
        );
      case "prompt":
        return (
          <Field label={'Instructions (its "system prompt")'}>
            <Input
              autoFocus
              multiline
              value={a.systemPrompt}
              placeholder="You are… You answer… You always…"
              onChangeText={(v) => set("systemPrompt", v)}
            />
            <Text style={{ color: promptLen >= MIN_PROMPT_LENGTH ? t.ok : t.muted, fontSize: 12 }}>
              {promptLen >= MIN_PROMPT_LENGTH ? "✓ Looks good" : `${promptLen}/${MIN_PROMPT_LENGTH} characters`} · Say
              who it is, its focus, and how long answers should be.
            </Text>
          </Field>
        );
      case "brain":
        return (
          <>
            {app.providers.map((p) => {
              const missing = app.runMode === "direct" && providerNeedsKey(p);
              return (
                <PickCard
                  key={p.id}
                  wide
                  selected={a.provider === p.id}
                  onPress={() => {
                    setKeyDraft("");
                    setA((x) => ({ ...x, provider: p.id, model: defaultModelFor(p, localIds) }));
                  }}
                  icon={p.kind === "local" ? "📱" : p.kind === "anthropic" ? "✳️" : "🔌"}
                  title={p.name}
                  subtitle={p.kind === "local" ? "Runs on this phone" : missing ? "Needs an API key" : "✓ Ready"}
                />
              );
            })}
            {needsKey && (
              <Field label={`${provider!.name} API key (stays on this phone)`}>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Input
                      value={keyDraft}
                      onChangeText={setKeyDraft}
                      placeholder="Paste your key"
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>
                  <Button
                    title="Save"
                    kind="primary"
                    disabled={!keyDraft.trim()}
                    onPress={() => app.saveProvider({ ...provider!, apiKey: keyDraft.trim() })}
                  />
                </View>
              </Field>
            )}
            <Field label="Model">
              {claude ? (
                <Row>
                  {CLAUDE_MODELS.map((m) => (
                    <Chip key={m.id} label={m.label} selected={a.model === m.id} onPress={() => set("model", m.id)} />
                  ))}
                </Row>
              ) : provider?.kind === "local" ? (
                localIds.length ? (
                  <Row>
                    {localIds.map((m) => (
                      <Chip
                        key={m}
                        label={m.replace(/\.gguf$/i, "")}
                        selected={a.model === m}
                        onPress={() => set("model", m)}
                      />
                    ))}
                  </Row>
                ) : (
                  <Text style={{ color: t.accent }}>No models yet. Download one under Settings, Local AI.</Text>
                )
              ) : (
                <Input
                  value={a.model}
                  onChangeText={(v) => set("model", v)}
                  placeholder="Model id"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              )}
            </Field>
          </>
        );
      default:
        return (
          <>
            <PickCard
              wide
              onPress={() => setStep(1)}
              icon={a.emoji}
              iconBg={a.color}
              title={a.name}
              subtitle={`${a.tagline ? a.tagline + "\n" : ""}${provider?.name} · ${a.model}  (tap to edit)`}
            />
            <SkillPicker agent={a} provider={provider} onChange={setA} />
          </>
        );
    }
  };

  return (
    <Wizard
      title="New Thing"
      steps={AGENT_STEPS}
      step={step}
      setStep={setStep}
      issue={issue}
      onCancel={onCancel}
      finish={
        <Button
          title={`✓ Create ${a.name.trim() || "Thing"}`}
          kind="primary"
          onPress={() => {
            const done = { ...a, name: a.name.trim(), tagline: a.tagline.trim(), systemPrompt: a.systemPrompt.trim() };
            app.saveAgent(done);
            onCreated(done);
          }}
        />
      }
    >
      {content()}
    </Wizard>
  );
}

/** Right after creating an agent: the obvious next moves, one tap each. */
export function AgentCreated({
  agent,
  onChat,
  onCrew,
  onDone,
}: {
  agent: Agent;
  onChat: () => void;
  onCrew: () => void;
  onDone: () => void;
}) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 }}>
      <Avatar emoji={agent.emoji} color={agent.color} size={84} />
      <Text style={{ color: t.text, fontSize: 22, fontWeight: "600" }}>{agent.name} is ready</Text>
      <Text style={{ color: t.muted }}>What next?</Text>
      <View style={{ alignSelf: "stretch", gap: 10 }}>
        <Button title={`Chat with ${agent.name}`} kind="primary" onPress={onChat} />
        <Button title={`Put ${agent.name} in a Kin`} onPress={onCrew} />
        <Button title="Back to Things" onPress={onDone} />
      </View>
    </View>
  );
}
