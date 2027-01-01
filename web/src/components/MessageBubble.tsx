import { useMemo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { COMPLAINTS, outlineOf, standing, type Agent, type ChatMessage, type MiniApp } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { DraftCard } from "./DayDraft";
import { AddedRows } from "./Today";
import { AgentIcon, Icon, tint, Glyph } from "./Icon";
import { PictureView } from "./Pictures";

export function MessageBubble({
  app,
  message,
  agent,
  streaming,
  onKeepLayout,
  madeApp,
  onOpenApp,
  chatId,
  onWeak,
}: {
  app: CrewbitState;
  chatId: string;
  /** Opens the page of an agent that does badly. */
  onWeak?(agentId: string): void;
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
        {!!chatId && app.runningIds.includes(chatId) && message.status && <div className="muted small">{message.status}…</div>}
        {message.seen && (
          <details className="thinking">
            <summary>What your Things were told about the picture</summary>
            <div>{message.seen}</div>
          </details>
        )}
        {message.error && <div className="msg-error"><Glyph icon="⚠️" /> {message.error}</div>}
      </div>
    );
  }

  const why = agent?.record?.find((v) => v.msg === message.id)?.why;
  const color = agent?.color ?? "#64748b";
  return (
    <div className="msg agent">
      <div className="avatar" style={tint(color)}>
        <AgentIcon emoji={agent?.emoji ?? "🤖"} color={color} mood={streaming && !message.text && !message.error ? "think" : undefined} />
      </div>
      <div className="msg-body">
        <div className="msg-name">
          {message.agentName ?? agent?.name ?? "Thing"}
          {onWeak && message.model && <span className="msg-model">{message.model}</span>}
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
              components={{
                a: (props) => <a {...props} target="_blank" rel="noreferrer" />,
                // Never loaded by itself: a page an agent read could use a picture's address to carry the chat away.
                img: ({ src, alt }) => (typeof src === "string" && src ? <a href={src} target="_blank" rel="noreferrer">{alt || "Picture"}</a> : null),
              }}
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
        {agent && message.text && !streaming && (
          <>
            {([true, false] as const).map((good) => {
              const on = message.rating === (good ? "good" : "bad");
              return (
                <button key={String(good)} className={`thumb ${on ? (good ? "ok" : "danger-text") : ""}`} aria-pressed={on} aria-label={good ? "Good answer" : "Bad answer"} title={good ? "Good answer" : "Bad answer"} onClick={() => app.rate(chatId, message.id, on ? null : good)}>
                  <Icon name={good ? "good" : "bad"} size={18} />
                </button>
              );
            })}
          </>
        )}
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
        {agent && message.rating === "bad" && (
          <div className="who why">
            {COMPLAINTS.map((c) => (
              <button key={c.id} className={`chip toggle ${why === c.id ? "on" : ""}`} aria-pressed={why === c.id} onClick={() => app.rate(chatId, message.id, false, why === c.id ? undefined : c.id)}>
                {c.label}
              </button>
            ))}
            {onWeak && standing(agent).level === "weak" && (
              <button className="link-btn accent" onClick={() => onWeak(agent.id)}>
                {agent.name} isn't doing well. See what you can do
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
