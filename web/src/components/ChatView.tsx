import { useEffect, useRef, useState } from "react";
import type { CrewbitState } from "@crewbit/shared/react";
import { useConnectors } from "../connectors/context";
import { connectGoogle } from "../connectors/google";
import type { Nav } from "../shells/common";
import { MessageBubble } from "./MessageBubble";

const MODE_LABEL = { parallel: "all at once", relay: "in turn", roundtable: "roundtable" } as const;

export function ChatView({
  app,
  onOpenSettings,
  variant = "desktop",
  onTypingChange,
  nav,
}: {
  app: CrewbitState;
  nav?: Nav;
  onOpenSettings: () => void;
  variant?: "desktop" | "mobile";
  onTypingChange?: (typing: boolean) => void;
}) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (nav?.intent?.kind === "draft") {
      setDraft(nav.intent.text);
      nav.clearIntent();
    }
  }, [nav]);
  const messages = app.active?.messages ?? [];
  const crew = app.activeCrew;
  const agentsById = new Map(app.agents.map((a) => [a.id, a]));
  // Agent replies after the latest user message belong to the run in progress.
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
  const { google, refreshGoogle } = useConnectors();
  const crewAgents = app.agents.filter((a) => crew?.agentIds.includes(a.id) || crew?.synthesizerId === a.id);
  const googleExpired =
    google.connected && google.expired && crewAgents.some((a) => a.connectors?.some((c) => c === "calendar" || c === "gmail"));
  // Providers this crew needs that have no API key yet (direct mode only).
  const crewAgentIds = new Set([...(crew?.agentIds ?? []), ...(crew?.synthesizerId ? [crew.synthesizerId] : [])]);
  const missingKeys =
    app.runMode === "direct"
      ? app.providers.filter(
          (p) => p.kind !== "local" && !p.apiKey && p.baseUrl.indexOf("localhost") === -1 && app.agents.some((a) => crewAgentIds.has(a.id) && a.provider === p.id),
        )
      : [];

  // Keep the newest message in view while streaming.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 200) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const submit = () => {
    if (!draft.trim() || app.running) return;
    // Nobody to answer yet: set that up first, then come back to this message.
    if (!crew && nav) return nav.go("crews", { kind: "new-crew", draft });
    void app.send(draft);
    setDraft("");
    // On phones, close the keyboard so the reply has the whole screen.
    if (variant === "mobile") inputRef.current?.blur();
  };

  const pickCrew = (crewId: string) => {
    if (app.active) app.setConversationCrew(app.active.id, crewId);
    else app.newConversation(crewId);
  };

  return (
    <div className="chat">
      {variant === "mobile" ? (
        <div className="m-crews" role="tablist" aria-label="Crew">
          {app.crews.map((c) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={c.id === crew?.id}
              className={`m-crew ${c.id === crew?.id ? "active" : ""}`}
              onClick={() => pickCrew(c.id)}
            >
              {c.name}
            </button>
          ))}
          {nav && (
            <button className="m-crew add" onClick={() => nav.go("crews", { kind: "new-crew" })}>
              ＋ New crew
            </button>
          )}
        </div>
      ) : (
      <div className="crew-bar">
        <label className="muted small">Crew</label>
        <select
          value={crew?.id ?? ""}
          onChange={(e) => (e.target.value === "__new" ? nav?.go("crews", { kind: "new-crew" }) : pickCrew(e.target.value))}
        >
          {!crew && <option value="">None yet</option>}
          {app.crews.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          {nav && <option value="__new">＋ New crew…</option>}
        </select>
        {crew && (
          <span className="crew-members">
            {crew.agentIds.map((id) => agentsById.get(id)).filter(Boolean).map((a) => (
              <span key={a!.id} className="chip" style={{ borderColor: a!.color }}>
                {a!.emoji} {a!.name}
              </span>
            ))}
            {crew.agentIds.length > 1 && (
              <span className="muted small">
                {MODE_LABEL[crew.mode]}
                {crew.mode === "roundtable" ? ` × ${crew.rounds}` : ""}
              </span>
            )}
            {crew.synthesizerId && agentsById.get(crew.synthesizerId) && (
              <span className="muted small">→ {agentsById.get(crew.synthesizerId)!.name} sums up</span>
            )}
          </span>
        )}
      </div>
      )}

      <div className="messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="empty">
            <div className="empty-mark">⚡</div>
            <h2>What's on your mind?</h2>
            <p className="muted">
              {crew ? (
                <>
                  Type below to ask <strong>{crew.name}</strong>, or set up something new.
                </>
              ) : (
                "First pick who answers you. It takes a few clicks."
              )}
            </p>
            {nav && (
              <div className="quick-start">
                {crew && (
                  <button className="quick-card primary" onClick={() => inputRef.current?.focus()}>
                    <span className="quick-icon">💬</span>
                    <span>
                      <strong>Ask {crew.name}</strong>
                      <span className="small">Start typing</span>
                    </span>
                  </button>
                )}
                <button className={`quick-card ${crew ? "" : "primary"}`} onClick={() => nav.go("crews", { kind: "new-crew", draft })}>
                  <span className="quick-icon">👥</span>
                  <span>
                    <strong>{crew ? "Build a crew" : "Set up your first crew"}</strong>
                    <span className="small muted">From a suggestion, or your own</span>
                  </span>
                </button>
                <button className="quick-card" onClick={() => nav.go("agents", { kind: "new-agent" })}>
                  <span className="quick-icon">🤖</span>
                  <span>
                    <strong>Create an agent</strong>
                    <span className="small muted">Your own persona</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
        {messages.map((m, i) => (
          <MessageBubble
            key={m.id}
            message={m}
            agent={m.agentId ? agentsById.get(m.agentId) : undefined}
            streaming={app.running && i > lastUserIndex}
          />
        ))}
        {app.running && messages[messages.length - 1]?.role === "user" && (
          <div className="typing">
            <span />
            <span />
            <span />
          </div>
        )}
      </div>

      {googleExpired && (
        <div className="banner warn">
          Your Google sign-in has expired, so agents can't read your calendar or email.{" "}
          <button
            className="btn small-btn"
            onClick={() => {
              connectGoogle().then(refreshGoogle, refreshGoogle);
            }}
          >
            Reconnect
          </button>
        </div>
      )}

      {missingKeys.length > 0 && (
        <div className="banner warn" onClick={onOpenSettings}>
          Add your API key for {missingKeys.map((p) => p.name).join(", ")} in <u>Settings</u> to start chatting.
        </div>
      )}

      {app.error && (
        <div className="banner error" onClick={app.clearError}>
          {app.error} <span className="muted small">(dismiss)</span>
        </div>
      )}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          ref={inputRef}
          value={draft}
          rows={1}
          placeholder={`Message ${crew?.name ?? "Crewbit"}…`}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => {
            onTypingChange?.(true);
            // Once the keyboard is up, show the newest message just above the box.
            setTimeout(() => {
              const el = scrollRef.current;
              if (el) el.scrollTop = el.scrollHeight;
              inputRef.current?.scrollIntoView({ block: "nearest" });
            }, 350);
          }}
          onBlur={() => onTypingChange?.(false)}
          enterKeyHint={variant === "mobile" ? "send" : undefined}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {app.running ? (
          <button type="button" className="btn danger" onClick={app.stop}>
            Stop
          </button>
        ) : (
          <button type="submit" className="btn primary" disabled={!draft.trim()}>
            Send
          </button>
        )}
      </form>
    </div>
  );
}
