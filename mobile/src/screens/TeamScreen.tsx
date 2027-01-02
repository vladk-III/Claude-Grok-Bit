// The Den: everyone who works for the user. Here you talk to one, put a few together as
// a Kin and hand out skills. Behind each card: how they do, their chats, and who has to go.
import { useEffect, useState, type ReactNode } from "react";
import { Alert, BackHandler, ScrollView, View } from "react-native";
import { Text } from "../text";
import { ago, bestFirst, chatsWith, COMPLAINTS, CREW_MODES, goneText, HOUSE, jobOf, lineOf, newId, placesOf, isSolo, replacement, standing, standingText, type Agent, type Contact, type Live, type Picked, type Skill, type Staff } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { Nav } from "../nav";
import { Avatar, Button, Card, Icon, IconButton, Press, Title, useTheme } from "../ui";
import { BigCard, DeleteBar, GatherBar, Grid, KinCard, Room, SpotSheet, talkTo, ThingCard, toneOf, UndoBar, useModels } from "./House";
import { Record, standingOf } from "./People";

interface Gather {
  ids: string[];
  crewId?: string;
}

export function TeamScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const [open, setOpen] = useState<string | null>(nav.intent?.kind === "member" ? nav.intent.key : null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [former, setFormer] = useState(false);
  /** The ones picked for a new Kin, in order, or for the Kin that is being changed. */
  const [gather, setGather] = useState<Gather | null>(nav.intent?.kind === "gather" ? { ids: nav.intent.agentIds, crewId: nav.intent.crewId } : null);
  const [spot, setSpot] = useState<{ agentId: string; skill: Skill | null } | null>(null);
  const models = useModels();
  /** Everyone picked to go, by key; null when nothing is being deleted. */
  const [going, setGoing] = useState<string[] | null>(null);
  const [gone, setGone] = useState<{ was: Staff; ids: Picked; text: string } | null>(null);
  const remove = (keys: string[]) => {
    const ids = { agents: app.people.agents.filter((x) => keys.includes(x.key)).map((x) => x.agent!.id), crews: app.people.crews.filter((x) => keys.includes(x.key)).map((x) => x.crew!.id) };
    setGone({ was: { agents: app.agents, crews: app.crews, former: app.former }, ids, text: goneText(app, ids) });
    app.removeAll(ids);
    setGoing(null);
    setOpen(null);
  };
  useEffect(() => {
    if (nav.intent?.kind === "member") {
      setOpen(nav.intent.key);
      setLeaving(null);
      setGather(null);
      nav.clearIntent();
    } else if (nav.intent?.kind === "gather") {
      setGather({ ids: nav.intent.agentIds, crewId: nav.intent.crewId });
      nav.clearIntent();
    }
  }, [nav]);
  useEffect(() => {
    if (!open && !leaving && !gather && !going) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (going ? setGoing(null) : gather ? setGather(null) : leaving ? setLeaving(null) : setOpen(null), true));
    return () => sub.remove();
  }, [open, leaving, gather, going]);
  const spotted = app.agents.find((a) => a.id === spot?.agentId);
  const sheet = spot && spotted && <SpotSheet app={app} nav={nav} agent={spotted} skill={spot.skill} onClose={() => setSpot(null)} />;
  const thing = (x: Contact) => <ThingCard key={x.key} app={app} nav={nav} who={x} models={models} onOpen={() => setOpen(x.key)} onHold={() => setGoing([x.key])} onSpot={(skill) => setSpot({ agentId: x.agent!.id, skill })} />;
  const best = (people: Contact[]) => bestFirst(people, (x) => standingOf(x, app));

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
  if (gather) {
    const crew = app.crews.find((c) => c.id === gather.crewId);
    const picked = gather.ids.flatMap((id) => app.agents.find((a) => a.id === id) ?? []);
    const toggle = (id: string) => setGather((g) => g && { ...g, ids: g.ids.includes(id) ? g.ids.filter((x) => x !== id) : [...g.ids, id] });
    return (
      <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 12, gap: 12 }}>
          <View style={{ gap: 4 }}>
            <Title>{crew ? `Who's in ${crew.name}?` : "Who works together?"}</Title>
            <Text style={{ color: t.muted }}>Tap them in the order they take their turn.</Text>
          </View>
          {!crew && (
            <Press onPress={() => nav.go("crews", { kind: "new-crew" })} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 46 }}>
              <Icon name="crews" color={t.accent} />
              <Text style={{ color: t.text, fontSize: 16 }}>Start from an idea instead</Text>
            </Press>
          )}
          <Grid>
            {best(app.people.agents).map((x) => (
              <ThingCard key={x.key} app={app} nav={nav} who={x} models={models} pick={{ at: gather.ids.indexOf(x.agent!.id), toggle: () => toggle(x.agent!.id) }} onOpen={() => {}} onSpot={() => {}} />
            ))}
          </Grid>
        </ScrollView>
        <GatherBar
          agents={picked}
          saves={!!crew}
          onCancel={() => setGather(null)}
          onDone={() => {
            const agentIds = picked.map((a) => a.id);
            if (!crew) return nav.go("crews", { kind: "new-crew", agentIds });
            app.saveCrew({ ...crew, agentIds });
            setGather(null);
          }}
        />
      </View>
    );
  }
  if (going) {
    const pick = (x: Contact) => ({ at: going.indexOf(x.key), tick: true, toggle: () => setGoing(going.includes(x.key) ? going.filter((k) => k !== x.key) : [...going, x.key]) });
    return (
      <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 12, gap: 12 }}>
          <View style={{ gap: 4 }}>
            <Title>Who should go?</Title>
            <Text style={{ color: t.muted }}>Tap the Things and Kins to delete. Your chats stay.</Text>
          </View>
          <Grid>
            {best(app.people.agents).map((x) => (
              <ThingCard key={x.key} app={app} nav={nav} who={x} models={models} pick={pick(x)} onOpen={() => {}} onSpot={() => {}} />
            ))}
          </Grid>
          <Grid min={300}>
            {best(app.people.crews).map((x) => (
              <KinCard key={x.key} app={app} nav={nav} who={x} pick={pick(x)} onOpen={() => {}} />
            ))}
          </Grid>
        </ScrollView>
        <DeleteBar count={going.length} onCancel={() => setGoing(null)} onDelete={() => remove(going)} />
      </View>
    );
  }
  const who = [...app.people.crews, ...app.people.agents].find((x) => x.key === open);
  if (who)
    return (
      <>
        <Member app={app} nav={nav} who={who} live={live} models={models} thing={thing} onBack={() => setOpen(null)} onDelete={() => remove([who.key])} onLetGo={setLeaving} onSpot={(skill) => setSpot({ agentId: who.agent!.id, skill })} onGather={setGather} />
        {sheet}
      </>
    );

  const weak = app.agents.filter((a) => standing(a).level === "weak");
  return (
    <View style={{ flex: 1 }}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 12, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Title style={{ flex: 1 }}>{HOUSE.title}</Title>
        <Button title="New Thing" onPress={() => nav.go("agents", { kind: "new-agent" })} />
        {app.agents.length > 1 && <Button title="New Kin" onPress={() => setGather({ ids: [] })} />}
        {app.agents.length + app.people.crews.length > 0 && (
          <View style={{ marginHorizontal: -8 }}>
            <IconButton name="trash" label="Delete Things or Kins" onPress={() => setGoing([])} />
          </View>
        )}
      </View>
      {weak.map((a) => (
        <View key={a.id}>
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
      <View style={{ gap: 10 }}>
        <Title size={17}>Things</Title>
        {!app.agents.length && <Text style={{ color: t.muted, lineHeight: 20 }}>A Thing is a helper with one job. Make your first one.</Text>}
        <Grid>{best(app.people.agents).map(thing)}</Grid>
      </View>
      {app.agents.length > 1 && (
        <View style={{ gap: 10 }}>
          <Title size={17}>Kins</Title>
          <Grid min={300}>
            {[
              ...best(app.people.crews).map((x) => <KinCard key={x.key} app={app} nav={nav} who={x} onOpen={() => setOpen(x.key)} onHold={() => setGoing([x.key])} />),
              <Press key="new" onPress={() => setGather({ ids: [] })} style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 84, padding: 16, borderRadius: t.r, borderWidth: 1, borderStyle: "dashed", borderColor: t.muted }}>
                <Icon name="plus" color={t.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>Put a Kin together</Text>
                  <Text style={{ color: t.muted, fontSize: 14, lineHeight: 19 }}>A few Things that work on your question as a team</Text>
                </View>
              </Press>,
            ]}
          </Grid>
        </View>
      )}
      {app.former.length > 0 && (
        <View>
          <Press onPress={() => setFormer(!former)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 }}>
            <Text style={{ flex: 1, color: t.muted, fontWeight: "600" }}>Deleted ({app.former.length})</Text>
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
                  <Text style={{ color: t.muted, fontSize: 13 }}>{standingText(standing(a))}, deleted {ago(a.gone.at)}{ago(a.gone.at) === "now" ? "" : " ago"}</Text>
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
      {sheet}
    </ScrollView>
      {gone && (
        <UndoBar
          text={gone.text}
          onUndo={() => {
            app.putBack(gone.was, gone.ids);
            setGone(null);
          }}
          onClose={() => setGone(null)}
        />
      )}
    </View>
  );
}

/** One agent or crew: how they do, and every chat with them. */
function Member({ app, nav, who, live, models, thing, onBack, onDelete, onLetGo, onSpot, onGather }: { app: CrewbitState; nav: Nav; who: Contact; live: Live; models: string[] | null; thing: (x: Contact) => ReactNode; onBack: () => void; onDelete: () => void; onLetGo: (id: string) => void; onSpot: (skill: Skill | null) => void; onGather: (g: Gather) => void }) {
  const t = useTheme();
  const s = standingOf(who, app);
  const chats = chatsWith(who, live);
  const crews = who.agent ? placesOf(who.agent.id, app.crews).filter((c) => !isSolo(c)) : [];
  const line = lineOf(who, live);
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginLeft: -10 }}>
        <IconButton name="back" label="Back to the Den" onPress={onBack} />
        <View style={{ flex: 1 }} />
        <IconButton name="trash" label={`Delete ${who.name}`} onPress={onDelete} />
        <Button title="Edit" onPress={() => (who.agent ? nav.go("agents", { kind: "edit-agent", id: who.agent.id }) : nav.go("crews", { kind: "edit-crew", id: who.crew!.id }))} />
      </View>
      {who.agent ? (
        <BigCard app={app} nav={nav} who={who} models={models} onSpot={onSpot} />
      ) : (
        <>
          <View style={{ borderRadius: t.r, overflow: "hidden" }}>
            <Room who={who} state={line.state} big />
          </View>
          <View style={{ gap: 4 }}>
            <Title>{who.name}</Title>
            <Text style={{ color: toneOf(t, line.state), lineHeight: 20 }}>{line.text}</Text>
            <Text style={{ color: t.muted, fontSize: 13, lineHeight: 18 }}>{CREW_MODES.find((m) => m.id === who.crew!.mode)?.help}</Text>
          </View>
          <Button title="Talk" kind="primary" onPress={() => talkTo(who, app, nav)} />
          <Button title="Change who's in it" onPress={() => onGather({ ids: who.crew!.agentIds, crewId: who.crew!.id })} />
          <Title size={17}>Who's in it</Title>
          <Grid>{who.members.flatMap((m) => app.people.agents.filter((x) => x.agent!.id === m.id)).map(thing)}</Grid>
        </>
      )}

      <Card>
        <Text style={{ color: t.text, fontWeight: "600", marginBottom: 10 }}>{standingText(s)}</Text>
        <Record s={s} wide />
        <Text style={{ color: t.muted, fontSize: 13, lineHeight: 19, marginTop: 10 }}>
          {s.of === 0 ? "Rate answers with the thumbs under them. The last ten count." : "From your thumbs under the last ten answers."}
        </Text>
      </Card>

      {who.agent && app.agents.length > 1 && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Text style={{ flex: 1, color: t.muted, lineHeight: 20 }}>{crews.length ? `In ${crews.map((c) => c.name).join(", ")}` : "Works alone so far"}</Text>
          <Button title="Put in a Kin" onPress={() => onGather({ ids: [who.agent!.id] })} />
        </View>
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
      {who.agent && s.of > 0 && <Button title="Replace with a better one" onPress={() => onLetGo(who.agent!.id)} />}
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
      <Title>Replace {agent.name}?</Title>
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
        <Button title={`Delete ${agent.name} without a replacement`} kind="danger" onPress={() => (app.letGo(agent.id), onDone(null))} />
      </View>
      <Text style={{ color: t.muted, fontSize: 13, lineHeight: 19 }}>
        {shared.length > 0 ? `Without a replacement, ${shared.map((c) => c.name).join(", ")} ${shared.length === 1 ? "goes" : "go"} on without ${agent.name}. ` : ""}
        {routines.length > 0 ? `Nobody would be left for ${routines.map((r) => r.name).join(", ")}. ` : ""}
        Chats stay, and you can bring {agent.name} back from the bottom of the Den, on this phone.
      </Text>
    </ScrollView>
  );
}
