import { useEffect, useState, type ReactNode } from "react";
import { deviceKind, isInstalled, useInstallPrompt, type DeviceKind } from "../install";
import { formatBytes } from "./LocalModelsSection";
import { Glyph } from "./Icon";

const REPO = import.meta.env.VITE_GITHUB_REPO || "vladk-III/Claude-Grok-Bit";
// The newest numbered release, which has passed the checks. Every build is under "android-latest".
export const APK_URL = `https://github.com/${REPO}/releases/latest/download/thingkin.apk`;
const IPA_URL = `https://github.com/${REPO}/releases/download/ios-latest/thingkin.ipa`;
const HELPER_URL = `https://github.com/${REPO}/releases/download/helper-latest/`;

interface Release {
  size: number;
  updated: string;
}

/** Size and date of a published file, or "missing" when there is none yet. Without a tag: the latest numbered release. */
function useRelease(tag: string | null, file: string): Release | null | "missing" {
  const [rel, setRel] = useState<Release | null | "missing">(null);
  useEffect(() => {
    fetch(`https://api.github.com/repos/${REPO}/releases/${tag ? `tags/${tag}` : "latest"}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { assets?: { name: string; size: number; updated_at: string }[] }) => {
        const apk = j.assets?.find((a) => a.name === file);
        setRel(apk ? { size: apk.size, updated: apk.updated_at } : "missing");
      })
      .catch(() => setRel("missing"));
  }, [tag, file]);
  return rel;
}

export function GetAppView({ onOpenComputer }: { onOpenComputer?: () => void }) {
  const [kind, setKind] = useState<DeviceKind>(deviceKind);
  const installed = isInstalled();

  return (
    <div className="page form get-app">
      <h2 className="get-app-title">Get Thingkin on your phone</h2>
      {installed && <p className="note"><Glyph icon="✓" /> You're using the installed app.</p>}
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
          <ComputerHelper onOpenComputer={onOpenComputer} />
        </>
      )}
      <Compare />
    </div>
  );
}

function InstallButton({ fallback }: { fallback: string }) {
  const { canPrompt, prompt } = useInstallPrompt();
  const [done, setDone] = useState(false);
  if (done) return <p className="note"><Glyph icon="✓" /> Installed. Open Thingkin from your home screen.</p>;
  return canPrompt ? (
    <button className="btn primary" onClick={async () => setDone(await prompt())}>
      Install Thingkin
    </button>
  ) : (
    <p className="note">{fallback}</p>
  );
}

function Android({ installed }: { installed: boolean }) {
  const rel = useRelease(null, "thingkin.apk");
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
                Tap <strong>Install Thingkin</strong> above, or ⋮ → <strong>Add to Home screen</strong> →{" "}
                <strong>Install</strong>.
              </li>
              <li>Open Thingkin from your home screen or app drawer.</li>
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
            <Glyph icon="⬇" /> Download APK{rel ? ` (${formatBytes(rel.size)}, updated ${new Date(rel.updated).toLocaleDateString()})` : ""}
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
  const rel = useRelease("ios-latest", "thingkin.ipa");
  return (
    <>
      <section className="section">
        <h3>Option 1 · Add the web app (easiest)</h3>
        <p className="muted small">
          For chatting with your Things. It opens full-screen like any other app. Text messages can't be connected on
          iPhone (Apple doesn't allow any app to read them).
        </p>
        {installed ? (
          <p className="note"><Glyph icon="✓" /> Already installed.</p>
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
      </section>
      <section className="section">
        <h3>Option 2 · Install the app, to join a phone cluster</h3>
        <p className="muted small">
          The app can also lend this iPhone or iPad to your Android phone, so together they run a bigger AI model. It's
          free, but it isn't in the App Store, so a helper app called AltStore installs it. You need a Mac or Windows PC
          for the setup, and iOS 16.4 or later.
        </p>
        {rel === "missing" ? (
          <p className="note warn">The first iPhone and iPad build hasn't been published yet. Check back later.</p>
        ) : (
          <a className="btn primary" href={IPA_URL}>
            <Glyph icon="⬇" /> Download for iPhone and iPad{rel ? ` (${formatBytes(rel.size)})` : " (.ipa)"}
          </a>
        )}
        <ol className="small">
          <li>
            On your computer, get <strong>AltServer</strong> from{" "}
            <a href="https://altstore.io" target="_blank" rel="noreferrer">altstore.io</a> and follow its steps to put{" "}
            <strong>AltStore</strong> on the iPhone or iPad. It asks for an Apple ID; a free one works.
          </li>
          <li>
            On the iPhone or iPad, open this page and tap the download button above.
          </li>
          <li>
            In AltStore, go to <strong>My Apps</strong>, tap <strong>+</strong> and pick <strong>thingkin.ipa</strong>.
          </li>
          <li>
            If iOS asks for it, turn on <strong>Settings → Privacy &amp; Security → Developer Mode</strong>.
          </li>
          <li>
            Open Thingkin → <strong>Local AI</strong> → <strong>Scan the main phone's code</strong>. The Android phone shows
            it under Local AI → Set up this phone to run the model → Home Wi-Fi → <strong>Show a code</strong>. Both need the same
            Wi-Fi.
          </li>
        </ol>
        <p className="muted small">
          With a free Apple ID the app stops opening after 7 days unless AltStore refreshes it, which it does by itself
          when AltServer is running on a computer on the same Wi-Fi. Keep Thingkin on screen while it helps: iOS pauses it
          when you switch apps.
        </p>
      </section>
    </>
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
  windows: ["Windows (64-bit)", "thingkin-helper-windows-x64.exe"],
  mac: ["Mac (Apple silicon)", "thingkin-helper-macos-arm64"],
  linux: ["Linux (64-bit)", "thingkin-helper-linux-x64"],
};

function guessOs(): HelperOs {
  const ua = navigator.userAgent;
  return /Mac/i.test(ua) ? "mac" : /Linux|X11/i.test(ua) && !/Android/i.test(ua) ? "linux" : "windows";
}

/** Download button and how to start Thingkin Helper, for each kind of computer. */
export function HelperSteps({ children, main }: { children?: ReactNode; main?: boolean }) {
  const [os, setOs] = useState<HelperOs>(guessOs);
  const [label, file] = HELPER_FILES[os];
  return (
    <>
      <div className="seg" role="tablist" aria-label="Computer">
        {(Object.keys(HELPER_FILES) as HelperOs[]).map((k) => (
          <button key={k} role="tab" aria-selected={os === k} className={os === k ? "active" : ""} onClick={() => setOs(k)}>
            {HELPER_FILES[k][0]}
          </button>
        ))}
      </div>
      <a className="btn primary" href={HELPER_URL + file}>
        <Glyph icon="⬇" /> Download for {label}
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
            {!main && (
              <li>
                To be found automatically, install Avahi first (<code>sudo apt install avahi-utils</code>). Without it,
                type the address it prints into the phone.
              </li>
            )}
          </>
        )}
        {children}
      </ol>
    </>
  );
}

/** The desktop program that joins a computer to the phones, either way round. */
function ComputerHelper({ onOpenComputer }: { onOpenComputer?: () => void }) {
  return (
    <section className="section">
      <h3>Use this computer with your phones</h3>
      <p className="muted small">
        Together they can run a bigger model than either could alone. It's private: your chats stay on your own devices.
      </p>
      {onOpenComputer && (
        <button className="btn primary" onClick={onOpenComputer}>
          <Glyph icon="💻" /> Run a model here, phones help →
        </button>
      )}
      <h4>Or lend this computer to your phone</h4>
      <p className="muted small">
        You chat on the Android app, and this computer holds part of the model. A Mac also lends its graphics chip.
      </p>
      <HelperSteps>
        <li>
          Leave the window open. The computer stays awake to help overnight; you can lock it and turn the screen off.
          Keep a laptop plugged in with the lid open.
        </li>
        <li>
          On the main phone: <strong>Local AI → Set up this phone to run the model → Home Wi-Fi → Find sharing phones
          and computers</strong>, then tap <strong>Add</strong> next to it. You can also type the address it shows.
        </li>
      </HelperSteps>
      <p className="muted small">
        The phone and computer must be on the same Wi-Fi. Only run the helper on networks you trust (home, not a café):
        anything on the network can use it while it's open. Close the window to stop.
      </p>
    </section>
  );
}

function Compare() {
  const rows: [string, string, string, string][] = [
    ["Chat, Kins, cloud AI providers", "✓", "✓", "✓"],
    ["On-device Hugging Face models", "✓", "✓ (native, faster)", "✓ (iOS 26+)"],
    ["Phone cluster (bigger models)", "–", "✓ (runs the model)", "Helps, with the installed app"],
    ["Email", "Gmail, with a Google sign-in client", "✓ (app password)", "Gmail, with a Google sign-in client"],
    ["Calendar", "Google Calendar", "✓ (the phone's)", "Google Calendar"],
    ["Other apps (Slack, Notion, Outlook…)", "✓", "✓", "✓"],
    ["Files", "✓", "✓", "✓"],
    ["Texts, WhatsApp and other chats", "–", "✓", "Not possible"],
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
