import { useEffect, useState } from "react";
import { deviceKind, isInstalled, useInstallPrompt, type DeviceKind } from "../install";
import { formatBytes } from "./LocalModelsSection";

const REPO = import.meta.env.VITE_GITHUB_REPO || "vladk-III/Claude-Grok-Bit";
const APK_TAG = "android-latest";
export const APK_URL = `https://github.com/${REPO}/releases/download/${APK_TAG}/crewbit.apk`;
const HELPER_URL = `https://github.com/${REPO}/releases/download/helper-latest/`;

interface Release {
  size: number;
  updated: string;
}

function useApkRelease(): Release | null | "missing" {
  const [rel, setRel] = useState<Release | null | "missing">(null);
  useEffect(() => {
    fetch(`https://api.github.com/repos/${REPO}/releases/tags/${APK_TAG}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { assets?: { name: string; size: number; updated_at: string }[] }) => {
        const apk = j.assets?.find((a) => a.name === "crewbit.apk");
        setRel(apk ? { size: apk.size, updated: apk.updated_at } : "missing");
      })
      .catch(() => setRel("missing"));
  }, []);
  return rel;
}

export function GetAppView() {
  const [kind, setKind] = useState<DeviceKind>(deviceKind);
  const installed = isInstalled();

  return (
    <div className="page form get-app">
      <h2 className="get-app-title">Get Crewbit on your phone</h2>
      {installed && <p className="note">✓ You're using the installed app.</p>}
      <div className="seg" role="tablist" aria-label="Device">
        {(["android", "ios", "desktop"] as const).map((k) => (
          <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? "active" : ""} onClick={() => setKind(k)}>
            {k === "android" ? "Android" : k === "ios" ? "iPhone / iPad" : "Computer"}
          </button>
        ))}
      </div>
      {kind === "android" && <Android installed={installed} />}
      {kind === "ios" && <Ios installed={installed} />}
      {kind === "desktop" && (
        <>
          <Desktop installed={installed} />
          <ComputerHelper />
        </>
      )}
      <Compare />
    </div>
  );
}

function InstallButton({ fallback }: { fallback: string }) {
  const { canPrompt, prompt } = useInstallPrompt();
  const [done, setDone] = useState(false);
  if (done) return <p className="note">✓ Installed. Open Crewbit from your home screen.</p>;
  return canPrompt ? (
    <button className="btn primary" onClick={async () => setDone(await prompt())}>
      Install Crewbit
    </button>
  ) : (
    <p className="note">{fallback}</p>
  );
}

function Android({ installed }: { installed: boolean }) {
  const rel = useApkRelease();
  return (
    <>
      <section className="section">
        <h3>Option 1 · Install the web app (recommended)</h3>
        <p className="muted small">
          Installs in seconds from this page, updates itself, and includes on-device models, Gmail, Google
          Calendar and files.
        </p>
        {!installed && (
          <>
            <InstallButton fallback="In Chrome, tap ⋮ (top right) → Add to Home screen → Install." />
            <ol className="small">
              <li>Open this page in Chrome on your Android phone.</li>
              <li>
                Tap <strong>Install Crewbit</strong> above, or ⋮ → <strong>Add to Home screen</strong> →{" "}
                <strong>Install</strong>.
              </li>
              <li>Open Crewbit from your home screen or app drawer.</li>
            </ol>
          </>
        )}
      </section>
      <section className="section">
        <h3>Option 2 · Download the Android app (APK)</h3>
        <p className="muted small">
          The native app adds the <strong>text messages</strong> connector, reads the calendars on your phone, and
          runs <strong>GGUF models from Hugging Face natively</strong> (faster than in the browser, no GPU needed). It can
          also join several phones into a <strong>phone cluster</strong> to run models too big for one phone.
        </p>
        <details className="video-details">
          <summary>How the phone cluster works (2-minute video)</summary>
          <video
            className="explainer"
            src={`${import.meta.env.BASE_URL}cluster-explainer.mp4`}
            controls
            preload="none"
            playsInline
          />
        </details>
        {rel === "missing" ? (
          <p className="note warn">The first APK build hasn't been published yet. Check back after the next build.</p>
        ) : (
          <a className="btn primary" href={APK_URL}>
            ⬇ Download APK{rel ? ` (${formatBytes(rel.size)}, updated ${new Date(rel.updated).toLocaleDateString()})` : ""}
          </a>
        )}
        <ol className="small">
          <li>Tap the download button and open the file when it finishes.</li>
          <li>
            Android will ask to allow installs from your browser: tap <strong>Settings</strong>, turn on{" "}
            <strong>Allow from this source</strong>, then go back and tap <strong>Install</strong>.
          </li>
          <li>Play Protect may warn that the app is unknown; that's expected for apps outside the Play Store.</li>
          <li>To update later, download and install again; your chats and settings are kept.</li>
        </ol>
      </section>
    </>
  );
}

function Ios({ installed }: { installed: boolean }) {
  return (
    <section className="section">
      <h3>Add Crewbit to your Home Screen</h3>
      <p className="muted small">
        iPhones only install apps from the App Store, so Crewbit installs as a web app. It opens full-screen like any
        other app. Text messages can't be connected on iPhone (Apple doesn't allow any app to read them).
      </p>
      {installed ? (
        <p className="note">✓ Already installed.</p>
      ) : (
        <ol className="small">
          <li>Open this page in <strong>Safari</strong>.</li>
          <li>
            Tap the <strong>Share</strong> button (square with an arrow).
          </li>
          <li>
            Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
          </li>
        </ol>
      )}
      <p className="muted small">On-device models need iOS 26 or later (for WebGPU) and work best with small models.</p>
      <p className="muted small">
        An iPhone can't lend its memory to a phone cluster (that needs a native app, which Apple only allows through the
        App Store or TestFlight). A Mac can: see <strong>Computer</strong> above.
      </p>
    </section>
  );
}

function Desktop({ installed }: { installed: boolean }) {
  const link = location.href.split("#")[0];
  return (
    <section className="section">
      <h3>On a computer</h3>
      {!installed && <InstallButton fallback="In Chrome or Edge, click the install icon at the right of the address bar." />}
      <p className="small">
        To get it on your phone, open <a href={link}>{link}</a> there and follow the Android or iPhone steps.
      </p>
    </section>
  );
}

type HelperOs = "windows" | "mac" | "linux";
const HELPER_FILES: Record<HelperOs, [string, string]> = {
  windows: ["Windows (64-bit)", "crewbit-helper-windows-x64.exe"],
  mac: ["Mac (Apple silicon)", "crewbit-helper-macos-arm64"],
  linux: ["Linux (64-bit)", "crewbit-helper-linux-x64"],
};

function guessOs(): HelperOs {
  const ua = navigator.userAgent;
  return /Mac/i.test(ua) ? "mac" : /Linux|X11/i.test(ua) && !/Android/i.test(ua) ? "linux" : "windows";
}

/** The desktop program that lets a computer join the Android phone cluster. */
function ComputerHelper() {
  const [os, setOs] = useState<HelperOs>(guessOs);
  const [label, file] = HELPER_FILES[os];
  return (
    <section className="section">
      <h3>Lend this computer to your phone cluster</h3>
      <p className="muted small">
        Crewbit Helper lets a Windows PC, Mac or Linux computer hold part of a big model for the Android app, the same way
        a helper phone does. Computers have much more memory than phones, so one helper can make room for a far bigger
        model. A Mac also lends its graphics chip. It shares memory and processing only; your chats stay on the phone.
      </p>
      <div className="seg" role="tablist" aria-label="Computer">
        {(Object.keys(HELPER_FILES) as HelperOs[]).map((k) => (
          <button key={k} role="tab" aria-selected={os === k} className={os === k ? "active" : ""} onClick={() => setOs(k)}>
            {HELPER_FILES[k][0]}
          </button>
        ))}
      </div>
      <a className="btn primary" href={HELPER_URL + file}>
        ⬇ Download for {label}
      </a>
      <ol className="small">
        {os === "windows" && (
          <>
            <li>
              Double-click the file. If Windows says it protected your PC, click <strong>More info</strong>, then{" "}
              <strong>Run anyway</strong>.
            </li>
            <li>
              When the firewall asks, allow it on <strong>Private networks</strong> (your home Wi-Fi).
            </li>
          </>
        )}
        {os === "mac" && (
          <>
            <li>
              Open <strong>Terminal</strong>, type <code>cd Downloads</code> and press Return.
            </li>
            <li>
              Run <code>chmod +x {file} &amp;&amp; xattr -c {file}</code> (macOS blocks
              programs from outside the App Store until you do this).
            </li>
            <li>
              Run <code>./{file}</code>. If macOS asks to allow incoming connections, click <strong>Allow</strong>.
            </li>
          </>
        )}
        {os === "linux" && (
          <>
            <li>
              In a terminal: <code>chmod +x {file} &amp;&amp; ./{file}</code>
            </li>
            <li>
              To be found automatically, install Avahi first (<code>sudo apt install avahi-utils</code>). Without it,
              type the address it prints into the phone.
            </li>
          </>
        )}
        <li>Leave the window open. It shows the memory it's lending and this computer's address.</li>
        <li>
          On the main phone: <strong>Local AI → Phone cluster → Or use your Wi-Fi router → Find sharing phones and
          computers</strong>, then tap <strong>Add</strong> next to the 💻. You can also type the address it shows.
        </li>
      </ol>
      <p className="muted small">
        The phone and computer must be on the same Wi-Fi. Only run the helper on networks you trust (home, not a café):
        anything on the network can use it while it's open. Close the window to stop.
      </p>
    </section>
  );
}

function Compare() {
  const rows: [string, string, string, string][] = [
    ["Chat, crews, cloud AI providers", "✓", "✓", "✓"],
    ["On-device Hugging Face models", "✓", "✓ (native, faster)", "✓ (iOS 26+)"],
    ["Phone cluster (bigger models)", "–", "✓ (with phones and computers)", "–"],
    ["Gmail + Google Calendar", "✓", "Phone calendar", "✓"],
    ["Files", "✓", "✓", "✓"],
    ["Text messages", "–", "✓", "Not possible"],
    ["Updates", "Automatic", "Re-download", "Automatic"],
  ];
  return (
    <section className="section">
      <h3>What each version can do</h3>
      <div className="table-wrap">
        <table className="compare">
          <thead>
            <tr>
              <th />
              <th>Android web app</th>
              <th>Android APK</th>
              <th>iPhone</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]}>
                {r.map((c, i) => (i === 0 ? <th key={i}>{c}</th> : <td key={i}>{c}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
