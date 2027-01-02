// The cards of the Den: a Thing with its model and three skill spots, a Kin as a room
// with its members in it, and the little shop that opens from a spot.
import { useEffect, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, useWindowDimensions, View, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BRAIN_PROBLEMS, brainOf, cardLine, CREW_MODES, fitsSpot, hasSkill, isStepwise, knownBy, moodOf, skillList, skillsOf, SPOTS, spotsIn, swapSkill, withSkill, type Agent, type Brain, type Contact, type JobState, type Skill } from "@crewbit/shared";
import { useShelf, type CrewbitState } from "@crewbit/shared/react";
import { skills } from "../connectors";
import { downloadedGguf } from "../local/gguf";
import type { Nav } from "../nav";
import { Text } from "../text";
import { Button, Character, Glyph, Icon, IconButton, Press, Title, useTheme, type Theme } from "../ui";
import { HERE } from "./SkillPicker";

export const useSkills = () => skillList(useShelf(skills));
/** The models on this phone; null until they are known. */
export function useModels(): string[] | null {
  const [files, setFiles] = useState<string[] | null>(null);
  useEffect(() => {
    let on = true;
    void downloadedGguf().then((m) => on && setFiles(m.map((x) => x.file)));
    return () => void (on = false);
  }, []);
  return files;
}
function brainHere(a: Agent, app: CrewbitState, models: string[] | null): Brain {
  const { problem, ...brain } = brainOf(a, app.providers, models);
  // With a server of your own, the keys are there.
  return problem && !(problem === "key" && app.runMode !== "direct") ? { ...brain, problem } : brain;
}
/** What to do about a Thing that can't answer yet. */
const fix = (a: Agent, brain: Brain, nav: Nav) => (brain.problem === "key" ? nav.go("settings") : nav.go("agents", { kind: "edit-agent", id: a.id }));
export const talkTo = (who: Contact, app: CrewbitState, nav: Nav) => {
  app.chatWith(who);
  nav.go("chat");
};
export const toneOf = (t: Theme, s: JobState) => (s === "needs" ? t.warn : s === "working" ? t.accent : s === "done" ? t.ok : t.muted);
const moodIn = (s: JobState) => (s === "needs" || s === "working" ? moodOf(s) : undefined);
const tint = (color: string) => (/^#[0-9a-f]{6}$/i.test(color) ? `${color}38` : color);
const frame = (t: Theme): ViewStyle => ({ backgroundColor: t.panel, borderRadius: t.r, borderWidth: 1, borderColor: t.look.cards === "fill" ? t.panel : t.border, overflow: "hidden" });

/** Two or more cards in a row, as wide as the screen allows. */
export function Grid({ children, min = 160 }: { children: ReactNode[]; min?: number }) {
  const { width } = useWindowDimensions();
  const n = Math.max(1, Math.floor((width - 32 + 10) / (min + 10)));
  const size = Math.floor((width - 32 - 10 * (n - 1)) / n);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {children.map((c, i) => (
        <View key={i} style={{ width: size }}>
          {c}
        </View>
      ))}
    </View>
  );
}

/** Where a Thing stands on its card. */
function Stage({ agent: a, state, height, size, children }: { agent: Agent; state: JobState; height: number; size: number; children?: ReactNode }) {
  const t = useTheme();
  const own = t.look.characters;
  return (
    <View style={{ height, backgroundColor: tint(a.color), alignItems: "center", justifyContent: own ? "flex-end" : "center", overflow: "hidden" }}>
      {own ? <Character emoji={a.emoji} color={a.color} size={size} mood={moodIn(state)} /> : <Glyph icon={a.emoji} color={t.text} size={size / 2} />}
      {children}
    </View>
  );
}

function BrainLine({ brain, where }: { brain: Brain; where?: boolean }) {
  const t = useTheme();
  const color = brain.problem ? t.warn : t.muted;
  const text = !where ? brain.name : brain.problem && brain.problem !== "none" ? `${brain.name}: ${BRAIN_PROBLEMS[brain.problem].text.toLowerCase()}` : `${brain.name}${brain.where && `, ${brain.where}`}`;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Icon name={brain.place === "online" ? "cloud" : brain.place === "computer" ? "computer" : "local"} color={color} size={15} />
      <Text numberOfLines={where ? 2 : 1} style={{ flex: 1, color, fontSize: where ? 14 : 12 }}>{text}</Text>
    </View>
  );
}

const spotStyle = (t: Theme, full: boolean): ViewStyle => ({ alignItems: "center", justifyContent: "center", borderRadius: Math.min(t.r, 14), borderWidth: 1, ...(full ? { backgroundColor: t.panel2, borderColor: t.panel2 } : { borderStyle: "dashed", borderColor: t.muted }) });
const spotLabel = (a: Agent, s: Skill | null) => (s ? `${s.name}, a skill of ${a.name}` : `Give ${a.name} a skill`);

/** Whether a card is picked: with its place in the row, or a tick when the order doesn't matter. */
export interface Pick {
  at: number;
  toggle: () => void;
  tick?: boolean;
}
function Mark({ pick }: { pick: Pick }) {
  const t = useTheme();
  const on = pick.at >= 0;
  return (
    <View style={{ position: "absolute", top: 8, right: 8, width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.accentFill : t.panel }}>
      {on ? pick.tick ? <Icon name="check" color={t.onAccent} size={16} /> : <Text style={{ color: t.onAccent, fontWeight: "700" }}>{pick.at + 1}</Text> : !pick.tick && <Icon name="plus" color={t.muted} size={16} />}
    </View>
  );
}

/** A Thing. With `pick`, the whole card chooses it. */
export function ThingCard({ app, nav, who, models, pick, onOpen, onHold, onSpot }: { app: CrewbitState; nav: Nav; who: Contact; models: string[] | null; pick?: Pick; onOpen: () => void; onHold?: () => void; onSpot: (skill: Skill | null) => void }) {
  const t = useTheme();
  const a = who.agent!;
  const line = cardLine(who, app);
  const { spots, more } = spotsIn(a, useSkills());
  const brain = brainHere(a, app, models);
  const picked = !!pick && pick.at >= 0;
  const inside = (
    <>
      <Stage agent={a} state={line.state} height={96} size={86}>
        {pick && <Mark pick={pick} />}
      </Stage>
      <View style={{ paddingHorizontal: 12, paddingTop: 10, gap: 3 }}>
        <Title size={17}>{who.name}</Title>
        <Text numberOfLines={2} style={{ color: toneOf(t, line.state), fontSize: 13, lineHeight: 17, minHeight: 34 }}>{line.text}</Text>
        <BrainLine brain={brain} />
      </View>
    </>
  );
  const row: ViewStyle = { flexDirection: "row", gap: 7, paddingHorizontal: 12, paddingTop: 10 };
  if (pick)
    return (
      <Press onPress={pick.toggle} label={who.name} selected={picked} style={{ ...frame(t), borderColor: picked ? t.accent : frame(t).borderColor, paddingBottom: 12 }}>
        {inside}
        <View style={row}>
          {spots.map((s, i) => (
            <View key={i} style={{ ...spotStyle(t, !!s), flex: 1, height: 40 }}>{s && <Glyph icon={s.icon} color={t.text} size={19} />}</View>
          ))}
        </View>
      </Press>
    );
  return (
    <View style={{ ...frame(t), paddingBottom: 12 }}>
      <Pressable onPress={onOpen} onLongPress={onHold} accessibilityRole="button" accessibilityLabel={`Open ${who.name}`} style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
        {inside}
      </Pressable>
      <View style={row}>
        {spots.map((s, i) => (
          <Pressable key={s?.id ?? i} onPress={() => onSpot(s)} accessibilityRole="button" accessibilityLabel={spotLabel(a, s)} style={({ pressed }) => ({ ...spotStyle(t, !!s), flex: 1, height: 44, opacity: pressed ? 0.6 : 1 })}>
            {s ? <Glyph icon={s.icon} color={t.text} size={19} /> : <Icon name="plus" color={t.muted} size={17} />}
          </Pressable>
        ))}
        {more > 0 && (
          <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${more} more skills`} style={{ height: 44, justifyContent: "center" }}>
            <Text style={{ color: t.muted, fontSize: 13 }}>+{more}</Text>
          </Pressable>
        )}
      </View>
      <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
        {brain.problem ? (
          <Button title={BRAIN_PROBLEMS[brain.problem].fix} label={`${BRAIN_PROBLEMS[brain.problem].fix} for ${who.name}`} onPress={() => fix(a, brain, nav)} />
        ) : (
          <Button title="Talk" label={`Talk to ${who.name}`} onPress={() => talkTo(who, app, nav)} />
        )}
      </View>
    </View>
  );
}

/** The members of a Kin, side by side in their room. */
export function Room({ who, state = "empty", big }: { who: Contact; state?: JobState; big?: boolean }) {
  return (
    <View style={{ flexDirection: "row" }}>
      {who.members.slice(0, big ? 8 : 5).map((a) => (
        <View key={a.id} style={{ flex: 1 }}>
          <Stage agent={a} state={state} height={big ? 120 : 84} size={big ? 100 : 72} />
        </View>
      ))}
    </View>
  );
}

export function KinCard({ app, nav, who, pick, onOpen, onHold }: { app: CrewbitState; nav: Nav; who: Contact; pick?: Pick; onOpen: () => void; onHold?: () => void }) {
  const t = useTheme();
  const line = cardLine(who, app);
  const known = knownBy(who.members, useSkills());
  const top = (
    <>
      <Room who={who} state={line.state} />
      <View style={{ paddingHorizontal: 12, paddingTop: 10, gap: 3 }}>
        <Title size={17}>{who.name}</Title>
        <Text numberOfLines={1} style={{ color: toneOf(t, line.state), fontSize: 13 }}>{line.text}</Text>
      </View>
    </>
  );
  if (pick)
    return (
      <Press onPress={pick.toggle} label={who.name} selected={pick.at >= 0} style={{ ...frame(t), borderColor: pick.at >= 0 ? t.accent : frame(t).borderColor, paddingBottom: 12 }}>
        {top}
        <Mark pick={pick} />
      </Press>
    );
  return (
    <View style={frame(t)}>
      <Pressable onPress={onOpen} onLongPress={onHold} accessibilityRole="button" accessibilityLabel={`Open ${who.name}`} style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
        {top}
      </Pressable>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12 }}>
        <Text style={{ color: t.muted, fontSize: 13 }}>{CREW_MODES.find((m) => m.id === who.crew!.mode)?.label}</Text>
        <View accessible accessibilityLabel={known.length ? `Together they know ${known.map((s) => s.name).join(", ")}` : "No skills yet"} style={{ flex: 1, flexDirection: "row", gap: 7 }}>
          {known.slice(0, 5).map((s) => (
            <Glyph key={s.id} icon={s.icon} color={t.muted} size={17} />
          ))}
        </View>
        <Button title="Talk" label={`Talk to ${who.name}`} onPress={() => talkTo(who, app, nav)} />
      </View>
    </View>
  );
}

/** The card, large, on the page of a Thing. */
export function BigCard({ app, nav, who, models, onSpot }: { app: CrewbitState; nav: Nav; who: Contact; models: string[] | null; onSpot: (skill: Skill | null) => void }) {
  const t = useTheme();
  const a = who.agent!;
  const mine = skillsOf(a, useSkills());
  const line = cardLine(who, app);
  const brain = brainHere(a, app, models);
  const slots = [...mine, ...Array.from({ length: Math.max(0, SPOTS - mine.length) }, () => null)];
  return (
    <View style={frame(t)}>
      <Stage agent={a} state={line.state} height={150} size={138} />
      <View style={{ padding: 16, gap: 12 }}>
        <View style={{ gap: 4 }}>
          <Title>{who.name}</Title>
          <Text style={{ color: toneOf(t, line.state), lineHeight: 20 }}>{line.text}</Text>
        </View>
        <Pressable onPress={() => nav.go("agents", { kind: "edit-agent", id: a.id })} accessibilityRole="button" accessibilityLabel={`Model: ${brain.name}. Change it`} style={{ minHeight: 36, justifyContent: "center" }}>
          <BrainLine brain={brain} where />
        </Pressable>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {slots.map((s, i) => (
            <Pressable key={s?.id ?? i} onPress={() => onSpot(s)} accessibilityRole="button" accessibilityLabel={spotLabel(a, s)} style={({ pressed }) => ({ ...spotStyle(t, !!s), width: "31%", flexGrow: i < SPOTS ? 1 : 0, minHeight: 84, gap: 6, padding: 6, opacity: pressed ? 0.6 : 1 })}>
              {s ? <Glyph icon={s.icon} color={t.text} size={25} /> : <Icon name="plus" color={t.muted} size={20} />}
              <Text numberOfLines={2} style={{ color: s ? t.text : t.muted, fontSize: 13, textAlign: "center" }}>{s?.name ?? "Add a skill"}</Text>
            </Pressable>
          ))}
        </View>
        <Button title={brain.problem ? BRAIN_PROBLEMS[brain.problem].fix : "Talk"} kind="primary" onPress={() => (brain.problem ? fix(a, brain, nav) : talkTo(who, app, nav))} />
      </View>
    </View>
  );
}

/** What the picked ones become, at the foot of the Den. */
export function GatherBar({ agents, saves, onCancel, onDone }: { agents: Agent[]; saves: boolean; onCancel: () => void; onDone: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 4, overflow: "hidden" }}>
        {agents.slice(0, 4).map((a) => (
          <View key={a.id} style={{ width: 34, borderRadius: 34 * t.look.avatar, overflow: "hidden" }}>
            <Stage agent={a} state="empty" height={34} size={32} />
          </View>
        ))}
        {agents.length < 2 && <Text style={{ color: t.muted, marginLeft: 4 }}>{agents.length ? "And who else?" : "Pick two or more"}</Text>}
      </View>
      <Button title="Cancel" onPress={onCancel} />
      <Button title={saves ? "Save" : "Next"} kind="primary" disabled={agents.length < 2} onPress={onDone} />
    </View>
  );
}

const bar = (t: Theme): ViewStyle => ({ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderColor: t.border, backgroundColor: t.panel });

/** How many go, at the foot of the Den. */
export function DeleteBar({ count, onCancel, onDelete }: { count: number; onCancel: () => void; onDelete: () => void }) {
  const t = useTheme();
  return (
    <View style={bar(t)}>
      <Text style={{ flex: 1, color: t.muted }}>{count ? "" : "Tap who should go"}</Text>
      <Button title="Cancel" onPress={onCancel} />
      <Button title={count ? `Delete ${count}` : "Delete"} kind="primary" disabled={!count} onPress={onDelete} />
    </View>
  );
}

/** What just went, with the way back. */
export function UndoBar({ text, onUndo, onClose }: { text: string; onUndo: () => void; onClose: () => void }) {
  const t = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={bar(t)}>
      <Text style={{ flex: 1, color: t.text, lineHeight: 20 }}>{text}</Text>
      <Button title="Undo" kind="primary" onPress={onUndo} />
      <IconButton name="close" label="Close" onPress={onClose} />
    </View>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useTheme();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable onPress={onClose} accessibilityLabel="Close" style={{ flex: 1, minHeight: 90, backgroundColor: "#00000080" }} />
        <SafeAreaView edges={["bottom"]} style={{ flexShrink: 1, backgroundColor: t.bg, borderTopLeftRadius: t.r, borderTopRightRadius: t.r, borderTopWidth: 1, borderColor: t.border }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 6, paddingTop: 10 }}>
            <Title size={21} style={{ flex: 1 }}>{title}</Title>
            <IconButton name="close" label="Close" onPress={onClose} />
          </View>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 20, gap: 10 }}>
            {children}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function SkillLine({ skill, text, label, onPress }: { skill: Skill; text?: string; label?: string; onPress?: () => void }) {
  const t = useTheme();
  const row: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 6 };
  const inside = (
    <>
      <View style={{ width: 44, height: 44, borderRadius: Math.min(t.r, 22), backgroundColor: t.panel2, alignItems: "center", justifyContent: "center" }}>
        <Glyph icon={skill.icon} color={t.text} size={22} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>{skill.name}</Text>
        <Text style={{ color: t.muted, fontSize: 14, lineHeight: 19 }}>{text ?? skill.about}</Text>
      </View>
      {onPress && <Icon name="plus" color={t.accent} size={19} />}
    </>
  );
  return onPress ? (
    <Press onPress={onPress} label={label} style={row}>
      {inside}
    </Press>
  ) : (
    <View style={row}>{inside}</View>
  );
}

/** One spot of a Thing: what could go in it, or what is there and what could take its place. */
export function SpotSheet({ app, nav, agent, skill, onClose }: { app: CrewbitState; nav: Nav; agent: Agent; skill: Skill | null; onClose: () => void }) {
  const t = useTheme();
  const all = useSkills();
  const provider = app.providers.find((p) => p.id === agent.provider);
  /** The one in the spot now; right after giving one that needs setting up, that one. */
  const [at, setAt] = useState(skill);
  const [swapping, setSwapping] = useState(false);
  const [others, setOthers] = useState(false);
  const { fits, not } = fitsSpot(agent, all, provider, HERE, at);
  const full = !at && skillsOf(agent, all).length >= SPOTS;
  const give = (s: Skill) => {
    app.saveAgent(swapSkill(agent, at, s));
    if (!s.setup) return onClose();
    setAt(s);
    setSwapping(false);
  };
  const go = (to: () => void) => (onClose(), to());
  const offer = (label: string, list: Skill[]) =>
    list.length > 0 && (
      <View>
        <Text style={{ color: t.muted, fontSize: 13 }}>{label}</Text>
        {list.map((s) => (
          <SkillLine key={s.id} skill={s} label={`Give ${s.name} to ${agent.name}`} onPress={() => give(s)} />
        ))}
      </View>
    );
  return (
    <Sheet title={at ? at.name : `A skill for ${agent.name}`} onClose={onClose}>
      {at && (
        <>
          <Text style={{ color: t.text, lineHeight: 21 }}>{at.about}</Text>
          <Text style={{ color: t.muted, fontSize: 13, lineHeight: 18 }}>{at.sees}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {at.setup && <Button title="Connect it in Settings" kind="primary" onPress={() => go(() => nav.go("settings", { kind: "connect" }))} />}
            <Button title="Swap it" onPress={() => setSwapping(!swapping)} />
            <Button title="Take it away" kind="danger" onPress={() => go(() => app.saveAgent(withSkill(agent, at, false)))} />
          </View>
        </>
      )}
      {(!at || swapping) && (
        <>
          {fits.length === 0 && <Text style={{ color: t.muted, lineHeight: 20 }}>{full ? `All of ${agent.name}'s spots are taken. Tap one to swap it.` : `There is nothing else that suits ${agent.name}.`}</Text>}
          {offer("Look things up", fits.filter((s) => !s.personal))}
          {offer("Your own data", fits.filter((s) => s.personal))}
          {!isStepwise(provider) && fits.some((s) => s.personal) && <Text style={{ color: t.muted, fontSize: 13, lineHeight: 18 }}>What {agent.name} reads of yours is sent to {provider?.name ?? "its provider"}.</Text>}
          {not.length > 0 && !full && (
            <>
              <Press onPress={() => setOthers(!others)} style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}>
                <Text style={{ flex: 1, color: t.muted }}>Not for {agent.name} ({not.length})</Text>
                <Icon name={others ? "choose" : "next"} color={t.muted} size={18} />
              </Press>
              {others && not.map((x) => <SkillLine key={x.skill.id} skill={x.skill} text={x.why} />)}
            </>
          )}
          <Press onPress={() => go(() => nav.go("skills"))} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 }}>
            <Icon name="store" color={t.accent} />
            <Text style={{ color: t.text, fontSize: 16 }}>See the whole store</Text>
          </Press>
        </>
      )}
    </Sheet>
  );
}

/** A Thing has no room for a skill: which one goes? */
export function SwapSheet({ app, agent, skill, onClose }: { app: CrewbitState; agent: Agent; skill: Skill; onClose: () => void }) {
  const t = useTheme();
  return (
    <Sheet title={`Make room for ${skill.name}`} onClose={onClose}>
      <Text style={{ color: t.muted }}>{agent.name}'s spots are taken. Which skill goes?</Text>
      {useSkills()
        .filter((s) => hasSkill(agent, s.id))
        .map((s) => (
          <SkillLine
            key={s.id}
            skill={s}
            label={`Swap ${s.name} for ${skill.name}`}
            onPress={() => {
              app.saveAgent(swapSkill(agent, s, skill));
              onClose();
            }}
          />
        ))}
    </Sheet>
  );
}
