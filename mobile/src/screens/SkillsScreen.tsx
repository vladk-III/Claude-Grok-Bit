// The skill store: what Things can learn, who knows it, and making your own.
import { useEffect, useState, type ReactNode } from "react";
import { Alert, BackHandler, ScrollView, Share, View } from "react-native";
import { canLearn, hasSkill, newId, readSkill, SEARCH_SERVICES, shareSkill, skillList, trySearch, withSkill, worksOn, type Recipe, type ResearchConfig, type SearchService, type Skill } from "@crewbit/shared";
import { newRecipe, useShelf, useSkillDraft, useTry, type CrewbitState } from "@crewbit/shared/react";
import { appFetch, loadResearchConfig, saveResearchConfig, skills } from "../connectors";
import { Markdown } from "../Markdown";
import type { Nav } from "../nav";
import { Text } from "../text";
import { Avatar, Button, Chip, Field, Glyph, IconButton, IconPicker, Input, Press, Row, Title, useTheme } from "../ui";
import { HERE } from "./SkillPicker";

function Page({ back, onBack, children }: { back?: string; onBack?: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!onBack) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (onBack(), true));
    return () => sub.remove();
  }, [onBack]);
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 14 }} keyboardShouldPersistTaps="handled">
      {onBack && back ? (
        <View style={{ marginLeft: -10, flexDirection: "row" }}>
          <IconButton name="back" label={back} onPress={onBack} />
        </View>
      ) : (
        <View />
      )}
      {children}
    </ScrollView>
  );
}

function SkillIcon({ icon, size = 44 }: { icon: string; size?: number }) {
  const t = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: Math.min(t.r, size / 2), backgroundColor: t.panel2, alignItems: "center", justifyContent: "center" }}>
      <Glyph icon={icon} color={t.text} size={size / 2} />
    </View>
  );
}

export function SkillsScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const all = skillList(useShelf(skills)).filter((s) => worksOn(s, HERE));
  const [open, setOpen] = useState<string | null>(null);
  const [making, setMaking] = useState<Recipe | null>(null);
  const [pasted, setPasted] = useState<string | null>(null);

  if (making) {
    return (
      <MakeSkill
        initial={making}
        onDone={(saved) => {
          setMaking(null);
          if (saved) setOpen(saved.id);
        }}
      />
    );
  }
  const skill = all.find((s) => s.id === open);
  if (skill) return <SkillPage app={app} nav={nav} skill={skill} all={all} onBack={() => setOpen(null)} onEdit={setMaking} />;

  const list = (label: string, which: Skill[]) =>
    which.length > 0 && (
      <View>
        <Title size={17} style={{ marginBottom: 4 }}>{label}</Title>
        {which.map((s) => (
          <Press key={s.id} onPress={() => setOpen(s.id)} label={`Open ${s.name}`} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 66, ...(t.look.cards === "rule" && { borderTopWidth: 1, borderColor: t.border }) }}>
            <SkillIcon icon={s.icon} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>{s.name}</Text>
              <Text numberOfLines={2} style={{ color: t.muted, fontSize: 14 }}>{s.about}</Text>
            </View>
            <View style={{ flexDirection: "row", gap: 2 }}>
              {app.agents
                .filter((a) => hasSkill(a, s.id))
                .slice(0, 3)
                .map((a) => (
                  <Avatar key={a.id} emoji={a.emoji} color={a.color} size={26} />
                ))}
            </View>
          </Press>
        ))}
      </View>
    );
  return (
    <Page>
      <Title>Store</Title>
      <Text style={{ color: t.muted, lineHeight: 20 }}>Give a Thing the skills that fit its job. For the rest, it asks a friend. All of them are free.</Text>
      <Row>
        <Button title="Make your own" onPress={() => setMaking(newRecipe(newId("my")))} />
        <Button title="Add a shared one" onPress={() => setPasted(pasted === null ? "" : null)} />
      </Row>
      {pasted !== null && (
        <View>
          <Field label="Paste the skill someone sent you">
            <Input value={pasted} onChangeText={setPasted} multiline autoCapitalize="none" autoCorrect={false} placeholder="thingkin-skill:…" />
          </Field>
          <Button
            title="Look at it"
            kind="primary"
            disabled={!pasted.trim()}
            onPress={() => {
              try {
                setMaking(readSkill(pasted));
                setPasted(null);
              } catch (err) {
                Alert.alert("This didn't work", err instanceof Error ? err.message : String(err));
              }
            }}
          />
        </View>
      )}
      {list("Yours", all.filter((s) => s.recipe?.made))}
      {list("Look things up", all.filter((s) => !s.personal && !s.recipe?.made))}
      {list("Your own data", all.filter((s) => s.personal))}
    </Page>
  );
}

function SkillPage({ app, nav, skill, all, onBack, onEdit }: { app: CrewbitState; nav: Nav; skill: Skill; all: Skill[]; onBack: () => void; onEdit: (r: Recipe) => void }) {
  const t = useTheme();
  const r = skill.recipe;
  const tried = useTry(skills);
  const [usual, setUsual] = useState(() => skills.usual(skill.id));
  const change = (id: string, v: string) => {
    const next = { ...usual, [id]: v };
    setUsual(next);
    void skills.setUsual(skill.id, next);
  };
  const filled = Object.fromEntries(Object.entries(usual).filter(([, v]) => v.trim()));
  const mine = r?.asks.filter((a) => a.usual) ?? [];
  return (
    <Page back="Back to the store" onBack={onBack}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <SkillIcon icon={skill.icon} size={60} />
        <View style={{ flex: 1, gap: 4 }}>
          <Title>{skill.name}</Title>
          <Text style={{ color: t.muted, lineHeight: 20 }}>{skill.about}</Text>
        </View>
      </View>
      <Text style={{ color: t.muted, fontSize: 13, lineHeight: 18 }}>{skill.sees}</Text>
      {skill.setup && (
        <Row>
          <Button title="Connect it in Settings" onPress={() => nav.go("settings", { kind: "connect" })} />
        </Row>
      )}
      <View>
        <Title size={17} style={{ marginBottom: 4 }}>Who knows it</Title>
        {app.agents.map((a) => {
          const has = hasSkill(a, skill.id);
          const can = canLearn(a, skill, all, app.providers.find((p) => p.id === a.provider));
          return (
            <View key={a.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60 }}>
              <Avatar emoji={a.emoji} color={a.color} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>{a.name}</Text>
                {(has || !can.ok) && <Text style={{ color: t.muted, fontSize: 13 }}>{has ? "Knows it" : can.why}</Text>}
              </View>
              {can.ok && <Button title={has ? "Take away" : "Give"} kind={has ? "default" : "primary"} onPress={() => app.saveAgent(withSkill(a, skill, !has))} />}
            </View>
          );
        })}
      </View>
      {skill.id === "web" && <SearchEngine onMore={() => nav.go("settings")} />}
      {r && (
        <View>
          {mine.length > 0 && <Title size={17} style={{ marginBottom: 6 }}>Your usual</Title>}
          {mine.map((a) => (
            <Field key={a.id} label={a.name}>
              <Input
                value={usual[a.id] ?? ""}
                maxLength={100}
                autoCapitalize={a.options ? "characters" : "sentences"}
                placeholder={`Ask me, or e.g. ${a.example}`}
                onChangeText={(v) => change(a.id, a.options ? v.trim().toUpperCase() : v)}
              />
              {a.options && usual[a.id] && !a.options.includes(usual[a.id]) ? <Text style={{ color: t.warn, fontSize: 13 }}>Use a code such as {a.options.slice(0, 5).join(", ")}</Text> : null}
            </Field>
          ))}
          {mine.length > 0 && <Text style={{ color: t.muted, fontSize: 13, marginBottom: 12 }}>Used when you don't say it in the message. It stays on this phone.</Text>}
          <Row>
            <Button title={tried.busy ? "Asking…" : "Try it"} disabled={tried.busy} onPress={() => void tried.go(r, filled)} />
            {r.made && (
              <>
                <Button title="Change it" onPress={() => onEdit(r)} />
                <Button title="Share" onPress={() => void Share.share({ message: shareSkill(r) })} />
                <Button
                  title="Delete"
                  kind="danger"
                  onPress={() =>
                    Alert.alert(`Delete "${r.name}"?`, undefined, [
                      { text: "Cancel", style: "cancel" },
                      { text: "Delete", style: "destructive", onPress: () => (void skills.remove(r.id), onBack()) },
                    ])
                  }
                />
              </>
            )}
          </Row>
          <Tried {...tried} />
        </View>
      )}
    </Page>
  );
}

/** Which search the Things use, and a way to see what it finds. */
function SearchEngine({ onMore }: { onMore: () => void }) {
  const t = useTheme();
  const tried = useTry(skills);
  const [cfg, setCfg] = useState<ResearchConfig | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState("");
  useEffect(() => void loadResearchConfig().then(setCfg), []);
  if (!cfg) return null;
  const pick = (search: SearchService) => {
    const next = { ...cfg, search };
    setCfg(next);
    setFound("");
    void saveResearchConfig(next);
  };
  const offered = SEARCH_SERVICES.filter((s) => s.id === "own" || s.id === "tavily" || s.id === cfg.search);
  return (
    <View>
      <Title size={17} style={{ marginBottom: 6 }}>Search with</Title>
      <Row>
        {offered.map((s) => (
          <Chip key={s.id} label={s.name} selected={cfg.search === s.id} onPress={() => pick(s.id)} />
        ))}
      </Row>
      <Text style={{ color: t.muted, lineHeight: 20, marginTop: 8, marginBottom: 12 }}>{SEARCH_SERVICES.find((s) => s.id === cfg.search)!.note}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input accessibilityLabel="Search words" value={query} onChangeText={setQuery} placeholder="Best time to plant garlic" />
        </View>
        <Button
          title={tried.busy ? "Searching…" : "Search"}
          kind="primary"
          disabled={!query.trim() || tried.busy}
          onPress={() => {
            setFound("");
            void tried.run(async () => setFound(await trySearch({ fetch: appFetch, native: true }, cfg, query)));
          }}
        />
      </View>
      <Tried error={tried.error} result={found} />
      <Row>
        <Button title="More search settings" onPress={onMore} />
      </Row>
    </View>
  );
}

function Tried({ error, result }: { error: string; result: string }) {
  const t = useTheme();
  return (
    <View accessibilityLiveRegion="polite">
      {error ? <Text style={{ color: t.danger, marginTop: 12 }}>{error}</Text> : null}
      {result ? (
        <View style={{ marginTop: 12, padding: 14, borderRadius: t.r, backgroundColor: t.panel2 }}>
          <Markdown text={result} t={t} />
        </View>
      ) : null}
    </View>
  );
}

function MakeSkill({ initial, onDone }: { initial: Recipe; onDone: (saved?: Recipe) => void }) {
  const t = useTheme();
  const f = useSkillDraft(skills, initial);
  const d = f.draft;
  const isNew = !skills.list().some((r) => r.id === initial.id);
  const small = { color: t.muted, fontSize: 13, lineHeight: 18 };
  const plain = { autoCapitalize: "none", autoCorrect: false } as const;
  return (
    <Page back="Cancel" onBack={onDone}>
      <Title>{isNew ? (initial.name ? "Add this skill" : "Make a skill") : `Change ${initial.name}`}</Title>
      <Text style={{ color: t.muted, lineHeight: 20 }}>A skill asks one website for data and shows what you pick from the answer. Many public services offer this as an "API" that answers in JSON.</Text>
      <View>
        <Field label="Name">
          <Input value={d.name} maxLength={60} placeholder="Bus times" onChangeText={(name) => f.set({ name })} />
        </Field>
        <IconPicker value={d.icon} color="#64748b" onChange={(icon) => f.set({ icon })} />
        {d.steps.map((s, i) => (
          <Field key={i} label={d.steps.length > 1 ? `Web address ${i + 1}` : "Web address"}>
            <Input value={s.url} maxLength={1000} {...plain} inputMode="url" placeholder="https://api.example.com/buses?stop={stop}" onChangeText={(v) => f.setUrl(i, v)} />
          </Field>
        ))}
        <Text style={[small, { marginBottom: 14 }]}>Put {"{curly brackets}"} around what changes each time. If the service needs a key, write {"{key}"} where it goes.</Text>
        {d.asks.map((a) => (
          <View key={a.id} style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label={`What is {${a.id}}?`}>
                <Input value={a.name} maxLength={80} onChangeText={(name) => f.setAsk(a.id, { name })} />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="An example">
                <Input value={a.example} maxLength={100} onChangeText={(example) => f.setAsk(a.id, { example })} />
              </Field>
            </View>
          </View>
        ))}
        {d.steps.some((s) => s.url.includes("{key}")) && (
          <Field label="Your key for the service">
            <Input value={d.key ?? ""} maxLength={400} {...plain} secureTextEntry onChangeText={(v) => f.set({ key: v.trim() || undefined })} />
          </Field>
        )}
        <Row>
          <Button title={f.tried.busy ? "Asking…" : "Test"} disabled={!!f.addressIssue || f.tried.busy} onPress={() => void f.test()} />
        </Row>
        {d.steps[0].url && f.addressIssue ? <Text style={[small, { marginTop: 8 }]}>{f.addressIssue}</Text> : null}
      </View>
      {f.parts && (
        <Field label={`Pick what to show${d.list !== undefined ? " for each result" : ""}`}>
          <Row>
            {f.parts.map((p) => (
              <Chip key={p.path} label={`${p.path === "." ? "the value" : p.path}: ${p.sample.slice(0, 40)}`} selected={f.picked(p.path)} onPress={() => f.pick(p.path)} />
            ))}
          </Row>
        </Field>
      )}
      {(f.parts || d.show) && (
        <Field label="What to show">
          <Input value={d.show} maxLength={600} {...plain} onChangeText={(show) => f.set({ show })} />
        </Field>
      )}
      <Tried {...f.tried} />
      {f.parts && d.show && !f.tried.result && !f.tried.error ? <Text style={small}>Press Test again to see it.</Text> : null}
      <View>
        <Field label="Words that call it, with commas">
          <Input value={f.words} maxLength={400} {...plain} placeholder="bus, next bus, bus times" onChangeText={f.setWords} />
        </Field>
        <Field label="What it does, in a line (optional)">
          <Input value={d.about} maxLength={200} onChangeText={(about) => f.set({ about })} />
        </Field>
        <Button title="Save" kind="primary" disabled={!!f.issue} onPress={() => void skills.save(f.ready).then(() => onDone(f.ready))} />
        {f.issue ? <Text style={[small, { marginTop: 8 }]}>{f.issue}</Text> : null}
      </View>
    </Page>
  );
}
