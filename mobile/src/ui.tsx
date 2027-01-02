// Theme and small building blocks for the mobile app. The colours are in shared/src/looks.ts.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, PixelRatio, Platform, Pressable, View, useColorScheme, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import { FACE, Text, TextInput } from "./text";
import Svg, { Path } from "react-native-svg";
import { AGENT_EMOJIS, character, glyphName, glyphPath, ICONS, lookOf, soft, splitGlyph, type Colors, type IconName, type Look, type Mood } from "@crewbit/shared";
import { onLook, useLook } from "./look";

export interface Theme extends Colors {
  /** Faint tints, as backgrounds. */
  accentSoft: string;
  warnSoft: string;
  dangerSoft: string;
  dark: boolean;
  /** Corners of cards, and of buttons and boxes. */
  r: number;
  rb: number;
  /** How headings are written. */
  head: TextStyle;
  look: Look;
}

const FAMILY = {
  sans: undefined,
  serif: Platform.select({ ios: "Georgia", default: "serif" }),
  mono: Platform.select({ ios: "Menlo", default: "monospace" }),
};
const made = new Map<string, Theme>();
/** Always the same object for the same look, so nothing is drawn again without need. */
export function themeOf(look: Look, dark: boolean): Theme {
  const key = `${look.id} ${dark}`;
  let t = made.get(key);
  if (!t) {
    const c = dark ? look.dark : look.light;
    const { family, weight, spacing } = look.head;
    t = {
      ...c,
      accentSoft: soft(c.accent),
      warnSoft: soft(c.warn),
      dangerSoft: soft(c.danger),
      dark,
      r: look.card,
      rb: look.button,
      head: { fontFamily: family === "sans" && look.font ? FACE[look.font] : FAMILY[family], fontWeight: weight, letterSpacing: spacing },
      look,
    };
    made.set(key, t);
  }
  return t;
}

export function useTheme(): Theme {
  return themeOf(useLook(), useColorScheme() !== "light");
}

/** The name of a screen. */
export function Title({ children, size = 26, style }: { children: ReactNode; size?: number; style?: StyleProp<TextStyle> }) {
  const t = useTheme();
  return (
    <Text accessibilityRole="header" style={[{ color: t.text, fontSize: size }, t.head, style]}>
      {children}
    </Text>
  );
}

/** A card in the style of the look. `mark`: the colour of its state. */
export function Card({ children, onPress, label, mark, style }: { children: ReactNode; onPress?: () => void; label?: string; mark?: string; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const kind = t.look.cards;
  const box: ViewStyle =
    kind === "rule"
      ? { borderTopWidth: 1, borderColor: t.border, paddingVertical: 14 }
      : { borderRadius: t.r, padding: 14, backgroundColor: t.panel, borderWidth: kind === "fill" ? 0 : 1, borderColor: t.border, ...(kind === "stripe" && mark ? { borderLeftWidth: 4, borderLeftColor: mark } : {}) };
  return onPress ? (
    <Press onPress={onPress} label={label} style={[box, style]}>
      {children}
    </Press>
  ) : (
    <View style={[box, style]}>{children}</View>
  );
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
export function IconPicker({ value, color, onChange }: { value: string; color: string; onChange: (icon: string) => void }) {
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
            {t.look.characters ? <Character emoji={e} color={color} size={38} /> : <Glyph icon={e} color={value === e ? t.accent : t.text} size={22} />}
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

/** An agent as a little character. */
export function Character({ emoji, color, size, mood }: { emoji: string; color: string; size: number; mood?: Mood }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {character(emoji, color, mood).map((s, i) => (
        <Path key={i} d={s.d} fill={s.fill ?? "none"} stroke={s.stroke} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </Svg>
  );
}

/** The agent's icon, or its character, on a soft tint of its colour. */
export function Avatar({ emoji, color, size = 36, mood }: { emoji: string; color: string; size?: number; mood?: Mood }) {
  const t = useTheme();
  return (
    <View style={{ width: size, height: size, overflow: "hidden", borderRadius: size * t.look.avatar, backgroundColor: /^#[0-9a-f]{6}$/i.test(color) ? `${color}38` : color, alignItems: "center", justifyContent: t.look.characters ? "flex-end" : "center" }}>
      {t.look.characters ? <Character emoji={emoji} color={color} size={size * 0.94} mood={mood} /> : <Glyph icon={emoji} color={t.text} size={size * 0.55} />}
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
export function Press({ onPress, disabled, style, children, label, selected, grow }: { grow?: boolean; onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode; label?: string; selected?: boolean }) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (toValue: number) => !calm && Animated.timing(scale, { toValue, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  return (
    <Pressable onPress={onPress} disabled={disabled} onPressIn={() => to(0.98)} onPressOut={() => to(1)} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, selected }} style={grow && { flex: 1 }}>
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Button({
  title,
  onPress,
  kind = "default",
  disabled,
  label,
}: {
  title: string;
  /** What a screen reader says, when the title alone isn't clear. */
  label?: string;
  onPress: () => void;
  kind?: "default" | "primary" | "danger";
  disabled?: boolean;
}) {
  const t = useTheme();
  const main = kind === "primary" && !disabled;
  const bg = main ? t.accentFill : kind === "danger" ? "transparent" : t.panel2;
  const color = main ? t.onAccent : kind === "danger" ? t.danger : disabled ? t.muted : t.text;
  return (
    <Press onPress={onPress} disabled={disabled} label={label} style={[styles.button, { backgroundColor: bg }]}>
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

const shapes = (l: Look) => ({
  button: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: l.button, alignItems: "center" },
  chip: { paddingVertical: 7, paddingHorizontal: 13, borderRadius: l.button ? 999 : 0 },
  // A little taller than its text: a box whose text doesn't quite fit keeps a drag to itself, and the page won't scroll.
  input: { minHeight: 24 + 26 * Math.max(1, PixelRatio.getFontScale()), borderWidth: 1, borderRadius: Math.min(l.button, 16), paddingHorizontal: 14, paddingVertical: 11, fontSize: 16 },
  card: { padding: 16, borderRadius: l.card, borderWidth: 1 },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
}) as const;
/** Follow the look: screens are drawn again when it changes, as they use the theme too. */
export let styles = shapes(lookOf(null));
onLook((l) => (styles = shapes(l)));
