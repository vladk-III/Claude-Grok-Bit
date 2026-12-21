// Guided "new crew" flow: members → teamwork → name → review.
import { useState } from "react";
import {
  CREW_MODES,
  CREW_STEPS,
  crewStepIssue,
  newId,
  suggestCrewName,
  suggestMode,
  type Crew,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { Wizard } from "./Wizard";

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
  /** `chat` is true when the user chose "start chatting". */
  onCreated: (c: Crew, chat: boolean) => void;
  onNewAgent: () => void;
}) {
  const [c, setC] = useState<Crew>(() => ({
    id: newId("crew"),
    name: "",
    agentIds: initialAgentIds,
    mode: suggestMode(initialAgentIds.length),
    rounds: 2,
  }));
  const [step, setStep] = useState(initialAgentIds.length ? 1 : 0);
  const [touchedMode, setTouchedMode] = useState(false);
  const [touchedName, setTouchedName] = useState(false);
  const agentsById = new Map(app.agents.map((a) => [a.id, a]));

  const goTo = (i: number) => {
    // Leaving "members": fill in a suggested mode and name the user can keep.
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

  const create = (chat: boolean) => {
    const done = { ...c, name: c.name.trim() };
    app.saveCrew(done);
    onCreated(done, chat);
  };

  const content = () => {
    switch (CREW_STEPS[step].id) {
      case "members":
        return (
          <>
            <div className="pick-grid">
              {app.agents.map((a) => {
                const pos = c.agentIds.indexOf(a.id);
                return (
                  <button
                    type="button"
                    key={a.id}
                    className={`pick-card ${pos >= 0 ? "selected" : ""}`}
                    aria-pressed={pos >= 0}
                    onClick={() => toggle(a.id)}
                  >
                    <span className="avatar" style={{ background: a.color }}>
                      {a.emoji}
                    </span>
                    <span>
                      <strong>{a.name}</strong>
                      <span className="muted small">{a.tagline}</span>
                    </span>
                    <span className="pick-badge">{pos >= 0 ? pos + 1 : "+"}</span>
                  </button>
                );
              })}
              <button type="button" className="pick-card dashed" onClick={onNewAgent}>
                <span className="avatar">＋</span>
                <span>
                  <strong>New agent</strong>
                  <span className="muted small">Make one first</span>
                </span>
              </button>
            </div>
            <p className="muted small">Numbers show the speaking order. Tap again to remove.</p>
          </>
        );
      case "mode":
        return (
          <>
            <div className="pick-list" role="radiogroup" aria-label="How they take turns">
              {CREW_MODES.map((m) => (
                <button
                  type="button"
                  role="radio"
                  aria-checked={c.mode === m.id}
                  key={m.id}
                  className={`pick-row tall ${c.mode === m.id ? "selected" : ""}`}
                  onClick={() => {
                    setTouchedMode(true);
                    setC({ ...c, mode: m.id });
                  }}
                >
                  <span className="pick-icon">{m.icon}</span>
                  <span className="grow">
                    <strong>{m.label}</strong>
                    <span className="muted small">{m.help}</span>
                    <span className="small">Best for: {m.bestFor}</span>
                  </span>
                </button>
              ))}
            </div>
            {c.mode === "roundtable" && (
              <div className="field">
                Rounds
                <span className="stepper-input">
                  <button type="button" className="btn" onClick={() => setC({ ...c, rounds: Math.max(1, c.rounds - 1) })}>
                    −
                  </button>
                  <strong>{c.rounds}</strong>
                  <button type="button" className="btn" onClick={() => setC({ ...c, rounds: Math.min(5, c.rounds + 1) })}>
                    +
                  </button>
                </span>
              </div>
            )}
            {c.agentIds.length > 1 && (
              <label className="field">
                Who writes the final answer? <span className="muted small">(optional)</span>
                <select value={c.synthesizerId ?? ""} onChange={(e) => setC({ ...c, synthesizerId: e.target.value || undefined })}>
                  <option value="">Nobody: show each agent's reply</option>
                  {app.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.emoji} {a.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        );
      case "name":
        return (
          <label className="field">
            Crew name
            <input
              data-autofocus
              value={c.name}
              maxLength={60}
              placeholder="e.g. Fact-check squad"
              onChange={(e) => {
                setTouchedName(true);
                setC({ ...c, name: e.target.value });
              }}
            />
          </label>
        );
      default:
        return (
          <div className="review-card column">
            <div className="card-title">{c.name}</div>
            <div className="muted small">
              {CREW_MODES.find((m) => m.id === c.mode)?.label}
              {c.mode === "roundtable" ? ` × ${c.rounds} rounds` : ""}
              {c.synthesizerId && agentsById.get(c.synthesizerId) ? ` · ${agentsById.get(c.synthesizerId)!.name} sums up` : ""}
            </div>
            {c.agentIds.map((id, i) => {
              const a = agentsById.get(id);
              if (!a) return null;
              return (
                <div key={id} className="member-row">
                  <span>
                    {i + 1}. {a.emoji} {a.name}
                  </span>
                  <span>
                    <button type="button" className="icon-btn" aria-label={`Move ${a.name} up`} onClick={() => move(id, -1)}>
                      ↑
                    </button>
                    <button type="button" className="icon-btn" aria-label={`Move ${a.name} down`} onClick={() => move(id, 1)}>
                      ↓
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        );
    }
  };

  return (
    <Wizard
      title="New crew"
      steps={CREW_STEPS}
      step={step}
      setStep={goTo}
      issue={(id) => crewStepIssue(id, c, app.agents)}
      onCancel={onCancel}
      finish={
        <>
          <button type="button" className="btn" onClick={() => create(false)}>
            Just save
          </button>
          <button type="button" className="btn primary lg" onClick={() => create(true)}>
            💬 Create & start chatting
          </button>
        </>
      }
    >
      {content()}
    </Wizard>
  );
}
