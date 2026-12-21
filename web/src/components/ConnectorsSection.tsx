import { useRef, useState } from "react";
import { addFile, listFiles, removeFile, type StoredFile } from "../connectors/files";
import { useConnectors } from "../connectors/context";
import { connectGoogle, disconnectGoogle, getClientId, setClientId } from "../connectors/google";

const ORIGIN = typeof location !== "undefined" ? location.origin : "";

export function ConnectorsSection() {
  return (
    <section className="section" id="connectors">
      <h3>Connectors</h3>
      <p className="muted small">
        Let agents read your own data. Turn a connector on per agent in <strong>Agents</strong>. Everything
        here is read-only: agents can't send, delete or change anything.
      </p>
      <FilesConnector />
      <hr />
      <GoogleConnector />
      <hr />
      <div>
        <strong>💬 Text messages</strong>
        <p className="muted small">
          Available in the Android app (see <strong>Get the app</strong>). Web browsers can't read texts, and
          iPhones don't let any app read them.
        </p>
      </div>
    </section>
  );
}

function FilesConnector() {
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
      <strong>📁 Files</strong>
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
    </div>
  );
}

function GoogleConnector() {
  const { google, refreshGoogle } = useConnectors();
  const [clientId, setId] = useState(getClientId());
  const [status, setStatus] = useState("");

  const connect = async () => {
    setStatus("Waiting for Google…");
    try {
      await connectGoogle();
      setStatus("");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
    refreshGoogle();
  };

  return (
    <div className="form">
      <strong>📅 Google Calendar &amp; ✉️ Gmail</strong>
      {google.connected ? (
        <>
          <p className="small">
            {google.expired ? (
              <span className="key-missing">Sign-in expired (Google sign-ins last about an hour).</span>
            ) : (
              <span className="key-ok">✓ Connected</span>
            )}{" "}
            <span className="muted">
              {[google.calendar && "Calendar", google.gmail && "Gmail"].filter(Boolean).join(" and ")} (read-only)
            </span>
          </p>
          <div className="actions">
            {google.expired && (
              <button className="btn primary" onClick={() => void connect()}>
                Reconnect
              </button>
            )}
            <button
              className="btn danger"
              onClick={async () => {
                await disconnectGoogle();
                refreshGoogle();
              }}
            >
              Disconnect
            </button>
          </div>
        </>
      ) : (
        <>
          <details className="small">
            <summary>One-time setup (about 5 minutes)</summary>
            <ol>
              <li>
                Open{" "}
                <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">
                  Google Cloud Console
                </a>{" "}
                and create a project (any name).
              </li>
              <li>
                Enable the{" "}
                <a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noreferrer">
                  Gmail API
                </a>{" "}
                and the{" "}
                <a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank" rel="noreferrer">
                  Google Calendar API
                </a>
                .
              </li>
              <li>
                Under{" "}
                <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">
                  Google Auth Platform
                </a>
                , set up the consent screen as <strong>External</strong>, then under <strong>Audience</strong> add
                your own Gmail address as a <strong>test user</strong>.
              </li>
              <li>
                Under <strong>Clients</strong>, create a client of type <strong>Web application</strong> and add{" "}
                <code>{ORIGIN}</code> under <strong>Authorized JavaScript origins</strong>.
              </li>
              <li>Copy the client ID (ends in .apps.googleusercontent.com) into the box below.</li>
            </ol>
            <p>
              Google will warn that the app isn't verified: that's expected for your own private project. Choose
              Continue.
            </p>
          </details>
          <label className="field">
            Google OAuth client ID
            <input
              value={clientId}
              placeholder="1234…apps.googleusercontent.com"
              onChange={(e) => {
                setId(e.target.value);
                setClientId(e.target.value);
              }}
            />
          </label>
          <div className="actions">
            <button
              className="btn primary"
              disabled={!/\.apps\.googleusercontent\.com$/.test(clientId.trim())}
              onClick={() => void connect()}
            >
              Connect Google
            </button>
          </div>
        </>
      )}
      {status && <p className="note">{status}</p>}
    </div>
  );
}
