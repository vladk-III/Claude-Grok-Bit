// Memory: the "remember this?" card in chats, and the list under Settings.
import { useState } from "react";
import { MEMORY_LABEL, looksSecret, newMemory, type Memory, type MemoryAsk, type MemoryKind } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { Glyph } from "./Icon";

export function MemoryCard({ app }: { app: CrewbitState }) {
  const { suggestion, remembered } = app;
  if (remembered) {
    return (
      <div className="memory-card" role="status">
        <span>
          <Glyph icon={MEMORY_LABEL[remembered.kind].icon} /> {remembered.kind === "format" ? "Layout saved for requests like" : "Remembered"}: “{remembered.text}”
        </span>
        <NotTold app={app} />
        <div className="actions">
          <button className="btn small-btn" onClick={() => app.dismissRemembered(false)}>
            OK
          </button>
          <button className="btn small-btn" onClick={() => app.dismissRemembered(true)}>
            Undo
          </button>
        </div>
      </div>
    );
  }
  return suggestion ? <Suggestion key={suggestion.id} app={app} suggestion={suggestion} /> : null;
}

function NotTold({ app }: { app: CrewbitState }) {
  return app.memoryUsed ? null : <span className="muted small">The saved note stays on this device. This chat's model is online: it sees what you write here, but not your memories.</span>;
}

function Suggestion({ app, suggestion }: { app: CrewbitState; suggestion: NonNullable<CrewbitState["suggestion"]> }) {
  const [text, setText] = useState(suggestion.text);
  const [editing, setEditing] = useState(false);
  const label = MEMORY_LABEL[suggestion.kind];
  const old = app.memories.find((m) => m.id === suggestion.replaces);
  return (
    <div className="memory-card" role="group" aria-label={label.ask}>
      <strong>
        <Glyph icon={label.icon} /> {label.ask}
      </strong>
      {editing ? <input value={text} maxLength={300} autoFocus aria-label="What to remember" onChange={(e) => setText(e.target.value)} /> : <span>“{text}”</span>}
      {old && <span className="muted small">Replaces: “{old.text}”</span>}
      {suggestion.outline && (
        <details className="small">
          <summary>See the layout</summary>
          <pre>{suggestion.outline}</pre>
        </details>
      )}
      <NotTold app={app} />
      <div className="actions">
        <button className="btn primary small-btn" disabled={!text.trim() || looksSecret(text)} onClick={() => app.answerSuggestion(suggestion.id, text)}>
          Remember
        </button>
        {!editing && (
          <button className="btn small-btn" onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
        <button className="btn small-btn" onClick={() => app.answerSuggestion(suggestion.id, null)}>
          No thanks
        </button>
      </div>
    </div>
  );
}

const ASK: [MemoryAsk, string][] = [
  ["often", "Often"],
  ["sometimes", "Now and then"],
  ["off", "Never"],
];
const KINDS: MemoryKind[] = ["fact", "style", "format"];

export function MemorySection({ app }: { app: CrewbitState }) {
  const [adding, setAdding] = useState("");
  const [kind, setKind] = useState<MemoryKind>("fact");
  const add = () => {
    app.saveMemory(newMemory({ kind, text: adding }));
    setAdding("");
  };
  return (
    <section className="section" id="memory">
      <h3>Memory</h3>
      <p className="muted small">
        Say “remember that…” in a chat, or say yes when Crewbit asks. Memories stay on this device: they are never synced to GitHub. Don't put passwords here.
      </p>
      <div>
        <p className="small">Who can use them:</p>
        <div className="who">
          {[false, true].map((online) => (
            <button key={String(online)} className={`chip toggle ${app.memoryOnline === online ? "on" : ""}`} aria-pressed={app.memoryOnline === online} onClick={() => app.setMemoryOnline(online)}>
              {online ? "Online agents too" : "Only my own devices"}
            </button>
          ))}
        </div>
        <p className={app.memoryOnline ? "note warn" : "muted small"}>
          {app.memoryOnline
            ? "Memories are also sent to the online AI provider of whichever agent you talk to."
            : "Only agents running on your own devices use them: on-device models, your phone cluster, or a computer on your own network. A crew with an online agent (like Claude) isn't told."}
        </p>
      </div>
      <div>
        <p className="small">Ask me whether to remember things:</p>
        <div className="who">
          {ASK.map(([id, name]) => (
            <button key={id} className={`chip toggle ${app.memoryAsk === id ? "on" : ""}`} aria-pressed={app.memoryAsk === id} onClick={() => app.setMemoryAsk(id)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      {KINDS.map((k) => {
        const list = app.memories.filter((m) => m.kind === k);
        return list.length === 0 ? null : (
          <div key={k}>
            <strong>
              <Glyph icon={MEMORY_LABEL[k].icon} /> {MEMORY_LABEL[k].name}
            </strong>
            {list.map((m) => (
              <Item key={m.id} app={app} memory={m} />
            ))}
          </div>
        );
      })}
      {app.memories.length === 0 && <p className="muted">Nothing remembered yet.</p>}
      <form
        className="inline memory-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)}>
          <option value="fact">About me</option>
          <option value="style">How I like answers</option>
        </select>
        <input value={adding} maxLength={300} aria-label="New memory" placeholder={kind === "fact" ? "I live in Porto" : "Keep answers short"} onChange={(e) => setAdding(e.target.value)} />
        <button className="btn" disabled={!adding.trim() || looksSecret(adding)}>
          Add
        </button>
      </form>
      {looksSecret(adding) && <p className="note warn">That looks like a password or card number, so it can't be saved here.</p>}
      {app.memories.length > 0 && (
        <div className="actions">
          <button className="btn danger" onClick={() => confirm("Forget everything? This can't be undone.") && app.clearMemories()}>
            Forget everything
          </button>
        </div>
      )}
    </section>
  );
}

function Item({ app, memory }: { app: CrewbitState; memory: Memory }) {
  const [text, setText] = useState<string | null>(null);
  if (text !== null) {
    return (
      <form
        className="provider-row"
        onSubmit={(e) => {
          e.preventDefault();
          app.saveMemory({ ...memory, text: text.trim() });
          setText(null);
        }}
      >
        <input className="grow" value={text} maxLength={300} autoFocus aria-label="Edit memory" onChange={(e) => setText(e.target.value)} />
        <button className="btn" disabled={!text.trim() || looksSecret(text)}>
          Save
        </button>
      </form>
    );
  }
  return (
    <div className="provider-row">
      <span>
        {memory.kind === "format" && <span className="muted small">For requests like: </span>}
        {memory.text}
        {memory.outline && (
          <details className="small muted">
            <summary>Layout</summary>
            <pre>{memory.outline}</pre>
          </details>
        )}
      </span>
      <span className="inline">
        <button className="btn" onClick={() => setText(memory.text)}>
          Edit
        </button>
        <button className="icon-btn" aria-label={`Forget ${memory.text}`} onClick={() => app.deleteMemory(memory.id)}>
          ×
        </button>
      </span>
    </div>
  );
}
