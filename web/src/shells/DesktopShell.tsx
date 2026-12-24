import { useMemo, useState } from "react";
import type { CrewbitState } from "@crewbit/shared/react";
import { AgentsView } from "../components/AgentsView";
import { AppsView } from "../components/AppsView";
import { ChatView } from "../components/ChatView";
import { ComputerView } from "../components/ComputerView";
import { CrewsView } from "../components/CrewsView";
import { GetAppView } from "../components/GetAppView";
import { Icon } from "../components/Icon";
import { SettingsView } from "../components/SettingsView";
import { SyncBadge, initialTab, type Intent, type Nav, type Tab } from "./common";

/** Sidebar layout for computers and tablets. */
export function DesktopShell({ app }: { app: CrewbitState }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [intent, setIntent] = useState<Intent | null>(null);
  const nav: Nav = useMemo(
    () => ({
      go: (t, i) => {
        setIntent(i ?? null);
        setTab(t);
      },
      intent,
      clearIntent: () => setIntent(null),
    }),
    [intent],
  );

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><Icon name="bolt" size={18} fill /></span> Crewbit
        </div>
        <button
          className="btn wide new-chat"
          onClick={() => {
            app.newConversation();
            setTab("chat");
          }}
        >
          <Icon name="compose" size={18} /> New chat
        </button>
        <div className="quick-row">
          <button className="btn" onClick={() => nav.go("agents", { kind: "new-agent" })}>
            + Agent
          </button>
          <button className="btn" onClick={() => nav.go("crews", { kind: "new-crew" })}>
            + Crew
          </button>
        </div>
        <nav className="conv-list">
          {app.conversations.length === 0 && <p className="muted small">No chats yet.</p>}
          {app.conversations.map((c) => (
            <div
              key={c.id}
              className={`conv ${c.id === app.active?.id && tab === "chat" ? "active" : ""}`}
              onClick={() => {
                app.selectConversation(c.id);
                setTab("chat");
              }}
            >
              <span className="conv-title">{c.title}</span>
              <button
                className="icon-btn"
                title="Delete chat"
                aria-label={`Delete ${c.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirm(`Delete "${c.title}"?`)) app.deleteConversation(c.id);
                }}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
        </nav>
        <SyncBadge app={app} />
        <div className="side-nav">
          <button className={tab === "agents" ? "active" : ""} onClick={() => setTab("agents")}>
            <Icon name="agents" /> Agents <span className="count">{app.agents.length}</span>
          </button>
          <button className={tab === "crews" ? "active" : ""} onClick={() => setTab("crews")}>
            <Icon name="crews" /> Crews <span className="count">{app.crews.length}</span>
          </button>
          <button className={tab === "apps" ? "active" : ""} onClick={() => nav.go("apps")}>
            <Icon name="apps" /> Apps <span className="count">{app.apps.length}</span>
          </button>
          <button className={tab === "computer" ? "active" : ""} onClick={() => setTab("computer")}>
            <Icon name="computer" /> This computer + phones
          </button>
          <button className={tab === "settings" ? "active" : ""} onClick={() => setTab("settings")}>
            <Icon name="settings" /> Settings
          </button>
          <button className={tab === "get-app" ? "active" : ""} onClick={() => setTab("get-app")}>
            <Icon name="download" /> Get the app
          </button>
        </div>
      </aside>

      <main className="main">
        {tab === "chat" && <ChatView app={app} nav={nav} onOpenSettings={() => setTab("settings")} />}
        {tab === "agents" && <AgentsView app={app} nav={nav} />}
        {tab === "crews" && <CrewsView app={app} nav={nav} />}
        {tab === "apps" && <AppsView app={app} nav={nav} />}
        {tab === "settings" && <SettingsView app={app} nav={nav} onOpenComputer={() => setTab("computer")} />}
        {tab === "computer" && <ComputerView app={app} nav={nav} />}
        {tab === "get-app" && <GetAppView onOpenComputer={() => setTab("computer")} />}
      </main>
    </div>
  );
}
