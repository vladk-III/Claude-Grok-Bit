import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { examplesFor, REVIEW_START, connectorOffer, contactOf, connectorsFor, providerNeedsKey, withConnector } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { useConnectors } from "../connectors/context";
import type { Nav } from "../shells/common";
import { Icon, Glyph } from "./Icon";
import { shrinkPicture } from "../pictures";
import { useVoice } from "../voice";
import { ContextBar } from "./ContextBar";
import { MoreSearches } from "./Guide";
import { MemoryCard } from "./Memory";
import { MessageBubble } from "./MessageBubble";
import { Face, WhoPicker } from "./People";
import { PictureView } from "./Pictures";

export function ChatView({
  app,
  onOpenSettings,
  variant = "desktop",
  onTypingChange,
  nav,
  simple,
}: {
  /** For the simple version of the app. */
  simple?: { onMoreSearches(): void };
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
      const { text, send } = nav.intent;
      nav.clearIntent();
      if (send && app.activeCrew) void app.send(text);
      else setDraft(text);
    }
  }, [nav]);
  const messages = app.active?.messages ?? [];
  const chatId = app.active?.id;
  /** Agents are writing in this chat, not in another one. */
  const here = !!chatId && app.runningIds.includes(chatId);
  const waiting = app.active?.waiting;
  const inLine = !!chatId && app.queue.includes(chatId);
  const [picking, setPicking] = useState(false);
  const who = contactOf(app.activeCrew, app.agents);
  // Read once it is on screen, not when it is open in a tab behind others.
  useEffect(() => {
    if (!chatId) return;
    const seen = () => document.visibilityState === "visible" && app.see(chatId);
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [chatId, messages.length, app.see]);
  const crew = app.activeCrew;
  const agentsById = new Map(app.agents.map((a) => [a.id, a]));
  // Agent replies after the latest user message belong to the run in progress.
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
  const { host, accounts } = useConnectors();
  const crewAgents = app.agents.filter((a) => crew?.agentIds.includes(a.id) || crew?.synthesizerId === a.id);
  const googleExpired =
    !!accounts.google?.expired && crewAgents.some((a) => a.connectors?.some((c) => c === "calendar" || c === "gmail" || c === "drive"));
  // The last question needs a source that is off or not connected: offer it here.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const lastUser = messages[lastUserIndex];
  const offer = lastUser && !here && !waiting && dismissed !== lastUser.id ? connectorOffer(messages, crewAgents, host, "web") : null;
  const canUse = offer
    ? crewAgents.filter((a) => connectorsFor(app.providers.find((p) => p.id === a.provider)).some((c) => c.id === offer.connector.id))
    : [];
  const approval = app.approvals.find((a) => a.conversationId === chatId);
  // Providers this crew needs that have no API key yet (direct mode only).
  const crewAgentIds = new Set([...(crew?.agentIds ?? []), ...(crew?.synthesizerId ? [crew.synthesizerId] : [])]);
  const missingKeys =
    app.runMode === "direct"
      ? app.providers.filter(
          (p) => providerNeedsKey(p) && app.agents.some((a) => crewAgentIds.has(a.id) && a.provider === p.id),
        )
      : [];

  // Follow the reply as it grows, until the user scrolls up to read; back at the end, follow again.
  const follow = useRef(true);
  const lastTop = useRef(0);
  const [away, setAway] = useState(false);
  const toEnd = (behavior: ScrollBehavior = "instant") => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior });
  const onScroll = () => {
    const el = scrollRef.current!;
    const left = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (left < 60) follow.current = true;
    else if (el.scrollTop < lastTop.current - 2) follow.current = false;
    lastTop.current = el.scrollTop;
    setAway(!follow.current && left > 200);
  };
  useLayoutEffect(() => {
    follow.current = true;
    lastTop.current = 0;
    setAway(false);
    toEnd();
  }, [chatId]);
  useLayoutEffect(() => {
    if (follow.current) toEnd();
  }, [messages]);

  const voice = useVoice(draft, setDraft, app.showError);
  const fileRef = useRef<HTMLInputElement>(null);
  const addPictures = async (files: Iterable<File>) => {
    for (const f of files) {
      if (!f.type.startsWith("image/")) continue;
      try {
        await app.attach(await shrinkPicture(f));
      } catch (err) {
        app.showError((err as Error).message);
      }
    }
  };
  const ready = draft.trim() !== "" || app.attached.length > 0;

  const submit = () => {
    if (!ready || here) return;
    voice.drop();
    // Nobody to answer yet: set that up first, then come back to this message.
    if (!crew && nav) return nav.go("crews", { kind: "new-crew", draft });
    follow.current = true;
    void app.send(draft);
    setDraft("");
    // On phones, close the keyboard so the reply has the whole screen.
    if (variant === "mobile") inputRef.current?.blur();
  };

  return (
    <div
      className="chat"
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        if (e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        void addPictures(e.dataTransfer.files);
      }}
    >
      {!simple && (variant !== "mobile" || (who && !messages.length)) && (
        <div className="chat-head">
          {variant !== "mobile" && nav && (
            <button className="m-icon" aria-label="Back" title="Back" onClick={nav.back}>
              <Icon name="back" />
            </button>
          )}
          {who && (
            <button className="ask-who" onClick={() => (messages.length ? nav?.go("team", { kind: "member", key: who.key }) : setPicking(true))} aria-label={messages.length ? `About ${who.name}` : `With ${who.name}. Choose someone else`}>
              <Face who={who} size={30} />
              <strong>{who.name}</strong>
              {messages.length ? null : <Icon name="choose" size={16} />}
            </button>
          )}
          {messages.length > 0 && <span className="chat-title muted">{app.active?.title}</span>}
        </div>
      )}
      <div className="messages-wrap">
      <div className="messages" ref={scrollRef} onScroll={onScroll}>
        {messages.length === 0 && (
          <div className="empty">
            <div className="empty-mark">{who ? <Face who={who} size={64} /> : <Icon name="chat" size={30} />}</div>
            <h2>{who ? `Chat with ${who.name}` : "What's on your mind?"}</h2>
            <p className="muted">{who ? who.agent?.tagline || who.members.map((m) => m.name).join(", ") : "First pick who answers you. It takes a few clicks."}</p>
            {simple && (
              <div className="quick-start">
                {examplesFor(who).map((text) => (
                  <button
                    key={text}
                    className="quick-card example"
                    onClick={() => {
                      // One that ends with a colon is for the user to finish.
                      if (!text.endsWith(": ")) return void app.send(text);
                      setDraft(text);
                      inputRef.current?.focus();
                    }}
                  >
                    {text}
                  </button>
                ))}
              </div>
            )}
            {nav && !simple && (
              <div className="quick-start">
                {!crew && (
                  <button className="quick-card primary" onClick={() => nav.go("crews", { kind: "new-crew", draft })}>
                    <span className="quick-icon"><Icon name="crews" /></span>
                    <span>
                      <strong>Set up your first Kin</strong>
                      <span className="small muted">From a suggestion, or your own</span>
                    </span>
                  </button>
                )}
                <button
                  className="quick-card"
                  onClick={() => {
                    setDraft(REVIEW_START);
                    inputRef.current?.focus();
                  }}
                >
                  <span className="quick-icon"><Icon name="research" /></span>
                  <span>
                    <strong>Write a research review</strong>
                    <span className="small muted">Reads several papers and sums them up, with sources</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
        {messages.map((m, i) => (
          <MessageBubble
            key={m.id}
            app={app}
            message={m}
            agent={m.agentId ? agentsById.get(m.agentId) : undefined}
            chatId={chatId!}
            onWeak={simple ? undefined : (id) => nav?.go("team", { kind: "member", key: `a:${id}` })}
            streaming={here && i > lastUserIndex}
            onKeepLayout={app.keepLayout}
            madeApp={m.appId ? app.apps.find((a) => a.id === m.appId) : undefined}
            onOpenApp={(id) => nav?.go("apps", { kind: "app", id })}
          />
        ))}
        {here && messages[messages.length - 1]?.role === "user" && (
          <div className="typing">
            <span />
            <span />
            <span />
          </div>
        )}
      </div>
      {away && (
        <button className="to-end" aria-label="Go to the newest message" onClick={() => toEnd("smooth")}>
          <Icon name="down" size={18} />
        </button>
      )}
      </div>

      {googleExpired && (
        <div className="banner warn">
          Google ended your sign-in, so Things can't read your Gmail, calendar or Drive.{" "}
          <button className="btn small-btn" onClick={() => nav?.go("settings", { kind: "connect" })}>
            Sign in again
          </button>
        </div>
      )}

      {offer && canUse.length > 0 && (
        <div className="banner warn">
          <Glyph icon={offer.connector.icon} />{" "}
          {offer.state === "off"
            ? `${offer.connector.name} is connected, but switched off for ${canUse.map((a) => a.name).join(", ")}.`
            : `${offer.connector.name} isn't connected yet.`}{" "}
          {offer.state === "off" ? (
            <button
              className="btn small-btn"
              onClick={() => {
                canUse.forEach((a) => app.saveAgent(withConnector(a, offer.connector.id, true)));
                setDraft(lastUser!.text);
                inputRef.current?.focus();
              }}
            >
              Turn on
            </button>
          ) : (
            <button className="btn small-btn" onClick={() => nav?.go("settings", { kind: "connect" })}>
              Connect
            </button>
          )}
          <button className="btn small-btn" onClick={() => setDismissed(lastUser!.id)}>
            Not now
          </button>
        </div>
      )}

      {approval && (
        <div className="approval" role="alertdialog" aria-label={approval.title}>
          <strong>
            {approval.agentName}: {approval.title}
          </strong>
          <pre>{approval.detail}</pre>
          <div className="actions">
            <button className="btn primary" onClick={() => app.answerApproval(approval.id, "allow")}>
              Allow
            </button>
            {approval.kind && (
              <button className="btn" onClick={() => app.answerApproval(approval.id, "allow-chat")}>
                Allow for this chat
              </button>
            )}
            <button className="btn" onClick={() => app.answerApproval(approval.id, "deny")}>
              Don't allow
            </button>
          </div>
        </div>
      )}

      {!approval && !waiting && <MemoryCard app={app} />}
      {waiting && (
        <div className="memory-card">
          <span>{waiting.text}</span>
          <div className="job-acts">
            <span className="muted small grow">{inLine ? "Sent when the job before it is done" : "Not sent yet"}</span>
            {!inLine && (
              <button className="btn primary" onClick={() => app.startWaiting(chatId!)}>
                Send now
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                setDraft((d) => d || waiting.text);
                app.cancelWaiting(chatId!);
              }}
            >
              Cancel
            </button>
          </div>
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

      {simple && who?.members.some((a) => a.webSearch) && <MoreSearches onPress={simple.onMoreSearches} />}

      {voice.state === "ask" && (
        // Keeping the box focused stops the page from moving under the finger (see Send).
        <div className="banner warn voice-ask" onMouseDown={(e) => e.preventDefault()}>
          To turn speech into text, your browser sends the sound to an online service, usually its maker's. Thingkin itself keeps no recording.
          <div>
          {voice.canInstall && (
            <button className="btn small-btn" onClick={() => void voice.install()}>
              Download the language, stay offline
            </button>
          )}
          <button className="btn small-btn" onClick={voice.agree}>
            Use the online service
          </button>
          <button className="btn small-btn" onClick={voice.drop}>
            Not now
          </button>
          </div>
        </div>
      )}
      {voice.state === "installing" && <div className="banner warn">Downloading your language for speech recognition…</div>}

      {!simple && app.context && messages.length > 0 && <ContextBar use={app.context} />}
      {app.attached.length > 0 && (
        <div className="attached" onMouseDown={(e) => e.preventDefault()}>
          {app.attached.map((p) => (
            <PictureView key={p.id} app={app} picture={p} onRemove={() => app.detach(p.id)} />
          ))}
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="composer-box">
        {app.canAttach && (
          <>
            <button type="button" className="tool" aria-label="Add a picture" title="Add a picture" onMouseDown={(e) => e.preventDefault()} onClick={() => fileRef.current?.click()}>
              <Icon name="plus" />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                // Copied first: clearing the field, so the same picture can be picked again, empties the list.
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                void addPictures(files);
              }}
            />
          </>
        )}
        <textarea
          ref={inputRef}
          value={draft}
          rows={1}
          placeholder={crew?.mode === "director" ? `Give ${crew.name} a job…` : `Message ${who?.name ?? "Thingkin"}…`}
          onChange={(e) => {
            // Typing takes over from speaking.
            voice.drop();
            setDraft(e.target.value);
          }}
          onPaste={(e) => {
            const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
            if (files.length === 0) return;
            e.preventDefault();
            void addPictures(files);
          }}
          onFocus={() => {
            onTypingChange?.(true);
            // Once the keyboard is up, show the newest message just above the box.
            setTimeout(() => {
              if (follow.current) toEnd("smooth");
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
        {voice.supported && (
          <button
            type="button"
            className={`tool ${voice.state === "listening" ? "listening" : ""}`}
            aria-pressed={voice.state === "listening"}
            aria-label={voice.state === "listening" ? "Stop listening" : "Speak your message"}
            title={voice.state === "listening" ? "Stop listening" : "Speak your message"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (voice.state === "listening" ? voice.stop() : void voice.start())}
          >
            <Icon name="mic" />
          </button>
        )}
        </div>
        {here ? (
          <button type="button" className="btn send stop" aria-label="Stop" title="Stop" onClick={() => chatId && app.stop(chatId)}>
            <Icon name="stop" fill />
          </button>
        ) : (
          // Keeps the box focused until the tap is done; otherwise the keyboard closes
          // first, the button moves away and the message isn't sent.
          <button type="submit" className="btn primary send" aria-label="Send" title="Send" disabled={!ready} onMouseDown={(e) => e.preventDefault()}>
            <Icon name="send" />
          </button>
        )}
      </form>
      {picking && (
        <WhoPicker
          app={app}
          title="Who do you want to talk to?"
          onClose={() => setPicking(false)}
          onPick={(x) => {
            setPicking(false);
            app.chatWith(x);
          }}
          onNew={(kind) => nav?.go(kind === "agent" ? "agents" : "crews", { kind: kind === "agent" ? "new-agent" : "new-crew" })}
        />
      )}
    </div>
  );
}
