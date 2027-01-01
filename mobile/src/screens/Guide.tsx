// Getting a key somewhere, one step at a time: open the page, copy, paste.
import * as Clipboard from "expo-clipboard";
import { useState, useSyncExternalStore } from "react";
import { Linking, View } from "react-native";
import { Text } from "../text";
import { checkSearchKey, cleanKey, searchLimit, SEARCH_GUIDE, type KeyGuide } from "@crewbit/shared";
import { appFetch, loadResearchConfig, saveResearchConfig } from "../connectors";
import { Button, Card, Input, Press, Title, useTheme } from "../ui";

export function GuideCard({ guide, onKey }: { guide: KeyGuide; /** Tries the key and keeps it; throws, in plain words, when it isn't right. */ onKey(key: string): Promise<void> }) {
  const t = useTheme();
  const [text, setText] = useState("");
  const [state, setState] = useState<{ busy?: boolean; problem?: string }>({});
  const use = async (from: string) => {
    const key = cleanKey(from);
    if (!key) return setState({ problem: from.trim() ? "That doesn't look like a key. Copy it on the page first, then tap Paste." : "Nothing is copied yet. Copy the key on the page first." });
    setState({ busy: true });
    try {
      await onKey(key);
      setState({});
    } catch (err) {
      setState({ problem: err instanceof Error ? err.message : "That didn't work. Try again." });
    }
  };
  return (
    <Card style={{ padding: 20, gap: 16 }}>
      <Title size={22}>{guide.title}</Title>
      <Text style={{ color: t.muted, fontSize: 16, lineHeight: 23 }}>{guide.why}</Text>
      {guide.steps.map((s, i) => (
        <View key={s} style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: t.accentSoft }}>
              <Text style={{ color: t.accent, fontWeight: "700" }}>{i + 1}</Text>
            </View>
            <Text style={{ flex: 1, color: t.text, fontSize: 17, lineHeight: 25 }}>{s}</Text>
          </View>
          {i === 0 && <Button title={guide.open} onPress={() => void Linking.openURL(guide.url)} />}
        </View>
      ))}
      <Button title={state.busy ? "Checking…" : "Paste"} kind="primary" disabled={state.busy} onPress={() => void Clipboard.getStringAsync().then(use, () => use(""))} />
      {state.problem ? (
        <>
          <Text accessibilityLiveRegion="polite" style={{ color: t.warn, fontSize: 16, lineHeight: 23 }}>{state.problem}</Text>
          <Input value={text} onChangeText={setText} placeholder="Or type the key here" accessibilityLabel="The key" autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => void use(text)} />
          {text.trim() ? <Button title="Use this key" disabled={state.busy} onPress={() => void use(text)} /> : null}
        </>
      ) : null}
    </Card>
  );
}

export function SearchGuide({ onDone }: { onDone(): void }) {
  return (
    <GuideCard
      guide={SEARCH_GUIDE}
      onKey={async (key) => {
        await checkSearchKey(appFetch, key);
        await saveResearchConfig({ ...(await loadResearchConfig()), search: "tavily", tavilyKey: key });
        searchLimit.set(null);
        onDone();
      }}
    />
  );
}

/** Shown once the free searches are used up. */
export function MoreSearches({ onPress }: { onPress(): void }) {
  const t = useTheme();
  const at = useSyncExternalStore(searchLimit.subscribe, searchLimit.get);
  if (!at || Date.now() - at > 3_600_000) return null;
  return (
    <Press onPress={onPress} style={{ marginHorizontal: 12, marginVertical: 4, padding: 14, gap: 4, borderRadius: t.r, backgroundColor: t.warnSoft }}>
      <Text style={{ color: t.text, fontSize: 16, lineHeight: 22 }}>The free web searches are used up for this hour.</Text>
      <Text style={{ color: t.accent, fontSize: 16, fontWeight: "600" }}>Get 1,000 a month for free</Text>
    </Press>
  );
}
