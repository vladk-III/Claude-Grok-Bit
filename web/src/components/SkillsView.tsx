// The skill store: what Things can learn, who knows it, and making your own.
import { useState, type ReactNode } from "react";
import { hasSkill, newId, readSkill, SEARCH_SERVICES, shareSkill, skillList, SPOTS, skillsOf, trySearch, whoCould, withSkill, worksOn, type Agent, type Recipe, type Skill } from "@crewbit/shared";
import { newRecipe, useShelf, useSkillDraft, useTry, type CrewbitState } from "@crewbit/shared/react";
import { skills } from "../connectors/host";
import { loadResearchConfig, saveResearchConfig, webFetch } from "../connectors/research";
import type { Nav } from "../shells/common";
import { Glyph, Icon, IconPicker } from "./Icon";
import Markdown from "react-markdown";
import { SwapSheet } from "./House";
import { AgentFace } from "./People";

const Back = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <div className="member-bar">
    <button className="m-icon" aria-label={`Back to ${label}`} onClick={onClick}>
      <Icon name="back" size={22} />
    </button>
  </div>
);

export function SkillsView({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const all = skillList(useShelf(skills)).filter((s) => worksOn(s, "web"));
  const [open, setOpen] = useState<string | null>(null);
  const [making, setMaking] = useState<Recipe | null>(null);
  const [pasting, setPasting] = useState(false);

  if (making) {
    return (
      <MakeSkill
        initial={making}
        onDone={(saved) => {
          setMaking(null);
          if (saved) setOpen(saved.id);
        }}
      />
    );
  }
  const skill = all.find((s) => s.id === open);
  if (skill) return <SkillPage app={app} nav={nav} skill={skill} all={all} onBack={() => setOpen(null)} onEdit={setMaking} />;

  const list = (label: string, which: Skill[]) =>
    which.length > 0 && (
      <section>
        <h2>{label}</h2>
        <div className="shop">
          {which.map((s) => {
            const knows = app.agents.filter((a) => hasSkill(a, s.id));
            return (
              <button key={s.id} className="ware" aria-label={`Open ${s.name}`} onClick={() => setOpen(s.id)}>
                <span className="skill-icon big">
                  <Glyph icon={s.icon} />
                </span>
                <strong>{s.name}</strong>
                <span className="muted small ware-about">{s.about}</span>
                <span className="skill-who" aria-label={`${knows.length} know it`}>
                  {knows.slice(0, 4).map((a) => (
                    <AgentFace key={a.id} agent={a} size={26} />
                  ))}
                  {!knows.length && <span className="muted small">Nobody knows it yet</span>}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
  return (
    <div className="page team">
      <div className="page-head">
        <h1>Store</h1>
        <div className="team-new">
          <button className="btn" onClick={() => setPasting(!pasting)}>
            Add a shared one
          </button>
          <button className="btn" onClick={() => setMaking(newRecipe(newId("my")))}>
            Make your own
          </button>
        </div>
      </div>
      <p className="muted">Give a Thing the skills that fit its job. For the rest, it asks a friend. All of them are free.</p>
      {pasting && (
        <Paste
          onRead={(r) => {
            setPasting(false);
            setMaking(r);
          }}
        />
      )}
      {list("Yours", all.filter((s) => s.recipe?.made))}
      {list("Look things up", all.filter((s) => !s.personal && !s.recipe?.made))}
      {list("Your own data", all.filter((s) => s.personal))}
    </div>
  );
}

function Paste({ onRead }: { onRead: (r: Recipe) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="form">
      <label className="field">
        Paste the skill someone sent you
        <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="thingkin-skill:…" />
      </label>
      {error && <p className="note danger">{error}</p>}
      <div className="actions">
        <button
          className="btn primary"
          disabled={!text.trim()}
          onClick={() => {
            try {
              onRead(readSkill(text));
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }}
        >
          Look at it
        </button>
      </div>
    </div>
  );
}

function SkillPage({ app, nav, skill, all, onBack, onEdit }: { app: CrewbitState; nav: Nav; skill: Skill; all: Skill[]; onBack: () => void; onEdit: (r: Recipe) => void }) {
  const r = skill.recipe;
  const tried = useTry(skills);
  const [usual, setUsual] = useState(() => skills.usual(skill.id));
  const [copied, setCopied] = useState(false);
  const change = (id: string, v: string) => {
    const next = { ...usual, [id]: v };
    setUsual(next);
    void skills.setUsual(skill.id, next);
  };
  const filled = Object.fromEntries(Object.entries(usual).filter(([, v]) => v.trim()));
  const who = whoCould(skill, app.agents, all, app.providers);
  const [swap, setSwap] = useState<Agent | null>(null);
  const room = (a: Agent) => {
    const left = SPOTS - skillsOf(a, all).length;
    return left === 1 ? "1 spot left" : `${left} spots left`;
  };
  const line = (a: Agent, text: string, button?: ReactNode) => (
    <div key={a.id} className="person still">
      <AgentFace agent={a} size={38} />
      <span className="person-text">
        <strong>{a.name}</strong>
        <span className="muted wrap">{text}</span>
      </span>
      {button}
    </div>
  );
  return (
    <div className="page team">
      <Back label="Store" onClick={onBack} />
      <div className="member-head">
        <span className="skill-icon big">
          <Glyph icon={skill.icon} />
        </span>
        <div>
          <h1>{skill.name}</h1>
          <p className="muted">{skill.about}</p>
        </div>
      </div>
      <p className="note">{skill.sees}</p>
      {skill.setup && (
        <div className="actions">
          <button className="btn" onClick={() => nav.go("settings", { kind: "connect" })}>
            Connect it in Settings
          </button>
        </div>
      )}
      <section>
        <h2>Who knows it</h2>
        {!app.agents.length && <p className="muted">Make a Thing in the house first.</p>}
        {who.knows.map((a) =>
          line(
            a,
            "Knows it",
            <button className="btn" aria-label={`Take ${skill.name} from ${a.name}`} onClick={() => app.saveAgent(withSkill(a, skill, false))}>
              Take away
            </button>,
          ),
        )}
        {who.can.map((a) =>
          line(
            a,
            room(a),
            <button className="btn primary" aria-label={`Give ${skill.name} to ${a.name}`} onClick={() => app.saveAgent(withSkill(a, skill, true))}>
              Give
            </button>,
          ),
        )}
        {who.full.map((a) =>
          line(
            a,
            "No spot left",
            <button className="btn" aria-label={`Swap a skill of ${a.name} for ${skill.name}`} onClick={() => setSwap(a)}>
              Swap
            </button>,
          ),
        )}
        {who.not.length > 0 && (
          <details className="former">
            <summary>Doesn't suit {who.not.length === 1 ? who.not[0].agent.name : `${who.not.length} others`}</summary>
            {who.not.map(({ agent, why }) => line(agent, why))}
          </details>
        )}
      </section>
      {swap && <SwapSheet app={app} agent={swap} skill={skill} onClose={() => setSwap(null)} />}
      {skill.id === "web" && <SearchEngine onMore={() => nav.go("settings")} />}
      {r && (
        <section className="form">
          {r.asks.some((a) => a.usual) && <h2>Your usual</h2>}
          <div className="row">
            {r.asks
              .filter((a) => a.usual)
              .map((a) => (
                <label key={a.id} className="field">
                  {a.name}
                  {a.options ? (
                    <select value={usual[a.id] ?? ""} onChange={(e) => change(a.id, e.target.value)}>
                      <option value="">Ask me</option>
                      {a.options.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : (
                    <input value={usual[a.id] ?? ""} maxLength={100} placeholder={`Ask me, or e.g. ${a.example}`} onChange={(e) => change(a.id, e.target.value)} />
                  )}
                </label>
              ))}
          </div>
          {r.asks.some((a) => a.usual) && <p className="muted small">Used when you don't say it in the message. It stays in this browser.</p>}
          <div className="actions">
            <button className="btn" disabled={tried.busy} onClick={() => void tried.go(r, filled)}>
              {tried.busy ? "Asking…" : "Try it"}
            </button>
            {r.made && (
              <>
                <button className="btn" onClick={() => onEdit(r)}>
                  Change it
                </button>
                <button className="btn" onClick={() => void navigator.clipboard.writeText(shareSkill(r)).then(() => setCopied(true))}>
                  {copied ? "Copied" : "Copy to share"}
                </button>
                <button
                  className="btn danger push"
                  onClick={() => {
                    if (!confirm(`Delete "${r.name}"?`)) return;
                    void skills.remove(r.id);
                    onBack();
                  }}
                >
                  Delete
                </button>
              </>
            )}
          </div>
          <Tried {...tried} />
        </section>
      )}
    </div>
  );
}

/** Which search the Things use, and a way to see what it finds. */
function SearchEngine({ onMore }: { onMore: () => void }) {
  const tried = useTry(skills);
  const [cfg, setCfg] = useState(loadResearchConfig);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState("");
  const offered = SEARCH_SERVICES.filter((s) => s.id === "own" || s.id === "tavily" || s.id === cfg.search);
  return (
    <section className="form">
      <h2>Search with</h2>
      <div className="actions" role="radiogroup" aria-label="Search with">
        {offered.map((s) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={cfg.search === s.id}
            className={cfg.search === s.id ? "btn primary" : "btn"}
            onClick={() => {
              const next = { ...cfg, search: s.id };
              setCfg(next);
              setFound("");
              saveResearchConfig(next);
            }}
          >
            {s.name}
          </button>
        ))}
      </div>
      <p className="muted">{SEARCH_SERVICES.find((s) => s.id === cfg.search)!.note}</p>
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          setFound("");
          void tried.run(async () => setFound(await trySearch({ fetch: webFetch, native: false }, cfg, query)));
        }}
      >
        <input aria-label="Search words" value={query} placeholder="Best time to plant garlic" onChange={(e) => setQuery(e.target.value)} />
        <button className="btn primary" disabled={!query.trim() || tried.busy}>
          {tried.busy ? "Searching…" : "Search"}
        </button>
      </form>
      <Tried error={tried.error} result={found} />
      <div className="actions">
        <button className="btn" onClick={onMore}>
          More search settings
        </button>
      </div>
    </section>
  );
}

const Tried = ({ error, result }: { error: string; result: string }) => (
  <div aria-live="polite">
    {error && <p className="note danger">{error}</p>}
    {result && (
      <div className="skill-result">
        <Markdown disallowedElements={["img"]} components={{ a: ({ node: _node, ...p }) => <a {...p} target="_blank" rel="noreferrer" /> }}>{result}</Markdown>
      </div>
    )}
  </div>
);

function MakeSkill({ initial, onDone }: { initial: Recipe; onDone: (saved?: Recipe) => void }) {
  const f = useSkillDraft(skills, initial);
  const d = f.draft;
  const isNew = !skills.list().some((r) => r.id === initial.id);
  return (
    <form
      className="page form"
      onSubmit={(e) => {
        e.preventDefault();
        if (f.issue) return;
        void skills.save(f.ready).then(() => onDone(f.ready));
      }}
    >
      <h1>{isNew ? (initial.name ? "Add this skill" : "Make a skill") : `Change ${initial.name}`}</h1>
      <p className="muted">A skill asks one website for data and shows what you pick from the answer. Many public services offer this as an “API” that answers in JSON.</p>
      <label className="field">
        Name
        <input value={d.name} maxLength={60} placeholder="Bus times" onChange={(e) => f.set({ name: e.target.value })} />
      </label>
      <IconPicker value={d.icon} color="#64748b" onChange={(icon) => f.set({ icon })} />
      {d.steps.map((s, i) => (
        <label key={i} className="field">
          {d.steps.length > 1 ? `Web address ${i + 1}` : "Web address"}
          <input value={s.url} maxLength={1000} inputMode="url" spellCheck={false} placeholder="https://api.example.com/buses?stop={stop}" onChange={(e) => f.setUrl(i, e.target.value)} />
        </label>
      ))}
      <p className="muted small">Put {"{curly brackets}"} around what changes each time. If the service needs a key, write {"{key}"} where it goes.</p>
      {d.asks.map((a) => (
        <div key={a.id} className="row">
          <label className="field">
            What is {`{${a.id}}`}?
            <input value={a.name} maxLength={80} onChange={(e) => f.setAsk(a.id, { name: e.target.value })} />
          </label>
          <label className="field">
            An example
            <input value={a.example} maxLength={100} onChange={(e) => f.setAsk(a.id, { example: e.target.value })} />
          </label>
        </div>
      ))}
      {d.steps.some((s) => s.url.includes("{key}")) && (
        <label className="field">
          Your key for the service
          <input type="password" autoComplete="off" value={d.key ?? ""} maxLength={400} onChange={(e) => f.set({ key: e.target.value.trim() || undefined })} />
        </label>
      )}
      <div className="actions">
        <button type="button" className="btn" disabled={!!f.addressIssue || f.tried.busy} onClick={() => void f.test()}>
          {f.tried.busy ? "Asking…" : "Test"}
        </button>
        {d.steps[0].url && f.addressIssue && <span className="muted small">{f.addressIssue}</span>}
      </div>
      {f.parts && (
        <div className="field">
          Pick what to show{d.list !== undefined ? " for each result" : ""}
          <div className="who">
            {f.parts.map((p) => (
              <button key={p.path} type="button" className={`chip toggle ${f.picked(p.path) ? "on" : ""}`} aria-pressed={f.picked(p.path)} onClick={() => f.pick(p.path)}>
                {p.path === "." ? "the value" : p.path}: {p.sample.slice(0, 40)}
              </button>
            ))}
          </div>
        </div>
      )}
      {(f.parts || d.show) && (
        <label className="field">
          What to show
          <textarea rows={2} value={d.show} maxLength={600} onChange={(e) => f.set({ show: e.target.value })} />
        </label>
      )}
      <Tried {...f.tried} />
      {f.parts && d.show && !f.tried.result && !f.tried.error && <p className="muted small">Press Test again to see it.</p>}
      <label className="field">
        Words that call it, with commas
        <input value={f.words} maxLength={400} placeholder="bus, next bus, bus times" onChange={(e) => f.setWords(e.target.value)} />
      </label>
      <label className="field">
        What it does, in a line (optional)
        <input value={d.about} maxLength={200} onChange={(e) => f.set({ about: e.target.value })} />
      </label>
      <div className="actions">
        <button type="submit" className="btn primary" disabled={!!f.issue}>
          Save
        </button>
        <button type="button" className="btn" onClick={() => onDone()}>
          Cancel
        </button>
        {f.issue && <span className="muted small">{f.issue}</span>}
      </div>
    </form>
  );
}
