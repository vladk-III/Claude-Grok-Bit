import { useMemo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { outlineOf, type Agent, type ChatMessage, type MiniApp } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { DraftCard } from "./DayDraft";
import { AddedRows } from "./Today";
import { Icon, tint, Glyph } from "./Icon";
import { PictureView } from "./Pictures";

export function MessageBubble({
  app,
  message,
  agent,
  streaming,
  onKeepLayout,
  madeApp,
  onOpenApp,
}: {
  app: CrewbitState;
  message: ChatMessage;
  agent?: Agent;
  streaming: boolean;
  onKeepLayout(id: string): void;
  /** An app this message built or changed. */
  madeApp?: MiniApp;
  onOpenApp?(id: string): void;
}) {
  const hasLayout = useMemo(() => !streaming && message.role === "agent" && outlineOf(message.text) !== null, [streaming, message.role, message.text]);
  if (message.role === "user") {
    return (
      <div className="msg user">
        {message.pictures && (
          <div className="pictures">
            {message.pictures.map((p) => (
              <PictureView key={p.id} app={app} picture={p} />
            ))}
          </div>
        )}
        <div className="bubble">{message.text}</div>
        {app.running && message.status && <div className="muted small">{message.status}…</div>}
        {message.seen && (
          <details className="thinking">
            <summary>What your agents were told about the picture</summary>
            <div>{message.seen}</div>
          </details>
        )}
        {message.error && <div className="msg-error"><Glyph icon="⚠️" /> {message.error}</div>}
      </div>
    );
  }

  const color = agent?.color ?? "#64748b";
  return (
    <div className="msg agent">
      <div className="avatar" style={tint(color)}>
        <Glyph icon={agent?.emoji ?? "🤖"} />
      </div>
      <div className="msg-body">
        <div className="msg-name">
          {message.agentName ?? agent?.name ?? "Agent"}
          {message.model && <span className="msg-model">{message.model}</span>}
        </div>
        {((message.searches?.length ?? 0) > 0 || (message.tools?.length ?? 0) > 0) && (
          <div className="searches">
            {message.searches?.map((q, i) => (
              <span key={`s${i}`} className="chip small">
                {q}
              </span>
            ))}
            {message.tools?.map((t, i) => (
              <span key={`t${i}`} className={`chip small ${t.ok ? "" : "chip-error"}`}>
                {!t.ok && <Glyph icon="⚠️" />} {t.label}
              </span>
            ))}
          </div>
        )}
        {message.thinking && (
          <details className="thinking">
            <summary>Thinking</summary>
            <div>{message.thinking}</div>
          </details>
        )}
        {message.text ? (
          <div className="markdown">
            <Markdown
              remarkPlugins={[remarkGfm]}
              components={{ a: (props) => <a {...props} target="_blank" rel="noreferrer" /> }}
            >
              {message.text}
            </Markdown>
          </div>
        ) : (
          streaming && !message.error && <div className="muted small">{message.status ?? "thinking"}…</div>
        )}
        {message.error && <div className="msg-error"><Glyph icon="⚠️" /> {message.error}</div>}
        {message.draft && <DraftCard store={app.appStore} draft={message.draft} />}
        {message.added && <AddedRows store={app.appStore} added={message.added} onOpen={onOpenApp} />}
        {madeApp && !message.added && (
          <button className="app-card" onClick={() => onOpenApp?.(madeApp.id)}>
            <span className="app-icon"><Glyph icon={madeApp.icon} /></span>
            <strong>{madeApp.name}</strong>
            <span className="app-open">Open</span>
            <Icon name="next" size={18} />
          </button>
        )}
        <div className="msg-actions">
        {message.text && !streaming && (
          <button className="link-btn" onClick={() => void navigator.clipboard?.writeText(message.text)}>
            Copy
          </button>
        )}
        {hasLayout && (
          <button className="link-btn" title="Answer similar requests with this layout" onClick={() => onKeepLayout(message.id)}>
            Use this layout again
          </button>
        )}
        </div>
      </div>
    </div>
  );
}
