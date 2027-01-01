// The skills of one Thing, in its editor and in the wizard: its spots, and what it can learn.
import { Platform, Switch, View } from "react-native";
import { canLearn, hasSkill, isStepwise, KINDS, kindOf, SCOUT_HINT, SCOUT_LABEL, skillList, skillsOf, spotsOf, withSkill, worksOn, type Agent, type Provider } from "@crewbit/shared";
import { useShelf } from "@crewbit/shared/react";
import { skills } from "../connectors";
import { Text } from "../text";
import { Chip, IconText, Row, useTheme } from "../ui";

export const HERE = Platform.OS === "ios" ? "ios" : "android";

export function SkillPicker({ agent: a, provider, onChange }: { agent: Agent; provider: Provider | undefined; onChange: (a: Agent) => void }) {
  const t = useTheme();
  const all = skillList(useShelf(skills));
  const kind = kindOf(a);
  const mine = skillsOf(a, all);
  const spots = spotsOf(provider);
  const shown = all.filter((s) => hasSkill(a, s.id) || (worksOn(s, HERE) && (kind === "helper" || !s.kinds.length || s.kinds.includes(kind))));
  const line = (key: string, icon: string, name: string, hint: string, value: boolean, change: (v: boolean) => void, disabled = false) => (
    <View key={key} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, opacity: disabled ? 0.55 : 1 }}>
      <View style={{ flex: 1 }}>
        {icon ? <IconText icon={icon} style={{ color: t.text }}>{name}</IconText> : <IconText style={{ color: t.text }}>{name}</IconText>}
        <Text style={{ color: t.muted, fontSize: 12 }}>{hint}</Text>
      </View>
      <Switch accessibilityLabel={name} value={value} disabled={disabled} onValueChange={change} />
    </View>
  );
  return (
    <View style={{ gap: 4, padding: 12, marginBottom: 16, borderRadius: t.r, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
      <Text style={{ color: t.text, fontWeight: "600" }}>
        Skills <Text style={{ color: t.muted, fontWeight: "400", fontSize: 13 }}>{mine.length} of {Math.max(spots, mine.length)}</Text>
      </Text>
      <Text style={{ color: t.muted, fontSize: 13, marginTop: 4 }}>Kind of Thing: {KINDS.find((k) => k.id === kind)!.about.toLowerCase()}</Text>
      <Row>
        {KINDS.map((k) => (
          <Chip key={k.id} label={k.name} selected={kind === k.id} onPress={() => onChange({ ...a, kind: k.id })} />
        ))}
      </Row>
      {shown.map((s) => {
        const can = canLearn(a, s, all, provider);
        return line(s.id, s.icon, s.name, can.ok ? (worksOn(s, HERE) ? s.about : "Not on this phone") : can.why!, hasSkill(a, s.id), (v) => onChange(withSkill(a, s, v)), !can.ok);
      })}
      {(a.webSearch || a.connectors?.includes("research")) && line("scout", "", SCOUT_LABEL, SCOUT_HINT, !!a.scout, (scout) => onChange({ ...a, scout }))}
      {line("friends", "🤝", "Asks a friend", "For a skill it doesn't have, it asks another Thing. That one sees only the question.", a.friends !== false, (v) => onChange({ ...a, friends: v ? undefined : false }))}
      {mine.some((s) => s.personal) && !isStepwise(provider) && (
        <Text style={{ color: provider?.baseUrl.includes("deepseek.com") ? t.warn : t.muted, fontSize: 12 }}>
          What it reads of yours is sent to {provider?.name ?? "this Thing's provider"}. Set these up in Settings → Connectors.
        </Text>
      )}
    </View>
  );
}
