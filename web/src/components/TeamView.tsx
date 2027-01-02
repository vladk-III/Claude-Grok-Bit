// The Den: everyone who works for the user. Here you talk to one, put a few together as
// a Kin and hand out skills. Behind each card: how they do, their chats, and who has to go.
import { useEffect, useState, type ReactNode } from "react";
import { ago, bestFirst, chatsWith, COMPLAINTS, CREW_MODES, goneText, HOUSE, isSolo, jobOf, lineOf, newId, placesOf, replacement, standing, standingText, type Agent, type Contact, type Picked, type Skill, type Staff } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../shells/common";
import { BigCard, DeleteBar, GatherBar, KinCard, Room, SpotSheet, talkTo, ThingCard, toneOf, UndoBar } from "./House";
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
  /** The ones picked for a new Kin, in order, or for the Kin that is being changed. */
  const [gather, setGather] = useState<{ ids: string[]; crewId?: string } | null>(nav.intent?.kind === "gather" ? { ids: nav.intent.agentIds, crewId: nav.intent.crewId } : null);
  const [spot, setSpot] = useState<{ agentId: string; skill: Skill | null } | null>(null);
  /** Everyone picked to go, by key; null when nothing is being deleted. */
  const [going, setGoing] = useState<string[] | null>(null);
  const [gone, setGone] = useState<{ was: Staff; ids: Picked; text: string } | null>(null);
  const remove = (keys: string[]) => {
    const ids = { agents: app.people.agents.filter((x) => keys.includes(x.key)).map((x) => x.agent!.id), crews: app.people.crews.filter((x) => keys.includes(x.key)).map((x) => x.crew!.id) };
    setGone({ was: { agents: app.agents, crews: app.crews, former: app.former }, ids, text: goneText(app, ids) });
    app.removeAll(ids);
    setGoing(null);
    setOpen(null);
  };
  useEffect(() => {
    if (nav.intent?.kind === "member") {
      setOpen(nav.intent.key);
      setLeaving(null);
      setGather(null);
      nav.clearIntent();
    } else if (nav.intent?.kind === "gather") {
      setGather({ ids: nav.intent.agentIds, crewId: nav.intent.crewId });
      nav.clearIntent();
    }
  }, [nav]);
  const spotted = app.agents.find((a) => a.id === spot?.agentId);
  const sheet = spot && spotted && <SpotSheet app={app} nav={nav} agent={spotted} skill={spot.skill} onClose={() => setSpot(null)} />;
  const thing = (x: Contact) => (
    <ThingCard key={x.key} app={app} nav={nav} who={x} onOpen={() => setOpen(x.key)} onSpot={(skill) => setSpot({ agentId: x.agent!.id, skill })} />
  );

  const best = (people: Contact[]) => bestFirst(people, (x) => standingOf(x, app));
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
  if (gather) {
    const crew = app.crews.find((c) => c.id === gather.crewId);
    const picked = gather.ids.flatMap((id) => app.agents.find((a) => a.id === id) ?? []);
    const toggle = (id: string) => setGather((g) => g && { ...g, ids: g.ids.includes(id) ? g.ids.filter((x) => x !== id) : [...g.ids, id] });
    return (
      <div className="page team">
        <div>
          <h1>{crew ? `Who's in ${crew.name}?` : "Who works together?"}</h1>
          <p className="muted">Tap them in the order they take their turn.</p>
        </div>
        {!crew && (
          <button className="person new" onClick={() => nav.go("crews", { kind: "new-crew" })}>
            <Icon name="crews" /> Start from an idea instead
          </button>
        )}
        <div className="things">
          {best(app.people.agents).map((x) => (
            <ThingCard key={x.key} app={app} nav={nav} who={x} pick={{ at: gather.ids.indexOf(x.agent!.id), toggle: () => toggle(x.agent!.id) }} onOpen={() => {}} onSpot={() => {}} />
          ))}
        </div>
        <GatherBar
          agents={picked}
          saves={!!crew}
          onCancel={() => setGather(null)}
          onDone={() => {
            const agentIds = picked.map((a) => a.id);
            if (!crew) return nav.go("crews", { kind: "new-crew", agentIds });
            app.saveCrew({ ...crew, agentIds });
            setGather(null);
          }}
        />
      </div>
    );
  }
  if (going) {
    const pick = (x: Contact) => ({ at: going.indexOf(x.key), tick: true, toggle: () => setGoing(going.includes(x.key) ? going.filter((k) => k !== x.key) : [...going, x.key]) });
    return (
      <div className="page team">
        <div>
          <h1>Who should go?</h1>
          <p className="muted">Tap the Things and Kins to delete. Your chats stay.</p>
        </div>
        <div className="things">
          {best(app.people.agents).map((x) => (
            <ThingCard key={x.key} app={app} nav={nav} who={x} pick={pick(x)} onOpen={() => {}} onSpot={() => {}} />
          ))}
        </div>
        <div className="kins">
          {best(app.people.crews).map((x) => (
            <KinCard key={x.key} app={app} who={x} pick={pick(x)} onOpen={() => {}} onTalk={() => {}} />
          ))}
        </div>
        <DeleteBar count={going.length} onCancel={() => setGoing(null)} onDelete={() => remove(going)} />
      </div>
    );
  }
  const who = [...app.people.crews, ...app.people.agents].find((x) => x.key === open);
  if (who)
    return (
      <>
        <Member app={app} nav={nav} who={who} thing={thing} onBack={() => setOpen(null)} onDelete={() => remove([who.key])} onLetGo={setLeaving} onSpot={(skill) => setSpot({ agentId: who.agent!.id, skill })} onGather={setGather} />
        {sheet}
      </>
    );

  return (
    <div className="page team">
      <div className="page-head">
        <h1>{HOUSE.title}</h1>
        <div className="team-new">
          <button className="btn" onClick={() => nav.go("agents", { kind: "new-agent" })}>
            New Thing
          </button>
          {app.agents.length > 1 && (
            <button className="btn" onClick={() => setGather({ ids: [] })}>
              New Kin
            </button>
          )}
          {app.agents.length + app.people.crews.length > 0 && (
            <button className="m-icon" aria-label="Delete Things or Kins" title="Delete Things or Kins" onClick={() => setGoing([])}>
              <Icon name="trash" />
            </button>
          )}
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
      <section>
        <h2>Things</h2>
        {!app.agents.length && <p className="muted">A Thing is a helper with one job. Make your first one.</p>}
        <div className="things">{best(app.people.agents).map(thing)}</div>
      </section>
      {app.agents.length > 1 && (
        <section>
          <h2>Kins</h2>
          <div className="kins">
            {best(app.people.crews).map((x) => (
              <KinCard key={x.key} app={app} who={x} onOpen={() => setOpen(x.key)} onTalk={() => talkTo(x, app, nav)} />
            ))}
            <button className="thing kin-new" onClick={() => setGather({ ids: [] })}>
              <Icon name="plus" size={22} />
              <span>
                <strong>Put a Kin together</strong>
                <span className="muted">A few Things that work on your question as a team</span>
              </span>
            </button>
          </div>
        </section>
      )}
      {sheet}
      {app.former.length > 0 && (
        <details className="former">
          <summary>Deleted ({app.former.length})</summary>
          {app.former.map((a) => (
            <div key={a.id} className="person">
              <AgentFace agent={a} />
              <span className="person-text">
                <strong>{a.name}</strong>
                <span className="muted">
                  {standingText(standing(a))}, deleted {ago(a.gone.at)}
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
      {gone && (
        <UndoBar
          text={gone.text}
          onUndo={() => {
            app.putBack(gone.was, gone.ids);
            setGone(null);
          }}
          onClose={() => setGone(null)}
        />
      )}
    </div>
  );
}

/** One agent or crew: how they do, and every chat with them. */
function Member({ app, nav, who, thing, onBack, onDelete, onLetGo, onSpot, onGather }: { app: CrewbitState; nav: Nav; who: Contact; thing: (x: Contact) => ReactNode; onBack: () => void; onDelete: () => void; onLetGo: (id: string) => void; onSpot: (skill: Skill | null) => void; onGather: (g: { ids: string[]; crewId?: string }) => void }) {
  const s = standingOf(who, app);
  const chats = chatsWith(who, app);
  const crews = who.agent ? placesOf(who.agent.id, app.crews).filter((c) => !isSolo(c)) : [];
  const line = lineOf(who, app);
  return (
    <div className="page team">
      <div className="member-bar">
        <button className="m-icon" aria-label="Back to the Den" onClick={onBack}>
          <Icon name="back" />
        </button>
        <span className="member-acts">
          <button className="m-icon" aria-label={`Delete ${who.name}`} title="Delete" onClick={onDelete}>
            <Icon name="trash" />
          </button>
          <button className="btn" onClick={() => (who.agent ? nav.go("agents", { kind: "edit-agent", id: who.agent.id }) : nav.go("crews", { kind: "edit-crew", id: who.crew!.id }))}>
            Edit
          </button>
        </span>
      </div>
      {who.agent ? (
        <BigCard app={app} nav={nav} who={who} onSpot={onSpot} />
      ) : (
        <div className="big-card kin">
          <Room who={who} state={line.state} big />
          <div className="big-text">
            <h1>{who.name}</h1>
            <p className={toneOf(line.state)}>{line.text}</p>
            <p className="muted small">{CREW_MODES.find((m) => m.id === who.crew!.mode)?.help}</p>
            <div className="job-acts">
              <button className="btn primary lg" onClick={() => talkTo(who, app, nav)}>
                Talk
              </button>
              <button className="btn lg" onClick={() => onGather({ ids: who.crew!.agentIds, crewId: who.crew!.id })}>
                Change who's in it
              </button>
            </div>
          </div>
        </div>
      )}
      {who.crew && (
        <section>
          <h2>Who's in it</h2>
          <div className="things">{who.members.flatMap((m) => app.people.agents.filter((x) => x.agent!.id === m.id)).map(thing)}</div>
        </section>
      )}
      <div className="job">
        <strong>{standingText(s)}</strong>
        <Record s={s} wide />
        <span className="muted small">
          {s.of === 0 ? "Rate answers with the thumbs under them. The last ten count." : "From your thumbs under the last ten answers."}
        </span>
      </div>
      {who.agent && app.agents.length > 1 && (
        <div className="job-acts">
          <span className="muted">{crews.length ? `In ${crews.map((c) => c.name).join(", ")}` : "Works alone so far"}</span>
          <button className="btn" onClick={() => onGather({ ids: [who.agent!.id] })}>
            Put in a Kin
          </button>
        </div>
      )}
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
      {who.agent && s.of > 0 && (
        <div>
          <button className="btn" onClick={() => onLetGo(who.agent!.id)}>
            Replace with a better one
          </button>
        </div>
      )}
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
      <h1>Replace {agent.name}?</h1>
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
          Delete {agent.name} without a replacement
        </button>
      </div>
      <p className="muted small">
        {shared.length > 0 && `Without a replacement, ${shared.map((c) => c.name).join(", ")} ${shared.length === 1 ? "goes" : "go"} on without ${agent.name}. `}
        Chats stay, and you can bring {agent.name} back from the bottom of the Den, in this browser.
      </p>
    </div>
  );
}
