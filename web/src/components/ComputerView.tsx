// "This computer + phones": this computer runs the model and phones hold part
// of it. Step by step the first time, a single overview after that.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  COMPUTER_PROVIDER,
  COMPUTER_STEPS,
  computerStepIssue,
  encodeWifiPairing,
  firstIncompleteStep,
  guessedGbps,
  latencyRating,
  needMb,
  newId,
  normalizeAgent,
  readGb,
  soloCrew,
  typedWifiPairing,
  type ComputerProgress,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import {
  accessDenied,
  computerCall,
  PICTURE_READER,
  isSafari,
  modelFile,
  searchModels,
  useComputer,
  type ComputerStatus,
  type FoundPhone,
} from "../local/computer";
import type { Nav } from "../shells/common";
import { HelperSteps } from "./GetAppView";
import { formatBytes } from "./LocalModelsSection";
import { QrCode } from "./QrCode";
import { Wizard } from "./Wizard";
import { Glyph } from "./Icon";
import { ModelFinder } from "./ModelFinder";

const nice = (file: string) => file.replace(/\.gguf$/i, "").replace(/[-_.]Q\d.*$/i, "");
const gb = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;

export function ComputerView({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const { status, checked, refresh } = useComputer();
  const hasAgent = app.agents.some((a) => a.provider === COMPUTER_PROVIDER.id);
  const [wizard, setWizard] = useState(!hasAgent);
  const [step, setStep] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const model = picked ?? (status?.engine.model || null);
  const chosen = status?.models.some((m) => m.file === model) ? model : null;
  const progress: ComputerProgress = {
    connected: !!status,
    online: status?.helpers.filter((h) => h.online).length ?? 0,
    model: chosen,
    loaded: status?.engine.state === "ready" && status.engine.model === chosen,
  };
  const issue = (id: string) => computerStepIssue(id, progress);

  // Skip what's already in place, once the program has answered.
  useEffect(() => {
    if (step === null && status && status.helpers.every((h) => h.online !== null)) setStep(firstIncompleteStep(COMPUTER_STEPS, issue));
  });

  const run = async (fn: () => Promise<unknown>) => {
    setMessage("");
    try {
      await fn();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
    await refresh();
  };

  const startChat = () => {
    if (!chosen) return;
    if (!app.providers.some((p) => p.id === COMPUTER_PROVIDER.id)) app.saveProvider(COMPUTER_PROVIDER);
    let agent = app.agents.find((a) => a.provider === COMPUTER_PROVIDER.id);
    if (!agent) {
      agent = normalizeAgent({
        id: newId("agent"),
        name: nice(chosen).slice(0, 40),
        emoji: "💻",
        color: "#14b8a6",
        tagline: "Runs on this computer and your phones",
        systemPrompt: "You are a concise, helpful assistant running privately on the user's own computer and phones.",
        provider: COMPUTER_PROVIDER.id,
        model: chosen,
      });
      app.saveAgent(agent);
    } else if (agent.model !== chosen) {
      agent = { ...agent, model: chosen, ...(agent.name === nice(agent.model).slice(0, 40) && { name: nice(chosen).slice(0, 40) }) };
      app.saveAgent(agent);
    }
    const { crew, isNew } = soloCrew(agent, app.crews, newId("crew"));
    if (isNew) app.saveCrew(crew);
    app.newConversation(crew.id);
    nav.go("chat");
  };

  if (!wizard) {
    return (
      <div className="page form">
        <h2 className="wizard-title">This computer + phones</h2>
        {!status ? (
          <section className="section">
            <p className="note warn">{checked ? "Thingkin Helper isn't running on this computer." : "Looking for Thingkin Helper…"}</p>
            {checked && <NoAnswer />}
            <button className="btn" onClick={() => setWizard(true)}>
              Show the setup steps
            </button>
          </section>
        ) : (
          <>
            <section className="section">
              <h3>Model</h3>
              <Run status={status} model={chosen} run={run} />
              <button className="btn primary" disabled={!chosen} onClick={startChat}>
                Chat with it
              </button>
              <Models status={status} model={chosen} pick={setPicked} run={run} />
            </section>
            <section className="section">
              <h3>Phones</h3>
              <Phones status={status} run={run} />
            </section>
          </>
        )}
        {message && <p className="note warn">{message}</p>}
      </div>
    );
  }

  const at = step ?? 0;
  return (
    <Wizard
      title="This computer + phones"
      steps={COMPUTER_STEPS}
      step={at}
      setStep={(i) => {
        setMessage("");
        setStep(i);
      }}
      issue={issue}
      onCancel={() => nav.go("chat")}
      finish={
        <button
          type="button"
          className="btn primary lg"
          disabled={!!issue("try")}
          onClick={() => {
            setWizard(false);
            startChat();
          }}
        >
          Start chatting
        </button>
      }
    >
      {COMPUTER_STEPS[at].id === "program" && (
        <>
          <p className="muted small">
            Your computer runs the model, and your phones hold part of it. You chat here, in this browser.
          </p>
          {status ? (
            <p className="note">
              <Glyph icon="✓" /> Connected to <strong>{status.name}</strong>. It can give {gb(status.memoryMb)} of memory to a model.
            </p>
          ) : (
            <>
              <HelperSteps main>
                <li>
                  Leave its window open and come back here. If your browser asks to connect to devices or apps on this computer, click{" "}
                  <strong>Allow</strong>.
                </li>
              </HelperSteps>
              <p className="muted small">Already have it? You need version 1.2 or later, so download it again if it's older.</p>
              {checked && <NoAnswer />}
            </>
          )}
        </>
      )}
      {COMPUTER_STEPS[at].id === "phones" && status && <Phones status={status} run={run} />}
      {COMPUTER_STEPS[at].id === "model" && status && <Models status={status} model={chosen} pick={setPicked} run={run} />}
      {COMPUTER_STEPS[at].id === "try" && status && <Run status={status} model={chosen} run={run} />}
      {!status && at > 0 && <p className="note warn">Thingkin Helper stopped answering. Open it again to continue.</p>}
      {message && <p className="note warn">{message}</p>}
    </Wizard>
  );
}

/** Enter does what the button next to the field does, rather than going to the next step. */
const onEnter = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  fn();
};

type Runner = (fn: () => Promise<unknown>) => Promise<void>;

/** Why the browser may not reach the program. */
function NoAnswer() {
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    const check = () => void accessDenied().then(setDenied);
    check();
    const id = setInterval(check, 2000);
    return () => clearInterval(id);
  }, []);
  if (isSafari()) return <p className="note warn">Safari can't connect to programs on your computer. Open this page in Chrome, Edge or Firefox.</p>;
  if (denied) {
    return (
      <p className="note warn">
        Your browser is blocking this. Click the icon left of the address bar, allow access to apps on this device (or the local network),
        then reload.
      </p>
    );
  }
  return <p className="muted small"><Glyph icon="⏳" /> Waiting for the program. This page notices by itself when it's open.</p>;
}

function Phones({ status, run }: { status: ComputerStatus; run: Runner }) {
  const [host, setHost] = useState(status.addresses[0] ?? "");
  const [found, setFound] = useState<FoundPhone[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [address, setAddress] = useState("");
  const shown = status.addresses.includes(host) ? host : (status.addresses[0] ?? "");
  const code = { host: shown, token: status.token };

  // Showing the code invites phones again that were removed earlier.
  useEffect(() => {
    void computerCall("/api/pair").catch(() => {});
  }, []);

  const add = (p: Partial<FoundPhone>) => run(() => computerCall("/api/helpers/add", p));
  const find = async () => {
    setFinding(true);
    await run(async () => setFound((await computerCall<{ found: FoundPhone[] }>("/api/find")).found));
    setFinding(false);
  };
  const addAddress = () => {
    const [h, p] = address.trim().split(":");
    if (h) void add({ host: h, port: Number(p) || 50052 });
  };
  const known = new Set(status.helpers.map((h) => h.endpoint));

  return (
    <>
      {status.helpers.length > 0 && (
        <div>
          {status.helpers.map((h) => {
            const speed = latencyRating(h.latencyMs);
            return (
              <div key={h.endpoint} className="provider-row">
                <span>
                  <Glyph icon="📱" /> <strong>{h.name}</strong>{" "}
                  <span className="muted small">
                    {h.online === null ? "checking…" : h.online ? `connected · ${speed.label.toLowerCase()} link (${Math.round(h.latencyMs ?? 0)} ms)` : "not answering"}
                    {h.ramMb > 0 && ` · ${gb(h.ramMb)} free`}
                  </span>
                </span>
                <button type="button" className="btn" onClick={() => void run(() => computerCall("/api/helpers/remove", { endpoint: h.endpoint }))}>
                  Remove
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="scan-row">
        {shown ? <QrCode value={encodeWifiPairing(code)} /> : <p className="note warn">Connect this computer to your Wi-Fi first.</p>}
        <div>
          <ol className="small">
            <li>
              On the phone, connect to the same Wi-Fi as this computer and open the Thingkin app → <strong>Local AI</strong>.
            </li>
            <li>
              Android: tap <strong>Let this phone help another one</strong>, choose when it helps, then scan this code. iPhone or iPad: scan it
              from the same screen, and keep Thingkin open.
            </li>
            <li>It appears here by itself. Repeat for each phone.</li>
          </ol>
          {shown && (
            <p className="muted small">
              Can't scan? Type this code: <code>{typedWifiPairing(code)}</code>
            </p>
          )}
          {status.addresses.length > 1 && (
            <label className="field small">
              Phone can't connect? Try this computer's other address:
              <select value={shown} onChange={(e) => setHost(e.target.value)}>
                {status.addresses.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>
      {status.helloError && <p className="note warn">{status.helloError}</p>}
      <details className="small">
        <summary>Phone doesn't show up?</summary>
        <p>
          On Windows, the firewall may be blocking it: when it asks about Thingkin Helper, allow <strong>Private networks</strong>. Guest Wi-Fi
          and VPNs often keep devices apart. You can also look for phones that are already sharing:
        </p>
        <button type="button" className="btn" disabled={finding} onClick={() => void find()}>
          {finding ? "Looking…" : "Find sharing phones"}
        </button>
        {found?.length === 0 && <p>None found.</p>}
        {found?.map((p) => (
          <div key={`${p.host}:${p.port}`} className="provider-row">
            <span>
              {p.name} <span className="muted">{p.host}</span>
            </span>
            <button type="button" className="btn" disabled={known.has(`${p.host}:${p.port}`)} onClick={() => void add(p)}>
              {known.has(`${p.host}:${p.port}`) ? "Added" : "Add"}
            </button>
          </div>
        ))}
        <div className="inline">
          <input value={address} placeholder="Or its address, e.g. 192.168.1.20" onChange={(e) => setAddress(e.target.value)} onKeyDown={onEnter(addAddress)} />
          <button
            type="button"
            className="btn"
            disabled={!address.trim()}
            onClick={addAddress}
          >
            Add
          </button>
        </div>
      </details>
    </>
  );
}

function Models({ status, model, pick, run }: { status: ComputerStatus; model: string | null; pick: (file: string) => void; run: Runner }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<string[] | null>(null);
  const [asking, setAsking] = useState(false);
  const d = status.download;
  const online = status.helpers.filter((h) => h.online);
  const memory = status.memoryMb + online.reduce((n, h) => n + h.ramMb * 0.85, 0);
  const have = new Set(status.models.map((m) => m.file));
  // The model that's loaded takes memory it would give back for another one.
  const loaded = status.engine.state === "ready" ? status.models.find((m) => m.file === status.engine.model) : undefined;
  const alone = !status.engine.split.slice(1).some((s) => s.layers > 0);
  const mine = loaded && alone ? needMb(loaded.file, loaded.sizeBytes) * 0.9 : 0;
  const gbps = loaded && alone && status.engine.tokensPerSecond > 0 ? status.engine.tokensPerSecond * readGb(loaded.file, loaded.sizeBytes) : null;

  // A finished download is what the user is waiting for, so pick it.
  const waiting = useRef<string | null>(null);
  useEffect(() => {
    if (d?.active) waiting.current = d.file.endsWith(PICTURE_READER.file) ? null : d.file; // it helps the others; it isn't the one to chat with
    else if (waiting.current && have.has(waiting.current)) {
      pick(waiting.current);
      waiting.current = null;
    }
  });

  const download = async (repo: string, file?: string, eyes?: string) => {
    setAsking(true);
    await run(async () => computerCall("/api/download", await modelFile(repo, file, eyes)));
    setAsking(false);
  };
  const search = () => void run(async () => setResults(query.trim() ? await searchModels(query) : null));
  // Room for the model itself plus what it needs while working.
  const fits = (bytes: number) => bytes / 1048576 + 1500 < memory;

  return (
    <>
      <p className="muted small">
        Your devices have about <strong>{gb(memory)}</strong> free for a model{online.length > 0 && `: ${gb(status.memoryMb)} here, the rest on your phones`}.
      </p>
      {status.models.length > 0 && (
        <div className="pick-list" role="radiogroup" aria-label="Models on this computer">
          {status.models.map((m) => (
            <div key={m.file} className="model-line">
              <button type="button" role="radio" aria-checked={m.file === model} className={`pick-row ${m.file === model ? "selected" : ""}`} onClick={() => pick(m.file)}>
                <span className="grow">
                  <strong>{nice(m.file)}</strong>
                  <span className="muted small">
                    {formatBytes(m.sizeBytes)} · on this computer{m.vision && " · sees pictures"}{!fits(m.sizeBytes) && " · may not fit"}
                  </span>
                </span>
                <span>{m.file === model ? "✓" : ""}</span>
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  if (confirm(`Delete ${nice(m.file)} (${formatBytes(m.sizeBytes)}) from this computer?`)) void run(() => computerCall("/api/models/delete", { file: m.file }));
                }}
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
      {d?.active && (
        <div className="note">
          Downloading {nice(d.file)}: {formatBytes(d.doneBytes)} of {formatBytes(d.totalBytes)}
          <div className="progress">
            <span style={{ width: `${(d.doneBytes / d.totalBytes) * 100}%` }} />
          </div>
          <button type="button" className="btn" onClick={() => void run(() => computerCall("/api/download/cancel"))}>
            Cancel
          </button>
        </div>
      )}
      {d && !d.active && d.error && <p className="note warn">{d.error}</p>}
      {!status.models.some((m) => m.vision) && status.models.length > 0 && (
        <div className="provider-row">
          <span>
            Picture reader{" "}
            <span className="muted small">
              {formatBytes(PICTURE_READER.about)} · {PICTURE_READER.note}
            </span>
          </span>
          {parseFloat(status.version) < 1.3 ? (
            <span className="muted small">Needs Thingkin Helper 1.3. Yours is {status.version}: download the program again.</span>
          ) : (
            <button type="button" className="btn" disabled={asking || !!d?.active} onClick={() => void download(PICTURE_READER.repo, PICTURE_READER.file, PICTURE_READER.eyes)}>
              Download
            </button>
          )}
        </div>
      )}
      <strong>{status.models.length > 0 ? "Get another" : "Download one"}</strong>
      <ModelFinder
        device={{ totalRamMb: status.totalMemoryMb ?? status.memoryMb / 0.7, roomMb: Math.max(status.memoryMb, status.memoryMb + mine), gbps: gbps ?? guessedGbps(50) }}
        measured={!!gbps}
        have={have}
        busy={asking || !!d?.active}
        togetherMb={online.length > 0 ? memory : undefined}
        onGet={(repo, file) => void download(repo, file)}
      />
      <details className="small" open={!!results}>
        <summary>Looking for another one?</summary>
        <div className="inline">
          <input value={query} placeholder="Search Hugging Face, e.g. gemma" onChange={(e) => setQuery(e.target.value)} onKeyDown={onEnter(search)} />
          <button type="button" className="btn" onClick={search}>
            Search
          </button>
        </div>
        {results?.map((repo) => (
          <div key={repo} className="provider-row">
            <span>
              {repo.split("/")[1].replace(/-GGUF$/i, "")} <span className="muted small">{repo.split("/")[0]}</span>
            </span>
            <button type="button" className="btn" disabled={asking || !!d?.active} onClick={() => void download(repo)}>
              Download
            </button>
          </div>
        ))}
        {results?.length === 0 && <p>Nothing found.</p>}
      </details>
      <p className="muted small">
        {formatBytes(status.freeDiskBytes)} free on this computer. You can also put .gguf files in <code>{status.modelsDir}</code>.
      </p>
    </>
  );
}

function Run({ status, model, run }: { status: ComputerStatus; model: string | null; run: Runner }) {
  const e = status.engine;
  const ready = e.state === "ready" && e.model === model;
  const total = e.split.reduce((n, s) => n + s.layers, 0);
  const places = e.atOnce ?? 1;
  const idle = e.split.slice(1).filter((s) => s.layers === 0);
  return (
    <>
      <div className="pick-list" role="radiogroup" aria-label="How your devices share the work">
        {(
          [
            [false, "A copy on each", "Each device with enough memory answers on its own, so several jobs run at the same time. A model too big for this computer is shared."],
            [true, "One copy, shared", "Every reply uses all devices. Only useful to spare this computer's memory: each word waits for the Wi-Fi."],
          ] as const
        ).map(([share, name, text]) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={status.share === share}
            className={`pick-row ${status.share === share ? "selected" : ""}`}
            onClick={() =>
              void run(async () => {
                if (status.share === share) return;
                await computerCall("/api/share", { share });
                if (ready && !e.busy) await computerCall("/api/load", { model });
              })
            }
          >
            <span className="grow">
              <strong>{name}</strong>
              <span className="muted small">{text}</span>
            </span>
            <span>{status.share === share ? "✓" : ""}</span>
          </button>
        ))}
      </div>
      {e.notice && <p className="note">{e.notice}</p>}
      {e.state === "loading" ? (
        <div className="note">
          Loading {model ? nice(model) : "the model"}… The phones get their part over Wi-Fi, which can take a few minutes for a big model.
          <div className="progress">
            <span style={{ width: `${Math.round(e.progress * 100)}%` }} />
          </div>
        </div>
      ) : ready ? (
        <div className="review-card column">
          <strong><Glyph icon="✓" /> {nice(e.model)} is ready</strong>
          {idle.length < e.split.length - 1 && e.split.map((s, i) => (
            <div key={s.endpoint ?? i} className="share-row small">
              <span>
                <Glyph icon={i === 0 ? "💻" : "📱"} /> {s.name}
              </span>
              <span className="progress">
                <span style={{ width: `${(s.layers / total) * 100}%` }} />
              </span>
              <span>{Math.round((s.layers / total) * 100)}%</span>
            </div>
          ))}
          {places > 1 ? (
            <span className="muted small">
              {places} jobs can run at the same time. A phone gets its copy over Wi-Fi with its first job, which takes a while.
            </span>
          ) : (
            idle.length > 0 && (
              <span className="muted small">
                {idle.map((s) => s.name).join(" and ")}: {idle[0].waitMs === undefined ? "not enough free memory for a copy of this model." : "left out, as replies are faster without it."}
              </span>
            )
          )}
          {(e.copies ?? []).map((c) => (
            <span key={c.endpoint} className="small">
              <Glyph icon="📱" /> {c.name}: {c.busy ? (c.ready ? "answering" : "getting its copy…") : "has a copy"}
              {c.tokensPerSecond > 0 && <span className="muted"> · {c.tokensPerSecond.toFixed(1)} tokens a second</span>}
            </span>
          ))}
          {e.tokensPerSecond > 0 && <span className="muted small">Last reply: {e.tokensPerSecond.toFixed(1)} tokens a second</span>}
        </div>
      ) : (
        <>
          {e.state === "error" && <p className="note warn">{e.error}</p>}
          <button type="button" className="btn primary" disabled={!model || e.busy} onClick={() => void run(() => computerCall("/api/load", { model }))}>
            {e.state === "error" ? "Try again" : `Load ${model ? nice(model) : "the model"}`}
          </button>
        </>
      )}
      <p className="muted small">
        Keep the Thingkin Helper window open. The computer stays awake while it is; Android phones set to Overnight can stay locked while charging.
      </p>
    </>
  );
}
