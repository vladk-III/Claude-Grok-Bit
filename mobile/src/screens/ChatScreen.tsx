import * as Clipboard from "expo-clipboard";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { REVIEW_START, connectorOffer, connectorsFor, outlineOf, providerNeedsKey, withConnector, type Agent, type ChatMessage, type IconName, type MiniApp } from "@crewbit/shared";
import { MAX_ATTACHED, type CrewbitState } from "@crewbit/shared/react";
import type { ConnectorsHandle } from "../../App";
import { requestCalendar, requestTexts } from "../connectors";
import { Markdown } from "../Markdown";
import type { Nav } from "../nav";
import { newPictures, pendingPictures } from "../pictures";
import { useVoice } from "../voice";
import { MemoryCard } from "./Memory";
import { ContextBar, PictureView } from "./Pictures";
import { Appear, Avatar, Button, Icon, IconButton, Press, styles, useTheme, type Theme, IconText, Glyph } from "../ui";

export function ChatScreen({ app, nav, connectors, onOpenSettings }: { app: CrewbitState; nav: Nav; connectors: ConnectorsHandle; onOpenSettings: () => void }) {
  const t = useTheme();
  const [draft, setDraft] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const inputRef = useRef<TextInput>(null);
  useEffect(() => {
    if (nav.intent?.kind === "draft") {
      const { text, send } = nav.intent;
      nav.clearIntent();
      if (send && app.activeCrew && !app.running) void app.send(text);
      else setDraft(text);
    }
  }, [nav]);
  const [focused, setFocused] = useState(false);
  // Follow the reply as it grows, until the user scrolls up to read; back at the end, follow again.
  const follow = useRef(true);
  const lastTop = useRef(0);
  const [away, setAway] = useState(false);
  const chatId = app.active?.id;
  useEffect(() => {
    follow.current = true;
    lastTop.current = 0;
    setAway(false);
    listRef.current?.scrollToEnd({ animated: false });
  }, [chatId]);
  // When the keyboard opens, bring the newest message into view above the box.
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () => follow.current && listRef.current?.scrollToEnd({ animated: true }));
    return () => sub.remove();
  }, []);
  const messages = app.active?.messages ?? [];
  const agentsById = new Map(app.agents.map((a) => [a.id, a]));
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
  const crew = app.activeCrew;
  const crewAgentIds = new Set([...(crew?.agentIds ?? []), ...(crew?.synthesizerId ? [crew.synthesizerId] : [])]);
  const missingKeys =
    app.runMode === "direct"
      ? app.providers.filter(
          (p) => providerNeedsKey(p) && app.agents.some((a) => crewAgentIds.has(a.id) && a.provider === p.id),
        )
      : [];

  // The last question needs a source that is off or not connected: offer it here.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const lastUser = messages[lastUserIndex];
  const crewAgents = app.agents.filter((a) => crewAgentIds.has(a.id));
  const offer =
    lastUser && !app.running && dismissed !== lastUser.id
      ? connectorOffer(messages, crewAgents, connectors.host, Platform.OS === "ios" ? "ios" : "android")
      : null;
  const canUse = offer
    ? crewAgents.filter((a) => connectorsFor(app.providers.find((p) => p.id === a.provider)).some((c) => c.id === offer.connector.id))
    : [];
  const acceptOffer = async () => {
    const id = offer!.connector.id;
    if (offer!.state === "missing") {
      const connected = id === "texts" ? await requestTexts() : id === "calendar" ? await requestCalendar() : null;
      if (connected === null) return nav.go("settings", { kind: "connect" });
      await connectors.refresh();
      if (!connected) return;
    }
    canUse.forEach((a) => app.saveAgent(withConnector(a, id, true)));
    setDraft(lastUser!.text);
  };
  const approval = app.approvals[0];

  const voice = useVoice(draft, setDraft, app.showError);
  const [adding, setAdding] = useState(false);
  const addPictures = async (get: Promise<{ data: string; width: number; height: number }[]>) => {
    setAdding(false);
    try {
      for (const p of await get) await app.attach(p);
    } catch (err) {
      app.showError(err instanceof Error ? err.message : "The picture couldn't be opened.");
    }
  };
  useEffect(() => void addPictures(pendingPictures()), []);
  const ready = draft.trim() !== "" || app.attached.length > 0;

  const submit = () => {
    if (!ready || app.running) return;
    voice.drop();
    // Nobody to answer yet: set that up first, then come back to this message.
    if (!crew) return nav.go("crews", { kind: "new-crew", draft });
    follow.current = true;
    void app.send(draft);
    setDraft("");
  };

  const pickCrew = (crewId: string) => {
    if (app.active) app.setConversationCrew(app.active.id, crewId);
    else app.newConversation(crewId);
  };

  return (
    // App.tsx pads the screen above the keyboard, so no KeyboardAvoidingView here.
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, paddingTop: 4, gap: 4 }}>
        <IconButton name="menu" label="Your chats" onPress={() => setHistoryOpen(true)} />
        <Text numberOfLines={1} style={{ flex: 1, color: t.text, fontWeight: "600", fontSize: 17 }}>
          {app.active?.title ?? "New chat"}
        </Text>
        <IconButton name="apps" label="Your apps" onPress={() => nav.go("apps")} />
        <IconButton name="compose" label="New chat" onPress={() => app.newConversation()} />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{ gap: 4, paddingHorizontal: 12, paddingTop: 2, paddingBottom: 8 }}
      >
        {app.crews.map((c) => (
          <CrewTab key={c.id} t={t} label={c.name} selected={c.id === app.activeCrew?.id} onPress={() => pickCrew(c.id)} />
        ))}
        <CrewTab t={t} label="New crew" onPress={() => nav.go("crews", { kind: "new-crew" })} />
      </ScrollView>

      <View style={{ flex: 1 }}>
      <FlatList
        ref={listRef}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={32}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          const left = contentSize.height - contentOffset.y - layoutMeasurement.height;
          if (left < 60) follow.current = true;
          else if (contentOffset.y < lastTop.current - 2) follow.current = false;
          lastTop.current = contentOffset.y;
          setAway(!follow.current && left > 200);
        }}
        data={messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 20, gap: 24, flexGrow: 1 }}
        onContentSizeChange={() => follow.current && listRef.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
            <Icon name="bolt" color={t.accent} size={32} fill />
            <Text style={{ color: t.text, fontSize: 20, fontWeight: "600", marginVertical: 6 }}>
              What's on your mind?
            </Text>
            <Text style={{ color: t.muted, textAlign: "center", marginBottom: 16 }}>
              {crew ? `Type below to ask ${crew.name}, or set up something new.` : "First pick who answers you. It takes a few taps."}
            </Text>
            <View style={{ alignSelf: "stretch", gap: 10 }}>
              <QuickCard t={t} primary={!crew} icon="crews" title={crew ? "Build a crew" : "Set up your first crew"} subtitle="From a suggestion, or your own" onPress={() => nav.go("crews", { kind: "new-crew", draft })} />
              <QuickCard t={t} icon="apps" title="Build an app" subtitle="Describe it, and use it right here" onPress={() => nav.go("apps")} />
              <QuickCard
                t={t}
                icon="research"
                title="Write a research review"
                subtitle="Reads several papers and sums them up, with sources"
                onPress={() => {
                  setDraft(REVIEW_START);
                  inputRef.current?.focus();
                }}
              />
              <QuickCard t={t} icon="routines" title="Set up a daily report" subtitle="Looked up for you, ready when you wake up" onPress={() => nav.go("routines")} />
              <QuickCard t={t} icon="agents" title="Create an agent" subtitle="Your own persona" onPress={() => nav.go("agents", { kind: "new-agent" })} />
            </View>
          </View>
        }
        renderItem={({ item, index }) => (
          <Bubble
            t={t}
            app={app}
            message={item}
            agent={item.agentId ? agentsById.get(item.agentId) : undefined}
            streaming={app.running && index > lastUserIndex}
            onKeepLayout={app.keepLayout}
            madeApp={item.appId ? app.apps.find((a) => a.id === item.appId) : undefined}
            onOpenApp={(id) => nav.go("apps", { kind: "app", id })}
          />
        )}
      />

      {away && (
        <Appear style={{ position: "absolute", bottom: 10, alignSelf: "center" }}>
          <Pressable
            onPress={() => listRef.current?.scrollToEnd({ animated: true })}
            accessibilityRole="button"
            accessibilityLabel="Go to the newest message"
            style={{ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: t.panel, borderWidth: 1, borderColor: t.border, elevation: 3 }}
          >
            <Icon name="down" color={t.text} size={18} />
          </Pressable>
        </Appear>
      )}
      </View>

      {missingKeys.length > 0 && (
        <Pressable onPress={onOpenSettings} style={{ marginHorizontal: 12, padding: 10, borderRadius: 12, backgroundColor: t.warnSoft }}>
          <Text style={{ color: t.warn }}>
            Add your API key for {missingKeys.map((p) => p.name).join(", ")} in Settings to start chatting.
          </Text>
        </Pressable>
      )}
      {app.sync.state === "error" && (
        <Pressable onPress={() => void app.syncNow()} style={{ marginHorizontal: 12, padding: 8 }}>
          <IconText icon="⚠️" style={{ color: t.danger, fontSize: 12 }}>GitHub sync failed: {app.sync.message} (tap to retry)</IconText>
        </Pressable>
      )}
      {app.error && (
        <Pressable onPress={app.clearError} style={{ marginHorizontal: 12, padding: 10, borderRadius: 8, backgroundColor: t.dangerSoft }}>
          <Text style={{ color: t.danger }}>{app.error}</Text>
        </Pressable>
      )}

      {offer && canUse.length > 0 && (
        <View style={{ marginHorizontal: 12, padding: 10, gap: 10, borderRadius: 12, backgroundColor: t.panel2 }}>
          <IconText icon={offer.connector.icon} style={{ color: t.text }}>
            {offer.state === "off"
              ? `${offer.connector.name}: connected, but switched off for ${canUse.map((a) => a.name).join(", ")}.`
              : `${offer.connector.name}: not connected yet.`}
          </IconText>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title={offer.state === "off" ? "Turn on" : "Connect"} kind="primary" onPress={() => void acceptOffer()} />
            <Button title="Not now" onPress={() => setDismissed(lastUser!.id)} />
          </View>
        </View>
      )}
      {approval && (
        <View style={{ marginHorizontal: 12, padding: 16, gap: 10, borderRadius: 14, borderWidth: 1, borderColor: t.accent, backgroundColor: t.panel }}>
          <Text style={{ color: t.text, fontWeight: "600" }}>
            {approval.agentName}: {approval.title}
          </Text>
          <ScrollView style={{ maxHeight: 180, flexGrow: 0 }}>
            <Text style={{ color: t.muted }}>{approval.detail}</Text>
          </ScrollView>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button title="Allow" kind="primary" onPress={() => app.answerApproval(approval.id, "allow")} />
            {approval.kind ? <Button title="Allow for this chat" onPress={() => app.answerApproval(approval.id, "allow-chat")} /> : null}
            <Button title="Don't allow" onPress={() => app.answerApproval(approval.id, "deny")} />
          </View>
        </View>
      )}

      {!approval && <MemoryCard app={app} />}

      {voice.state === "ask" && (
        <View style={{ marginHorizontal: 12, padding: 12, gap: 10, borderRadius: 12, backgroundColor: t.panel2 }}>
          <Text style={{ color: t.text }}>
            {voice.canInstall
              ? "Your phone can turn speech into text by itself once it has your language. Until then it sends the sound to its online speech service."
              : `This phone turns speech into text online: it sends the sound to ${Platform.OS === "ios" ? "Apple" : "its speech service, usually Google's"}.`}{" "}
            Crewbit keeps no recording.
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {voice.canInstall && <Button title="Get the language" kind="primary" onPress={() => void voice.install()} />}
            <Button title="Use it online" onPress={() => void voice.agree()} />
            <Button title="Not now" onPress={voice.drop} />
          </View>
        </View>
      )}
      {voice.state === "installing" && <Text style={{ color: t.muted, paddingHorizontal: 18 }}>Getting your language for speech recognition…</Text>}
      {app.context && messages.length > 0 && <ContextBar use={app.context} />}
      {adding && (
        <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 4 }}>
          <Button title="Take a photo" onPress={() => void addPictures(newPictures("camera", 1))} />
          <Button title="Choose a picture" onPress={() => void addPictures(newPictures("gallery", MAX_ATTACHED - app.attached.length))} />
        </View>
      )}
      {app.attached.length > 0 && (
        <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingTop: 8 }}>
          {app.attached.map((p) => (
            <PictureView key={p.id} app={app} picture={p} height={64} onRemove={() => app.detach(p.id)} />
          ))}
        </View>
      )}

      {/* While typing, the message box is the main thing on screen: lift it above the chat.
          collapsable={false} must stay: without it Android only creates this view once the
          focused style applies, moving the text box into it, which closes the keyboard. */}
      <View
        collapsable={false}
        style={{
          flexDirection: "row",
          gap: 8,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderTopWidth: 1,
          borderColor: focused ? t.border : "transparent",
          alignItems: "flex-end",
          ...(focused && {
            backgroundColor: t.panel,
          }),
        }}
      >
        <View
          collapsable={false}
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "flex-end",
            backgroundColor: focused ? t.bg : t.panel,
            borderColor: focused ? t.accent : t.border,
            borderWidth: 1,
            borderRadius: 23,
          }}
        >
          <BoxButton t={t} icon={adding ? "close" : "plus"} label={adding ? "Close" : "Add a picture"} onPress={() => (app.attached.length < MAX_ATTACHED ? setAdding(!adding) : app.showError(`You can send up to ${MAX_ATTACHED} pictures with a message.`))} />
          <TextInput
            ref={inputRef}
            value={draft}
            onChangeText={(text) => {
              voice.typed(text);
              setDraft(text);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={app.activeCrew?.mode === "director" ? `Give ${app.activeCrew.name} a job…` : `Message ${app.activeCrew?.name ?? "Crewbit"}…`}
            placeholderTextColor={t.muted}
            multiline
            style={{
              flex: 1,
              maxHeight: focused ? 200 : 140,
              minHeight: 44,
              color: t.text,
              paddingHorizontal: 4,
              paddingTop: 10,
              paddingBottom: 10,
              fontSize: 16,
            }}
          />
          {voice.supported && (
            <BoxButton
              t={t}
              icon="mic"
              on={voice.state === "listening"}
              label={voice.state === "listening" ? "Stop listening" : "Speak your message"}
              onPress={() => (voice.state === "listening" ? voice.stop() : void voice.start())}
            />
          )}
        </View>
        {app.running ? (
          <RoundButton t={t} icon="stop" label="Stop" onPress={app.stop} />
        ) : (
          <RoundButton t={t} icon="send" label="Send" main onPress={submit} disabled={!ready} />
        )}
      </View>

      <Modal visible={historyOpen} animationType="slide" onRequestClose={() => setHistoryOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", padding: 16 }}>
            <Text style={{ color: t.text, fontSize: 20, fontWeight: "600" }}>Chats</Text>
            <Pressable onPress={() => setHistoryOpen(false)} hitSlop={10}>
              <Text style={{ color: t.accent, fontSize: 16 }}>Done</Text>
            </Pressable>
          </View>
          <FlatList
            data={app.conversations}
            keyExtractor={(c) => c.id}
            ListEmptyComponent={<Text style={{ color: t.muted, padding: 16 }}>No chats yet.</Text>}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  app.selectConversation(item.id);
                  setHistoryOpen(false);
                }}
                onLongPress={() => app.deleteConversation(item.id)}
                style={{
                  marginHorizontal: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 14,
                  borderRadius: 12,
                  backgroundColor: item.id === app.active?.id ? t.panel2 : undefined,
                }}
              >
                <Text numberOfLines={1} style={{ color: t.text, fontSize: 16 }}>
                  {item.title}
                </Text>
                <Text style={{ color: t.muted, fontSize: 12 }}>
                  {new Date(item.updatedAt).toLocaleString()} · long-press to delete
                </Text>
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

function Bubble({
  t,
  app,
  message,
  agent,
  streaming,
  onKeepLayout,
  madeApp,
  onOpenApp,
}: {
  t: Theme;
  app: CrewbitState;
  message: ChatMessage;
  agent?: Agent;
  streaming: boolean;
  onKeepLayout(id: string): void;
  /** An app this message built or changed. */
  madeApp?: MiniApp;
  onOpenApp(id: string): void;
}) {
  const hasLayout = useMemo(() => !streaming && message.role === "agent" && outlineOf(message.text) !== null, [streaming, message.role, message.text]);
  const [showThinking, setShowThinking] = useState(false);

  if (message.role === "user") {
    return (
      <Appear style={{ alignItems: "flex-end", gap: 6 }}>
        {message.pictures && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
            {message.pictures.map((p) => (
              <PictureView key={p.id} app={app} picture={p} height={message.pictures!.length > 1 ? 130 : 200} />
            ))}
          </View>
        )}
        <View style={{ backgroundColor: t.panel2, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, maxWidth: "85%" }}>
          <Text selectable style={{ color: t.text, fontSize: 16, lineHeight: 23 }}>
            {message.text}
          </Text>
        </View>
        {app.running && message.status ? <Progress key={message.status} t={t} text={message.status} /> : null}
        {message.seen ? (
          <Pressable onPress={() => setShowThinking((s) => !s)} hitSlop={6} style={{ maxWidth: "85%" }}>
            <Text style={{ color: t.muted, fontSize: 13, textAlign: "right" }}>
              {showThinking ? "▾" : "▸"} What your agents were told about the picture
            </Text>
            {showThinking && (
              <Text selectable style={{ color: t.muted, fontSize: 13, borderLeftWidth: 2, borderColor: t.border, paddingLeft: 8, marginTop: 4 }}>
                {message.seen}
              </Text>
            )}
          </Pressable>
        ) : null}
        {message.error ? <IconText icon="⚠️" style={{ color: t.danger }}>{message.error}</IconText> : null}
      </Appear>
    );
  }

  const color = agent?.color ?? "#64748b";
  return (
    <Appear style={{ flexDirection: "row", gap: 12 }}>
      <Avatar emoji={agent?.emoji ?? "🤖"} color={color} size={30} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ color: t.text, fontWeight: "600", lineHeight: 28 }}>
          {message.agentName ?? agent?.name ?? "Agent"}
          {message.model ? <Text style={{ color: t.muted, fontWeight: "400", fontSize: 11 }}>  {message.model}</Text> : null}
        </Text>
        {message.searches?.map((q, i) => (
          <Text key={i} style={{ color: t.muted, fontSize: 12 }}>
            Searched: {q}
          </Text>
        ))}
        {message.tools?.map((tool, i) => (
          <IconText key={`t${i}`} icon={tool.ok ? undefined : "⚠️"} style={{ color: tool.ok ? t.muted : t.danger, fontSize: 12 }}>
            {tool.label}
          </IconText>
        ))}
        {message.thinking ? (
          <Pressable onPress={() => setShowThinking((s) => !s)}>
            <Text style={{ color: t.muted, fontSize: 13 }}>
              {showThinking ? "▾" : "▸"} Thinking
            </Text>
            {showThinking && (
              <Text style={{ color: t.muted, fontSize: 13, borderLeftWidth: 2, borderColor: t.border, paddingLeft: 8 }}>
                {message.thinking}
              </Text>
            )}
          </Pressable>
        ) : null}
        {message.text ? (
          <Pressable onLongPress={() => void Clipboard.setStringAsync(message.text)}>
            <Markdown text={message.text} t={t} />
          </Pressable>
        ) : streaming && !message.error ? (
          <Progress key={message.status} t={t} text={message.status ?? "thinking"} />
        ) : null}
        {madeApp ? (
          <Press onPress={() => onOpenApp(madeApp.id)} label={`Open ${madeApp.name}`} style={[styles.card, { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8, borderColor: t.border, backgroundColor: t.panel }]}>
            <Glyph icon={madeApp.icon} color={t.text} size={24} />
            <Text style={{ flex: 1, color: t.text, fontWeight: "600", fontSize: 16 }}>{madeApp.name}</Text>
            <Text style={{ color: t.accent, fontWeight: "600" }}>Open</Text>
          </Press>
        ) : null}
        {hasLayout ? (
          <Pressable onPress={() => onKeepLayout(message.id)} hitSlop={8} accessibilityRole="button">
            <Text style={{ color: t.muted, fontSize: 13 }}>Use this layout again</Text>
          </Pressable>
        ) : null}
        {message.error ? <IconText icon="⚠️" style={{ color: t.danger }}>{message.error}</IconText> : null}
      </View>
    </Appear>
  );
}

/** What the agent is doing, with the seconds spent on it once it takes a while. */
function Progress({ t, text }: { t: Theme; text: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <Text style={{ color: t.muted }}>
      {text}…{seconds >= 5 ? ` ${seconds}s` : ""}
    </Text>
  );
}

function CrewTab({ t, label, selected, onPress }: { t: Theme; label: string; selected?: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} selected={selected} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: selected ? t.accentSoft : "transparent" }}>
      <Text style={{ color: selected ? t.accent : t.muted, fontSize: 14, fontWeight: selected ? "600" : "400" }}>{label}</Text>
    </Press>
  );
}

function RoundButton({ t, icon, label, main, disabled, onPress }: { t: Theme; icon: IconName; label: string; main?: boolean; disabled?: boolean; onPress: () => void }) {
  const on = main && !disabled;
  return (
    <Press onPress={onPress} disabled={disabled} label={label} style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.accentFill : t.panel2 }}>
      <Icon name={icon} color={on ? "#fff" : disabled ? t.muted : t.text} fill={icon === "stop"} />
    </Press>
  );
}

/** A small button inside the message box. Its background is always there, so using it never rebuilds the views around the text. */
function BoxButton({ t, icon, label, on, onPress }: { t: Theme; icon: IconName; label: string; on?: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} label={label} selected={on} style={{ width: 40, height: 44, alignItems: "center", justifyContent: "center" }}>
      <View collapsable={false} style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.dangerSoft : "transparent" }}>
        <Icon name={icon} color={on ? t.danger : t.muted} />
      </View>
    </Press>
  );
}

function QuickCard({ t, icon, title, subtitle, onPress, primary }: { t: Theme; icon: IconName; title: string; subtitle: string; onPress: () => void; primary?: boolean }) {
  return (
    <Press onPress={onPress} style={[styles.card, { flexDirection: "row", alignItems: "center", gap: 14, borderColor: primary ? "transparent" : t.border, backgroundColor: primary ? t.accentSoft : t.panel }]}>
      <Icon name={icon} color={primary ? t.accent : t.muted} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontWeight: "600", fontSize: 15 }}>{title}</Text>
        <Text style={{ color: t.muted, fontSize: 13 }}>{subtitle}</Text>
      </View>
    </Press>
  );
}
