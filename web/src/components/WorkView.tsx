// What needs the user, what agents are working on and what is done, with a box to hand out more.
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ago, bestFirst, contactOf, moodOf, STARTERS, type Job } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../shells/common";
import { Icon } from "./Icon";
import { LookQuestion } from "./Looks";
import { Face, standingOf, stateColor, WhoPicker } from "./People";
import { PersonRow } from "./TeamView";

export function WorkView({ app, nav, phone, onTypingChange }: { app: CrewbitState; nav: Nav; phone?: boolean; onTypingChange?: (typing: boolean) => void }) {
  const { needs, working, next, done } = app.board;
  const [all, setAll] = useState(false);
  const [text, setText] = useState("");
  const [asChat, setAsChat] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const everyone = [...bestFirst(app.people.crews, (x) => standingOf(x, app)), ...bestFirst(app.people.agents, (x) => standingOf(x, app))];
  // Whoever had the last job, unless someone else is chosen.
  const last = useMemo(() => app.conversations.find((c) => c.messages.length > 0), [app.conversations]);
  const usual = contactOf(app.crews.find((c) => c.id === last?.crewId) ?? app.crews[0], app.agents);
  const who = everyone.find((x) => x.key === picked) ?? (usual?.members.length ? usual : null);

  const open = (id: string) => {
    app.selectConversation(id);
    nav.go("chat");
  };
  const start = () => {
    if (!text.trim()) return;
    // Nobody to do it yet: set that up first. The text comes back in the chat box.
    if (!who) return nav.go("crews", { kind: "new-crew", draft: text });
    setText("");
    if (asChat) {
      app.chatWith(who);
      return nav.go("chat", { kind: "draft", text, send: true });
    }
    void app.startJob(who, text);
  };
  const quiet = needs.length + working.length + next.length + done.length === 0;
  const shown = all ? done.slice(0, 40) : done.slice(0, phone ? 4 : 8);
  const cards = (list: Job[]) => list.map((j) => <JobCard key={j.chat.id} job={j} app={app} onOpen={open} phone={phone} />);

  return (
    <div className="work">
      <div className="work-scroll">
        {phone ? (
          <div className="faces">
            {everyone.map((x) => (
              <PersonRow key={x.key} app={app} who={x} small onOpen={() => nav.go("team", { kind: "member", key: x.key })} />
            ))}
          </div>
        ) : (
          <h1>Work</h1>
        )}
        <LookQuestion />
        {app.error && (
          <div className="banner error" onClick={app.clearError}>
            {app.error} <span className="small">(dismiss)</span>
          </div>
        )}
        {quiet && (
          <div className="work-quiet">
            <h2>{who ? `What should ${who.name} do?` : "What needs doing?"}</h2>
            <p className="muted">Jobs you give show up here: what needs you, what's being worked on and what's done. Chats stay with the agent they're with.</p>
            {STARTERS.map((s) => (
              <button key={s} className="person new" onClick={() => setText(s)}>
                <Icon name="plus" size={18} /> {s}
              </button>
            ))}
          </div>
        )}
        <div className={phone ? "" : "work-cols"}>
          {!quiet && (
            <div className={phone ? "" : "board"}>
              <Column label="Needs you" n={needs.length} keep={!phone}>
                {cards(needs)}
              </Column>
              <Column label="Working" n={working.length + next.length} keep={!phone}>
                {cards([...working, ...next])}
              </Column>
              <Column label="Done" n={done.length} keep={!phone}>
                {cards(shown)}
                {done.length > shown.length && !all && (
                  <button className="btn" onClick={() => setAll(true)}>
                    Show all {done.length}
                  </button>
                )}
              </Column>
            </div>
          )}
          {!phone && !quiet && everyone.length > 0 && (
            <aside className="work-team">
              <h2>Team</h2>
              {everyone.map((x) => (
                <PersonRow key={x.key} app={app} who={x} onOpen={() => nav.go("team", { kind: "member", key: x.key })} />
              ))}
            </aside>
          )}
        </div>
      </div>

      <form
        className="ask"
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
      >
        <div className="ask-top">
          <button type="button" className="ask-who" onClick={() => setPicking(true)} aria-label={who ? `For ${who.name}. Choose someone else` : "Choose who does it"}>
            {who && <Face who={who} size={28} />}
            <strong>{who?.name ?? "Choose who"}</strong>
            <Icon name="choose" size={16} />
          </button>
          <div className="seg" role="radiogroup" aria-label="Job or chat">
            {([false, true] as const).map((c) => (
              <button type="button" key={String(c)} role="radio" aria-checked={asChat === c} className={asChat === c ? "active" : ""} onClick={() => setAsChat(c)}>
                {c ? "Chat" : "Job"}
              </button>
            ))}
          </div>
        </div>
        <div className="composer">
          <div className="composer-box">
            <textarea
              rows={1}
              value={text}
              aria-label={asChat ? "Your message" : "The job"}
              placeholder={asChat ? "Say something…" : who?.crew?.mode === "director" ? `A big job, up to ${who.crew.hours ?? 3} hours…` : "Give a job…"}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => onTypingChange?.(true)}
              onBlur={() => onTypingChange?.(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  start();
                }
              }}
            />
          </div>
          {/* Keeps the box focused until the tap is done, or the button moves away with the keyboard. */}
          <button type="submit" className="btn primary send" aria-label="Send" title="Send" disabled={!text.trim()} onMouseDown={(e) => e.preventDefault()}>
            <Icon name="send" />
          </button>
        </div>
      </form>
      {picking && (
        <WhoPicker
          app={app}
          onClose={() => setPicking(false)}
          onPick={(x) => {
            setPicked(x.key);
            setPicking(false);
          }}
          onNew={(kind) => nav.go(kind === "agent" ? "agents" : "crews", { kind: kind === "agent" ? "new-agent" : "new-crew" })}
        />
      )}
    </div>
  );
}

function Column({ label, n, keep, children }: { label: string; n: number; keep: boolean; children: ReactNode }) {
  if (!n && !keep) return null;
  return (
    <section className="column">
      <h2>
        {label} <span className="muted">{n}</span>
      </h2>
      {children}
    </section>
  );
}

function JobCard({ job, app, onOpen, phone }: { phone?: boolean; job: Job; app: CrewbitState; onOpen: (id: string) => void }) {
  const { chat, state, fresh } = job;
  const who = contactOf(app.crews.find((c) => c.id === chat.crewId), app.agents);
  const approval = app.approvals.find((a) => a.conversationId === chat.id);
  const action = (icon: "check" | "close" | "stop", label: string, run: () => void) => (
    <button className="job-x" aria-label={`${label}: ${chat.title}`} title={label} onClick={run}>
      <Icon name={icon} size={18} fill={icon === "stop"} />
    </button>
  );
  return (
    <article className={`job ${state}`} style={{ "--mark": stateColor(state, fresh) } as CSSProperties}>
      <div className="job-top">
        {who && phone && <Face who={who} size={36} mood={moodOf(state)} />}
        <button className="job-main" onClick={() => onOpen(chat.id)}>
          <strong>{chat.title}</strong>
          <span className="job-line">{job.line}</span>
          <span className="job-meta muted small">
            {who && !phone && <Face who={who} size={22} mood={moodOf(state)} />}
            <span>
            {fresh && <b className="ok">New · </b>}
            {who ? `${who.name} · ` : ""}
            {ago(chat.updatedAt)}
            </span>
          </span>
        </button>
        {(state === "done" || (state === "needs" && !approval)) &&
          action(state === "done" ? "check" : "close", "Take off the board", () => (chat.waiting && !chat.messages.length ? app.deleteConversation(chat.id) : app.putAway(chat.id)))}
        {state === "working" && action("stop", "Stop", () => app.stop(chat.id))}
        {state === "next" && action("close", "Cancel", () => app.cancelWaiting(chat.id))}
      </div>
      {approval && (
        <>
          <pre>{approval.detail}</pre>
          <div className="job-acts">
            <button className="btn primary" onClick={() => app.answerApproval(approval.id, "allow")}>
              Allow
            </button>
            <button className="btn" onClick={() => app.answerApproval(approval.id, "deny")}>
              Don't allow
            </button>
          </div>
        </>
      )}
      {state === "needs" && chat.waiting && (
        <div className="job-acts">
          <button className="btn primary" onClick={() => app.startWaiting(chat.id)}>
            Start it
          </button>
        </div>
      )}
    </article>
  );
}
