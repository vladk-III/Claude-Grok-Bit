// Everyone who works for the user: how they do, what they're on, their chats, and who has to go.
import { useEffect, useState } from "react";
import { Alert, BackHandler, ScrollView, View } from "react-native";
import { Text } from "../text";
import { ago, bestFirst, chatsWith, COMPLAINTS, CREW_MODES, jobOf, lineOf, newId, placesOf, isSolo, replacement, standing, standingText, type Agent, type Contact, type Live } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../nav";
import { Avatar, Button, Card, Icon, IconButton, Press, Title, useTheme } from "../ui";
import { Face, Record, standingOf, stateColor } from "./People";

export function TeamScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const [open, setOpen] = useState<string | null>(nav.intent?.kind === "member" ? nav.intent.key : null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [former, setFormer] = useState(false);
  useEffect(() => {
    if (nav.intent?.kind === "member") {
      setOpen(nav.intent.key);
      setLeaving(null);
      nav.clearIntent();
    }
  }, [nav]);
  useEffect(() => {
    if (!open && !leaving) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (leaving ? setLeaving(null) : setOpen(null), true));
    return () => sub.remove();
  }, [open, leaving]);

  const live: Live = app;
  const leaver = app.agents.find((a) => a.id === leaving);
  if (leaver) {
    return (
      <LettingGo
        app={app}
        agent={leaver}
        onDone={(next) => {
          setLeaving(null);
          setOpen(next ? `a:${next.id}` : app.agents.some((a) => a.id === leaver.id) && next === undefined ? open : null);
        }}
      />
    );
  }
  const who = [...app.people.crews, ...app.people.agents].find((x) => x.key === open);
  if (who) return <Member app={app} nav={nav} who={who} live={live} onBack={() => setOpen(null)} onOpen={setOpen} onLetGo={setLeaving} />;

  const weak = app.agents.filter((a) => standing(a).level === "weak");
  const list = (label: string, people: Contact[]) =>
    people.length > 0 && (
      <View style={{ marginTop: 10 }}>
        <Title size={17} style={{ marginBottom: 4 }}>{label}</Title>
        {bestFirst(people, (x) => standingOf(x, app)).map((x) => (
          <Row key={x.key} app={app} who={x} live={live} onPress={() => setOpen(x.key)} />
        ))}
      </View>
    );

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Title style={{ flex: 1 }}>Team</Title>
        <Button title="Skills" onPress={() => nav.go("skills")} />
        <Button title="New Thing" onPress={() => nav.go("agents", { kind: "new-agent" })} />
        <Button title="New Kin" onPress={() => nav.go("crews", { kind: "new-crew" })} />
      </View>
      {weak.map((a) => (
        <View key={a.id} style={{ marginTop: 14 }}>
          <Card mark={t.warn}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "600" }}>{a.name} isn't doing well</Text>
            <Text style={{ color: t.muted, lineHeight: 20, marginTop: 4 }}>{standingText(standing(a))}. You can replace {a.name} with one that learns from this.</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              <Button title="See the options" kind="primary" onPress={() => setLeaving(a.id)} />
              <Button title="Another chance" onPress={() => app.spare(a.id)} />
            </View>
          </Card>
        </View>
      ))}
      {!app.people.crews.length && <Text style={{ color: t.muted, lineHeight: 20, marginTop: 12 }}>A Thing is a helper with one job. A Kin is a few of them working together.</Text>}
      {list("Kins", app.people.crews)}
      {list("Things", app.people.agents)}
      {app.former.length > 0 && (
        <View style={{ marginTop: 18 }}>
          <Press onPress={() => setFormer(!former)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 }}>
            <Text style={{ flex: 1, color: t.muted, fontWeight: "600" }}>Let go ({app.former.length})</Text>
            <Icon name={former ? "choose" : "next"} color={t.muted} size={18} />
          </Press>
          {former &&
            app.former.map((a) => (
              <View key={a.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60 }}>
                <View style={{ opacity: 0.6 }}>
                  <Avatar emoji={a.emoji} color={a.color} size={38} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontWeight: "600" }}>{a.name}</Text>
                  <Text style={{ color: t.muted, fontSize: 13 }}>{standingText(standing(a))}, left {ago(a.gone.at)}{ago(a.gone.at) === "now" ? "" : " ago"}</Text>
                </View>
                <Button title="Bring back" onPress={() => app.bringBack(a.id)} />
                <IconButton
                  name="trash"
                  label={`Remove ${a.name} for good`}
                  color={t.muted}
                  onPress={() => Alert.alert(`Remove ${a.name} for good?`, undefined, [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => app.forget(a.id) }])}
                />
              </View>
            ))}
        </View>
      )}
    </ScrollView>
  );
}

function Row({ app, who, live, onPress }: { app: CrewbitState; who: Contact; live: Live; onPress: () => void }) {
  const t = useTheme();
  const line = lineOf(who, live);
  return (
    <Press onPress={onPress} label={`Open ${who.name}`} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 66, ...(t.look.cards === "rule" && { borderTopWidth: 1, borderColor: t.border }) }}>
      <View>
        <Face who={who} size={44} />
        {(line.state === "needs" || line.state === "working") && <View style={{ position: "absolute", right: -2, bottom: -2, width: 13, height: 13, borderRadius: 7, borderWidth: 2, borderColor: t.bg, backgroundColor: stateColor(t, line.state) }} />}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>{who.name}</Text>
        <Text numberOfLines={1} style={{ color: line.state === "needs" ? t.warn : line.state === "working" ? t.accent : t.muted, fontSize: 14 }}>{line.text}</Text>
      </View>
      <View style={{ alignItems: "flex-end", gap: 6 }}>
        {line.at ? <Text style={{ color: t.muted, fontSize: 13 }}>{ago(line.at)}</Text> : null}
        <Record s={standingOf(who, app)} />
      </View>
    </Press>
  );
}

/** One agent or crew: how they do, and every chat with them. */
function Member({ app, nav, who, live, onBack, onOpen, onLetGo }: { app: CrewbitState; nav: Nav; who: Contact; live: Live; onBack: () => void; onOpen: (key: string) => void; onLetGo: (id: string) => void }) {
  const t = useTheme();
  const s = standingOf(who, app);
  const chats = chatsWith(who, live);
  const crews = who.agent ? placesOf(who.agent.id, app.crews).filter((c) => !isSolo(c)) : [];
  const line = lineOf(who, live);
  const provider = who.agent && app.providers.find((p) => p.id === who.agent!.provider);
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginLeft: -10 }}>
        <IconButton name="back" label="Back to the team" onPress={onBack} />
        <View style={{ flex: 1 }} />
        <Button title="Edit" onPress={() => (who.agent ? nav.go("agents", { kind: "edit-agent", id: who.agent.id }) : nav.go("crews", { kind: "edit-crew", id: who.crew!.id }))} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <Face who={who} size={64} />
        <View style={{ flex: 1, gap: 4 }}>
          <Title>{who.name}</Title>
          <Text style={{ color: line.state === "needs" ? t.warn : line.state === "working" ? t.accent : t.muted, lineHeight: 20 }}>{line.text}</Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button
            title="New chat"
            kind="primary"
            onPress={() => {
              app.chatWith(who);
              nav.go("chat");
            }}
          />
        </View>
        {who.agent && (
          <View style={{ flex: 1 }}>
            <Button title="Let go" kind="danger" onPress={() => onLetGo(who.agent!.id)} />
          </View>
        )}
      </View>

      <Card>
        <Text style={{ color: t.text, fontWeight: "600", marginBottom: 10 }}>{standingText(s)}</Text>
        <Record s={s} wide />
        <Text style={{ color: t.muted, fontSize: 13, lineHeight: 19, marginTop: 10 }}>
          {s.of === 0 ? "Rate answers with the thumbs under them. The last ten count." : "From your thumbs under the last ten answers."}
          {who.agent ? ` Runs on ${who.agent.model || "no model yet"}${provider ? `, ${provider.name}` : ""}.` : ""}
        </Text>
      </Card>

      {who.crew && (
        <View>
          <Title size={17}>Members</Title>
          <Text style={{ color: t.muted, fontSize: 13, marginTop: 2 }}>{CREW_MODES.find((m) => m.id === who.crew!.mode)?.help}</Text>
          {who.members.map((m) => {
            const x = app.people.agents.find((c) => c.agent!.id === m.id);
            return x && <Row key={m.id} app={app} who={x} live={live} onPress={() => onOpen(x.key)} />;
          })}
        </View>
      )}
      {crews.length > 0 && (
        <Text style={{ color: t.muted, lineHeight: 20 }}>
          Also in {crews.map((c) => c.name).join(", ")}
        </Text>
      )}

      <View>
        <Title size={17} style={{ marginBottom: 4 }}>Chats and jobs</Title>
        {chats.length === 0 && <Text style={{ color: t.muted }}>None yet.</Text>}
        {chats.map((c) => {
          const j = jobOf(c, live);
          return (
            <View key={c.id} style={{ flexDirection: "row", alignItems: "center" }}>
              <Press
                onPress={() => {
                  app.selectConversation(c.id);
                  nav.go("chat");
                }}
                label={`Open ${c.title}`}
                style={{ minHeight: 58, justifyContent: "center", gap: 2 }}
                grow
              >
                <Text numberOfLines={1} style={{ color: t.text, fontSize: 16 }}>{c.title}</Text>
                <Text numberOfLines={1} style={{ color: j.state === "needs" ? t.warn : j.state === "working" ? t.accent : t.muted, fontSize: 13 }}>
                  {ago(c.updatedAt)} · {j.line}
                </Text>
              </Press>
              <IconButton
                name="trash"
                label={`Delete ${c.title}`}
                color={t.muted}
                size={19}
                onPress={() => Alert.alert("Delete this chat?", c.title, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => app.deleteConversation(c.id) }])}
              />
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

/** What happens when an agent goes, and who could come instead. Nothing changes before a button is tapped. */
function LettingGo({ app, agent, onDone }: { app: CrewbitState; agent: Agent; onDone: (next?: Agent | null) => void }) {
  const t = useTheme();
  const [offer] = useState(() => replacement(agent, app.agents, newId("agent")));
  const crews = placesOf(agent.id, app.crews);
  const shared = crews.filter((c) => !isSolo(c));
  const emptied = crews.filter((c) => c.agentIds.every((id) => id === agent.id)).map((c) => c.id);
  const routines = app.routines.filter((r) => emptied.includes(r.crewId));
  const bad = (agent.record ?? []).filter((v) => !v.good && v.at > (agent.spared ?? 0));
  const why = COMPLAINTS.map((c) => ({ ...c, n: bad.filter((v) => v.why === c.id).length })).filter((c) => c.n > 0);
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 14 }}>
      <View style={{ marginLeft: -10, alignSelf: "flex-start" }}>
        <IconButton name="back" label="Back" onPress={() => onDone()} />
      </View>
      <Title>Let {agent.name} go?</Title>
      <Text style={{ color: t.text, lineHeight: 22 }}>
        {standingText(standing(agent))}.{why.length ? ` What was wrong: ${why.map((c) => `${c.label.toLowerCase()}${c.n > 1 ? ` (${c.n}×)` : ""}`).join(", ")}.` : ""}
      </Text>

      <Card mark={t.accent}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Avatar emoji={offer.agent.emoji} color={offer.agent.color} size={44} />
          <View style={{ flex: 1 }}>
            <Title size={19}>{offer.agent.name}</Title>
            <Text style={{ color: t.muted }}>takes over from {agent.name}</Text>
          </View>
        </View>
        <View style={{ gap: 8, marginVertical: 14 }}>
          {offer.changes.map((c) => (
            <View key={c} style={{ flexDirection: "row", gap: 10 }}>
              <Icon name="check" color={t.ok} size={18} />
              <Text style={{ flex: 1, color: t.text, lineHeight: 20 }}>{c}</Text>
            </View>
          ))}
        </View>
        <Button
          title={`Replace with ${offer.agent.name}`}
          kind="primary"
          onPress={() => {
            app.letGo(agent.id, offer.agent);
            onDone(offer.agent);
          }}
        />
      </Card>

      <View style={{ gap: 8 }}>
        <Button title={`Give ${agent.name} another chance`} onPress={() => (app.spare(agent.id), onDone())} />
        <Button title={`Let ${agent.name} go without a replacement`} kind="danger" onPress={() => (app.letGo(agent.id), onDone(null))} />
      </View>
      <Text style={{ color: t.muted, fontSize: 13, lineHeight: 19 }}>
        {shared.length > 0 ? `Without a replacement, ${shared.map((c) => c.name).join(", ")} ${shared.length === 1 ? "goes" : "go"} on without ${agent.name}. ` : ""}
        {routines.length > 0 ? `Nobody would be left for ${routines.map((r) => r.name).join(", ")}. ` : ""}
        Chats stay, and you can bring {agent.name} back from the bottom of the Team tab on this phone.
      </Text>
    </ScrollView>
  );
}
