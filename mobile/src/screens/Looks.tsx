// Choosing how Thingkin looks.
import { ScrollView, View } from "react-native";
import { Text } from "../text";
import { LOOKS, type Look } from "@crewbit/shared";
import { chooseLook, tryLook, useChosenLook, useLook } from "../look";
import { Button, Card, Character, Press, themeOf, Title, useTheme } from "../ui";

/** A small piece of the app in that look. */
function Sample({ look, on, wide }: { look: Look; on: boolean; wide?: boolean }) {
  const mine = useTheme();
  const t = themeOf(look, mine.dark);
  const kind = look.cards;
  const row = (state: string, w: `${number}%`) => (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        padding: 8,
        backgroundColor: kind === "rule" ? "transparent" : t.panel,
        borderRadius: Math.min(t.r, 14),
        borderColor: t.border,
        borderWidth: kind === "fill" || kind === "rule" ? 0 : 1,
        ...(kind === "rule" && { borderTopWidth: 1 }),
        ...(kind === "stripe" && { borderLeftWidth: 3, borderLeftColor: state }),
      }}
    >
      {look.characters ? (
        <Character emoji={state === t.warn ? "🔎" : "💻"} color={state === t.warn ? "#f97316" : "#3b82f6"} size={28} />
      ) : (
        <View style={{ width: 20, height: 20, borderRadius: 20 * look.avatar, backgroundColor: state }} />
      )}
      <View style={{ height: 6, width: w, borderRadius: 3, backgroundColor: t.muted }} />
    </View>
  );
  return (
    <View style={{ width: wide ? undefined : 168, backgroundColor: t.bg, borderRadius: Math.max(6, Math.min(t.r, 18)), borderWidth: 2, borderColor: on ? mine.accent : mine.border, padding: 12, gap: 8 }}>
      <Text style={[{ color: t.text, fontSize: 19 }, t.head]}>{look.name}</Text>
      {row(t.warn, "60%")}
      {row(t.accent, "45%")}
      <View style={{ alignSelf: "flex-start", backgroundColor: t.accentFill, borderRadius: t.rb, paddingHorizontal: 14, paddingVertical: 6 }}>
        <Text style={{ color: t.onAccent, fontSize: 13, fontWeight: "600" }}>Start</Text>
      </View>
    </View>
  );
}

export function LookPicker({ onPick = chooseLook }: { onPick?: (id: string) => void }) {
  const t = useTheme();
  const look = useLook();
  return (
    <View style={{ gap: 10 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
        {LOOKS.map((l) => (
          <Press key={l.id} onPress={() => onPick(l.id)} label={`Look: ${l.name}`} selected={l.id === look.id}>
            <Sample look={l} on={l.id === look.id} />
          </Press>
        ))}
      </ScrollView>
      <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20 }}>{look.line}</Text>
    </View>
  );
}

/** Asks once. Tapping a look shows it right away; the button settles it. */
export function LookQuestion() {
  const chosen = useChosenLook();
  const look = useLook();
  if (chosen !== null) return null;
  return (
    <Card>
      <Title size={19}>Pick your look</Title>
      <View style={{ height: 10 }} />
      <LookPicker onPick={tryLook} />
      <View style={{ marginTop: 12 }}>
        <Button title={`Keep ${look.name}`} kind="primary" onPress={() => chooseLook(look.id)} />
      </View>
    </Card>
  );
}
