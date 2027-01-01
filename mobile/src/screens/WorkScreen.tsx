// What needs the user, what agents are working on and what is done, with a box to hand out more.
import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text, TextInput } from "../text";
import { ago, bestFirst, contactOf, lineOf, moodOf, describeDays, clockTime, nextDue, STARTERS, type Contact, type Job } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../nav";
import { Button, Card, Icon, IconButton, Press, Title, useTheme } from "../ui";
import { LookQuestion } from "./Looks";
import { Face, standingOf, stateColor, WhoPicker } from "./People";

export function WorkScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const { needs, working, next, done } = app.board;
  const [all, setAll] = useState(false);
  const [text, setText] = useState("");
  const [asChat, setAsChat] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const everyone = [...bestFirst(app.people.crews, (x) => standingOf(x, app)), ...bestFirst(app.people.agents, (x) => standingOf(x, app))];
  // Whoever had the last job, unless someone else is chosen.
  const last = useMemo(() => app.conversations.find((c) => c.messages.length > 0), [app.conversations]);
  const usual = contactOf(app.crews.find((c) => c.id === last?.crewId) ?? app.crews[0], app.agents);
  const who = everyone.find((x) => x.key === picked) ?? (usual?.members.length ? usual : null);

  const open = (id: string) => {
    app.selectConversation(id);
    nav.go("chat");
  };
  const start = (what = text) => {
    if (!what.trim()) return;
    // Nobody to do it yet: set that up first. The text comes back in the chat box.
    if (!who) return nav.go("crews", { kind: "new-crew", draft: what });
    setText("");
    if (asChat) {
      app.chatWith(who);
      return nav.go("chat", { kind: "draft", text: what, send: true });
    }
    void app.startJob(who, what);
  };
  const chat = () => {
    if (who) app.chatWith(who);
    else app.newConversation();
    nav.go("chat");
  };

  const quiet = needs.length + working.length + next.length + done.length === 0;
  const shown = all ? done.slice(0, 40) : done.slice(0, 4);
  const routine = app.routines.filter((r) => r.enabled).map((r) => ({ r, at: nextDue(r) })).filter((x) => x.at).sort((a, b) => +a.at! - +b.at!)[0];

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8, paddingTop: 6 }}>
        <Title style={{ flex: 1 }}>Work</Title>
        <IconButton name="compose" label="New chat" onPress={chat} />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 6, gap: 10 }} keyboardShouldPersistTaps="handled">
        {everyone.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16, flexGrow: 0 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 16, paddingVertical: 4 }}>
            {everyone.map((x) => {
              const line = lineOf(x, app);
              return (
                <Press key={x.key} label={`${x.name}: ${line.text}`} onPress={() => nav.go("team", { kind: "member", key: x.key })} style={{ width: 66, alignItems: "center", gap: 6 }}>
                  <View>
                    <Face who={x} size={46} mood={line.state === "needs" || line.state === "working" ? moodOf(line.state) : undefined} />
                    {(line.state === "needs" || line.state === "working") && <View style={{ position: "absolute", right: -2, bottom: -2, width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: t.bg, backgroundColor: stateColor(t, line.state) }} />}
                  </View>
                  <Text numberOfLines={1} style={{ color: t.muted, fontSize: 12 }}>{x.name}</Text>
                </Press>
              );
            })}
          </ScrollView>
        )}
        <LookQuestion />
        {app.error && (
          <Pressable onPress={app.clearError} style={{ padding: 12, borderRadius: t.rb, backgroundColor: t.dangerSoft }}>
            <Text style={{ color: t.danger }}>{app.error}</Text>
          </Pressable>
        )}

        {quiet && (
          <View style={{ paddingVertical: 20, gap: 6 }}>
            <Title size={21}>{who ? `What should ${who.name} do?` : "What needs doing?"}</Title>
            <Text style={{ color: t.muted, lineHeight: 21, marginBottom: 6 }}>Jobs you give show up here: what needs you, what's being worked on and what's done. Chats stay with the Thing they're with.</Text>
            {STARTERS.map((s) => (
              <Press key={s} onPress={() => setText(s)} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 }}>
                <Icon name="plus" color={t.accent} size={18} />
                <Text style={{ flex: 1, color: t.text, fontSize: 16 }}>{s}</Text>
              </Press>
            ))}
          </View>
        )}

        <Group label="Needs you" n={needs.length}>
          {needs.map((j) => (
            <JobCard key={j.chat.id} job={j} app={app} onOpen={open} />
          ))}
        </Group>
        <Group label="Working" n={working.length + next.length}>
          {[...working, ...next].map((j) => (
            <JobCard key={j.chat.id} job={j} app={app} onOpen={open} />
          ))}
        </Group>
        <Group label="Done" n={done.length}>
          {shown.map((j) => (
            <JobCard key={j.chat.id} job={j} app={app} onOpen={open} />
          ))}
          {done.length > shown.length && !all && <Button title={`Show all ${done.length}`} onPress={() => setAll(true)} />}
        </Group>

        {routine && (
          <Press onPress={() => nav.go("routines")} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50, marginTop: 6 }}>
            <Icon name="routines" color={t.muted} />
            <Text style={{ flex: 1, color: t.muted }} numberOfLines={2}>
              Coming up: <Text style={{ color: t.text }}>{routine.r.name}</Text>, {describeDays(routine.r.days).toLowerCase()} at {clockTime(routine.r.minutes)}
            </Text>
            <Icon name="next" color={t.muted} size={18} />
          </Press>
        )}
      </ScrollView>

      <View collapsable={false} style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10, gap: 8, borderTopWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Press onPress={() => setPicking(true)} label={who ? `For ${who.name}. Choose someone else` : "Choose who does it"} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40, paddingRight: 8 }}>
            {who && <Face who={who} size={28} />}
            <Text numberOfLines={1} style={{ color: t.text, fontWeight: "600", maxWidth: 170 }}>{who?.name ?? "Choose who"}</Text>
            <Icon name="choose" color={t.muted} size={16} />
          </Press>
          <View style={{ flex: 1 }} />
          <View accessibilityRole="radiogroup" style={{ flexDirection: "row", backgroundColor: t.panel2, borderRadius: t.rb, padding: 3 }}>
            {([false, true] as const).map((c) => (
              <Pressable
                key={String(c)}
                onPress={() => setAsChat(c)}
                accessibilityRole="radio"
                accessibilityLabel={c ? "As a chat" : "As a job"}
                accessibilityState={{ checked: asChat === c }}
                style={{ paddingHorizontal: 16, minHeight: 36, justifyContent: "center", borderRadius: Math.max(0, t.rb - 3), backgroundColor: asChat === c ? t.panel : "transparent" }}
              >
                <Text style={{ color: asChat === c ? t.text : t.muted, fontWeight: asChat === c ? "600" : "400" }}>{c ? "Chat" : "Job"}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View collapsable={false} style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={asChat ? "Say something…" : who?.crew?.mode === "director" ? `A big job, up to ${who.crew.hours ?? 3} hours…` : "Give a job…"}
            accessibilityLabel={asChat ? "Your message" : "The job"}
            placeholderTextColor={t.muted}
            multiline
            style={{ flex: 1, maxHeight: 160, minHeight: 46, color: t.text, backgroundColor: t.bg, borderWidth: 1, borderColor: t.border, borderRadius: Math.min(t.rb, 23), paddingHorizontal: 16, paddingVertical: 11, fontSize: 16 }}
          />
          <Press onPress={() => start()} disabled={!text.trim()} label="Send" style={{ width: 46, height: 46, borderRadius: Math.min(t.rb, 23), alignItems: "center", justifyContent: "center", backgroundColor: text.trim() ? t.accentFill : t.panel2 }}>
            <Icon name="send" color={text.trim() ? t.onAccent : t.muted} />
          </Press>
        </View>
      </View>
      <WhoPicker
        app={app}
        open={picking}
        onClose={() => setPicking(false)}
        onPick={(x: Contact) => {
          setPicked(x.key);
          setPicking(false);
        }}
        onNew={(kind) => {
          setPicking(false);
          nav.go(kind === "agent" ? "agents" : "crews", { kind: kind === "agent" ? "new-agent" : "new-crew" });
        }}
      />
    </View>
  );
}

function Group({ label, n, children }: { label: string; n: number; children: React.ReactNode }) {
  const t = useTheme();
  if (!n) return null;
  return (
    <View style={{ gap: t.look.cards === "rule" ? 0 : 10, marginTop: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: t.look.cards === "rule" ? 8 : 0 }}>
        <Title size={17}>{label}</Title>
        <Text style={{ color: t.muted, fontSize: 14 }}>{n}</Text>
      </View>
      {children}
    </View>
  );
}

function JobCard({ job, app, onOpen }: { job: Job; app: CrewbitState; onOpen: (id: string) => void }) {
  const t = useTheme();
  const { chat, state, fresh } = job;
  const who = contactOf(app.crews.find((c) => c.id === chat.crewId), app.agents);
  const approval = app.approvals.find((a) => a.conversationId === chat.id);
  const color = stateColor(t, state, fresh);
  return (
    <Card onPress={() => onOpen(chat.id)} label={`Open ${chat.title}`} mark={color}>
      <View style={{ flexDirection: "row", gap: 12 }}>
        {who ? <Face who={who} size={36} mood={moodOf(state)} /> : null}
        <View style={{ flex: 1, gap: 3 }}>
          <Text numberOfLines={2} style={{ color: t.text, fontSize: 16, fontWeight: "600", lineHeight: 21 }}>{chat.title}</Text>
          <Text numberOfLines={state === "needs" ? 4 : 2} style={{ color: state === "needs" ? t.warn : state === "working" ? t.accent : t.muted, fontSize: 14, lineHeight: 19 }}>{job.line}</Text>
          <Text style={{ color: t.muted, fontSize: 13 }}>
            {fresh ? <Text style={{ color: t.ok, fontWeight: "600" }}>New · </Text> : null}
            {who ? `${who.name} · ` : ""}
            {ago(chat.updatedAt)}
          </Text>
        </View>
        {(state === "done" || (state === "needs" && !approval)) && <IconButton name={state === "done" ? "check" : "close"} label={`Take ${chat.title} off the board`} color={t.muted} size={18} onPress={() => (chat.waiting && !chat.messages.length ? app.deleteConversation(chat.id) : app.putAway(chat.id))} />}
        {state === "working" && <IconButton name="stop" label={`Stop ${chat.title}`} color={t.muted} size={20} onPress={() => app.stop(chat.id)} />}
        {state === "next" && <IconButton name="close" label={`Cancel ${chat.title}`} color={t.muted} size={18} onPress={() => app.cancelWaiting(chat.id)} />}
      </View>
      {approval && (
        <View style={{ gap: 10, marginTop: 12 }}>
          <View style={{ backgroundColor: t.panel2, borderRadius: Math.min(t.r, 12), padding: 12 }}>
            <Text numberOfLines={8} style={{ color: t.text, lineHeight: 20 }}>{approval.detail}</Text>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title="Allow" kind="primary" onPress={() => app.answerApproval(approval.id, "allow")} />
            <Button title="Don't allow" onPress={() => app.answerApproval(approval.id, "deny")} />
          </View>
        </View>
      )}
      {state === "needs" && chat.waiting && (
        <View style={{ marginTop: 12, alignSelf: "flex-start" }}>
          <Button title="Start it" kind="primary" onPress={() => app.startWaiting(chat.id)} />
        </View>
      )}
    </Card>
  );
}
