import { useEffect, useRef, useState } from "react";
import { chainIssue, CREW_MODES as MODES, newId, type Crew } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { Intent, Nav } from "../shells/common";
import { ChainSteps, CrewWizard, DepthPicker, HoursPicker } from "./CrewWizard";
import { Glyph } from "./Icon";

export function CrewsView({ app, nav }: { app: CrewbitState; nav: Nav }) {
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
    return <CrewEditor app={app} initial={editing} isNew={false} onDone={() => setEditing(null)} />;
  }

  // The list is the Team page.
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
  const [c, setC] = useState(initial);
  const toggle = (id: string) =>
    setC((x) => ({
      ...x,
      agentIds: x.agentIds.includes(id) ? x.agentIds.filter((a) => a !== id) : [...x.agentIds, id],
    }));
  const move = (id: string, dir: -1 | 1) =>
    setC((x) => {
      const ids = [...x.agentIds];
      const i = ids.indexOf(id);
      const j = i + dir;
      if (j < 0 || j >= ids.length) return x;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      return { ...x, agentIds: ids };
    });

  return (
    <form
      className="page form"
      onSubmit={(e) => {
        e.preventDefault();
        if (c.agentIds.length === 0) return alert("Pick at least one agent.");
        app.saveCrew({ ...c, name: c.name.trim() || "Crew" });
        onDone();
      }}
    >
      <label className="field">
        Name
        <input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} required />
      </label>

      <fieldset className="field">
        <legend>Members (in speaking order)</legend>
        {c.agentIds.map((id, i) => {
          const a = app.agents.find((x) => x.id === id);
          if (!a) return null;
          return (
            <div key={id} className="member-row">
              <span>
                {i + 1}. <Glyph icon={a.emoji} /> {a.name}
              </span>
              <span>
                <button type="button" className="icon-btn" onClick={() => move(id, -1)}>
                  ↑
                </button>
                <button type="button" className="icon-btn" onClick={() => move(id, 1)}>
                  ↓
                </button>
                <button type="button" className="icon-btn" onClick={() => toggle(id)}>
                  ×
                </button>
              </span>
            </div>
          );
        })}
        <div className="crew-members">
          {app.agents
            .filter((a) => !c.agentIds.includes(a.id))
            .map((a) => (
              <button type="button" key={a.id} className="chip add" onClick={() => toggle(a.id)}>
                + <Glyph icon={a.emoji} /> {a.name}
              </button>
            ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>How they take turns</legend>
        {MODES.map((m) => (
          <label key={m.id} className="check">
            <input type="radio" checked={c.mode === m.id} onChange={() => setC({ ...c, mode: m.id })} />
            <span>
              <strong>{m.label}</strong> <span className="muted small">{m.help}</span>
            </span>
          </label>
        ))}
        {c.mode === "roundtable" && (
          <label className="field narrow">
            Rounds
            <input
              type="number"
              min={1}
              max={5}
              value={c.rounds}
              onChange={(e) => setC({ ...c, rounds: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })}
            />
          </label>
        )}
        {c.mode === "chain" && c.agentIds.length > 0 && (
          <>
            <DepthPicker crew={c} onChange={(depth) => setC({ ...c, depth })} />
            <ChainSteps crew={c} agents={app.agents} />
            {chainIssue(c, app.agents) && <span className="small">{chainIssue(c, app.agents)}</span>}
          </>
        )}
        {c.mode === "director" && c.agentIds.length > 0 && (
          <>
            <HoursPicker crew={c} onChange={(hours) => setC({ ...c, hours })} />
            <ChainSteps crew={c} agents={app.agents} />
          </>
        )}
      </fieldset>

      <label className="field">
        {c.mode === "director" ? "Who checks the work? (optional)" : "Final answer by (optional)"}
        <select
          value={c.synthesizerId ?? ""}
          onChange={(e) => setC({ ...c, synthesizerId: e.target.value || undefined })}
        >
          <option value="">{c.mode === "director" ? "Choose for me" : c.mode === "chain" ? "The first member" : "Nobody - just show each agent's reply"}</option>
          {app.agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>

      <div className="actions">
        <button type="submit" className="btn primary">
          Save
        </button>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        {!isNew && (
          <button
            type="button"
            className="btn danger push"
            onClick={() => {
              if (confirm(`Delete ${c.name}?`)) {
                app.deleteCrew(c.id);
                onDone();
              }
            }}
          >
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
