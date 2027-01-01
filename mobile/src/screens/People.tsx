// Parts the work board, the team and the chats share: who someone is, how they do, and choosing one.
import { Modal, Pressable, ScrollView, View } from "react-native";
import { Text } from "../text";
import { SafeAreaView } from "react-native-safe-area-context";
import { crewStanding, standing, standingText, type Contact, type JobState, type Mood, type Standing } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { Avatar, Icon, Press, Title, useTheme, type Theme } from "../ui";

export const stateColor = (t: Theme, s: JobState, fresh = false) => (s === "needs" ? t.warn : s === "working" ? t.accent : s === "done" && fresh ? t.ok : t.border);

/** An agent's icon; for a crew, two of them, one behind the other. */
export function Face({ who, size = 40, mood }: { who: Contact; size?: number; mood?: Mood }) {
  const t = useTheme();
  const [a, b] = who.members;
  if (!a) return <View style={{ width: size, height: size, borderRadius: size * t.look.avatar, backgroundColor: t.panel2 }} />;
  if (!who.crew || !b) return <Avatar emoji={a.emoji} color={a.color} size={size} mood={mood} />;
  const s = size * 0.72;
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ position: "absolute", right: 0, top: 0 }}>
        <Avatar emoji={b.emoji} color={b.color} size={s} mood={mood} />
      </View>
      <View style={{ position: "absolute", left: 0, bottom: 0, borderRadius: s * t.look.avatar, backgroundColor: t.bg }}>
        <Avatar emoji={a.emoji} color={a.color} size={s} mood={mood} />
      </View>
    </View>
  );
}

export const standingOf = (who: Contact, app: CrewbitState): Standing => (who.agent ? standing(who.agent) : crewStanding(who.crew!, [...app.agents, ...app.former]));

/** The share of good answers as a short bar, once there are enough to tell. */
export function Record({ s, wide }: { s: Standing; wide?: boolean }) {
  const t = useTheme();
  if (!wide && s.level === "new") return null;
  const color = s.level === "weak" ? t.danger : s.level === "strong" ? t.ok : t.muted;
  return (
    <View accessible accessibilityLabel={standingText(s)} style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
      {Array.from({ length: wide ? 10 : 5 }, (_, i) => {
        const of = wide ? 10 : 5;
        const on = s.of > 0 && i < Math.round((s.good / Math.max(s.of, wide ? 10 : 1)) * of);
        return <View key={i} style={{ width: wide ? undefined : 6, flex: wide ? 1 : undefined, height: wide ? 6 : 12, borderRadius: Math.min(3, t.r), backgroundColor: on ? color : t.panel2 }} />;
      })}
    </View>
  );
}

/** A list to choose someone from. */
export function WhoPicker({ app, open, title = "Who should do it?", onPick, onClose, onNew }: { title?: string; app: CrewbitState; open: boolean; onPick: (who: Contact) => void; onClose: () => void; onNew: (kind: "agent" | "crew") => void }) {
  const t = useTheme();
  const group = (label: string, list: Contact[]) =>
    list.length > 0 && (
      <View style={{ gap: 2 }}>
        <Text style={{ color: t.muted, fontSize: 13, marginTop: 12, marginBottom: 4 }}>{label}</Text>
        {list.map((who) => (
          <Press key={who.key} label={`Choose ${who.name}`} onPress={() => onPick(who)} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 58 }}>
            <Face who={who} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: "600" }}>{who.name}</Text>
              <Text numberOfLines={1} style={{ color: t.muted, fontSize: 13 }}>
                {who.agent ? who.agent.tagline : who.members.map((m) => m.name).join(", ")}
              </Text>
            </View>
          </Press>
        ))}
      </View>
    );
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16 }}>
          <Title size={22} style={{ flex: 1 }}>
            {title}
          </Title>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <Icon name="close" color={t.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
          {group("Kins", app.people.crews)}
          {group("Things", app.people.agents)}
          <View style={{ marginTop: 16, gap: 4 }}>
            {(["agent", "crew"] as const).map((kind) => (
              <Press key={kind} onPress={() => onNew(kind)} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50 }}>
                <Icon name="plus" color={t.accent} />
                <Text style={{ color: t.accent, fontSize: 16, fontWeight: "600" }}>New {kind === "agent" ? "Thing" : "Kin"}</Text>
              </Press>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
