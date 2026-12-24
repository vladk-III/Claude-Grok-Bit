import { useEffect, useState } from "react";
import {
  CLAUDE_MODELS,
  CONNECTORS,
  blankAgent,
  listModels,
  newId,
  soloCrew,
  type Agent,
  type Effort,
  type Provider,
  connectorsFor,
  isStepwise,
  SCOUT_HINT,
  SCOUT_LABEL,
  webSearchHint,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { downloadedModels } from "../local/runtime";
import type { Nav } from "../shells/common";
import { AgentCreated, AgentWizard } from "./AgentWizard";
import { tint, Glyph, Label, IconPicker } from "./Icon";

const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

export function AgentsView({ app, nav }: { app: CrewbitState; nav: Nav }) {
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
        onDelete={() => {
          app.deleteAgent(editing.id);
          setEditing(null);
        }}
      />
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <p className="muted">
          Agents are personas: a system prompt plus a model. Combine them into crews to have them work together.
        </p>
      </div>
      <div className="cards">
        <button className="card create-card" onClick={() => setWizard(true)}>
          <span className="create-plus">＋</span>
          <span>
            <span className="card-title">New agent</span>
            <span className="muted small">Guided setup, about 30 seconds</span>
          </span>
        </button>
        {app.agents.map((a) => (
          <button key={a.id} className="card" onClick={() => setEditing(a)} title={`Edit ${a.name}`}>
            <div className="avatar" style={tint(a.color)}>
              <Glyph icon={a.emoji} />
            </div>
            <div>
              <div className="card-title">{a.name}</div>
              <div className="muted small">{a.tagline || a.systemPrompt.slice(0, 80)}</div>
              <div className="muted small">
                {app.providers.find((p) => p.id === a.provider)?.name ?? "Missing provider"} · {a.model}
                {a.scout ? " · scout" : ""}
              </div>
              <div className="uses muted">
                {a.webSearch && <Glyph icon="🌐" />}
                {CONNECTORS.filter((c) => a.connectors?.includes(c.id)).map((c) => (
                  <Glyph key={c.id} icon={c.icon} />
                ))}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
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
        onSave({ ...a, name: a.name.trim() || "Agent" });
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
      <IconPicker value={a.emoji} onChange={(v) => set("emoji", v)} />
      <label className="field">
        Tagline
        <input
          value={a.tagline}
          maxLength={200}
          placeholder="One line describing this agent"
          onChange={(e) => set("tagline", e.target.value)}
        />
      </label>
      <label className="field">
        System prompt
        <textarea
          rows={10}
          value={a.systemPrompt}
          onChange={(e) => set("systemPrompt", e.target.value)}
          placeholder="Who is this agent, how should it talk, what should it focus on?"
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
      <label className="check">
        <input type="checkbox" checked={a.webSearch} onChange={(e) => set("webSearch", e.target.checked)} />
        <span>
          <Glyph icon="🌐" /> Search the web and read pages <span className="muted small">{webSearchHint(provider)}</span>
        </span>
      </label>
      {(a.webSearch || a.connectors?.includes("research")) && (
        <label className="check">
          <input type="checkbox" checked={!!a.scout} onChange={(e) => set("scout", e.target.checked)} />
          <span>
            <Label text={SCOUT_LABEL} /> <span className="muted small">{SCOUT_HINT}</span>
          </span>
        </label>
      )}
      <fieldset className="field">
        <legend>Connectors this agent may use</legend>
        <>
          {isStepwise(provider) && (
            <p className="note">
              The app looks things up for this model step by step: your own data first, then the web.
            </p>
          )}
          {connectorsFor(provider).map((c) => {
            const webOk = c.platforms.includes("web");
            const on = a.connectors?.includes(c.id) ?? false;
            return (
              <label key={c.id} className="check">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    set(
                      "connectors",
                      e.target.checked
                        ? [...(a.connectors ?? []), c.id]
                        : (a.connectors ?? []).filter((x) => x !== c.id),
                    )
                  }
                />
                <span>
                  <Glyph icon={c.icon} /> {c.name} <span className="muted small">{webOk ? c.description : "Android app only"}</span>
                </span>
              </label>
            );
          })}
          {(a.connectors?.length ?? 0) > 0 && provider?.kind !== "local" && (
            <p className={`note ${provider?.baseUrl.includes("deepseek.com") ? "warn" : ""}`}>
              Data these connectors read (emails, events, texts, file contents) is sent to{" "}
              <strong>{provider?.name ?? "this agent's provider"}</strong> so the agent can answer. Set them up under
              Settings → Connectors.
            </p>
          )}
        </>
      </fieldset>
      <div className="actions">
        <button type="submit" className="btn primary">
          Save
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        {!isNew && (
          <button type="button" className="btn danger push" onClick={() => confirm(`Delete ${a.name}?`) && onDelete()}>
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
