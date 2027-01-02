// Guided "new crew" flow: idea → members → teamwork → name → review.
import { useState } from "react";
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
import { Wizard } from "./Wizard";
import { AgentIcon, tint, Glyph } from "./Icon";

/** How far a helper chain goes. */
export function DepthPicker({ crew, onChange }: { crew: Pick<Crew, "depth">; onChange: (depth: Crew["depth"]) => void }) {
  return (
    <fieldset className="field depth">
      <legend>How detailed?</legend>
      {CHAIN_DEPTHS.map((d) => (
        <label key={d.id} className="check">
          <input type="radio" name="depth" checked={(crew.depth ?? "thorough") === d.id} onChange={() => onChange(d.id)} />
          <span>
            <strong>{d.label}</strong> <span className="muted small">{d.help}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** How long a director crew may work on one job. */
export function HoursPicker({ crew, onChange }: { crew: Pick<Crew, "hours">; onChange: (hours: number) => void }) {
  return (
    <div className="field">
      <span id="work-hours">Longest working time per job</span>
      <div className="hours" role="radiogroup" aria-labelledby="work-hours">
        {WORK_HOURS.map((w) => (
          <button type="button" role="radio" key={w.hours} aria-checked={(crew.hours ?? DEFAULT_HOURS) === w.hours} className={`chip toggle ${(crew.hours ?? DEFAULT_HOURS) === w.hours ? "on" : ""}`} onClick={() => onChange(w.hours)}>
            {w.label}
          </button>
        ))}
      </div>
      <span className="muted small">{WORK_HOURS_HELP}</span>
    </div>
  );
}

/** Who does which step of a helper chain or director crew. */
export function ChainSteps({ crew, agents }: { crew: Pick<Crew, "agentIds" | "synthesizerId" | "mode">; agents: Agent[] }) {
  const directed = crew.mode === "director";
  const note = directed ? missionNote(crew, agents) : null;
  return (
    <>
    <ol className="chain-steps">
      {(directed ? missionSteps : chainSteps)(crew, agents).map((s) => (
        <li key={s.step}>
          <span className="muted small">{s.step}</span>
          <span>{s.who.map((a, i) => (
              <span key={a.id} className="who-does">
                <AgentIcon emoji={a.emoji} color={a.color} /> {a.name}
                {i < s.who.length - 1 ? "," : ""}
              </span>
            ))}</span>
        </li>
      ))}
    </ol>
    {note && <p className="muted small">{note}</p>}
    </>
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
  /** `chat` is true when the user chose "start chatting". */
  onCreated: (c: Crew, chat: boolean) => void;
  onNewAgent: () => void;
}) {
  const [c, setC] = useState<Crew>(() => ({
    id: newId("crew"),
    name: suggestCrewName({ agentIds: initialAgentIds }, app.agents),
    agentIds: initialAgentIds,
    mode: suggestMode(initialAgentIds.length),
    rounds: 2,
  }));
  const [step, setStep] = useState(initialAgentIds.length > 1 ? CREW_STEPS.length - 1 : initialAgentIds.length ? 1 : 0);
  const [idea, setIdea] = useState<string | null>(null);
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
          <div className="pick-list">
            <button type="button" className="pick-row dashed" onClick={() => start(null)}>
              <span className="pick-icon">＋</span>
              <span className="grow">
                <strong>Build your own</strong>
                <span className="muted small">Pick the Things and how they work together</span>
              </span>
            </button>
            <p className="muted small">Or start from a suggestion. You can change everything in it.</p>
            {crewSuggestions(app.agents).map((s) => (
              <button type="button" key={s.id} className={`pick-row ${idea === s.id ? "selected" : ""}`} onClick={() => start(s.id)}>
                <span className="pick-icon"><Glyph icon={s.icon} /></span>
                <span className="grow">
                  <strong>{s.name}</strong>
                  <span className="muted small">{s.about}</span>
                </span>
              </button>
            ))}
          </div>
        );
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
                    <span className="avatar" style={tint(a.color)}>
                      <AgentIcon emoji={a.emoji} color={a.color} />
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
                  <strong>New Thing</strong>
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
                  <span className="pick-icon"><Glyph icon={m.icon} /></span>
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
              <label className="field">
                {c.mode === "director" ? "Who checks the work?" : "Who writes the final answer?"} <span className="muted small">(optional)</span>
                <select value={c.synthesizerId ?? ""} onChange={(e) => setC({ ...c, synthesizerId: e.target.value || undefined })}>
                  <option value="">{c.mode === "director" ? "Choose for me" : c.mode === "chain" ? "The first member" : "Nobody: show each Thing's reply"}</option>
                  {app.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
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
            Kin name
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
            <input
              className="review-name"
              aria-label="Kin name"
              value={c.name}
              maxLength={60}
              onChange={(e) => {
                setTouchedName(true);
                setC({ ...c, name: e.target.value });
              }}
            />
            <div className="muted small">
              {CREW_MODES.find((m) => m.id === c.mode)?.label}
              {c.mode === "roundtable" ? ` × ${c.rounds} rounds` : ""}
              {c.mode === "director" ? ` · up to ${WORK_HOURS.find((w) => w.hours === (c.hours ?? DEFAULT_HOURS))?.label ?? `${c.hours} hours`} per job` : ""}
              {c.mode !== "chain" && c.mode !== "director" && c.synthesizerId && agentsById.get(c.synthesizerId) ? ` · ${agentsById.get(c.synthesizerId)!.name} sums up` : ""}
            </div>
            {(c.mode === "chain" || c.mode === "director") && <ChainSteps crew={c} agents={app.agents} />}
            {c.mode !== "chain" && c.mode !== "director" && c.agentIds.map((id, i) => {
              const a = agentsById.get(id);
              if (!a) return null;
              return (
                <div key={id} className="member-row">
                  <span>
                    {i + 1}. <AgentIcon emoji={a.emoji} color={a.color} /> {a.name}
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
            {keysMissing.length > 0 && (
              <div className="small">
                <Glyph icon="🔑" /> Needs your API key for {keysMissing.map((p) => p.name).join(", ")}: add it in Settings before you chat.
              </div>
            )}
          </div>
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
        <>
          <button type="button" className="btn" disabled={!c.name.trim()} onClick={() => create(false)}>
            Just save
          </button>
          <button type="button" className="btn primary lg" disabled={!c.name.trim()} onClick={() => create(true)}>
            Create & start chatting
          </button>
        </>
      }
    >
      {content()}
    </Wizard>
  );
}
