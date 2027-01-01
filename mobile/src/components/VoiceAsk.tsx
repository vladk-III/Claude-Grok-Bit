import { Platform, View } from "react-native";
import { Text } from "../text";
import type { useVoice } from "../voice";
import { Button, useTheme } from "../ui";

/** Asks before any sound leaves the phone. */
export function VoiceAsk({ voice }: { voice: ReturnType<typeof useVoice> }) {
  const t = useTheme();
  if (voice.state === "installing") return <Text style={{ color: t.muted, paddingHorizontal: 18 }}>Getting your language for speech recognition…</Text>;
  if (voice.state !== "ask") return null;
  return (
    <View style={{ marginHorizontal: 12, padding: 12, gap: 10, borderRadius: t.r, backgroundColor: t.panel2 }}>
      <Text style={{ color: t.text }}>
        {voice.canInstall
          ? "Your phone can turn speech into text by itself once it has your language. Until then it sends the sound to its online speech service."
          : `This phone turns speech into text online: it sends the sound to ${Platform.OS === "ios" ? "Apple" : "its speech service, usually Google's"}.`}{" "}
        Thingkin keeps no recording.
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {voice.canInstall && <Button title="Get the language" kind="primary" onPress={() => void voice.install()} />}
        <Button title="Use it online" onPress={() => void voice.agree()} />
        <Button title="Not now" onPress={voice.drop} />
      </View>
    </View>
  );
}
