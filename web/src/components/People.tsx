// Parts the work board, the team and the chats share: who someone is, how they do, and choosing one.
import { useEffect, useRef } from "react";
import { crewStanding, standing, standingText, type Agent, type Contact, type JobState, type Mood, type Standing } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { AgentIcon, Icon, tint } from "./Icon";

export const stateColor = (s: JobState, fresh = false) => (s === "needs" ? "var(--warn)" : s === "working" ? "var(--accent)" : s === "done" && fresh ? "var(--ok)" : "var(--border)");

export function AgentFace({ agent, size = 40, mood }: { agent: Agent; size?: number; mood?: Mood }) {
  return (
    <span className="avatar" style={{ ...tint(agent.color), width: size, height: size, fontSize: size * 0.5 }}>
      <AgentIcon emoji={agent.emoji} color={agent.color} mood={mood} />
    </span>
  );
}
/** An agent's icon; for a crew, two of them, one behind the other. */
export function Face({ who, size = 40, mood }: { who: Contact; size?: number; mood?: Mood }) {
  const [a, b] = who.members;
  if (!a) return <span className="avatar" style={{ width: size, height: size, background: "var(--panel-2)" }} />;
  if (!who.crew || !b) return <AgentFace agent={a} size={size} mood={mood} />;
  return (
    <span className="face-pair" style={{ width: size, height: size }}>
      <AgentFace agent={b} size={size * 0.72} mood={mood} />
      <AgentFace agent={a} size={size * 0.72} mood={mood} />
    </span>
  );
}

export const standingOf = (who: Contact, app: CrewbitState): Standing => (who.agent ? standing(who.agent) : crewStanding(who.crew!, [...app.agents, ...app.former]));

/** The share of good answers as a short bar, once there are enough to tell. */
export function Record({ s, wide }: { s: Standing; wide?: boolean }) {
  if (!wide && s.level === "new") return null;
  const n = wide ? 10 : 5;
  const on = Math.round((s.good / Math.max(s.of, wide ? 10 : 1)) * n);
  return (
    <span className={`record ${s.level} ${wide ? "wide" : ""}`} role="img" aria-label={standingText(s)} title={standingText(s)}>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < on ? "on" : ""} />
      ))}
    </span>
  );
}

/** A list to choose someone from. */
export function WhoPicker({ app, title = "Who should do it?", onPick, onClose, onNew }: { app: CrewbitState; title?: string; onPick: (who: Contact) => void; onClose: () => void; onNew: (kind: "agent" | "crew") => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  const group = (label: string, list: Contact[]) =>
    list.length > 0 && (
      <div>
        <p className="muted small">{label}</p>
        {list.map((who) => (
          <button key={who.key} className="person" onClick={() => onPick(who)}>
            <Face who={who} />
            <span className="person-text">
              <strong>{who.name}</strong>
              <span className="muted">{who.agent ? who.agent.tagline : who.members.map((m) => m.name).join(", ")}</span>
            </span>
          </button>
        ))}
      </div>
    );
  return (
    <dialog ref={ref} className="picker" aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="picker-in">
        <header>
          <h2>{title}</h2>
          <button className="m-icon" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        {group("Kins", app.people.crews)}
        {group("Things", app.people.agents)}
        {(["agent", "crew"] as const).map((kind) => (
          <button key={kind} className="person new" onClick={() => onNew(kind)}>
            <Icon name="plus" /> New {kind === "agent" ? "Thing" : "Kin"}
          </button>
        ))}
      </div>
    </dialog>
  );
}
