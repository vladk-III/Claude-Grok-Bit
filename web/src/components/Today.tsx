import { useState } from "react";
import { addTask, clockHere, draftDay, timeText, type DayDraft, type DayEvent, type DayLine, type Added, type MiniAppStore } from "@crewbit/shared";
import { tickHabit, useAdded, useDay, useDayExtras, type CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../shells/common";
import { DaySettings, DraftCard } from "./DayDraft";
import { Dump, FocusCard, WeekCard } from "./DayTools";
import { Icon } from "./Icon";

const NONE: DayEvent[] = [];
const dayName = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** The day over all lists. */
export function Today({ app, nav, onOpen }: { app: CrewbitState; nav: Nav; onOpen: (app: string) => void }) {
  const store = app.appStore;
  const [tool, setTool] = useState<"dump" | "now" | "week" | null>(null);
  const pick = (x: typeof tool) => setTool(tool === x ? null : x);
  const askWeek = () => {
    const text = "Review my week";
    if (!app.activeCrew) return nav.go("crews", { kind: "new-crew", draft: text });
    app.newConversation();
    nav.go("chat", { kind: "draft", text, send: true });
  };
  const [text, setText] = useState("");
  const [added, setAdded] = useState("");
  const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState<DayDraft | null>(null);
  const extras = useDayExtras(store);
  const lines = useDay(store, NONE);
  // Which list it is on only matters when there are several.
  const many = new Set(lines.flatMap((l) => l.task?.app ?? [])).size > 1;
  const now = lines.filter((l) => l.group !== "next");
  const next = lines.filter((l) => l.group === "next");
  const add = async () => {
    const said = text.trim();
    if (!said) return;
    setText("");
    try {
      const got = await addTask(store, said);
      if (got) setAdded(`Added “${got.title}” to ${got.appName}${got.detail ? `. ${got.detail.split("\n").join(" · ")}` : ""}`);
    } catch (err) {
      setText(said);
      setAdded(err instanceof Error ? err.message : String(err));
    }
  };
  // Here with the usual lengths; an agent in the chat estimates them itself.
  const plan = async () => {
    const got = await draftDay(store);
    setDraft(got?.slots.length ? got : null);
    setAdded(got?.slots.length ? "" : got ? "There's no free time left for your tasks. You can change your hours in the settings above." : "Nothing to plan: every task has its time already.");
  };
  return (
    <section className="today" aria-label="Today">
      <button className="step today-gear" aria-label="Day settings" aria-expanded={settings} onClick={() => setSettings(!settings)}>
        <Icon name="settings" size={18} />
      </button>
      <h3>Today</h3>
      <p className="muted small">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
      {settings && <DaySettings store={store} />}
      <form
        className="app-idea"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a task: call mom tomorrow at 3pm" aria-label="Add a task" />
        <button className="btn" disabled={!text.trim()}>
          Add
        </button>
      </form>
      {added && <p className="muted small" role="status">{added}</p>}
      <div className="day-tools">
        {([["dump", "Brain dump"], ["now", "What now?"], ["week", "My week"]] as const).map(([id, name]) => (
          <button key={id} className={`chip toggle${tool === id ? " on" : ""}`} aria-expanded={tool === id} onClick={() => pick(id)}>
            {name}
          </button>
        ))}
      </div>
      {tool === "dump" && <Dump app={app} onOpen={onOpen} onClose={() => setTool(null)} />}
      <FocusCard app={app} onOpen={onOpen} asked={tool === "now"} onClose={() => setTool(null)} onSaid={setAdded} />
      {tool === "week" && <WeekCard store={store} onAsk={askWeek} />}
      {now.length === 0 && <p className="muted">Nothing due today.</p>}
      {now.map((l) => <Line key={l.task!.row.id} line={l} many={many} store={store} onOpen={onOpen} />)}
      {extras.map((x) => (
        <div key={x.app + x.table + x.title} className={`today-line${x.done ? " done" : ""}`}>
          {x.kind === "habit" || x.kind === "touch" ? <input type="checkbox" checked={!!x.done} aria-label={`Done: ${x.title}`} onChange={() => void tickHabit(store, x)} /> : <span className="no-tick" />}
          <button onClick={() => onOpen(x.app)}>
            <span>{x.title}</span>
            <span className="small sub">{x.sub}</span>
          </button>
          <span className="muted small">{x.value}</span>
        </div>
      ))}
      {draft ? (
        <DraftCard key={draft.day + draft.slots.map((s) => s.row).join()} store={store} draft={draft} onClose={() => setDraft(null)} />
      ) : (
        lines.some((l) => l.group === "late" || (l.group === "today" && !l.time)) && (
          <button className="btn plan-day" onClick={() => void plan()}>
            Plan my day
          </button>
        )
      )}
      {next.length > 0 && <p className="muted small today-next">Next days</p>}
      {next.slice(0, 5).map((l) => <Line key={l.task!.row.id} line={l} many={many} store={store} onOpen={onOpen} />)}
    </section>
  );
}

function Line({ line: { group, day, time, task }, many, store, onOpen }: { line: DayLine; many: boolean; store: MiniAppStore; onOpen: (app: string) => void }) {
  if (!task) return null;
  const done = group === "done";
  const sub = [(group === "late" || group === "next") && dayName(day), task.priority, many && task.appName].filter(Boolean).join(" · ");
  return (
    <div className={`today-line${done ? " done" : ""}${group === "late" ? " late" : ""}`}>
      <input type="checkbox" checked={done} aria-label={`Done: ${task.title}`} onChange={() => void store.handle(task.app, { op: "update", table: task.table, row: task.row.id, values: { [task.tick]: !done }, at: Date.now() })} />
      <button onClick={() => onOpen(task.app)}>
        <span>{task.title}</span>
        <span className="small sub">{sub}</span>
      </button>
      <span className="muted small">{timeText(time, clockHere())}</span>
    </div>
  );
}

/** Under a message: what the agent put in the user's apps by itself, each with Undo. */
export function AddedRows({ store, added, onOpen, by = "Added by the agent" }: { store: MiniAppStore; added: Added[]; onOpen?: (app: string) => void; by?: string }) {
  const rows = useAdded(store, added);
  if (rows.length === 0) return null;
  return (
    <div className="added-rows">
      {rows.map(({ entry, title, detail }) => (
        <div key={entry.row} className="today-line">
          <button onClick={() => onOpen?.(entry.app)}>
            <span>{title}</span>
            <span className="small sub">{[by, detail].filter(Boolean).join(" · ")}</span>
          </button>
          <button className="btn small-btn undo" aria-label={`Undo: ${title}`} onClick={() => void store.handle(entry.app, { op: "remove", table: entry.table, row: entry.row })}>
            Undo
          </button>
        </div>
      ))}
    </div>
  );
}
