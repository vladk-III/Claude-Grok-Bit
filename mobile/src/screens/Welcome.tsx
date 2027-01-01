// The first thing the app asks: simple, or everything.
import { ScrollView, View } from "react-native";
import { Text } from "../text";
import { LOOKS, PAL_ROLES, WELCOME } from "@crewbit/shared";
import { chooseLook } from "../look";
import { Button, Character, Press, themeOf, Title, useTheme } from "../ui";

export function Pals({ size = 62, mood }: { size?: number; mood?: "busy" | "done" }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "center", gap: size / 7 }} accessible={false}>
      {PAL_ROLES.map((r) => (
        <Character key={r.id} emoji={r.emoji} color={r.color} size={size} mood={mood} />
      ))}
    </View>
  );
}

export function Welcome() {
  const mine = useTheme();
  const t = themeOf(LOOKS.find((l) => l.characters)!, mine.dark);
  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 28 }}>
      <Pals />
      <View style={{ gap: 10 }}>
        <Title size={32} style={[t.head, { color: t.text, textAlign: "center" }]}>{WELCOME.title}</Title>
        <Text style={{ color: t.muted, fontSize: 18, lineHeight: 26, textAlign: "center" }}>{WELCOME.about}</Text>
      </View>
      <Press onPress={() => chooseLook("pals")} label={WELCOME.simple} style={{ backgroundColor: t.accentFill, borderRadius: t.rb, paddingVertical: 18, alignItems: "center" }}>
        <Text style={{ color: t.onAccent, fontSize: 19, fontWeight: "700" }}>{WELCOME.simple}</Text>
      </Press>
      <View style={{ gap: 8 }}>
        <Button title={WELCOME.whole} onPress={() => chooseLook("ink")} />
        <Text style={{ color: t.muted, fontSize: 15, lineHeight: 21, textAlign: "center" }}>{WELCOME.later}</Text>
      </View>
    </ScrollView>
  );
}
