// Memory: the "remember this?" card in chats, and the list under Settings.
import { useState } from "react";
import { Alert, Pressable, ScrollView, View } from "react-native";
import { Text } from "../text";
import { MEMORY_LABEL, looksSecret, newMemory, type Memory, type MemoryAsk, type MemoryKind } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { Button, Chip, Input, Row, useTheme, IconText } from "../ui";
import { Note, Section } from "./SettingsScreen";

export function MemoryCard({ app }: { app: CrewbitState }) {
  const t = useTheme();
  const { suggestion, remembered } = app;
  if (!suggestion && !remembered) return null;
  return (
    <View style={{ marginHorizontal: 12, padding: 12, gap: 8, borderRadius: t.r, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
      {remembered ? (
        <>
          <IconText icon={MEMORY_LABEL[remembered.kind].icon} style={{ color: t.text }}>
            {remembered.kind === "format" ? "Layout saved for requests like" : "Remembered"}: “{remembered.text}”
          </IconText>
          <NotTold app={app} />
          <Row>
            <Button title="OK" onPress={() => app.dismissRemembered(false)} />
            <Button title="Undo" onPress={() => app.dismissRemembered(true)} />
          </Row>
        </>
      ) : (
        <Suggestion key={suggestion!.id} app={app} suggestion={suggestion!} />
      )}
    </View>
  );
}

function NotTold({ app }: { app: CrewbitState }) {
  return app.memoryUsed ? null : <Note>The saved note stays on this phone. This chat's model is online: it sees what you write here, but not your memories.</Note>;
}

function Suggestion({ app, suggestion }: { app: CrewbitState; suggestion: NonNullable<CrewbitState["suggestion"]> }) {
  const t = useTheme();
  const [text, setText] = useState(suggestion.text);
  const [editing, setEditing] = useState(false);
  const label = MEMORY_LABEL[suggestion.kind];
  const old = app.memories.find((m) => m.id === suggestion.replaces);
  return (
    <>
      <IconText icon={label.icon} style={{ color: t.text, fontWeight: "600" }}>
        {label.ask}
      </IconText>
      {editing ? <Input value={text} onChangeText={setText} maxLength={300} autoFocus /> : <Text style={{ color: t.text }}>“{text}”</Text>}
      {old ? <Note>Replaces: “{old.text}”</Note> : null}
      {suggestion.outline ? <Layout outline={suggestion.outline} /> : null}
      <NotTold app={app} />
      <Row>
        <Button title="Remember" kind="primary" disabled={!text.trim() || looksSecret(text)} onPress={() => app.answerSuggestion(suggestion.id, text)} />
        {editing ? null : <Button title="Edit" onPress={() => setEditing(true)} />}
        <Button title="No thanks" onPress={() => app.answerSuggestion(suggestion.id, null)} />
      </Row>
    </>
  );
}

function Layout({ outline }: { outline: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Pressable onPress={() => setOpen(!open)}>
      <Note>{open ? "▾" : "▸"} See the layout</Note>
      {open ? (
        <ScrollView style={{ maxHeight: 140, flexGrow: 0 }} nestedScrollEnabled>
          <Note>{outline}</Note>
        </ScrollView>
      ) : null}
    </Pressable>
  );
}

const ASK: [MemoryAsk, string][] = [
  ["often", "Often"],
  ["sometimes", "Now and then"],
  ["off", "Never"],
];
const KINDS: MemoryKind[] = ["fact", "style", "format"];

export function MemorySection({ app }: { app: CrewbitState }) {
  const t = useTheme();
  const [adding, setAdding] = useState("");
  const [kind, setKind] = useState<MemoryKind>("fact");
  return (
    <Section title="Memory">
      <Note>
        Say “remember that…” in a chat, or say yes when Thingkin asks. Memories stay on this phone: they are never synced to GitHub. Don't put passwords here.
      </Note>
      <Text style={{ color: t.text }}>Who can use them:</Text>
      <Row>
        <Chip label="Only my own devices" selected={!app.memoryOnline} onPress={() => app.setMemoryOnline(false)} />
        <Chip label="Online Things too" selected={app.memoryOnline} onPress={() => app.setMemoryOnline(true)} />
      </Row>
      <Note color={app.memoryOnline ? t.danger : undefined}>
        {app.memoryOnline
          ? "Memories are also sent to the online AI provider of whichever Thing you talk to."
          : "Only Things running on your own devices use them: on-device models, your phone cluster, or a computer on your own network. A Kin with an online Thing (like Claude) isn't told."}
      </Note>
      <Text style={{ color: t.text }}>Ask me whether to remember things:</Text>
      <Row>
        {ASK.map(([id, name]) => (
          <Chip key={id} label={name} selected={app.memoryAsk === id} onPress={() => app.setMemoryAsk(id)} />
        ))}
      </Row>
      {KINDS.map((k) => {
        const list = app.memories.filter((m) => m.kind === k);
        return list.length === 0 ? null : (
          <View key={k} style={{ gap: 8 }}>
            <IconText icon={MEMORY_LABEL[k].icon} style={{ color: t.text, fontWeight: "600" }}>
              {MEMORY_LABEL[k].name}
            </IconText>
            {list.map((m) => (
              <Item key={m.id} app={app} memory={m} />
            ))}
          </View>
        );
      })}
      {app.memories.length === 0 ? <Note>Nothing remembered yet.</Note> : null}
      <Row>
        <Chip label="About me" selected={kind === "fact"} onPress={() => setKind("fact")} />
        <Chip label="How I like answers" selected={kind === "style"} onPress={() => setKind("style")} />
      </Row>
      <Input value={adding} onChangeText={setAdding} maxLength={300} placeholder={kind === "fact" ? "I live in Porto" : "Keep answers short"} />
      {looksSecret(adding) ? <Note color={t.danger}>That looks like a password or card number, so it can't be saved here.</Note> : null}
      <Button
        title="Add to memory"
        disabled={!adding.trim() || looksSecret(adding)}
        onPress={() => {
          app.saveMemory(newMemory({ kind, text: adding }));
          setAdding("");
        }}
      />
      {app.memories.length > 0 ? (
        <Button
          title="Forget everything"
          kind="danger"
          onPress={() =>
            Alert.alert("Forget everything?", "All Things lose what you had them remember. This can't be undone.", [
              { text: "Cancel", style: "cancel" },
              { text: "Forget", style: "destructive", onPress: app.clearMemories },
            ])
          }
        />
      ) : null}
    </Section>
  );
}

function Item({ app, memory }: { app: CrewbitState; memory: Memory }) {
  const t = useTheme();
  const [text, setText] = useState<string | null>(null);
  if (text !== null) {
    return (
      <View style={{ gap: 8 }}>
        <Input value={text} onChangeText={setText} maxLength={300} autoFocus />
        <Row>
          <Button
            title="Save"
            kind="primary"
            disabled={!text.trim() || looksSecret(text)}
            onPress={() => {
              app.saveMemory({ ...memory, text: text.trim() });
              setText(null);
            }}
          />
          <Button title="Forget" kind="danger" onPress={() => app.deleteMemory(memory.id)} />
          <Button title="Cancel" onPress={() => setText(null)} />
        </Row>
      </View>
    );
  }
  return (
    <View style={{ paddingVertical: 6, borderTopWidth: 1, borderColor: t.border }}>
      <Pressable onPress={() => setText(memory.text)} accessibilityRole="button" style={{ flexDirection: "row", gap: 8 }}>
        <Text style={{ color: t.text, flex: 1 }}>
          {memory.kind === "format" ? "For requests like: " : ""}
          {memory.text}
        </Text>
        <Text style={{ color: t.accent }}>Edit</Text>
      </Pressable>
      {memory.outline ? <Layout outline={memory.outline} /> : null}
    </View>
  );
}
