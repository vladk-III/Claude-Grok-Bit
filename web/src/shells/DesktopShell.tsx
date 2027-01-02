import { useState } from "react";
import { HOUSE } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { AgentsView } from "../components/AgentsView";
import { AppsView } from "../components/AppsView";
import { ChatView } from "../components/ChatView";
import { ComputerView } from "../components/ComputerView";
import { CrewsView } from "../components/CrewsView";
import { GetAppView } from "../components/GetAppView";
import { Icon } from "../components/Icon";
import { SkillsView } from "../components/SkillsView";
import { SettingsView } from "../components/SettingsView";
import { TeamView } from "../components/TeamView";
import { WorkView } from "../components/WorkView";
import { SyncBadge, UNDER, initialTab, useNav } from "./common";

/** Sidebar layout for computers and tablets. */
export function DesktopShell({ app }: { app: CrewbitState }) {
  const { tab, setTab, nav } = useNav(initialTab());
  const at = UNDER[tab] ?? tab;
  const [again, setAgain] = useState(0);
  const waiting = app.board.needs.length;

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><Icon name="bolt" size={18} fill /></span> Thingkin
        </div>
        <button
          className="btn primary wide new-chat"
          onClick={() => nav.go("team", { kind: "member", key: "" })}
        >
          <Icon name="compose" size={18} /> New chat
        </button>
        <div className="side-nav main-nav">
          <button className={at === "team" ? "active" : ""} onClick={() => nav.go("team", { kind: "member", key: "" })}>
            <Icon name="house" /> {HOUSE.title} <span className="count">{app.agents.length}</span>
          </button>
          <button className={at === "work" ? "active" : ""} onClick={() => setTab("work")}>
            <Icon name="work" /> Work {waiting > 0 && <span className="badge" aria-label={`${waiting} waiting for you`}>{waiting}</span>}
          </button>
          <button className={tab === "skills" ? "active" : ""} onClick={() => (tab === "skills" ? setAgain((n) => n + 1) : nav.go("skills"))}>
            <Icon name="store" /> Store
          </button>
          <button className={tab === "apps" ? "active" : ""} onClick={() => nav.go("apps")}>
            <Icon name="today" /> Today
          </button>
        </div>
        <p className="muted small side-label">Chats and jobs</p>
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
        {tab === "work" && <WorkView app={app} nav={nav} />}
        {tab === "team" && <TeamView app={app} nav={nav} />}
        {tab === "agents" && <AgentsView app={app} nav={nav} />}
        {tab === "crews" && <CrewsView app={app} nav={nav} />}
        {tab === "skills" && <SkillsView key={again} app={app} nav={nav} />}
        {tab === "apps" && <AppsView app={app} nav={nav} />}
        {tab === "settings" && <SettingsView app={app} nav={nav} onOpenComputer={() => setTab("computer")} />}
        {tab === "computer" && <ComputerView app={app} nav={nav} />}
        {tab === "get-app" && <GetAppView onOpenComputer={() => setTab("computer")} />}
      </main>
    </div>
  );
}
