// Guided, one-question-at-a-time flow for the app. "Next" stays locked (and
// says why) until the step has what it needs; finished steps stay tappable.
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "../text";
import type { WizardStep } from "@crewbit/shared";
import { Appear, Button, useTheme, Character, Glyph } from "../ui";

export function Wizard({
  title,
  steps,
  step,
  setStep,
  issue,
  onCancel,
  finish,
  children,
}: {
  title: string;
  steps: WizardStep[];
  step: number;
  setStep: (i: number) => void;
  issue: (stepId: string) => string | null;
  onCancel: () => void;
  finish: ReactNode;
  children: ReactNode;
}) {
  const t = useTheme();
  const current = steps[step];
  const blocked = issue(current.id);
  const last = step === steps.length - 1;
  const reachable = (i: number) => steps.slice(0, i).every((s) => issue(s.id) === null);

  return (
    // App.tsx pads the screen above the keyboard, so no KeyboardAvoidingView here.
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ color: t.text, fontSize: 22, fontWeight: "600" }}>{title}</Text>
          <Pressable onPress={onCancel} hitSlop={12}>
            <Text style={{ color: t.muted }}>Cancel</Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {steps.map((s, i) => {
            const open = reachable(i);
            const done = i < step && issue(s.id) === null;
            const cur = i === step;
            return (
              <Pressable
                key={s.id}
                disabled={!open}
                onPress={() => setStep(i)}
                accessibilityRole="button"
                accessibilityLabel={`${s.title}${open ? "" : " (locked)"}`}
                style={{ flex: 1, gap: 6, paddingVertical: 6 }}
                hitSlop={{ top: 8, bottom: 8 }}
              >
                <View style={{ alignSelf: "stretch", height: 4, borderRadius: 2, backgroundColor: cur || done ? t.accentFill : t.border }} />
                {cur && <Text style={{ color: t.text, fontSize: 12, fontWeight: "600" }}>{s.title}</Text>}
              </Pressable>
            );
          })}
        </View>
        <View>
          <Text style={{ color: t.muted, fontSize: 12 }}>
            Step {step + 1} of {steps.length}
          </Text>
          <Text style={{ color: t.text, fontSize: 17, fontWeight: "600" }}>{current.hint}</Text>
        </View>
      </View>

      <ScrollView key={current.id} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        <Appear style={{ gap: 12 }}>{children}</Appear>
      </ScrollView>

      <View style={{ padding: 12, gap: 6, borderTopWidth: 1, borderColor: t.border, backgroundColor: t.bg }}>
        {blocked && !last && <Text style={{ color: t.muted, fontSize: 13, textAlign: "center" }}>{blocked}</Text>}
        <View style={{ flexDirection: "row", gap: 8 }}>
          {step > 0 && <Button title="← Back" onPress={() => setStep(step - 1)} />}
          <View style={{ flex: 1 }}>
            {last ? finish : <Button title={`Next: ${steps[step + 1].title} →`} kind="primary" disabled={!!blocked} onPress={() => setStep(step + 1)} />}
          </View>
        </View>
      </View>
    </View>
  );
}

/** A big tappable card for picking an option. */
export function PickCard({
  selected,
  onPress,
  icon,
  iconBg,
  title,
  subtitle,
  badge,
  dashed,
  wide,
}: {
  selected?: boolean;
  onPress: () => void;
  icon: string;
  iconBg?: string;
  title: string;
  subtitle?: string;
  badge?: string;
  dashed?: boolean;
  wide?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={({ pressed }) => ({
        width: wide ? "100%" : "48%",
        flexDirection: wide ? "row" : "column",
        alignItems: "center",
        gap: wide ? 12 : 6,
        padding: 12,
        borderRadius: t.r,
        borderWidth: 1,
        borderStyle: dashed ? "dashed" : "solid",
        borderColor: selected ? t.accent : t.border,
        backgroundColor: selected ? t.accentSoft : t.panel,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: iconBg ? `${iconBg}38` : t.panel2, alignItems: "center", justifyContent: "center" }}>
        {t.look.characters && iconBg ? <Character emoji={icon} color={iconBg} size={38} /> : <Glyph icon={icon} color={t.text} size={21} />}
      </View>
      <View style={{ flex: wide ? 1 : undefined, alignItems: wide ? "flex-start" : "center" }}>
        <Text style={{ color: t.text, fontWeight: "600" }}>{title}</Text>
        {subtitle ? (
          <Text style={{ color: t.muted, fontSize: 12, textAlign: wide ? "left" : "center" }} numberOfLines={3}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {badge !== undefined && (
        <View
          style={{
            position: wide ? "relative" : "absolute",
            top: wide ? undefined : 6,
            right: wide ? undefined : 6,
            width: 24,
            height: 24,
            borderRadius: t.r,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: selected ? t.accentFill : "transparent",
            borderWidth: 1,
            borderColor: selected ? t.accent : t.border,
          }}
        >
          <Text style={{ color: selected ? t.onAccent : t.muted, fontWeight: "600", fontSize: 12 }}>{badge}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function CardGrid({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 }}>{children}</View>;
}

/** Something the phone needs for this: done, or a button that sorts it out. */
export function CheckRow({ ok, title, help, action, onPress }: { ok: boolean; title: string; help: string; action?: string; onPress?: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: t.r, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
      <Text style={{ fontSize: 18, color: ok ? t.ok : t.warn, fontWeight: "600" }}>{ok ? "✓" : "!"}</Text>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontWeight: "600" }}>{title}</Text>
        <Text style={{ color: t.muted, fontSize: 12 }}>{help}</Text>
      </View>
      {!ok && action && onPress && <Button title={action} kind="primary" onPress={onPress} />}
    </View>
  );
}
