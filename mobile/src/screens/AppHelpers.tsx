import { useState } from "react";
import { Switch, View } from "react-native";
import { Text } from "../text";
import { buttonIdeas, canTalk, helperFor, helpsAtHome, newId, type AppButton, type AppHelp, type MiniApp, type MiniAppStore } from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import { openTalk } from "../Talk";
import { Button, Chip, Field, Icon, Input, Press, Row, styles, useTheme } from "../ui";

/** As many as a widget has room for. */
const MOST = 3;

/** Who helps in an app, the microphone on its widget, and what its buttons do. Every change is kept at once. */
export function AppHelpers({ mini, app, store }: { mini: MiniApp; app: CrewbitState; store: MiniAppStore }) {
  const t = useTheme();
  const [editing, setEditing] = useState<AppButton | null>(null);
  const help = mini.help ?? {};
  const buttons = help.buttons ?? [];
  const keep = (next: Partial<AppHelp>) => void store.setHelp(mini.id, { ...help, ...next });
  const helper = helperFor(mini, app);
  const agents = app.agents.filter((a) => app.providers.some((p) => p.id === a.provider));

  if (editing) {
    const known = buttons.some((b) => b.id === editing.id);
    return (
      <ButtonForm
        button={editing}
        answers={mini.tables.length === 0}
        onCancel={() => setEditing(null)}
        onSave={(b) => {
          keep({ buttons: known ? buttons.map((x) => (x.id === b.id ? b : x)) : [...buttons, b] });
          setEditing(null);
        }}
        onRemove={
          known
            ? () => {
                keep({ buttons: buttons.filter((x) => x.id !== editing.id) });
                setEditing(null);
              }
            : undefined
        }
      />
    );
  }
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>Agents in this app</Text>
      <Text style={{ color: t.muted, lineHeight: 20 }}>Talk to an agent, here or on the widget, and it adds or changes entries and asks for what's missing. Buttons start a task with one tap.</Text>
      <View style={{ gap: 6 }}>
        <Text style={{ color: t.muted, fontSize: 13 }}>Who helps</Text>
        {agents.length === 0 ? (
          <Text style={{ color: t.text }}>Create an agent first, under Team.</Text>
        ) : (
          <Row>
            {agents.map((a) => (
              <Chip key={a.id} label={a.name} selected={a.id === helper?.id} onPress={() => keep({ agentId: a.id })} />
            ))}
          </Row>
        )}
        {helper && !helpsAtHome(helper, app) ? <Text style={{ color: t.muted, fontSize: 13, lineHeight: 18 }}>{helper.name} runs online: what's stored in this app is sent there when you talk to it or tap a button.</Text> : null}
        {helper?.webSearch || (helper?.connectors ?? []).some((c) => c !== "built") ? <Text style={{ color: t.muted, fontSize: 13, lineHeight: 18 }}>For a button's task, {helper!.name} can also use what's switched on for it, such as web search.</Text> : null}
      </View>
      {canTalk(mini) && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Text style={{ flex: 1, color: t.text, fontSize: 15 }}>Microphone on the widget</Text>
          <Switch accessibilityLabel="Microphone on the widget" value={!help.quiet} onValueChange={(on) => keep({ quiet: !on })} trackColor={{ true: t.accentFill, false: t.border }} />
        </View>
      )}
      {buttons.map((b) => (
        <Press key={b.id} onPress={() => setEditing(b)} label={`Change the button ${b.name}`} style={[styles.card, { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderColor: t.border, backgroundColor: t.panel }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontWeight: "600" }}>{b.name}</Text>
            <Text numberOfLines={2} style={{ color: t.muted, fontSize: 13 }}>{b.ask}</Text>
          </View>
          <Icon name="next" color={t.muted} size={18} />
        </Press>
      ))}
      {buttons.length < MOST && (
        <>
          <Button title="Add a button" onPress={() => setEditing({ id: newId("btn"), name: "", ask: "", gives: mini.tables.length === 0 ? "answer" : "entries" })} />
          <Row>
            {buttonIdeas(mini).map((i) => (
              <Chip key={i.name} label={i.name} onPress={() => setEditing({ id: newId("btn"), ...i })} />
            ))}
          </Row>
        </>
      )}
    </View>
  );
}

function ButtonForm({ button, answers, onSave, onCancel, onRemove }: { button: AppButton; answers: boolean; onSave: (b: AppButton) => void; onCancel: () => void; onRemove?: () => void }) {
  const t = useTheme();
  const [b, setB] = useState(button);
  const ok = b.name.trim() && b.ask.trim();
  return (
    <View>
      <Text style={{ color: t.text, fontWeight: "600", fontSize: 16, marginBottom: 12 }}>{onRemove ? "Change this button" : "New button"}</Text>
      <Field label="Name on the button">
        <Input value={b.name} maxLength={18} placeholder="Plan my week" onChangeText={(name) => setB({ ...b, name })} />
      </Field>
      <Field label="What should the agent do?">
        <Input value={b.ask} maxLength={600} multiline placeholder="Add five easy dinners for this week, one per day" onChangeText={(ask) => setB({ ...b, ask })} style={{ minHeight: 90 }} />
      </Field>
      <Field label="Ask me first (optional)">
        <Input value={b.first ?? ""} maxLength={120} placeholder="How many people are eating?" onChangeText={(first) => setB({ ...b, first })} />
      </Field>
      {!answers && (
        <Field label="Then it">
          <Row>
            <Chip label="Adds entries" selected={b.gives === "entries"} onPress={() => setB({ ...b, gives: "entries" })} />
            <Chip label="Just tells me" selected={b.gives === "answer"} onPress={() => setB({ ...b, gives: "answer" })} />
          </Row>
        </Field>
      )}
      <View style={{ gap: 10 }}>
        <Button title="Save button" kind="primary" disabled={!ok} onPress={() => onSave({ ...b, name: b.name.trim(), ask: b.ask.trim(), first: b.first?.trim() || undefined })} />
        <Button title="Cancel" onPress={onCancel} />
        {onRemove ? <Button title="Remove button" kind="danger" onPress={onRemove} /> : null}
      </View>
    </View>
  );
}

/** The app's buttons, for use inside Crewbit. */
export function AppButtons({ mini }: { mini: MiniApp }) {
  const buttons = mini.help?.buttons ?? [];
  if (buttons.length === 0) return null;
  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
      <Row>
        {buttons.map((b) => (
          <Chip key={b.id} label={b.name} onPress={() => openTalk(mini.id, b.id)} />
        ))}
      </Row>
    </View>
  );
}
