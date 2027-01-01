// Everyone who works for the user: how they do, what they're on, their chats, and who has to go.
import { useEffect, useState } from "react";
import { ago, bestFirst, chatsWith, COMPLAINTS, CREW_MODES, isSolo, jobOf, lineOf, newId, placesOf, replacement, standing, standingText, type Agent, type Contact } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../shells/common";
import { Icon } from "./Icon";
import { AgentFace, Face, Record, standingOf, stateColor } from "./People";

export function PersonRow({ app, who, small, onOpen }: { app: CrewbitState; who: Contact; small?: boolean; onOpen: () => void }) {
  const line = lineOf(who, app);
  const busy = line.state === "needs" || line.state === "working";
  return (
    <button className={small ? "face-btn" : "person"} onClick={onOpen} aria-label={`${who.name}: ${line.text}`}>
      <span className="face-dot">
        <Face who={who} size={small ? 46 : 42} />
        {busy && <i style={{ background: stateColor(line.state) }} />}
      </span>
      {small ? (
        <span>{who.name}</span>
      ) : (
        <>
          <span className="person-text">
            <strong>{who.name}</strong>
            <span className={line.state === "needs" ? "warn" : line.state === "working" ? "accent" : "muted"}>{line.text}</span>
          </span>
          <span className="person-end muted small">
            {line.at ? ago(line.at) : ""}
            <Record s={standingOf(who, app)} />
          </span>
        </>
      )}
    </button>
  );
}

export function TeamView({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const [open, setOpen] = useState<string | null>(nav.intent?.kind === "member" ? nav.intent.key : null);
  const [leaving, setLeaving] = useState<string | null>(null);
  useEffect(() => {
    if (nav.intent?.kind === "member") {
      setOpen(nav.intent.key);
      setLeaving(null);
      nav.clearIntent();
    }
  }, [nav]);

  const leaver = app.agents.find((a) => a.id === leaving);
  if (leaver) {
    return (
      <LettingGo
        app={app}
        agent={leaver}
        onDone={(next) => {
          setLeaving(null);
          if (next !== undefined) setOpen(next && `a:${next.id}`);
        }}
      />
    );
  }
  const who = [...app.people.crews, ...app.people.agents].find((x) => x.key === open);
  if (who) return <Member app={app} nav={nav} who={who} onBack={() => setOpen(null)} onOpen={setOpen} onLetGo={setLeaving} />;

  const list = (label: string, people: Contact[]) =>
    people.length > 0 && (
      <section>
        <h2>{label}</h2>
        {bestFirst(people, (x) => standingOf(x, app)).map((x) => (
          <PersonRow key={x.key} app={app} who={x} onOpen={() => setOpen(x.key)} />
        ))}
      </section>
    );
  return (
    <div className="page team">
      <div className="page-head">
        <h1>Team</h1>
        <div className="team-new">
          <button className="btn" onClick={() => nav.go("skills")}>
            Skills
          </button>
          <button className="btn" onClick={() => nav.go("agents", { kind: "new-agent" })}>
            New Thing
          </button>
          <button className="btn" onClick={() => nav.go("crews", { kind: "new-crew" })}>
            New Kin
          </button>
        </div>
      </div>
      {app.agents
        .filter((a) => standing(a).level === "weak")
        .map((a) => (
          <div key={a.id} className="job needs" style={{ "--mark": "var(--warn)" } as React.CSSProperties}>
            <strong>{a.name} isn't doing well</strong>
            <p className="muted">
              {standingText(standing(a))}. You can replace {a.name} with one that learns from this.
            </p>
            <div className="job-acts">
              <button className="btn primary" onClick={() => setLeaving(a.id)}>
                See the options
              </button>
              <button className="btn" onClick={() => app.spare(a.id)}>
                Another chance
              </button>
            </div>
          </div>
        ))}
      {!app.people.crews.length && <p className="muted">A Thing is a helper with one job. A Kin is a few of them working together.</p>}
      {list("Kins", app.people.crews)}
      {list("Things", app.people.agents)}
      {app.former.length > 0 && (
        <details className="former">
          <summary>Let go ({app.former.length})</summary>
          {app.former.map((a) => (
            <div key={a.id} className="person">
              <AgentFace agent={a} />
              <span className="person-text">
                <strong>{a.name}</strong>
                <span className="muted">
                  {standingText(standing(a))}, left {ago(a.gone.at)}
                  {ago(a.gone.at) === "now" ? "" : " ago"}
                </span>
              </span>
              <button className="btn" onClick={() => app.bringBack(a.id)}>
                Bring back
              </button>
              <button className="m-icon" aria-label={`Remove ${a.name} for good`} title="Remove for good" onClick={() => confirm(`Remove ${a.name} for good?`) && app.forget(a.id)}>
                <Icon name="trash" size={18} />
              </button>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

/** One agent or crew: how they do, and every chat with them. */
function Member({ app, nav, who, onBack, onOpen, onLetGo }: { app: CrewbitState; nav: Nav; who: Contact; onBack: () => void; onOpen: (key: string) => void; onLetGo: (id: string) => void }) {
  const s = standingOf(who, app);
  const chats = chatsWith(who, app);
  const crews = who.agent ? placesOf(who.agent.id, app.crews).filter((c) => !isSolo(c)) : [];
  const line = lineOf(who, app);
  const provider = who.agent && app.providers.find((p) => p.id === who.agent!.provider);
  return (
    <div className="page team">
      <div className="member-bar">
        <button className="m-icon" aria-label="Back to the team" onClick={onBack}>
          <Icon name="back" />
        </button>
        <button className="btn" onClick={() => (who.agent ? nav.go("agents", { kind: "edit-agent", id: who.agent.id }) : nav.go("crews", { kind: "edit-crew", id: who.crew!.id }))}>
          Edit
        </button>
      </div>
      <div className="member-head">
        <Face who={who} size={64} />
        <div>
          <h1>{who.name}</h1>
          <span className={line.state === "needs" ? "warn" : line.state === "working" ? "accent" : "muted"}>{line.text}</span>
        </div>
      </div>
      <div className="job-acts">
        <button
          className="btn primary"
          onClick={() => {
            app.chatWith(who);
            nav.go("chat");
          }}
        >
          New chat
        </button>
        {who.agent && (
          <button className="btn danger" onClick={() => onLetGo(who.agent!.id)}>
            Let go
          </button>
        )}
      </div>
      <div className="job">
        <strong>{standingText(s)}</strong>
        <Record s={s} wide />
        <span className="muted small">
          {s.of === 0 ? "Rate answers with the thumbs under them. The last ten count." : "From your thumbs under the last ten answers."}
          {who.agent ? ` Runs on ${who.agent.model || "no model yet"}${provider ? `, ${provider.name}` : ""}.` : ""}
        </span>
      </div>
      {who.crew && (
        <section>
          <h2>Members</h2>
          <p className="muted small">{CREW_MODES.find((m) => m.id === who.crew!.mode)?.help}</p>
          {who.members.map((m) => {
            const x = app.people.agents.find((c) => c.agent!.id === m.id);
            return x && <PersonRow key={m.id} app={app} who={x} onOpen={() => onOpen(x.key)} />;
          })}
        </section>
      )}
      {crews.length > 0 && <p className="muted">Also in {crews.map((c) => c.name).join(", ")}</p>}
      <section>
        <h2>Chats and jobs</h2>
        {chats.length === 0 && <p className="muted">None yet.</p>}
        {chats.map((c) => {
          const j = jobOf(c, app);
          return (
            <div key={c.id} className="chat-row">
              <button
                className="person"
                onClick={() => {
                  app.selectConversation(c.id);
                  nav.go("chat");
                }}
              >
                <span className="person-text">
                  <span>{c.title}</span>
                  <span className={`small ${j.state === "needs" ? "warn" : j.state === "working" ? "accent" : "muted"}`}>
                    {ago(c.updatedAt)} · {j.line}
                  </span>
                </span>
              </button>
              <button className="m-icon" aria-label={`Delete ${c.title}`} title="Delete" onClick={() => confirm(`Delete "${c.title}"?`) && app.deleteConversation(c.id)}>
                <Icon name="trash" size={18} />
              </button>
            </div>
          );
        })}
      </section>
    </div>
  );
}

/** What happens when an agent goes, and who could come instead. Nothing changes before a button is clicked. */
function LettingGo({ app, agent, onDone }: { app: CrewbitState; agent: Agent; onDone: (next?: Agent | null) => void }) {
  const [offer] = useState(() => replacement(agent, app.agents, newId("agent")));
  const shared = placesOf(agent.id, app.crews).filter((c) => !isSolo(c));
  const bad = (agent.record ?? []).filter((v) => !v.good && v.at > (agent.spared ?? 0));
  const why = COMPLAINTS.map((c) => ({ ...c, n: bad.filter((v) => v.why === c.id).length })).filter((c) => c.n > 0);
  return (
    <div className="page team">
      <div className="member-bar">
        <button className="m-icon" aria-label="Back" onClick={() => onDone()}>
          <Icon name="back" />
        </button>
      </div>
      <h1>Let {agent.name} go?</h1>
      <p>
        {standingText(standing(agent))}.{why.length ? ` What was wrong: ${why.map((c) => `${c.label.toLowerCase()}${c.n > 1 ? ` (${c.n}×)` : ""}`).join(", ")}.` : ""}
      </p>
      <div className="job" style={{ "--mark": "var(--accent)" } as React.CSSProperties}>
        <div className="member-head">
          <AgentFace agent={offer.agent} size={44} />
          <div>
            <h2>{offer.agent.name}</h2>
            <span className="muted">takes over from {agent.name}</span>
          </div>
        </div>
        <ul className="ticks">
          {offer.changes.map((c) => (
            <li key={c}>
              <Icon name="check" size={18} /> <span>{c}</span>
            </li>
          ))}
        </ul>
        <button
          className="btn primary"
          onClick={() => {
            app.letGo(agent.id, offer.agent);
            onDone(offer.agent);
          }}
        >
          Replace with {offer.agent.name}
        </button>
      </div>
      <div className="job-acts">
        <button
          className="btn"
          onClick={() => {
            app.spare(agent.id);
            onDone();
          }}
        >
          Give {agent.name} another chance
        </button>
        <button
          className="btn danger"
          onClick={() => {
            app.letGo(agent.id);
            onDone(null);
          }}
        >
          Let {agent.name} go without a replacement
        </button>
      </div>
      <p className="muted small">
        {shared.length > 0 && `Without a replacement, ${shared.map((c) => c.name).join(", ")} ${shared.length === 1 ? "goes" : "go"} on without ${agent.name}. `}
        Chats stay, and you can bring {agent.name} back from the bottom of the Team page in this browser.
      </p>
    </div>
  );
}
