import { useState } from "react";
import { addTask, clockHere, timeText, type DayEvent, type DayLine, type MiniAppStore } from "@crewbit/shared";
import { useDay } from "@crewbit/shared/react";

const NONE: DayEvent[] = [];
const dayName = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** The day over all lists. */
export function Today({ store, onOpen }: { store: MiniAppStore; onOpen: (app: string) => void }) {
  const [text, setText] = useState("");
  const [added, setAdded] = useState("");
  const lines = useDay(store, NONE);
  const now = lines.filter((l) => l.group !== "next");
  const next = lines.filter((l) => l.group === "next");
  const add = async () => {
    const said = text.trim();
    if (!said) return;
    setText("");
    try {
      const got = await addTask(store, said);
      if (got) setAdded(`Added to ${got.app.name}: ${got.text.split("\n").join(" · ")}`);
    } catch (err) {
      setText(said);
      setAdded(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <section className="today" aria-label="Today">
      <h3>Today</h3>
      <p className="muted small">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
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
      {now.length === 0 && <p className="muted">Nothing due today.</p>}
      {now.map((l) => <Line key={l.task!.row.id} line={l} store={store} onOpen={onOpen} />)}
      {next.length > 0 && <p className="muted small today-next">Next days</p>}
      {next.slice(0, 5).map((l) => <Line key={l.task!.row.id} line={l} store={store} onOpen={onOpen} />)}
    </section>
  );
}

function Line({ line: { group, day, time, task }, store, onOpen }: { line: DayLine; store: MiniAppStore; onOpen: (app: string) => void }) {
  if (!task) return null;
  const done = group === "done";
  const sub = [(group === "late" || group === "next") && dayName(day), task.priority, task.appName].filter(Boolean).join(" · ");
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
