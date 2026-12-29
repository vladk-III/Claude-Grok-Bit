// What helps through the day beside the list itself: finding anything the user kept, sorting out
// what's on their mind, the one thing to do now with a clock on it, and the week in numbers.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { askData, clockHere, endFocus, findAll, localDate, putTask, sortOut, startFocus, timeText, todoOf, type Added, type DayEvent, type Hit, type MiniAppStore, type NewEvent } from "@crewbit/shared";
import { useEntries, useFocus, useNext, useSplit, useWeek, type CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../shells/common";
import { useVoice } from "../voice";
import { AddedRows } from "./Today";

const NONE: DayEvent[] = [];
const KIND: Record<Hit["kind"], string> = { task: "Task", note: "Note", entry: "Entry", chat: "Chat", memory: "Memory" };
const long = (n: number) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ""}`);

/** Searches tasks, notes, entries, chats and memories on this device while the user types. */
export function Finder({ app, nav, onOpen }: { app: CrewbitState; nav: Nav; onOpen: (app: string) => void }) {
  const [text, setText] = useState("");
  const query = useDeferredValue(text.trim());
  const entries = useEntries(app.appStore);
  const hits = useMemo(() => (query.length < 2 ? null : findAll(query, { store: app.appStore, chats: app.conversations, memories: app.memories }, { typing: true, max: 12, room: 140 })), [query, app.apps, entries, app.conversations, app.memories]);
  const answer = useMemo(() => (query.length < 8 ? null : askData(query, app.appStore)), [query, app.apps, entries]);
  const open = (h: Hit) => {
    if (h.app) return onOpen(h.app);
    if (h.kind === "memory") return nav.go("settings");
    app.selectConversation(h.chat!);
    nav.go("chat");
  };
  return (
    <search className="finder">
      <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Find something, or ask about it" aria-label="Find anything you've kept" />
      {answer && (
        <button className="finder-answer" onClick={() => answer.app && onOpen(answer.app)}>
          <strong aria-live="polite">{answer.head}</strong>
          {answer.lines.map((l, i) => <span key={i} className="muted small">{l}</span>)}
        </button>
      )}
      {hits && (
        <div className="finder-hits">
          {hits.length === 0 && !answer && <p className="muted small">Nothing found on this device.</p>}
          {(answer ? hits.slice(0, 4) : hits).map((h, i) => (
            <button key={i} onClick={() => open(h)}>
              <span>{h.title}</span>
              <span className="muted small">{[KIND[h.kind], new Date(h.at).toLocaleDateString(undefined, { month: "short", day: "numeric" }), h.text.toLowerCase() !== h.title.toLowerCase() && h.text].filter(Boolean).join(" · ")}</span>
            </button>
          ))}
        </div>
      )}
    </search>
  );
}

const whenOf = (e: NewEvent) => [new Date(`${e.start.slice(0, 10)}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }), e.start.length > 10 && timeText(e.start.slice(11), clockHere()), e.place].filter(Boolean).join(" · ");

/** Everything at once, sorted into tasks, entries and notes. */
export function Dump({ app, onOpen, onClose }: { app: CrewbitState; onOpen: (app: string) => void; onClose: () => void }) {
  const store = app.appStore;
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");
  const [added, setAdded] = useState<Added[] | null>(null);
  const [events, setEvents] = useState<NewEvent[]>([]);
  const voice = useVoice(text, setText, setNote);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const sort = async () => {
    const said = text.trim();
    if (!said) return;
    voice.drop();
    setText("");
    setNote("");
    setStatus("Sorting it out");
    const control = (stop.current = new AbortController());
    const reader = app.homeReader(control.signal, setStatus);
    try {
      const got = await sortOut(said, store, reader ? { ask: reader.ask } : {});
      setAdded([...got.added, ...(got.note ? [got.note] : [])]);
      setEvents(got.events);
      if (got.already.length) setNote(`Already there: ${got.already.join(", ")}.`);
    } catch (err) {
      setNote(said.length > 700 ? "Your text is in your notes. Looking for what's to do in it didn't work." : `That didn't work: ${err instanceof Error ? err.message : String(err)}`);
      if (said.length <= 700) setText(said);
    } finally {
      stop.current = null;
      setStatus("");
    }
  };
  const take = async (e: NewEvent) => {
    const got = await putTask(store, { title: e.title, due: e.start.slice(0, 10), ...(e.start.length > 10 && { time: e.start.slice(11) }), ...(e.place && { notes: e.place }) }, true);
    setEvents((all) => all.filter((x) => x !== e));
    if (!got.already) setAdded((all) => [...(all ?? []), got]);
  };
  return (
    <div className="day-card">
      {status ? (
        <p className="muted" role="status">{status.replace(/…$/, "")}…</p>
      ) : added === null ? (
        <>
          <textarea autoFocus rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Everything at once: call mom tomorrow, dentist Friday 3pm, out of milk, an idea for the garden…" aria-label="What's on your mind" />
          {voice.state === "ask" && (
            <p className="small">
              This browser turns speech into text online. <button className="btn small-btn" onClick={() => void voice.agree()}>Use it online</button> <button className="btn small-btn" onClick={voice.drop}>Not now</button>
            </p>
          )}
          <div className="row">
            <button className="btn primary" disabled={!text.trim()} onClick={() => void sort()}>
              Sort it out
            </button>
            {voice.supported && (
              <button className="btn" onClick={() => (voice.state === "listening" ? voice.stop() : void voice.start())}>
                {voice.state === "listening" ? "Stop listening" : "Speak"}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <AddedRows store={store} added={added} onOpen={onOpen} by="Added" />
          {events.map((e) => (
            <div key={e.title + e.start} className="today-line">
              <span className="grow">
                {e.title}
                <span className="muted small block">{whenOf(e)}</span>
              </span>
              <button className="btn small-btn" onClick={() => void take(e)}>
                Add as a task
              </button>
            </div>
          ))}
          <div className="row">
            <button className="btn primary" onClick={onClose}>
              Done
            </button>
            <button className="btn" onClick={() => (setAdded(null), setEvents([]), setNote(""))}>
              Something else
            </button>
          </div>
        </>
      )}
      {note && <p className="muted small" role="status">{note}</p>}
    </div>
  );
}

/** The one thing to do now, and the clock while the user is on it. `asked`: they chose "What now?". */
export function FocusCard({ app, asked, onClose, onSaid, onOpen }: { app: CrewbitState; onOpen: (app: string) => void; asked: boolean; onClose: () => void; onSaid: (text: string) => void }) {
  const store = app.appStore;
  const { focus, minutes } = useFocus(store);
  const split = useSplit(app, onSaid);
  const [skip, setSkip] = useState<string[]>([]);
  const next = useNext(store, NONE, skip);
  if (focus) {
    const end = (done: boolean) => void endFocus(store, done).then((n) => (onSaid(done ? `Done${n ? ` in ${long(n)}` : ""}. The planner knows for next time.` : n ? `${long(n)} written down.` : "Stopped."), asked && onClose()));
    return (
      <div className="day-card">
        <p className="muted small">You're on it</p>
        <strong>{focus.title}</strong>
        <p className="focus-time">{minutes < 1 ? "Just started" : long(minutes)}</p>
        <div className="row">
          <button className="btn primary" onClick={() => end(true)}>
            Done
          </button>
          <button className="btn" onClick={() => end(false)}>
            Stop for now
          </button>
        </div>
      </div>
    );
  }
  if (!asked) return null;
  return (
    <div className="day-card">
      {next ? (
        <>
          <p className="muted small">{next.why}</p>
          <strong>{next.title}</strong>
          <p className="muted small">About {long(next.minutes)}</p>
          <div className="row">
            <button className="btn primary" onClick={() => void startFocus(store, next)}>
              Start
            </button>
            <button className="btn" onClick={() => setSkip((s) => [...s, next.row])}>
              Another one
            </button>
            {split.can && (
              <button className="btn" disabled={!!split.status} onClick={() => void split.start(next)}>
                Split it up
              </button>
            )}
          </div>
          {split.status && <p className="muted small" role="status">{split.status}…</p>}
          <AddedRows store={store} added={split.added} onOpen={onOpen} by="Step" />
        </>
      ) : (
        <>
          <p>{skip.length ? "That was all of them." : "Nothing is waiting for you right now."}</p>
          {skip.length > 0 && (
            <div className="row">
              <button className="btn" onClick={() => setSkip([])}>
                From the start
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** The last seven days: what got done, the apps' numbers, and what is left lying. */
export function WeekCard({ store, onAsk }: { store: MiniAppStore; onAsk: () => void }) {
  const w = useWeek(store);
  const most = Math.max(1, ...w.days.map((d) => d.done));
  const change = (l: (typeof w.late)[number], done: boolean) => {
    const table = store.get(l.app)?.tables.find((x) => x.name === l.table);
    const todo = table && todoOf(table);
    if (todo) void store.handle(l.app, { op: "update", table: l.table, row: l.row, values: done ? { [todo.tick.name]: true } : { [todo.due.name]: localDate() } });
  };
  const name = (day: string, weekday: "short" | "long") => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday });
  return (
    <div className="day-card">
      <strong>{w.done === 1 ? "1 task done in 7 days" : `${w.done} tasks done in 7 days`}</strong>
      {w.before > 0 && <p className="muted small">{w.before} the week before</p>}
      <div className="week-bars" role="img" aria-label={w.days.map((d) => `${name(d.day, "long")}: ${d.done}`).join(", ")}>
        {w.days.map((d) => (
          <div key={d.day} title={`${name(d.day, "long")}: ${d.done}`}>
            <span className="small">{d.done || ""}</span>
            <i className={d.done ? "" : "none"} style={{ height: d.done ? Math.max(6, (d.done / most) * 54) : 2 }} />
            <span className="muted small">{name(d.day, "short")}</span>
          </div>
        ))}
      </div>
      {w.facts.slice(0, 10).map((f) => (
        <div key={f.app + f.label} className="week-fact">
          <span>
            {f.label}
            {f.note && <span className="muted small block">{f.note.charAt(0).toUpperCase() + f.note.slice(1)}</span>}
          </span>
          <strong>{f.value}</strong>
        </div>
      ))}
      {w.late.length > 0 && <p className="muted small today-next">Left lying</p>}
      {w.late.slice(0, 5).map((l) => (
        <div key={l.row} className="week-fact late">
          <span>
            {l.title}
            <span className="small block">{l.days === 1 ? "1 day late" : `${l.days} days late`}</span>
          </span>
          <span className="row">
            <button className="btn small-btn" aria-label={`Move to today: ${l.title}`} onClick={() => change(l, false)}>
              Today
            </button>
            <button className="btn small-btn" aria-label={`Done: ${l.title}`} onClick={() => change(l, true)}>
              Done
            </button>
          </span>
        </div>
      ))}
      {w.late.length > 5 && <p className="muted small">and {w.late.length - 5} more</p>}
      <div className="row">
        <button className="btn" onClick={onAsk}>
          Ask an agent about it
        </button>
      </div>
    </div>
  );
}
