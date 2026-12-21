// Guided "new agent" flow: role → name → personality → model → review.
import { useMemo, useState } from "react";
import {
  AGENT_COLORS,
  AGENT_EMOJIS,
  AGENT_ROLES,
  AGENT_STEPS,
  CLAUDE_MODELS,
  CONNECTORS,
  MIN_PROMPT_LENGTH,
  agentStepIssue,
  applyRole,
  blankAgent,
  defaultModelFor,
  listModels,
  newId,
  providerNeedsKey,
  type Agent,
  type Effort,
  connectorsFor,
  isStepwise,
  SCOUT_HINT,
  SCOUT_LABEL,
  webSearchHint,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { downloadedModels } from "../local/runtime";
import { Wizard } from "./Wizard";

const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

export function AgentWizard({
  app,
  onCancel,
  onCreated,
}: {
  app: CrewbitState;
  onCancel: () => void;
  onCreated: (a: Agent) => void;
}) {
  const [a, setA] = useState<Agent>(() => applyRole(blankAgent(newId("agent")), null));
  const [role, setRole] = useState<string | null | undefined>(undefined);
  const [step, setStep] = useState(0);
  const [keyDraft, setKeyDraft] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsStatus, setModelsStatus] = useState("");
  const set = <K extends keyof Agent>(k: K, v: Agent[K]) => setA((x) => ({ ...x, [k]: v }));

  const localIds = useMemo(() => downloadedModels().map((m) => m.id), []);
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
    setStep(1); // one tap moves on
  };

  const loadModels = async () => {
    if (!provider) return;
    setModelsStatus("Loading…");
    try {
      const list = await listModels(app.fetch, provider);
      setModels(list);
      setModelsStatus(`${list.length} models. Start typing to filter.`);
    } catch (err) {
      setModelsStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const create = () => {
    const done = { ...a, name: a.name.trim(), tagline: a.tagline.trim(), systemPrompt: a.systemPrompt.trim() };
    app.saveAgent(done);
    onCreated(done);
  };

  const content = () => {
    switch (AGENT_STEPS[step].id) {
      case "role":
        return (
          <div className="pick-grid">
            {AGENT_ROLES.map((r) => (
              <button
                type="button"
                key={r.id}
                className={`pick-card ${role === r.id ? "selected" : ""}`}
                onClick={() => pickRole(r.id)}
              >
                <span className="avatar" style={{ background: r.color }}>
                  {r.emoji}
                </span>
                <span>
                  <strong>{r.name}</strong>
                  <span className="muted small">{r.tagline}</span>
                </span>
              </button>
            ))}
            <button
              type="button"
              className={`pick-card dashed ${role === null ? "selected" : ""}`}
              onClick={() => pickRole(null)}
            >
              <span className="avatar">✏️</span>
              <span>
                <strong>From scratch</strong>
                <span className="muted small">Write your own</span>
              </span>
            </button>
          </div>
        );
      case "identity":
        return (
          <>
            <label className="field">
              Name
              <input
                data-autofocus
                value={a.name}
                maxLength={60}
                placeholder="e.g. Trip Planner"
                onChange={(e) => set("name", e.target.value)}
              />
            </label>
            <div className="field">
              Emoji
              <div className="swatches">
                {AGENT_EMOJIS.map((e) => (
                  <button
                    type="button"
                    key={e}
                    className={`swatch emoji ${a.emoji === e ? "selected" : ""}`}
                    onClick={() => set("emoji", e)}
                    aria-label={`Emoji ${e}`}
                  >
                    {e}
                  </button>
                ))}
                <input
                  className="swatch-input"
                  value={a.emoji}
                  maxLength={4}
                  aria-label="Custom emoji"
                  onChange={(e) => set("emoji", e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              Colour
              <div className="swatches">
                {AGENT_COLORS.map((c) => (
                  <button
                    type="button"
                    key={c}
                    className={`swatch color ${a.color === c ? "selected" : ""}`}
                    style={{ background: c }}
                    onClick={() => set("color", c)}
                    aria-label={`Colour ${c}`}
                  />
                ))}
              </div>
            </div>
            <label className="field">
              One-line description <span className="muted small">(optional)</span>
              <input
                value={a.tagline}
                maxLength={200}
                placeholder="Shown under its name"
                onChange={(e) => set("tagline", e.target.value)}
              />
            </label>
          </>
        );
      case "prompt":
        return (
          <label className="field">
            Instructions (its "system prompt")
            <textarea
              data-autofocus
              rows={9}
              value={a.systemPrompt}
              placeholder="You are… You answer… You always…"
              onChange={(e) => set("systemPrompt", e.target.value)}
            />
            <span className={`small ${a.systemPrompt.trim().length >= MIN_PROMPT_LENGTH ? "ok" : "muted"}`}>
              {a.systemPrompt.trim().length >= MIN_PROMPT_LENGTH
                ? "✓ Looks good"
                : `${a.systemPrompt.trim().length}/${MIN_PROMPT_LENGTH} characters`}
              {" · Tip: say who it is, what it focuses on, and how long its answers should be."}
            </span>
          </label>
        );
      case "brain":
        return (
          <>
            <div className="pick-list" role="radiogroup" aria-label="Provider">
              {app.providers.map((p) => {
                const missing = app.runMode === "direct" && providerNeedsKey(p);
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={a.provider === p.id}
                    key={p.id}
                    className={`pick-row ${a.provider === p.id ? "selected" : ""}`}
                    onClick={() => {
                      setModels([]);
                      setModelsStatus("");
                      setKeyDraft("");
                      setA((x) => ({ ...x, provider: p.id, model: defaultModelFor(p, localIds) }));
                    }}
                  >
                    <span>{p.name}</span>
                    <span className={missing ? "key-missing" : "key-ok"}>
                      {p.kind === "local" ? "on this device" : missing ? "needs key" : "✓ ready"}
                    </span>
                  </button>
                );
              })}
            </div>
            {needsKey && (
              <div className="field">
                {provider!.name} API key
                <span className="inline">
                  <input
                    data-autofocus
                    type="password"
                    autoComplete="off"
                    value={keyDraft}
                    placeholder="Paste your key"
                    onChange={(e) => setKeyDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!keyDraft.trim()}
                    onClick={() => app.saveProvider({ ...provider!, apiKey: keyDraft.trim() })}
                  >
                    Save key
                  </button>
                </span>
                <span className="muted small">Stays in this browser, never synced.</span>
              </div>
            )}
            <label className="field">
              Model
              {claude ? (
                <select value={a.model} onChange={(e) => set("model", e.target.value)}>
                  {CLAUDE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              ) : provider?.kind === "local" ? (
                localIds.length ? (
                  <select value={a.model} onChange={(e) => set("model", e.target.value)}>
                    {localIds.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="note warn">
                    No on-device models yet. Download one under Settings → On-device models.
                  </span>
                )
              ) : (
                <span className="inline">
                  <input
                    list="wizard-models"
                    value={a.model}
                    placeholder="Model id"
                    onChange={(e) => set("model", e.target.value)}
                  />
                  <button type="button" className="btn" onClick={() => void loadModels()}>
                    Load list
                  </button>
                  <datalist id="wizard-models">
                    {models.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </span>
              )}
              {modelsStatus && <span className="small">{modelsStatus}</span>}
            </label>
          </>
        );
      default:
        return (
          <>
            <div className="review-card">
              <span className="avatar lg" style={{ background: a.color }}>
                {a.emoji}
              </span>
              <div>
                <div className="card-title">{a.name}</div>
                {a.tagline && <div className="muted small">{a.tagline}</div>}
                <div className="muted small">
                  {provider?.name} · {a.model}
                </div>
              </div>
              <button type="button" className="link-btn push" onClick={() => setStep(1)}>
                Edit
              </button>
            </div>
            <fieldset className="tools-box">
              <legend>Tools</legend>
              <label className="check">
                <input type="checkbox" checked={a.webSearch} onChange={(e) => set("webSearch", e.target.checked)} />
                <span>
                  🌐 Search the web and read pages
                  <span className="muted small"> {webSearchHint(provider)}</span>
                </span>
              </label>
              {connectorsFor(provider)
                .filter((c) => c.platforms.includes("web"))
                .map((c) => (
                  <label key={c.id} className="check">
                    <input
                      type="checkbox"
                      checked={a.connectors?.includes(c.id) ?? false}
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
                      {c.icon} {c.toggleLabel ?? `Can read your ${c.name.toLowerCase()}`}
                    </span>
                  </label>
                ))}
              {(a.webSearch || a.connectors?.includes("research")) && (
                <label className="check">
                  <input type="checkbox" checked={!!a.scout} onChange={(e) => set("scout", e.target.checked)} />
                  <span>
                    {SCOUT_LABEL}
                    <span className="muted small"> {SCOUT_HINT}</span>
                  </span>
                </label>
              )}
              {isStepwise(provider) && (
                <p className="note small">
                  On-device models can't read your files, calendar or email; use a cloud model for those.
                </p>
              )}
            </fieldset>
            {claude && a.model !== "claude-haiku-4-5" && (
              <details className="extras">
                <summary>Extras (optional)</summary>
                <label className="field">
                  Effort (how hard it thinks)
                  <select value={a.effort} onChange={(e) => set("effort", e.target.value as Effort)}>
                    {EFFORTS.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                </label>
              </details>
            )}
          </>
        );
    }
  };

  return (
    <Wizard
      title="New agent"
      steps={AGENT_STEPS}
      step={step}
      setStep={setStep}
      issue={issue}
      onCancel={onCancel}
      finish={
        <button type="button" className="btn primary lg" onClick={create}>
          ✓ Create {a.name.trim() || "agent"}
        </button>
      }
    >
      {content()}
    </Wizard>
  );
}

/** Shown right after an agent is created: the obvious next moves, one tap each. */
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
  return (
    <div className="page wizard done-panel">
      <span className="avatar xl" style={{ background: agent.color }}>
        {agent.emoji}
      </span>
      <h2>{agent.name} is ready</h2>
      <p className="muted">What next?</p>
      <div className="done-actions">
        <button className="btn primary lg" onClick={onChat}>
          💬 Chat with {agent.name}
        </button>
        <button className="btn lg" onClick={onCrew}>
          👥 Put {agent.name} in a crew
        </button>
        <button className="link-btn" onClick={onDone}>
          Back to agents
        </button>
      </div>
    </div>
  );
}
