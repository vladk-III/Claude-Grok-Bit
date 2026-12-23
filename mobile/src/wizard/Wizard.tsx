// Guided, one-question-at-a-time flow for the app. "Next" stays locked (and
// says why) until the step has what it needs; finished steps stay tappable.
import type { ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { WizardStep } from "@crewbit/shared";
import { Button, useTheme } from "../ui";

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
          <Text style={{ color: t.text, fontSize: 22, fontWeight: "700" }}>{title}</Text>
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
                style={{ flex: 1, alignItems: "center", gap: 4, opacity: open ? 1 : 0.5 }}
              >
                <View
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 15,
                    alignItems: "center",
                    justifyContent: "center",
                    borderWidth: 1,
                    borderColor: cur ? t.accent : done ? "#10b981" : t.border,
                    backgroundColor: cur ? t.accent : done ? "#10b98126" : t.panel2,
                  }}
                >
                  <Text style={{ color: cur ? "#fff" : done ? "#10b981" : t.muted, fontWeight: "700", fontSize: 13 }}>
                    {done ? "✓" : open ? i + 1 : "🔒"}
                  </Text>
                </View>
                {cur && <Text style={{ color: t.text, fontSize: 11, fontWeight: "600" }}>{s.title}</Text>}
              </Pressable>
            );
          })}
        </View>
        <View style={{ height: 4, backgroundColor: t.panel2, borderRadius: 2, overflow: "hidden" }}>
          <View style={{ height: 4, backgroundColor: t.accent, width: `${((step + (blocked ? 0 : 1)) / steps.length) * 100}%` }} />
        </View>
        <View>
          <Text style={{ color: t.muted, fontSize: 12 }}>
            Step {step + 1} of {steps.length}
          </Text>
          <Text style={{ color: t.text, fontSize: 17, fontWeight: "700" }}>{current.hint}</Text>
        </View>
      </View>

      <ScrollView key={current.id} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>

      <View style={{ padding: 12, gap: 6, borderTopWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
        {blocked && !last && <Text style={{ color: t.muted, fontSize: 13, textAlign: "center" }}>🔒 {blocked}</Text>}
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
        borderRadius: 12,
        borderWidth: 2,
        borderStyle: dashed ? "dashed" : "solid",
        borderColor: selected ? t.accent : t.border,
        backgroundColor: selected ? "#f9731619" : t.panel,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: iconBg ?? t.panel2, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 20, color: t.text }}>{icon}</Text>
      </View>
      <View style={{ flex: wide ? 1 : undefined, alignItems: wide ? "flex-start" : "center" }}>
        <Text style={{ color: t.text, fontWeight: "700" }}>{title}</Text>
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
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: selected ? t.accent : "transparent",
            borderWidth: 1,
            borderColor: selected ? t.accent : t.border,
          }}
        >
          <Text style={{ color: selected ? "#fff" : t.muted, fontWeight: "700", fontSize: 12 }}>{badge}</Text>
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
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: ok ? "#10b981" : t.border, backgroundColor: t.panel }}>
      <Text style={{ fontSize: 18, color: ok ? "#10b981" : t.accent, fontWeight: "700" }}>{ok ? "✓" : "!"}</Text>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontWeight: "700" }}>{title}</Text>
        <Text style={{ color: t.muted, fontSize: 12 }}>{help}</Text>
      </View>
      {!ok && action && onPress && <Button title={action} kind="primary" onPress={onPress} />}
    </View>
  );
}
