// Syncing this browser with the user's phone, through Thingkin Helper on this computer.
import { useEffect, useState } from "react";
import { SYNC_PORT, encodeSyncLink, typedSyncLink } from "@crewbit/shared";
import { useSyncState } from "@crewbit/shared/react";
import { computerCall, isSafari, useComputer } from "../local/computer";
import { deviceSync } from "../runtime";
import { HelperSteps } from "./GetAppView";
import { Glyph } from "./Icon";
import { QrCode } from "./QrCode";

const WHAT = "Your tasks, notes, apps, Things, Kins and chats, the same on your phone and this computer. They go over your own Wi-Fi, locked with a key only your devices have. No account, no cloud.";

export function DeviceSyncSection() {
  const sync = useSyncState(deviceSync);
  const [open, setOpen] = useState(false);
  const on = sync.state !== "off";
  return (
    <section className="section" id="device-sync">
      <h3>Sync with your phone</h3>
      <p className="muted small">{WHAT}</p>
      {on && (
        <p className={`note ${sync.state === "error" || sync.state === "away" ? "warn" : ""}`}>
          {sync.state === "ok" && (
            <>
              <Glyph icon="✓" /> In step with this computer
              {sync.at ? `, ${new Date(sync.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}.
            </>
          )}
          {sync.state === "syncing" && "Syncing…"}
          {(sync.state === "away" || sync.state === "error") && sync.message}
          {sync.state === "away" && " Changes wait here until it is."}
        </p>
      )}
      {sync.left > 0 && (
        <p className="muted small">
          {sync.left === 1 ? "1 chat didn't" : `${sync.left} chats didn't`} fit in this browser. It stays on your other device.
        </p>
      )}
      {open ? (
        <SetUp />
      ) : (
        <button className={`btn ${on ? "" : "primary"}`} onClick={() => setOpen(true)}>
          <Glyph icon="📱" /> {on ? "Add a phone or tablet" : "Set up"}
        </button>
      )}
      {on && (
        <>
          <label className="check small">
            <input type="checkbox" checked={sync.memories} onChange={(e) => void deviceSync.shareMemories(e.target.checked)} /> Share what my Things remember about me
            too. Both devices need this on.
          </label>
          <button
            className="btn danger"
            onClick={() => {
              if (!confirm("Stop syncing? Everything stays on this computer and on your phone. The copy Thingkin Helper keeps for passing on is deleted.")) return;
              const place = deviceSync.place;
              setOpen(false);
              void deviceSync.stop().then(() => place && computerCall("/api/sync/forget", place).catch(() => {}));
            }}
          >
            Stop syncing
          </button>
        </>
      )}
    </section>
  );
}

function SetUp() {
  const { status, checked } = useComputer();
  const sync = useSyncState(deviceSync);
  const [host, setHost] = useState("");
  const [problem, setProblem] = useState("");
  const [starting, setStarting] = useState(false);
  const old = !!status && !status.sync;
  const ready = !!status?.sync && status.addresses.length > 0;

  // Once the program is there, this side needs nothing more from the user.
  useEffect(() => {
    if (!ready || sync.state !== "off" || starting || problem) return;
    setStarting(true);
    deviceSync
      .start({ hosts: status!.addresses, port: status!.sync!.port, id: status!.id, name: status!.name })
      .catch((err) => setProblem(err instanceof Error ? err.message : String(err)))
      .finally(() => setStarting(false));
  }, [ready, sync.state, starting, problem, status]);

  if (!status || old) {
    return (
      <div>
        <h4>1. Open Thingkin Helper on this computer</h4>
        {old ? (
          <p className="note warn">Your Thingkin Helper is version {status.version}. Syncing needs 1.4: close it, then download and open the new one.</p>
        ) : (
          <p className="muted small">This small free program passes changes between your devices. It can't read them. Already have it? Syncing needs version 1.4.</p>
        )}
        {isSafari() ? (
          <p className="note warn">Safari can't connect to programs on your computer. Open this page in Chrome, Edge or Firefox.</p>
        ) : (
          <HelperSteps main>
            <li>
              Leave its window open and come back here. If your browser asks to connect to apps on this computer, click <strong>Allow</strong>.
            </li>
          </HelperSteps>
        )}
        {checked && !old && (
          <p className="muted small">
            <Glyph icon="⏳" /> Waiting for the program. This page notices by itself when it's open.
          </p>
        )}
      </div>
    );
  }
  const link = sync.link;
  const shown = status.addresses.includes(host) ? host : (status.addresses[0] ?? "");
  // Made anew each time: the computer may have another address by now.
  const code = link && { ...link, hosts: [shown, ...status.addresses.filter((a) => a !== shown)], port: status.sync?.port ?? SYNC_PORT, id: status.id, name: status.name };
  return (
    <div>
      <h4>Scan this with your phone</h4>
      {problem && (
        <p className="note warn">
          {problem}{" "}
          <button className="btn" onClick={() => setProblem("")}>
            Try again
          </button>
        </p>
      )}
      {status.sync?.error && <p className="note warn">{status.sync.error}</p>}
      {!shown && <p className="note warn">Connect this computer to your Wi-Fi first.</p>}
      {code && shown && (
        <div className="scan-row">
          <QrCode value={encodeSyncLink(code)} />
          <div>
            <ol className="small">
              <li>Connect the phone to the same Wi-Fi as this computer.</li>
              <li>
                In the Thingkin app: <strong>Settings → Sync with your computer → Scan the code</strong>.
              </li>
              <li>Done. Both stay in step by themselves whenever Thingkin is open and Thingkin Helper is running.</li>
            </ol>
            <p className="muted small">
              Can't scan? Type this in the app: <code>{typedSyncLink(code)}</code>
            </p>
            <p className="muted small">Anyone with this code can read what you sync, so don't share a picture of it.</p>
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
            <details className="small">
              <summary>The phone can't reach it?</summary>
              <p>
                On Windows, the firewall may be blocking it: when it asks about Thingkin Helper, allow <strong>Private networks</strong>. Guest Wi-Fi and
                VPNs often keep devices apart.
              </p>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}
