import { useEffect, useRef, useState } from "react";
import {
  CLAUDE_MODELS,
  listModels,
  newId,
  soloCrew,
  type Agent,
  type Effort,
  type Provider,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { downloadedModels } from "../local/runtime";
import type { Intent, Nav } from "../shells/common";
import { SkillPicker } from "./SkillPicker";
import { AgentCreated, AgentWizard } from "./AgentWizard";
import { IconPicker } from "./Icon";

const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

export function AgentsView({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const [editing, setEditing] = useState<Agent | null>(null);
  const [wizard, setWizard] = useState(false);
  const [created, setCreated] = useState<Agent | null>(null);
  /** Back on the team, show the one that was made or changed. */
  const back = useRef<Intent>(undefined);
  const latest = editing ?? created;
  if (latest) back.current = { kind: "member", key: `a:${latest.id}` };

  useEffect(() => {
    if (nav.intent?.kind === "new-agent") {
      setWizard(true);
      nav.clearIntent();
    } else if (nav.intent?.kind === "edit-agent") {
      const { id } = nav.intent;
      setEditing(app.agents.find((a) => a.id === id) ?? null);
      nav.clearIntent();
    } else if (!wizard && !created && !editing) nav.go("team", back.current);
  }, [nav, wizard, created, editing]);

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
          const solo = soloCrew(created, app.crews, newId("crew"));
          if (solo.isNew) app.saveCrew(solo.crew);
          app.newConversation(solo.crew.id);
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
        isNew={false}
        onCancel={() => setEditing(null)}
        onSave={(a) => {
          app.saveAgent(a);
          setEditing(null);
        }}
      />
    );
  }

  // The list is the Team page.
  return null;
}

function AgentEditor({
  app,
  initial,
  isNew,
  onSave,
  onCancel,
}: {
  app: CrewbitState;
  initial: Agent;
  isNew: boolean;
  onSave: (a: Agent) => void;
  onCancel: () => void;
}) {
  const [a, setA] = useState(initial);
  const set = <K extends keyof Agent>(k: K, v: Agent[K]) => setA((x) => ({ ...x, [k]: v }));
  const provider = app.providers.find((p) => p.id === a.provider);
  const claude = provider?.kind === "anthropic";
  const effortApplies = claude && a.model !== "claude-haiku-4-5";
  const [models, setModels] = useState<string[]>([]);
  const [modelsStatus, setModelsStatus] = useState("");

  const loadModels = async () => {
    if (!provider) return;
    setModelsStatus("Loading…");
    try {
      const list = await listModels(app.fetch, provider);
      setModels(list);
      setModelsStatus(`${list.length} models available - start typing to filter.`);
    } catch (err) {
      setModelsStatus(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <form
      className="page form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...a, name: a.name.trim() || "Thing" });
      }}
    >
      <div className="row">
        <label className="field">
          Name
          <input value={a.name} maxLength={60} onChange={(e) => set("name", e.target.value)} required />
        </label>
        <label className="field narrow">
          Colour
          <input type="color" value={a.color} onChange={(e) => set("color", e.target.value)} />
        </label>
      </div>
      <IconPicker value={a.emoji} color={a.color} onChange={(v) => set("emoji", v)} />
      <label className="field">
        Tagline
        <input
          value={a.tagline}
          maxLength={200}
          placeholder="One line describing this Thing"
          onChange={(e) => set("tagline", e.target.value)}
        />
      </label>
      <label className="field">
        System prompt
        <textarea
          rows={10}
          value={a.systemPrompt}
          onChange={(e) => set("systemPrompt", e.target.value)}
          placeholder="Who is this Thing, how should it talk, what should it focus on?"
        />
      </label>
      <div className="row">
        <label className="field">
          Provider
          <select
            value={a.provider}
            onChange={(e) => {
              const next = app.providers.find((p) => p.id === e.target.value);
              setModels([]);
              setModelsStatus("");
              setA((x) => ({
                ...x,
                provider: e.target.value,
                model:
                  next?.kind === "anthropic"
                    ? CLAUDE_MODELS[0].id
                    : next?.kind === "local"
                      ? (downloadedModels()[0]?.id ?? "")
                      : "",
              }));
            }}
          >
            {!provider && <option value={a.provider}>Missing provider - pick one</option>}
            {app.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Model
          {claude ? (
            <select value={a.model} onChange={(e) => set("model", e.target.value)}>
              {!CLAUDE_MODELS.some((m) => m.id === a.model) && <option value={a.model}>{a.model}</option>}
              {CLAUDE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          ) : provider?.kind === "local" ? (
            <select value={a.model} required onChange={(e) => set("model", e.target.value)}>
              {!downloadedModels().some((m) => m.id === a.model) && (
                <option value={a.model}>
                  {a.model ? `${a.model} (not downloaded here)` : "Download a model in Settings first"}
                </option>
              )}
              {downloadedModels().map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </select>
          ) : (
            <span className="inline">
              <input
                list="model-list"
                value={a.model}
                required
                placeholder="Model id, e.g. from the provider's docs"
                onChange={(e) => set("model", e.target.value)}
              />
              <button type="button" className="btn" onClick={() => void loadModels()}>
                Load list
              </button>
              <datalist id="model-list">
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </span>
          )}
          {modelsStatus && <span className="small">{modelsStatus}</span>}
        </label>
      </div>
      {effortApplies && (
        <label className="field">
          Effort (how hard it thinks; higher is slower and costs more)
          <select value={a.effort} onChange={(e) => set("effort", e.target.value as Effort)}>
            {EFFORTS.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
      )}
      <SkillPicker agent={a} provider={provider} onChange={setA} />
      <div className="actions">
        <button type="submit" className="btn primary">
          Save
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
