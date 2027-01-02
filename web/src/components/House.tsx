// The cards of the Den: a Thing with its model and three skill spots, a Kin as a room
// with its members in it, and the little shop that opens from a spot.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BRAIN_PROBLEMS, brainOf, cardLine, CREW_MODES, fitsSpot, hasSkill, isStepwise, knownBy, moodOf, skillList, skillsOf, spotsIn, swapSkill, withSkill, type Agent, type Brain, type Contact, type JobState, type Skill } from "@crewbit/shared";
import { useShelf, type CrewbitState } from "@crewbit/shared/react";
import { skills } from "../connectors/host";
import { downloadedModels } from "../local/runtime";
import type { Nav } from "../shells/common";
import { AgentIcon, Glyph, Icon, tint } from "./Icon";

export const useSkills = () => skillList(useShelf(skills));
export function brainHere(a: Agent, app: CrewbitState): Brain {
  const { problem, ...brain } = brainOf(a, app.providers, downloadedModels().map((m) => m.id));
  // With a server of your own, the keys are there.
  return problem && !(problem === "key" && app.runMode !== "direct") ? { ...brain, problem } : brain;
}
/** What to do about a Thing that can't answer yet. */
const fix = (a: Agent, brain: Brain, nav: Nav) => (brain.problem === "key" ? nav.go("settings") : nav.go("agents", { kind: "edit-agent", id: a.id }));
export const talkTo = (who: Contact, app: CrewbitState, nav: Nav) => {
  app.chatWith(who);
  nav.go("chat");
};
export const toneOf = (s: JobState) => (s === "needs" ? "warn" : s === "working" ? "accent" : s === "done" ? "ok" : "muted");
const moodIn = (s: JobState) => (s === "needs" || s === "working" ? moodOf(s) : undefined);

export function BrainLine({ brain, where }: { brain: Brain; where?: boolean }) {
  return (
    <span className={`brain ${brain.problem ? "warn" : ""}`} title={brain.problem ? BRAIN_PROBLEMS[brain.problem].text : `${brain.name}, ${brain.where}`}>
      <Icon name={brain.place === "online" ? "cloud" : brain.place === "computer" ? "computer" : "local"} size={15} />
      <span>{where ? (brain.problem && brain.problem !== "none" ? `${brain.name}: ${BRAIN_PROBLEMS[brain.problem].text.toLowerCase()}` : `${brain.name}${brain.where && `, ${brain.where}`}`) : brain.name}</span>
    </span>
  );
}

function Spot({ agent, skill, onPress }: { agent: Agent; skill: Skill | null; onPress: () => void }) {
  return (
    <button className={`spot ${skill ? "" : "free"}`} onClick={onPress} aria-label={skill ? `${skill.name}, a skill of ${agent.name}` : `Give ${agent.name} a skill`} title={skill ? skill.name : "Add a skill"}>
      {skill ? <Glyph icon={skill.icon} /> : <Icon name="plus" size={16} />}
    </button>
  );
}

/** A Thing. With `pick`, the whole card chooses it. */
export function ThingCard({ app, nav, who, pick, onOpen, onSpot }: { app: CrewbitState; nav: Nav; who: Contact; pick?: Pick; onOpen: () => void; onSpot: (skill: Skill | null) => void }) {
  const a = who.agent!;
  const all = useSkills();
  const line = cardLine(who, app);
  const { spots, more } = spotsIn(a, all);
  const brain = brainHere(a, app);
  const inside = (
    <>
      <span className="thing-stage" style={tint(a.color)}>
        <AgentIcon emoji={a.emoji} color={a.color} mood={moodIn(line.state)} />
        {pick && <Mark pick={pick} />}
      </span>
      <span className="thing-text">
        <strong className="title">{who.name}</strong>
        <span className={`thing-line ${toneOf(line.state)}`}>{line.text}</span>
        <BrainLine brain={brain} />
      </span>
    </>
  );
  if (pick)
    return (
      <button className={`thing ${pick.at >= 0 ? "picked" : ""}`} aria-pressed={pick.at >= 0} aria-label={who.name} onClick={pick.toggle}>
        {inside}
        <span className="spots" aria-hidden>
          {spots.map((s, i) => (
            <span key={i} className={`spot ${s ? "" : "free"}`}>{s && <Glyph icon={s.icon} />}</span>
          ))}
        </span>
      </button>
    );
  return (
    <article className="thing">
      <button className="thing-open" onClick={onOpen} aria-label={`Open ${who.name}`}>
        {inside}
      </button>
      <div className="spots" role="group" aria-label={`Skills of ${who.name}`}>
        {spots.map((s, i) => (
          <Spot key={s?.id ?? i} agent={a} skill={s} onPress={() => onSpot(s)} />
        ))}
        {more > 0 && (
          <button className="spot-more" onClick={onOpen} aria-label={`${more} more skills`}>
            +{more}
          </button>
        )}
      </div>
      {brain.problem ? (
        <button className="btn" onClick={() => fix(a, brain, nav)} aria-label={`${BRAIN_PROBLEMS[brain.problem].fix} for ${who.name}`}>
          {BRAIN_PROBLEMS[brain.problem].fix}
        </button>
      ) : (
        <button className="btn" onClick={() => talkTo(who, app, nav)} aria-label={`Talk to ${who.name}`}>
          Talk
        </button>
      )}
    </article>
  );
}

/** Whether a card is picked: with its place in the row, or a tick when the order doesn't matter. */
export interface Pick {
  at: number;
  toggle: () => void;
  tick?: boolean;
}
const Mark = ({ pick }: { pick: Pick }) => <span className="thing-pick">{pick.at < 0 ? !pick.tick && <Icon name="plus" size={16} /> : pick.tick ? <Icon name="check" size={16} /> : pick.at + 1}</span>;

/** The members of a Kin, side by side in their room. */
export function Room({ who, state = "empty", big }: { who: Contact; state?: JobState; big?: boolean }) {
  const shown = who.members.slice(0, big ? 8 : 5);
  return (
    <span className={`room ${big ? "big" : ""}`}>
      {shown.map((a) => (
        <span key={a.id} style={tint(a.color)}>
          <AgentIcon emoji={a.emoji} color={a.color} mood={moodIn(state)} />
        </span>
      ))}
    </span>
  );
}

export function KinCard({ app, who, pick, onOpen, onTalk }: { app: CrewbitState; who: Contact; pick?: Pick; onOpen: () => void; onTalk: () => void }) {
  const line = cardLine(who, app);
  const known = knownBy(who.members, useSkills());
  if (pick)
    return (
      <button className={`thing kin ${pick.at >= 0 ? "picked" : ""}`} aria-pressed={pick.at >= 0} aria-label={who.name} onClick={pick.toggle}>
        <Room who={who} state={line.state} />
        <Mark pick={pick} />
        <span className="thing-text">
          <strong className="title">{who.name}</strong>
          <span className={`thing-line ${toneOf(line.state)}`}>{line.text}</span>
        </span>
      </button>
    );
  return (
    <article className="thing kin">
      <button className="thing-open" onClick={onOpen} aria-label={`Open ${who.name}`}>
        <Room who={who} state={line.state} />
        <span className="thing-text">
          <strong className="title">{who.name}</strong>
          <span className={`thing-line ${toneOf(line.state)}`}>{line.text}</span>
        </span>
      </button>
      <div className="kin-foot">
        <span className="muted small kin-how">
          {CREW_MODES.find((m) => m.id === who.crew!.mode)?.label}
          <span className="kin-skills" aria-label={known.length ? `Together they know ${known.map((s) => s.name).join(", ")}` : "No skills yet"}>
            {known.slice(0, 5).map((s) => (
              <Glyph key={s.id} icon={s.icon} />
            ))}
          </span>
        </span>
        <button className="btn" onClick={onTalk} aria-label={`Talk to ${who.name}`}>
          Talk
        </button>
      </div>
    </article>
  );
}

/** What the picked ones become, at the foot of the Den. */
export function GatherBar({ agents, saves, onCancel, onDone }: { agents: Agent[]; saves: boolean; onCancel: () => void; onDone: () => void }) {
  return (
    <div className="gather" role="region" aria-label="Your Kin">
      <span className="gather-who">
        {agents.slice(0, 5).map((a) => (
          <span key={a.id} className="avatar" style={{ ...tint(a.color), width: 34, height: 34 }}>
            <AgentIcon emoji={a.emoji} color={a.color} />
          </span>
        ))}
        {agents.length < 2 && <span className="muted">{agents.length ? "And who else?" : "Pick two or more"}</span>}
      </span>
      <button className="btn" onClick={onCancel}>
        Cancel
      </button>
      <button className="btn primary" disabled={agents.length < 2} onClick={onDone}>
        {saves ? "Save" : "Next"}
      </button>
    </div>
  );
}

/** How many go, at the foot of the Den. */
export function DeleteBar({ count, onCancel, onDelete }: { count: number; onCancel: () => void; onDelete: () => void }) {
  return (
    <div className="gather" role="region" aria-label="Delete">
      <span className="gather-who">{count === 0 && <span className="muted">Tap who should go</span>}</span>
      <button className="btn" onClick={onCancel}>
        Cancel
      </button>
      <button className="btn primary" disabled={!count} onClick={onDelete}>
        Delete{count ? ` ${count}` : ""}
      </button>
    </div>
  );
}

/** What just went, with the way back. */
export function UndoBar({ text, onUndo, onClose }: { text: string; onUndo: () => void; onClose: () => void }) {
  return (
    <div className="gather" role="status">
      <span className="gather-who">{text}</span>
      <button className="btn primary" onClick={onUndo}>
        Undo
      </button>
      <button className="m-icon" aria-label="Close" onClick={onClose}>
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className="picker" aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="picker-in">
        <header>
          <h2>{title}</h2>
          <button className="m-icon" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

const SkillLine = ({ skill, children }: { skill: Skill; children?: ReactNode }) => (
  <>
    <span className="skill-icon">
      <Glyph icon={skill.icon} />
    </span>
    <span className="person-text">
      <strong>{skill.name}</strong>
      <span className="muted wrap">{children ?? skill.about}</span>
    </span>
  </>
);

/** One spot of a Thing: what could go in it, or what is there and what could take its place. */
export function SpotSheet({ app, nav, agent, skill, onClose }: { app: CrewbitState; nav: Nav; agent: Agent; skill: Skill | null; onClose: () => void }) {
  const all = useSkills();
  const provider = app.providers.find((p) => p.id === agent.provider);
  /** The one in the spot now; right after giving one that needs setting up, that one. */
  const [at, setAt] = useState(skill);
  const [swapping, setSwapping] = useState(false);
  const { fits, not } = fitsSpot(agent, all, provider, "web", at);
  const full = !at && skillsOf(agent, all).length >= 3;
  const online = !isStepwise(provider);
  const give = (s: Skill) => {
    app.saveAgent(swapSkill(agent, at, s));
    if (!s.setup) return onClose();
    setAt(s);
    setSwapping(false);
  };
  const offer = (label: string, list: Skill[]) =>
    list.length > 0 && (
      <div>
        <p className="muted small">{label}</p>
        {list.map((s) => (
          <button key={s.id} className="person" onClick={() => give(s)} aria-label={`Give ${s.name} to ${agent.name}`}>
            <SkillLine skill={s} />
            <Icon name="plus" size={18} />
          </button>
        ))}
      </div>
    );
  return (
    <Sheet title={at ? at.name : `A skill for ${agent.name}`} onClose={onClose}>
      {at && (
        <>
          <p>{at.about}</p>
          <p className="muted small">{at.sees}</p>
          <div className="job-acts">
            {at.setup && (
              <button className="btn primary" onClick={() => nav.go("settings", { kind: "connect" })}>
                Connect it in Settings
              </button>
            )}
            <button className="btn" aria-expanded={swapping} onClick={() => setSwapping(!swapping)}>
              Swap it
            </button>
            <button
              className="btn danger"
              onClick={() => {
                app.saveAgent(withSkill(agent, at, false));
                onClose();
              }}
            >
              Take it away
            </button>
          </div>
        </>
      )}
      {(!at || swapping) && (
        <>
          {fits.length === 0 && <p className="muted">{full ? `All of ${agent.name}'s spots are taken. Tap one to swap it.` : `There is nothing else that suits ${agent.name}.`}</p>}
          {offer("Look things up", fits.filter((s) => !s.personal))}
          {offer("Your own data", fits.filter((s) => s.personal))}
          {online && fits.some((s) => s.personal) && <p className="note">What {agent.name} reads of yours is sent to {provider?.name ?? "its provider"}.</p>}
          {not.length > 0 && !full && (
            <details className="former">
              <summary>Not for {agent.name} ({not.length})</summary>
              {not.map(({ skill: s, why }) => (
                <div key={s.id} className="person still">
                  <SkillLine skill={s}>{why}</SkillLine>
                </div>
              ))}
            </details>
          )}
          <button className="person new" onClick={() => nav.go("skills")}>
            <Icon name="store" /> See the whole store
          </button>
        </>
      )}
    </Sheet>
  );
}

/** A Thing has no room for a skill: which one goes? */
export function SwapSheet({ app, agent, skill, onClose }: { app: CrewbitState; agent: Agent; skill: Skill; onClose: () => void }) {
  const all = useSkills();
  return (
    <Sheet title={`Make room for ${skill.name}`} onClose={onClose}>
      <p className="muted">{agent.name}'s spots are taken. Which skill goes?</p>
      {all
        .filter((s) => hasSkill(agent, s.id))
        .map((s) => (
          <button
            key={s.id}
            className="person"
            aria-label={`Swap ${s.name} for ${skill.name}`}
            onClick={() => {
              app.saveAgent(swapSkill(agent, s, skill));
              onClose();
            }}
          >
            <SkillLine skill={s} />
          </button>
        ))}
    </Sheet>
  );
}

/** The card, large, on the page of a Thing. */
export function BigCard({ app, nav, who, onSpot }: { app: CrewbitState; nav: Nav; who: Contact; onSpot: (skill: Skill | null) => void }) {
  const a = who.agent!;
  const all = useSkills();
  const mine = skillsOf(a, all);
  const line = cardLine(who, app);
  const brain = brainHere(a, app);
  const edit = () => nav.go("agents", { kind: "edit-agent", id: a.id });
  return (
    <div className="big-card" style={{ "--thing": a.color } as CSSProperties}>
      <span className="thing-stage" style={tint(a.color)}>
        <AgentIcon emoji={a.emoji} color={a.color} mood={moodIn(line.state)} />
      </span>
      <div className="big-text">
        <h1>{who.name}</h1>
        <p className={toneOf(line.state)}>{line.text}</p>
        <button className="brain-btn" onClick={edit} aria-label={`Model: ${brain.name}. Change it`}>
          <BrainLine brain={brain} where />
        </button>
        <div className="big-spots" role="group" aria-label={`Skills of ${who.name}`}>
          {[...mine, ...Array.from({ length: Math.max(0, 3 - mine.length) }, () => null)].map((s, i) => (
            <button key={s?.id ?? i} className={`big-spot ${s ? "" : "free"}`} onClick={() => onSpot(s)} aria-label={s ? `${s.name}, a skill of ${who.name}` : `Give ${who.name} a skill`}>
              {s ? <Glyph icon={s.icon} /> : <Icon name="plus" size={20} />}
              <span>{s?.name ?? "Add a skill"}</span>
            </button>
          ))}
        </div>
        <button className="btn primary lg" onClick={() => (brain.problem ? fix(a, brain, nav) : talkTo(who, app, nav))}>
          {brain.problem ? BRAIN_PROBLEMS[brain.problem].fix : "Talk"}
        </button>
      </div>
    </div>
  );
}
