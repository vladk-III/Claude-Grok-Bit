import { useRef, useState } from "react";
import {
  APP_SERVICES,
  GOOGLE_CLIENT,
  GOOGLE_SETUP_URL,
  appIdFor,
  connectApp,
  connectorsFor,
  googleCan,
  parseGoogleClient,
  signInToGoogle,
  signInWithGoogle,
  withConnector,
  type AppService,
  type ConnectorId,
  type GoogleAccount,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { addFile, listFiles, removeFile, type StoredFile } from "../connectors/files";
import { useConnectors } from "../connectors/context";
import { accounts } from "../connectors/host";
import { redirectUrl, signInWindow } from "../connectors/oauth";
import { Glyph } from "./Icon";

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function ConnectorsSection({ app }: { app: CrewbitState }) {
  return (
    <section className="section" id="connectors">
      <h3>Connectors</h3>
      <p className="muted small">
        Let Things use your own data and apps. Connect something, then pick which Things may use it. Things can read by
        themselves; sending or changing anything always asks you first.
      </p>
      <FilesConnector app={app} />
      <hr />
      <GoogleConnector app={app} />
      <hr />
      <AppsConnector app={app} />
      <hr />
      <div>
        <strong>Texts, WhatsApp and other chats</strong>
        <p className="muted small">
          Available in the Android app (see <strong>Get the app</strong>), which can also connect most email accounts
          with just an address and an app password. Web browsers can't do either, and iPhones don't let any app read
          messages.
        </p>
      </div>
    </section>
  );
}

/** Connected isn't enough: each agent has to be allowed. Shown right under what was connected. */
function WhoMayUse({ app, ids }: { app: CrewbitState; ids: ConnectorId[] }) {
  const agents = app.agents.filter((a) => {
    const offered = connectorsFor(app.providers.find((p) => p.id === a.provider));
    return ids.some((id) => offered.some((c) => c.id === id));
  });
  const uses = (a: (typeof agents)[number]) => ids.every((id) => a.connectors?.includes(id));
  const set = (a: (typeof agents)[number], on: boolean) => app.saveAgent(ids.reduce((x, id) => withConnector(x, id, on), a));
  const none = !agents.some(uses);
  return (
    <div>
      <p className={`small ${none ? "key-missing" : "muted"}`}>
        {none ? "No Thing may use this yet. Pick who may:" : "Things that may use it:"}
      </p>
      <div className="who">
        <button className={`chip toggle ${agents.every(uses) ? "on" : ""}`} onClick={() => agents.forEach((a) => set(a, !agents.every(uses)))}>
          All Things
        </button>
        {agents.map((a) => (
          <button key={a.id} className={`chip toggle ${uses(a) ? "on" : ""}`} aria-pressed={uses(a)} onClick={() => set(a, !uses(a))}>
            <Glyph icon={a.emoji} /> {a.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function FilesConnector({ app }: { app: CrewbitState }) {
  const { refreshFiles } = useConnectors();
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const reload = async () => {
    setFiles(await listFiles());
    await refreshFiles();
  };
  if (files === null) void reload();

  return (
    <div className="form">
      <strong><Glyph icon="📁" /> Files</strong>
      <p className="muted small">
        Add documents (PDF, text, Markdown, CSV, JSON, code). They're stored only in this browser.
      </p>
      {files?.map((f) => (
        <div key={f.name} className="provider-row">
          <span>
            {f.name} <span className="muted small">{Math.max(1, Math.round(f.text.length / 1000))}k characters</span>
          </span>
          <button
            className="icon-btn"
            aria-label={`Remove ${f.name}`}
            onClick={async () => {
              await removeFile(f.name);
              await reload();
            }}
          >
            ×
          </button>
        </div>
      ))}
      <div className="actions">
        <button className="btn" onClick={() => input.current?.click()}>
          + Add files
        </button>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept=".pdf,.txt,.md,.csv,.tsv,.json,.jsonl,.xml,.html,.htm,.yaml,.yml,.log,text/*,application/pdf,application/json"
        onChange={async (e) => {
          const picked = [...(e.target.files ?? [])];
          e.target.value = "";
          const problems: string[] = [];
          for (const f of picked) {
            setStatus(`Reading ${f.name}…`);
            try {
              await addFile(f);
            } catch (err) {
              problems.push(err instanceof Error ? err.message : String(err));
            }
          }
          setStatus(problems.join(" "));
          await reload();
        }}
      />
      {status && <p className="note">{status}</p>}
      {(files?.length ?? 0) > 0 && <WhoMayUse app={app} ids={["files"]} />}
    </div>
  );
}

function GoogleConnector({ app }: { app: CrewbitState }) {
  const { google } = useConnectors().accounts;
  const [pasted, setPasted] = useState("");
  const [status, setStatus] = useState("");
  const client = parseGoogleClient(pasted);

  const [own, setOwn] = useState(!GOOGLE_CLIENT.web);
  /** `account`: the user's own client; without it Thingkin's. */
  const connect = async (account?: GoogleAccount) => {
    const { device, done } = signInWindow();
    setStatus("Finish signing in in the Google window…");
    try {
      await accounts.setGoogle(await (!account || account.via ? signInWithGoogle("web", device) : signInToGoogle(device, account)));
      setStatus("");
      setPasted("");
    } catch (err) {
      setStatus(message(err));
    } finally {
      done();
    }
  };

  const ids = (
    [
      ["gmail", "gmail"],
      ["calendar", "calendar"],
      ["drive", "drive"],
    ] as const
  ).flatMap(([id, what]) => (googleCan(google, what) ? [id] : []));

  return (
    <div className="form">
      <strong><Glyph icon="✉️" /> Google: Gmail, Calendar, Drive and Docs</strong>
      {google?.tokens ? (
        <>
          <p className="small">
            {google.expired ? <span className="key-missing">Google ended the sign-in.</span> : <span className="key-ok"><Glyph icon="✓" /> Connected</span>}{" "}
            <span className="muted">
              {ids.length === 0
                ? "No access was allowed. Sign in again and tick the boxes Google shows."
                : ids.map((id) => ({ gmail: "Gmail", calendar: "Calendar", drive: "Drive" })[id]).join(", ")}
              {googleCan(google, "docs") && ", writing in Docs"}
            </span>
          </p>
          {ids.length > 0 && !googleCan(google, "docs") && (
            <p className="note">Sign in again to let Things write in your Google Docs too (they always ask first).</p>
          )}
          {ids.length > 0 && <WhoMayUse app={app} ids={ids} />}
          <div className="actions">
            {(google.expired || ids.length < 3 || !googleCan(google, "docs")) && (
              <button className="btn primary" onClick={() => void connect(google)}>
                Sign in again
              </button>
            )}
            <button className="btn danger" onClick={() => void accounts.setGoogle(null)}>
              Disconnect
            </button>
          </div>
        </>
      ) : !own ? (
        <>
          <p className="muted small">
            Things can then read your email, calendar and files, and send emails and write in Google Docs after your OK.
          </p>
          <div className="actions">
            <button className="btn primary" onClick={() => void connect()}>
              Sign in with Google
            </button>
            <button className="btn" onClick={() => setOwn(true)}>
              Use my own Google key instead
            </button>
          </div>
          <p className="muted small">Google shows a warning that it hasn't checked this app. That's because Thingkin is a small private project: click Advanced, then Go to Thingkin, and tick every box. In a browser Google ends each sign-in after an hour; your own key, or the phone app, stays signed in.
          </p>
        </>
      ) : (
        <>
          <p className="muted small">
            Google lets you make a private key that only works for your own account. You do this once, and stay signed in.
          </p>
          <ol className="small steps">
            <li>
              <a href={GOOGLE_SETUP_URL} target="_blank" rel="noreferrer">
                Open Google's setup page
              </a>{" "}
              and follow it. It switches on Gmail, Calendar and Drive for you.
            </li>
            <li>
              Where it asks for a <strong>redirect URI</strong>, paste this address: <CopyText text={redirectUrl()} />
            </li>
            <li>Copy the client ID and the client secret it shows (or the whole downloaded file), and paste both here:</li>
          </ol>
          <label className="field">
            Client ID and secret
            <textarea
              rows={3}
              value={pasted}
              spellCheck={false}
              autoComplete="off"
              placeholder={"1234….apps.googleusercontent.com\nGOCSPX-…"}
              onChange={(e) => setPasted(e.target.value)}
            />
          </label>
          {pasted.trim() && !client && <p className="note warn">Both are needed: the ID ends in .apps.googleusercontent.com, the secret starts with GOCSPX-.</p>}
          <div className="actions">
            <button className="btn primary" disabled={!client} onClick={() => void connect(client!)}>
              Sign in with Google
            </button>
          </div>
          <p className="muted small">
            Don't want to do this? Connect <strong>Composio</strong> below instead: it signs you in to Google the usual way.
          </p>
        </>
      )}
      {status && <p className="note">{status}</p>}
    </div>
  );
}

function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="copy">
      <code>{text}</code>{" "}
      <button
        className="btn small-btn"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => setCopied(true));
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}

// ---------------------------------------------------------------------------

function AppsConnector({ app }: { app: CrewbitState }) {
  const { apps } = useConnectors().accounts;
  const [open, setOpen] = useState<string | null>(null);
  const left = APP_SERVICES.filter((s) => !s.phoneOnly && !apps.some((a) => a.id === s.id));

  return (
    <div className="form">
      <strong><Glyph icon="🧩" /> Other apps</strong>
      <p className="muted small">
        Ready-made connections to Slack, Outlook, Notion and many more. Works with cloud models such as Claude; on-device
        models are too small for it.
      </p>
      {apps.map((a) => (
        <div key={a.id} className="provider-row">
          <span>
            <Glyph icon={a.icon} /> {a.name} <span className="key-ok"><Glyph icon="✓" /> {a.tools.length} tools</span>
          </span>
          <button className="btn danger" onClick={() => void accounts.removeApp(a.id)}>
            Disconnect
          </button>
        </div>
      ))}
      {apps.length > 0 && <WhoMayUse app={app} ids={["apps"]} />}
      {left.map((s) =>
        open === s.id ? (
          <ConnectService key={s.id} service={s} onDone={() => setOpen(null)} />
        ) : (
          <div key={s.id} className="provider-row">
            <span>
              <Glyph icon={s.icon} /> {s.name}
              {s.id === "composio" && <span className="key-ok"> Recommended</span>}
              <br />
              <span className="muted small">{s.description}</span>
            </span>
            <button className="btn" onClick={() => setOpen(s.id)}>
              Connect
            </button>
          </div>
        ),
      )}
      {open === "own" ? (
        <ConnectService onDone={() => setOpen(null)} />
      ) : (
        <button className="btn" onClick={() => setOpen("own")}>
          + Another service (MCP address)
        </button>
      )}
    </div>
  );
}

function ConnectService({ service, onDone }: { service?: AppService; onDone(): void }) {
  const { apps } = useConnectors().accounts;
  const [url, setUrl] = useState(service?.url ?? "");
  const [key, setKey] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const auth = service?.auth;
  const wrongKey = auth?.kind === "key" && auth.looksLike && key.trim() !== "" && !auth.looksLike.test(key.trim());

  const connect = async () => {
    const value = key.trim();
    // With a key no window is needed; without one the service may want a sign-in.
    const { device, done } = signInWindow(!value);
    setBusy(true);
    setStatus(value ? "Connecting…" : "Finish signing in in the window that opened…");
    try {
      const header = value ? { name: auth?.kind === "key" ? auth.header : "Authorization", value: `${auth?.kind === "key" ? (auth.prefix ?? "") : "Bearer "}${value}` } : undefined;
      const host = url.replace(/^https?:\/\//, "").split("/")[0];
      await accounts.saveApp(
        await connectApp(device, {
          id: service?.id ?? appIdFor(url, [...apps, ...APP_SERVICES].map((a) => a.id)),
          name: service?.name ?? host,
          icon: service?.icon ?? "🔌",
          url: url.trim(),
          header,
        }),
      );
      onDone();
    } catch (err) {
      setStatus(message(err));
    } finally {
      done();
      setBusy(false);
    }
  };

  return (
    <div className="form connect-card">
      <strong>
        <Glyph icon={service?.icon ?? "🔌"} /> {service?.name ?? "Another service"}
      </strong>
      {!service && (
        <label className="field">
          MCP address
          <input value={url} placeholder="https://mcp.example.com/mcp" onChange={(e) => setUrl(e.target.value)} />
        </label>
      )}
      {auth?.kind === "key" && (
        <ol className="small steps">
          {auth.steps.map((s, i) => (
            <li key={s}>
              {s}{" "}
              {i === 0 && (
                <a href={auth.keyUrl} target="_blank" rel="noreferrer">
                  Open {service!.name} →
                </a>
              )}
            </li>
          ))}
        </ol>
      )}
      {auth?.kind !== "oauth" && (
        <label className="field">
          {auth ? "Key" : "Key (leave empty to sign in instead)"}
          <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
        </label>
      )}
      {wrongKey && <p className="note warn">That doesn't look like the right key. Check step 2.</p>}
      <p className="muted small">
        What Things ask for goes through {service?.name ?? "this service"}. {auth?.kind === "oauth" ? "" : "The key stays in this browser."}
      </p>
      <div className="actions">
        <button className="btn primary" disabled={busy || !/^https:\/\//.test(url) || (auth?.kind === "key" && !key.trim())} onClick={() => void connect()}>
          {auth?.kind === "oauth" ? `Sign in to ${service!.name}` : "Connect"}
        </button>
        <button className="btn" onClick={onDone}>
          Cancel
        </button>
      </div>
      {status && <p className="note">{status}</p>}
    </div>
  );
}
