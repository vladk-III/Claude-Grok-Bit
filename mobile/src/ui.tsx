// Theme and small building blocks for the mobile app. Same colours as web/src/styles.css.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, TextInput, View, useColorScheme, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { AGENT_EMOJIS, glyphName, glyphPath, ICONS, splitGlyph, type IconName } from "@crewbit/shared";

const dark = {
  // Surfaces, from back to front. Neutral, so colour always means something.
  bg: "#0f1012",
  panel: "#17181b",
  panel2: "#212327",
  border: "#2a2c31",
  text: "#ededef",
  muted: "#a0a2a9",
  // The main action, where you are, and links. Nothing else.
  accent: "#fb923c",
  accentFill: "#c2410c",
  accentSoft: "#fb923c21",
  // States.
  ok: "#34d399",
  warn: "#fbbf24",
  warnSoft: "#fbbf241a",
  danger: "#f87171",
  dangerSoft: "#f871711f",
};
const light: typeof dark = {
  bg: "#fafafa",
  panel: "#ffffff",
  panel2: "#f0f0f2",
  border: "#e6e6e9",
  text: "#18181b",
  muted: "#5f6068",
  accent: "#c2410c",
  accentFill: "#c2410c",
  accentSoft: "#c2410c14",
  ok: "#047857",
  warn: "#92400e",
  warnSoft: "#d977061a",
  danger: "#c81e1e",
  dangerSoft: "#c81e1e12",
};
export type Theme = typeof dark;

export function useTheme(): Theme {
  return useColorScheme() === "light" ? light : dark;
}

export function Icon({ name, color, size = 22, fill }: { name: IconName; color: string; size?: number; fill?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={ICONS[name]} stroke={color} fill={fill ? color : "none"} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** The line icon for an emoji from the data. An emoji without one shows as it is. */
export function Glyph({ icon, color, size = 18 }: { icon: string; color: string; size?: number }) {
  const path = glyphPath(icon);
  if (!path) return <Text style={{ fontSize: size * 0.9, color }}>{icon}</Text>;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={path} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Text with a line icon in front: `icon`, or the emoji `children` starts with. */
export function IconText({ icon, children, style, numberOfLines, fill }: { icon?: string; children: ReactNode; style: TextStyle; numberOfLines?: number; fill?: boolean }) {
  const parts = !icon && typeof children === "string" ? splitGlyph(children) : { icon: icon ?? "", text: children };
  const text = (
    <Text style={[style, (parts.icon || fill) && { flexShrink: 1 }]} numberOfLines={numberOfLines}>
      {parts.text}
    </Text>
  );
  if (!parts.icon) return text;
  const size = (style.fontSize ?? 14) * 1.25;
  return (
    <View style={[{ flexDirection: "row", gap: size * 0.4 }, fill && { flex: 1 }]}>
      <View style={{ marginTop: Math.max(0, ((style.lineHeight ?? (style.fontSize ?? 14) * 1.3) - size) / 2) }}>
        <Glyph icon={parts.icon} color={typeof style.color === "string" ? style.color : "#888"} size={size} />
      </View>
      {text}
    </View>
  );
}

/** Choose an agent's icon. One it already has stays available, also when it isn't in the list. */
export function IconPicker({ value, onChange }: { value: string; onChange: (icon: string) => void }) {
  const t = useTheme();
  return (
    <Field label="Icon">
      <Row>
        {(AGENT_EMOJIS.includes(value) ? AGENT_EMOJIS : [value, ...AGENT_EMOJIS]).map((e) => (
          <Pressable
            key={e}
            onPress={() => onChange(e)}
            accessibilityRole="button"
            accessibilityLabel={`Icon ${glyphName(e)}`}
            accessibilityState={{ selected: value === e }}
            style={{ width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: value === e ? t.accentSoft : t.panel2 }}
          >
            <Glyph icon={e} color={value === e ? t.accent : t.text} size={22} />
          </Pressable>
        ))}
      </Row>
    </Field>
  );
}

/** An icon to tap, with a finger-sized area and a name for screen readers. */
export function IconButton({ name, label, onPress, color, size }: { name: IconName; label: string; onPress: () => void; color?: string; size?: number }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.icon, pressed && { backgroundColor: t.panel2 }]}>
      <Icon name={name} color={color ?? t.text} size={size} />
    </Pressable>
  );
}

/** The agent's icon on a soft tint of its colour. */
export function Avatar({ emoji, color, size = 36 }: { emoji: string; color: string; size?: number }) {
  const t = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: /^#[0-9a-f]{6}$/i.test(color) ? `${color}38` : color, alignItems: "center", justifyContent: "center" }}>
      <Glyph icon={emoji} color={t.text} size={size * 0.55} />
    </View>
  );
}

let calm = false;
void AccessibilityInfo.isReduceMotionEnabled().then((on) => (calm = on));
AccessibilityInfo.addEventListener("reduceMotionChanged", (on) => (calm = on));

/** Fades its content in with a short rise; at once when the phone asks for less motion. */
export function Appear({ children, style, rise = 8 }: { children: ReactNode; style?: StyleProp<ViewStyle>; rise?: number }) {
  const [v] = useState(() => new Animated.Value(calm ? 1 : 0));
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v]);
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [rise, 0] }) }] }]}>{children}</Animated.View>;
}

/** Gives a little under the finger. */
export function Press({ onPress, disabled, style, children, label, selected }: { onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode; label?: string; selected?: boolean }) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (toValue: number) => !calm && Animated.timing(scale, { toValue, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  return (
    <Pressable onPress={onPress} disabled={disabled} onPressIn={() => to(0.98)} onPressOut={() => to(1)} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, selected }}>
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Button({
  title,
  onPress,
  kind = "default",
  disabled,
}: {
  title: string;
  onPress: () => void;
  kind?: "default" | "primary" | "danger";
  disabled?: boolean;
}) {
  const t = useTheme();
  const main = kind === "primary" && !disabled;
  const bg = main ? t.accentFill : kind === "danger" ? "transparent" : t.panel2;
  const color = main ? "#fff" : kind === "danger" ? t.danger : disabled ? t.muted : t.text;
  return (
    <Press onPress={onPress} disabled={disabled} style={[styles.button, { backgroundColor: bg }]}>
      <Text style={{ color, fontWeight: "600" }}>{title}</Text>
    </Press>
  );
}

export function Chip({
  label,
  selected,
  color,
  onPress,
}: {
  label: string;
  selected?: boolean;
  color?: string;
  onPress?: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? t.accentSoft : t.panel2,
        },
      ]}
    >
      <IconText style={{ color: selected ? t.accent : color ?? t.text, fontSize: 14, fontWeight: selected ? "600" : "400" }}>{label}</IconText>
    </Pressable>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6, marginBottom: 14 }}>
      <Text style={{ color: t.muted, fontSize: 13 }}>{label}</Text>
      {children}
    </View>
  );
}

export function Input(props: TextInputProps) {
  const t = useTheme();
  return (
    <TextInput
      placeholderTextColor={t.muted}
      {...props}
      style={[
        styles.input,
        { backgroundColor: t.panel2, borderColor: t.panel2, color: t.text },
        props.multiline && { minHeight: 140, textAlignVertical: "top" },
        props.style,
      ]}
    />
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>;
}

/** The "create" tile that leads every list. */
export function CreateCard({ title, subtitle, onPress }: { title: string; subtitle: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Press onPress={onPress} style={[styles.card, { flexDirection: "row", alignItems: "center", gap: 12, borderColor: t.border, backgroundColor: t.panel }]}>
      <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <Icon name="plus" color={t.accent} size={20} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>{title}</Text>
        <Text style={{ color: t.muted, fontSize: 13 }}>{subtitle}</Text>
      </View>
    </Press>
  );
}

export const styles = StyleSheet.create({
  button: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 12, alignItems: "center" },
  chip: { paddingVertical: 7, paddingHorizontal: 13, borderRadius: 999 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16 },
  card: { padding: 16, borderRadius: 14, borderWidth: 1 },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
});
