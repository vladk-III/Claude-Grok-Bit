import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { addSheet, appFromSheet, toCsv, answerPage, appPage, APP_IDEAS, buildRequest, planningFor, readyApp, widgetChoices, widgetTitle, withEdits, withPlanning, type MiniApp, type MiniAppStore, type PageColors, type PageReply } from "@crewbit/shared";
import { useEntries, type CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../shells/common";
import { Icon, Glyph } from "./Icon";
import { Finder } from "./DayTools";
import { Today } from "./Today";

/** The apps the user's agents built: open, change, keep or delete them. */
export function AppsView({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [idea, setIdea] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (nav.intent?.kind === "app") {
      setOpenId(nav.intent.id);
      nav.clearIntent();
    }
  }, [nav]);

  useEntries(app.appStore);
  const open = app.apps.find((a) => a.id === openId);
  if (open) return <OpenApp key={open.id} mini={open} store={app.appStore} nav={nav} onBack={() => setOpenId(null)} />;

  const build = (what: string) => {
    const text = buildRequest(what);
    if (!app.activeCrew) return nav.go("crews", { kind: "new-crew", draft: text });
    app.newConversation();
    nav.go("chat", { kind: "draft", text, send: true });
  };

  const addReady = (x: (typeof APP_IDEAS)[number]) => {
    const made = readyApp(x, app.apps.map((a) => a.name));
    void app.appStore.save(made).then(() => setOpenId(made.id));
  };

  const fromSheet = async (file: File) => {
    try {
      const got = await appFromSheet(app.appStore, file.name, await sheetText(file));
      setProblem(got.left ? `The first ${got.rows} rows are in ${got.app.name}; ${got.left} didn't fit.` : "");
      setOpenId(got.app.id);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="page">
      <Finder app={app} nav={nav} onOpen={setOpenId} />
      <Today app={app} nav={nav} onOpen={setOpenId} />
      {app.apps.length > 0 && (
        <div className="app-list" aria-label="Your apps" role="group">
          {app.apps.map((a) => (
            <button key={a.id} className="app-card" onClick={() => setOpenId(a.id)}>
              <span className="app-icon"><Glyph icon={a.icon} /></span>
              <span className="app-main">
                <strong>{a.name}</strong>
                <span className="muted small">{summary(a, app.appStore)}</span>
              </span>
              <Icon name="next" size={18} />
            </button>
          ))}
        </div>
      )}
      <div className="page-head">
        <p className="muted">Describe an app and your agents build it, with a place to store its data. Both stay on this device.</p>
      </div>
      <form
        className="app-idea"
        onSubmit={(e) => {
          e.preventDefault();
          if (idea.trim()) build(idea);
        }}
      >
        <input value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="An app that…" aria-label="What should the app do?" />
        <button className="btn primary" disabled={!idea.trim() || app.running}>
          Build
        </button>
      </form>
      <p className="muted">Or add a ready-made one. You and your agents can change it afterwards.</p>
      <div className="app-ideas">
        {APP_IDEAS.map((x) => (
          <button key={x.name} className="chip toggle" onClick={() => addReady(x)}>
            <Glyph icon={x.icon} /> {x.name}
          </button>
        ))}
      </div>
      <SheetButton title="Make one from a spreadsheet" onFile={(f) => void fromSheet(f)} />
      {problem && <p className="muted" role="status">{problem}</p>}
    </div>
  );
}

async function sheetText(file: File): Promise<string> {
  const text = await file.text();
  if (/\.(xlsx?|ods|numbers)$/i.test(file.name) || text.includes("\u0000")) throw new Error("Save it as CSV first: in Google Sheets, Excel or Numbers, choose Download, Export or Save as, then CSV.");
  return text;
}
function SheetButton({ title, onFile }: { title: string; onFile: (file: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn" onClick={() => ref.current?.click()}>
        {title}
      </button>
      <input
        ref={ref}
        type="file"
        hidden
        aria-label={title}
        accept=".csv,.tsv,.txt,text/csv"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // The same file can be picked again.
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}
const download = (name: string, type: string, text: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

function summary(a: MiniApp, store: MiniAppStore): string {
  const n = Object.values(store.dataOf(a.id).rows).reduce((sum, r) => sum + r.length, 0);
  return a.tables.length === 0 ? "No stored entries" : `${n} ${n === 1 ? "entry" : "entries"}`;
}

const VARS: [keyof PageColors, string][] = [["bg", "--bg"], ["panel", "--panel"], ["panel2", "--panel-2"], ["border", "--border"], ["text", "--text"], ["muted", "--muted"], ["accent", "--accent"], ["accentFill", "--accent-fill"], ["onAccent", "--on-accent"], ["danger", "--danger"]];
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const useDark = () =>
  useSyncExternalStore(
    (fn) => {
      darkQuery.addEventListener("change", fn);
      return () => darkQuery.removeEventListener("change", fn);
    },
    () => darkQuery.matches,
  );

function OpenApp({ mini, store, nav, onBack }: { mini: MiniApp; store: MiniAppStore; nav: Nav; onBack: () => void }) {
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState("");
  const change = (text: string) => nav.go("chat", { kind: "draft", text });

  const saveFile = () => {
    download(`${mini.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.html`, "text/html", appPage(mini, store.dataOf(mini.id), { standalone: true }));
  };

  return (
    <div className="app-open-view">
      <header className="app-head">
        <button className="icon-btn" aria-label="All apps" title="All apps" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2>
          <Glyph icon={mini.icon} /> {mini.name}
        </h2>
        <button className="btn small-btn" onClick={() => change(`Change ${mini.name}: `)}>
          Change in chat
        </button>
        <button className="btn small-btn" onClick={() => setEditing(!editing)}>
          {editing ? "Close" : "Edit"}
        </button>
      </header>
      {problem && !editing && (
        <div className="banner warn">
          Something in this app went wrong: {problem}{" "}
          <button className="btn small-btn" onClick={() => change(`Fix ${mini.name}. It reports this error: ${problem}`)}>
            Ask to fix it
          </button>
        </div>
      )}
      {!editing && !mini.help?.plain && planningFor(mini) && (
        <div className="banner">
          This list can also hold repeating tasks and a time to be reminded at (reminders show in the phone app). Your entries stay as they are.{" "}
          <button className="btn small-btn" onClick={() => void store.save(withPlanning(mini))}>
            Add them
          </button>{" "}
          <button className="btn small-btn" onClick={() => void store.setHelp(mini.id, { ...mini.help, plain: true })}>
            No thanks
          </button>
        </div>
      )}
      {editing ? (
        <EditApp
          mini={mini}
          store={store}
          onSave={(next) => {
            void store.save(next);
            setEditing(false);
          }}
          onUndo={() => {
            void store.undo(mini.id);
            setEditing(false);
          }}
          onSaveFile={saveFile}
          onDelete={() => {
            if (!confirm(`Delete "${mini.name}" and everything stored in it? This can't be undone.`)) return;
            void store.remove(mini.id);
            onBack();
          }}
        />
      ) : (
        <AppFrame key={mini.updatedAt} mini={mini} store={store} onProblem={setProblem} />
      )}
    </div>
  );
}

/** Runs the app's page shut off from the rest of Crewbit: no shared origin, no internet, only messages. */
function AppFrame({ mini, store, onProblem }: { mini: MiniApp; store: MiniAppStore; onProblem: (text: string) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const dark = useDark();
  const html = useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const colors = Object.fromEntries(VARS.map(([k, v]) => [k, css.getPropertyValue(v).trim()])) as unknown as PageColors;
    return appPage(mini, store.dataOf(mini.id), { colors, dark });
  }, [mini, store, dark]);
  useEffect(() => {
    onProblem("");
    const reply = (r: PageReply) => ref.current?.contentWindow?.postMessage(r, "*");
    const onMessage = (e: MessageEvent) => {
      if (e.source && e.source === ref.current?.contentWindow) void answerPage(store, mini.id, e.data, reply, onProblem);
    };
    window.addEventListener("message", onMessage);
    let sent = store.dataOf(mini.id);
    const stop = store.subscribe(() => {
      const data = store.dataOf(mini.id);
      if (data !== sent) reply({ crewbit: 1, type: "data", data: (sent = data) });
    });
    return () => {
      window.removeEventListener("message", onMessage);
      stop();
    };
  }, [mini.id, store, html]);
  return <iframe ref={ref} className="app-frame" title={mini.name} sandbox="allow-scripts allow-forms" srcDoc={html} />;
}

function EditApp({ mini, store, onSave, onUndo, onSaveFile, onDelete }: { mini: MiniApp; store: MiniAppStore; onSave(next: MiniApp): void; onUndo(): void; onSaveFile(): void; onDelete(): void }) {
  const [name, setName] = useState(mini.name);
  const [choices, setChoices] = useState(() => widgetChoices(mini));
  const [told, setTold] = useState("");
  const add = async (file: File) => {
    try {
      const got = await addSheet(store, mini.id, await sheetText(file));
      setTold([got.added === 1 ? "1 entry added." : `${got.added} entries added.`, got.skipped && `${got.skipped} were here already.`, got.ignored.length && `This app has no place for: ${got.ignored.join(", ")}.`].filter(Boolean).join(" "));
    } catch (err) {
      setTold(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="page">
      <label className="field">
        <span>Name</span>
        <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </label>
      <h3>What it shows</h3>
      <div className="app-parts">
        {choices.map((c, i) => (
          <label key={i}>
            <input type="checkbox" checked={c.on} onChange={() => setChoices(choices.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} />
            <span>{widgetTitle(c.widget)}</span>
            <span className="muted small">{PART[c.widget.kind]}</span>
          </label>
        ))}
      </div>
      <div className="actions">
        <button className="btn primary" disabled={!name.trim() || !choices.some((c) => c.on)} onClick={() => onSave(withEdits(mini, { name, widgets: choices.filter((c) => c.on).map((c) => c.widget) }))}>
          Save
        </button>
        {mini.previous && (
          <button className="btn" onClick={onUndo}>
            Undo last change
          </button>
        )}
        <button className="btn" title="One file with the app and its entries, to open in any browser" onClick={onSaveFile}>
          Save as web page
        </button>
        <button className="btn danger push" onClick={onDelete}>
          Delete
        </button>
      </div>
      {mini.tables.length > 0 && (
        <>
          <h3>Spreadsheets</h3>
          <div className="actions">
            <SheetButton title="Add entries from a spreadsheet" onFile={(f) => void add(f)} />
            {mini.tables.map((t) => (
              <button key={t.name} className="btn" onClick={() => download(`${(mini.tables.length > 1 ? `${mini.name} ${t.name}` : mini.name).replace(/[^\p{L}\p{N}]+/gu, "-")}.csv`, "text/csv", toCsv(t, store.dataOf(mini.id).rows[t.name] ?? []))}>
                {mini.tables.length > 1 ? `Save ${t.name} as a spreadsheet` : "Save as a spreadsheet"}
              </button>
            ))}
          </div>
          {told && <p className="muted" role="status">{told}</p>}
        </>
      )}
    </div>
  );
}

const PART = { form: "Form", list: "List", total: "Number", chart: "Chart", timer: "Timer", calc: "Calculator", page: "Page" } as const;
