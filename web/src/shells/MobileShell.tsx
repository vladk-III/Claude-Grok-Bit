import { useEffect, useState } from "react";
import { ago, contactOf, HOUSE, type IconName } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { AgentsView } from "../components/AgentsView";
import { AppsView } from "../components/AppsView";
import { ChatView } from "../components/ChatView";
import { CrewsView } from "../components/CrewsView";
import { GetAppView } from "../components/GetAppView";
import { Icon } from "../components/Icon";
import { SkillsView } from "../components/SkillsView";
import { SettingsView } from "../components/SettingsView";
import { isInstalled } from "../install";
import { TeamView } from "../components/TeamView";
import { WorkView } from "../components/WorkView";
import { SyncBadge, UNDER, initialTab, useNav, type Tab } from "./common";

const ALL_TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: "team", label: HOUSE.tab, icon: "house" },
  { id: "work", label: "Work", icon: "work" },
  { id: "skills", label: "Store", icon: "store" },
  { id: "apps", label: "Today", icon: "today" },
  { id: "settings", label: "Settings", icon: "settings" },
  { id: "get-app", label: "Get app", icon: "download" },
];
// Once installed, the "Get app" tab has done its job.
const TABS = isInstalled() ? ALL_TABS.filter((t) => t.id !== "get-app") : ALL_TABS;

/** Phone layout: header, one screen at a time, bottom tab bar. */
export function MobileShell({ app }: { app: CrewbitState }) {
  const { tab, setTab, nav } = useNav(initialTab() === "computer" ? "get-app" : initialTab());
  const at = UNDER[tab] ?? tab;
  const [again, setAgain] = useState(0);
  const who = contactOf(app.activeCrew, app.agents);
  const [chatsOpen, setChatsOpen] = useState(false);
  // Hide the tab bar while typing, so the keyboard leaves room for the chat.
  const [typing, setTyping] = useState(false);

  useKeyboardAwareHeight();

  const title = tab === "chat" ? (app.active?.messages.length ? app.active.title : who?.name ?? "New chat") : tab === "agents" ? "Thing" : tab === "crews" ? "Kin" : tab === "team" ? HOUSE.title : ALL_TABS.find((t) => t.id === tab)!.label;

  return (
    <div className={`m-app${typing ? " kb-open" : ""}`}>
      <header className="m-header">
        {tab === "chat" ? (
          <button className="m-icon" aria-label="Back" onClick={nav.back}>
            <Icon name="back" size={22} />
          </button>
        ) : (
          <span className="m-brand"><Icon name="bolt" size={18} fill /></span>
        )}
        <h1 className="m-title">{title}</h1>
        <SyncBadge app={app} compact />
        {tab === "chat" && (
          <button className="m-icon" aria-label="Your chats" onClick={() => setChatsOpen(true)}>
            <Icon name="menu" size={22} />
          </button>
        )}
        {tab === "chat" && (
          <button className="m-icon accent" aria-label="New chat" onClick={() => app.newConversation()}>
            <Icon name="compose" size={22} />
          </button>
        )}
      </header>

      <main className="m-main">
        {tab === "chat" && (
          <ChatView app={app} nav={nav} variant="mobile" onOpenSettings={() => setTab("settings")} onTypingChange={setTyping} />
        )}
        {tab === "work" && <WorkView app={app} nav={nav} phone onTypingChange={setTyping} />}
        {tab === "team" && <TeamView app={app} nav={nav} />}
        {tab === "agents" && <AgentsView app={app} nav={nav} />}
        {tab === "crews" && <CrewsView app={app} nav={nav} />}
        {tab === "skills" && <SkillsView key={again} app={app} nav={nav} />}
        {tab === "apps" && <AppsView app={app} nav={nav} />}
        {tab === "settings" && <SettingsView app={app} nav={nav} />}
        {tab === "get-app" && <GetAppView />}
      </main>

      {!typing && tab !== "chat" && (
        <nav className="m-tabs">
          {TABS.map((t) => (
            <button key={t.id} className={at === t.id ? "active" : ""} aria-current={at === t.id ? "page" : undefined} onClick={() => t.id === "skills" && tab === "skills" ? setAgain((n) => n + 1) : nav.go(t.id, t.id === "team" ? { kind: "member", key: "" } : undefined)}>
              <Icon name={t.icon} size={22} />
              <span>{t.label}</span>
              {t.id === "work" && app.board.needs.length > 0 && <span className="badge" aria-label={`${app.board.needs.length} waiting for you`}>{app.board.needs.length}</span>}
            </button>
          ))}
        </nav>
      )}

      {chatsOpen && (
        <div className="m-sheet" role="dialog" aria-label="Your chats">
          <header className="m-header">
            <h1 className="m-title">Chats</h1>
            <button className="m-text-btn" onClick={() => setChatsOpen(false)}>
              Done
            </button>
          </header>
          <button
            className="btn primary m-wide"
            onClick={() => {
              setChatsOpen(false);
              nav.go("team", { kind: "member", key: "" });
            }}
          >
            New chat
          </button>
          <div className="m-list">
            {app.conversations.length === 0 && <p className="muted m-pad">No chats yet.</p>}
            {app.conversations.map((c) => (
              <div key={c.id} className={`m-list-item ${c.id === app.active?.id ? "active" : ""}`}>
                <button
                  className="m-list-main"
                  onClick={() => {
                    app.selectConversation(c.id);
                    setChatsOpen(false);
                  }}
                >
                  <span className="m-list-title">{c.title}</span>
                  <span className="muted small">
                    {[contactOf(app.crews.find((x) => x.id === c.crewId), app.agents)?.name, ago(c.updatedAt)].filter(Boolean).join(" · ")}
                  </span>
                </button>
                <button
                  className="m-icon"
                  aria-label={`Delete ${c.title}`}
                  onClick={() => confirm(`Delete "${c.title}"?`) && app.deleteConversation(c.id)}
                >
                  <Icon name="trash" size={18} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Keep the app exactly as tall as the part of the screen the keyboard leaves
 * free, so the message box sits right above the keyboard. Browsers that honour
 * `interactive-widget=resizes-content` (Chrome on Android) already shrink the
 * page; this covers the rest (Safari, Samsung Internet, older Chrome), which
 * only shrink the visual viewport and pan the page under the keyboard.
 */
export function useKeyboardAwareHeight() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const apply = () => {
      root.style.setProperty("--app-h", `${Math.round(vv.height)}px`);
      // Undo the browser panning the page up to reveal the focused field.
      if (vv.offsetTop > 0 || window.scrollY > 0) window.scrollTo(0, 0);
    };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    return () => {
      vv.removeEventListener("resize", apply);
      vv.removeEventListener("scroll", apply);
      root.style.removeProperty("--app-h");
    };
  }, []);
}
