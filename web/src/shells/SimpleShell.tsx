// The app for people who don't want to set anything up: one button does it, then there are
// a few helpers to talk to. See shared/src/simple.ts for what is chosen and why.
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ago,
  checkWeb,
  connectOnline,
  contactOf,
  jobOf,
  makePals,
  ONLINE_GUIDE,
  PAL_ROLES,
  PALS_KEY,
  pickForBrowser,
  readPalIds,
  readyAgents,
  readyPeople,
  SETUP,
  sizeText,
  timeLeft,
  WEB_TEXT,
  WELCOME,
  withWeb,
  LOOKS,
  type Contact,
  type IconName,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { AppsView } from "../components/AppsView";
import { ChatView } from "../components/ChatView";
import { ConnectorsSection } from "../components/ConnectorsSection";
import { GetAppView } from "../components/GetAppView";
import { GuideCard, MoreSearches, SearchGuide } from "../components/Guide";
import { Character, Icon } from "../components/Icon";
import { LookPicker } from "../components/Looks";
import { Face } from "../components/People";
import { loadResearchConfig, webResearch } from "../connectors/research";
import { deviceKind, isInstalled } from "../install";
import { deleteModel, detectDevice, downloadedModels, downloadModel, LOCAL_PROVIDER_ID, planDownload, storageEstimate } from "../local/runtime";
import { chooseLook, lookCss, showWhole } from "../look";
import { browserFetch } from "../runtime";
import { initialTab, useNav, type Nav } from "./common";
import { useKeyboardAwareHeight } from "./MobileShell";

const Pals = ({ mood }: { mood?: "busy" | "done" }) => (
  <div className="pals" aria-hidden>
    {PAL_ROLES.map((r) => (
      <Character key={r.id} emoji={r.emoji} color={r.color} mood={mood} />
    ))}
  </div>
);

/** The first thing the app asks: simple, or everything. */
export function Welcome() {
  const look = LOOKS.find((l) => l.characters)!;
  return (
    <div className={`simple-page middle look-${look.id} welcome`}>
      <style>{lookCss(look, `.look-${look.id}`)}</style>
      <Pals />
      <h1>{WELCOME.title}</h1>
      <p className="muted">{WELCOME.about}</p>
      <button className="btn primary big" onClick={() => chooseLook(look.id)}>
        {WELCOME.simple}
      </button>
      <button className="btn" onClick={() => chooseLook("ink")}>
        {WELCOME.whole}
      </button>
      <p className="muted small">{WELCOME.later}</p>
    </div>
  );
}

export function SimpleShell({ app }: { app: CrewbitState }) {
  useKeyboardAwareHeight();
  const { tab, nav } = useNav(initialTab() === "get-app" ? "get-app" : "work");
  const [typing, setTyping] = useState(false);
  /** Stays true until the user has seen that it worked. */
  const [setting, setSetting] = useState(false);
  const [more, setMore] = useState(false);
  const [chatsOpen, setChatsOpen] = useState(false);
  const ready = readyAgents(app, downloadedModels().map((m) => m.id));
  const people = readyPeople(app.people, ready);
  const who = contactOf(app.activeCrew, app.agents);
  const home = () => nav.go("work");

  let title: string | null = null;
  let back = home;
  let page: ReactNode;
  if (more) {
    title = "Web search";
    back = () => setMore(false);
    page = (
      <div className="simple-page">
        <SearchGuide onDone={back} />
      </div>
    );
  } else if (tab === "get-app") {
    title = SETUP.getApp;
    page = <GetAppView />;
  } else if (setting || !people.length) {
    page = <Setup app={app} nav={nav} onStart={() => setSetting(true)} onDone={() => setSetting(false)} />;
  } else if (tab === "chat") {
    title = app.active?.messages.length ? app.active.title : (who?.name ?? "New chat");
    page = <ChatView app={app} nav={nav} variant="mobile" onOpenSettings={() => nav.go("settings")} onTypingChange={setTyping} simple={{ onMoreSearches: () => setMore(true) }} />;
  } else if (tab === "settings") {
    title = "Settings";
    page = <SimpleSettings app={app} nav={nav} ready={ready} onSearches={() => setMore(true)} />;
  } else if (tab === "apps") {
    title = "Today";
    page = <AppsView app={app} nav={nav} />;
  } else {
    page = <Home app={app} nav={nav} people={people} chatsOpen={chatsOpen} onAll={() => setChatsOpen(true)} onMoreSearches={() => setMore(true)} />;
  }

  return (
    <div className={`m-app simple${typing ? " kb-open" : ""}`}>
      {title !== null && (
        <header className="m-header">
          <button className="m-icon" aria-label="Back" onClick={back}>
            <Icon name="back" size={22} />
          </button>
          <h1 className="m-title">{title}</h1>
          {tab === "chat" && !more && (
            <button className="m-icon" aria-label="New chat" onClick={() => app.newConversation()}>
              <Icon name="compose" size={22} />
            </button>
          )}
        </header>
      )}
      <main className="m-main">{page}</main>
    </div>
  );
}

// ---- setting it up --------------------------------------------------------------------

type Stage =
  | { at: "start" }
  | { at: "get"; done: number; left: string | null }
  | { at: "lost"; done: number }
  | { at: "web" }
  | { at: "done"; web: string }
  | { at: "stuck"; text: string }
  | { at: "online"; why?: string };
interface Plan {
  id: string;
  dtype: string;
  sizeBytes: number;
  have: boolean;
}

const offline = (err: unknown) => /Failed to fetch|NetworkError|network|Load failed/i.test(err instanceof Error ? err.message : String(err));

function Setup({ app, nav, onStart, onDone }: { app: CrewbitState; nav: Nav; onStart(): void; onDone(): void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [stage, setStage] = useState<Stage>({ at: "start" });
  const again = useRef<(() => void) | null>(null);
  const appRef = useRef(app);
  appRef.current = app;

  const look = async () => {
    // Safari on phones ends pages that take this much memory.
    if (deviceKind() === "ios") return setStage({ at: "online", why: SETUP.noModelsHere });
    setPlan(null);
    setStage({ at: "start" });
    const device = await detectDevice();
    const id = pickForBrowser(device.device === "webgpu", (navigator as Navigator & { deviceMemory?: number }).deviceMemory);
    if (!id) return setStage({ at: "online", why: SETUP.tooSlowHere });
    const [have] = downloadedModels();
    if (have) return setPlan({ id: have.id, dtype: have.dtype, sizeBytes: have.sizeBytes, have: true });
    try {
      const found = await planDownload(id, device);
      const space = await storageEstimate();
      if (space && space.quota - space.usage < found.sizeBytes * 1.1) return setStage({ at: "stuck", text: SETUP.full(sizeText(found.sizeBytes * 1.1), sizeText(space.quota - space.usage)) });
      setPlan({ id, ...found, have: false });
    } catch (err) {
      setStage({ at: "stuck", text: offline(err) ? "There's no internet right now. Check your connection, then try again." : SETUP.gone });
    }
  };
  useEffect(() => void look(), []);

  const addPals = (provider: string, model: string) => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(PALS_KEY);
    } catch {
      // Made new then.
    }
    const made = makePals(appRef.current.agents, readPalIds(raw), provider, model);
    try {
      localStorage.setItem(PALS_KEY, JSON.stringify(made.ids));
    } catch {
      // Only matters for a second setup.
    }
    made.pals.forEach((a) => appRef.current.saveAgent(a));
  };
  const finish = async () => {
    setStage({ at: "web" });
    setStage({ at: "done", web: WEB_TEXT[await checkWeb(webResearch)] });
  };

  const run = async (p: Plan) => {
    onStart();
    const awake = await navigator.wakeLock?.request("screen").catch(() => null);
    const began = Date.now();
    try {
      for (let from = 0; ; ) {
        try {
          setStage({ at: "get", done: p.have ? 1 : from, left: null });
          // Also starts it, so what doesn't work here shows now.
          await downloadModel(p.id, p.dtype, p.sizeBytes, (f) => {
            from = Math.max(from, Math.min(1, f));
            if (!p.have) setStage({ at: "get", done: from, left: timeLeft(from, (Date.now() - began) / 1000) });
          });
          break;
        } catch (err) {
          if (!offline(err)) {
            // Nothing that can't be used stays behind.
            if (!p.have) await deleteModel(p.id);
            return setStage({ at: "stuck", text: SETUP.wontStartHere });
          }
          setStage({ at: "lost", done: from });
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 10_000);
            again.current = () => {
              clearTimeout(timer);
              resolve();
            };
          });
          again.current = null;
        }
      }
      if (!appRef.current.providers.some((x) => x.id === LOCAL_PROVIDER_ID)) appRef.current.saveProvider({ id: LOCAL_PROVIDER_ID, name: "On this device", kind: "local", baseUrl: "", apiKey: "" });
      addPals(LOCAL_PROVIDER_ID, p.id);
      await finish();
    } finally {
      void awake?.release();
    }
  };

  const getApp = deviceKind() === "android" && !isInstalled() && (
    <div className="setup-app">
      <p className="muted">{SETUP.better}</p>
      <button className="btn" onClick={() => nav.go("get-app")}>
        {SETUP.getApp}
      </button>
    </div>
  );
  if (stage.at === "online")
    return (
      <div className="simple-page">
        <Pals />
        {stage.why && <p className="muted">{stage.why}</p>}
        {getApp}
        <GuideCard
          guide={ONLINE_GUIDE}
          onKey={async (key) => {
            const { provider, model } = await connectOnline(browserFetch, key);
            onStart();
            app.saveProvider(provider);
            addPals(provider.id, model);
            await finish();
          }}
        />
        <Whole />
      </div>
    );

  const bar = stage.at === "get" || stage.at === "lost" ? stage.done : stage.at === "web" ? 1 : null;
  const waking = stage.at === "get" && stage.done >= 0.999;
  const title = waking ? SETUP.waking : { start: SETUP.hello, get: SETUP.getting, lost: SETUP.lost, web: SETUP.web, done: SETUP.done, stuck: SETUP.stuck }[stage.at];
  return (
    <div className="simple-page middle">
      <Pals mood={stage.at === "done" ? "done" : "busy"} />
      <h1>{title}</h1>
      {bar !== null && (
        <>
          <div className={`setup-bar${stage.at === "lost" ? " lost" : ""}`} role="progressbar" aria-valuenow={Math.floor(bar * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={title}>
            <i style={{ width: `${Math.max(3, bar * 100)}%` }} />
          </div>
          {stage.at === "get" && !waking && <p>{[`${Math.floor(bar * 100)}%`, stage.left].filter(Boolean).join(", ")}</p>}
        </>
      )}
      {stage.at === "start" && (
        <>
          <p className="muted">{!plan ? SETUP.checking : plan.have ? SETUP.haveIt : deviceKind() === "android" ? SETUP.about(sizeText(plan.sizeBytes)) : SETUP.aboutHere(sizeText(plan.sizeBytes))}</p>
          <button className="btn primary big" disabled={!plan} onClick={() => plan && void run(plan)}>
            {SETUP.go}
          </button>
          {getApp}
          <Whole />
        </>
      )}
      {stage.at === "get" && <p className="muted">{SETUP.waitHere}</p>}
      {stage.at === "lost" && (
        <>
          <p className="muted">{SETUP.lostHere}</p>
          <button className="btn" onClick={() => again.current?.()}>
            Try now
          </button>
        </>
      )}
      {stage.at === "done" && (
        <>
          <p className="muted">
            {SETUP.doneAbout} {stage.web}
          </p>
          <button className="btn primary big" onClick={onDone}>
            {SETUP.meet}
          </button>
        </>
      )}
      {stage.at === "stuck" && (
        <>
          <p className="muted">{stage.text}</p>
          <button className="btn primary big" onClick={() => void look()}>
            Try again
          </button>
          <button className="btn" onClick={() => setStage({ at: "online" })}>
            {ONLINE_GUIDE.title}
          </button>
          <Whole />
        </>
      )}
    </div>
  );
}

const Whole = () => (
  <button className="link-btn muted" onClick={() => showWhole(true)}>
    {SETUP.whole}
  </button>
);

// ---- once it works ------------------------------------------------------------------------

function Home({ app, nav, people, chatsOpen, onAll, onMoreSearches }: { app: CrewbitState; nav: Nav; people: Contact[]; chatsOpen: boolean; onAll(): void; onMoreSearches(): void }) {
  const chats = app.conversations.filter((c) => c.messages.length > 0 || c.waiting);
  return (
    <div className="simple-page">
      <header>
        <h1>Who can help?</h1>
        <button className="m-icon" aria-label="Settings" onClick={() => nav.go("settings")}>
          <Icon name="settings" size={24} />
        </button>
      </header>
      <MoreSearches onPress={onMoreSearches} />
      {app.error && (
        <div className="banner error" onClick={app.clearError}>
          {app.error}
        </div>
      )}
      <div className="helpers">
        {people.map((who) => (
          <button
            key={who.key}
            className="card helper"
            onClick={() => {
              app.chatWith(who);
              nav.go("chat");
            }}
          >
            <Face who={who} size={64} />
            <span>
              <strong className="title">{who.name}</strong>
              <span className="muted">{who.agent?.tagline || who.members.map((m) => m.name).join(", ")}</span>
            </span>
          </button>
        ))}
      </div>
      {chats.length > 0 && <h2>Earlier</h2>}
      {chats.slice(0, chatsOpen ? undefined : 5).map((c) => {
        const job = jobOf(c, app);
        const who = contactOf(app.crews.find((x) => x.id === c.crewId), app.agents);
        const note = job.state === "working" ? "Working on it" : job.state === "needs" ? "Needs you" : job.fresh ? "New answer" : ago(c.updatedAt);
        return (
          <div key={c.id} className="earlier">
            <button
              onClick={() => {
                app.selectConversation(c.id);
                nav.go("chat");
              }}
            >
              {who && <Face who={who} size={38} />}
              <span>
                <span className="m-list-title">{c.title}</span>
                <span className={`small state-${job.fresh ? "fresh" : job.state}`}>{note}</span>
              </span>
            </button>
            <button className="m-icon" aria-label={`Delete ${c.title}`} onClick={() => confirm(`Delete "${c.title}"?`) && app.deleteConversation(c.id)}>
              <Icon name="trash" size={18} />
            </button>
          </div>
        );
      })}
      {chats.length > 5 && !chatsOpen && (
        <button className="btn" onClick={onAll}>
          Show all
        </button>
      )}
    </div>
  );
}

function SimpleSettings({ app, nav, ready, onSearches }: { app: CrewbitState; nav: Nav; ready: ReturnType<typeof readyAgents>; onSearches(): void }) {
  const [open, setOpen] = useState<"connect" | "look" | null>(nav.intent?.kind === "connect" ? "connect" : null);
  useEffect(() => {
    if (nav.intent?.kind === "connect") nav.clearIntent();
  }, [nav]);
  const cfg = loadResearchConfig();
  const own = cfg.search !== "tavily" || !!cfg.tavilyKey;
  const web = ready.some((a) => a.webSearch);
  const used = downloadedModels().filter((m) => app.agents.some((a) => a.provider === LOCAL_PROVIDER_ID && a.model === m.id));
  const online = ready.some((a) => app.providers.find((p) => p.id === a.provider)?.kind !== "local");
  const line = (icon: IconName, name: string, about: string, onClick: () => void, expanded?: boolean) => (
    <button className="card helper line" onClick={onClick} aria-expanded={expanded}>
      <Icon name={icon} size={24} />
      <span>
        <strong>{name}</strong>
        <span className="muted">{about}</span>
      </span>
      <Icon name={expanded ? "down" : "next"} size={18} />
    </button>
  );
  return (
    <div className="simple-page form">
      <section className="section">
        <h3>Web search</h3>
        <p className="muted">{web ? SETUP.webOn : SETUP.webOff}</p>
        <div className="actions">
          <button className={web ? "btn" : "btn primary"} onClick={() => withWeb(ready, !web).forEach((a) => app.saveAgent(a))}>
            {web ? "Turn off" : "Turn on"}
          </button>
          {web && !own && (
            <button className="btn" onClick={onSearches}>
              Get more searches, free
            </button>
          )}
        </div>
      </section>
      {line("today", "Calendar, mail and files", "Let your Things read them, if you want", () => setOpen(open === "connect" ? null : "connect"), open === "connect")}
      {open === "connect" && <ConnectorsSection app={app} />}
      {line("picture", "Look", "Colours and shapes", () => setOpen(open === "look" ? null : "look"), open === "look")}
      {open === "look" && (
        <section className="section">
          <p className="muted">{SETUP.looks}</p>
          <LookPicker />
        </section>
      )}
      <section className="section">
        <h3>Privacy</h3>
        <p className="muted">{online ? SETUP.privacyOnline : SETUP.privacy}</p>
      </section>
      {used.length > 0 && (
        <section className="section">
          <h3>Space on this device</h3>
          <p className="muted">{SETUP.space(sizeText(used.reduce((n, m) => n + m.sizeBytes, 0)))}</p>
          <div className="actions">
            <button
              className="btn"
              onClick={async () => {
                if (!confirm("Remove the download? Your Things can't answer until you set them up again. Your chats stay.")) return;
                for (const m of used) await deleteModel(m.id);
                nav.go("work");
              }}
            >
              Free up the space
            </button>
          </div>
        </section>
      )}
      {!isInstalled() && line("download", SETUP.getApp, "For your phone or computer", () => nav.go("get-app"))}
      {line("settings", "Show everything", SETUP.wholeAbout, () => showWhole(true))}
    </div>
  );
}
