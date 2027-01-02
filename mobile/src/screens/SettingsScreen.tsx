import { useEffect, useState, type ReactNode } from "react";
import { Alert, Linking, Pressable, ScrollView, Switch, View } from "react-native";
import { Text } from "../text";
import {
  asksWholeWeb,
  trySearch,
  siteAddress,
  GitHubStore,
  PROVIDER_TEMPLATES,
  SEARCH_SERVICES,
  fetchServerInfo,
  listModels,
  newId,
  type GitHubSettings,
  type Provider,
  X_COMPARE,
  X_DEFAULTS,
  X_PER_DAY,
  X_STEPS,
  xCost,
  type ResearchConfig,
  type SearchService,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { ConnectorsHandle } from "../../App";
import type { Nav } from "../nav";
import { appFetch, loadResearchConfig, saveResearchConfig } from "../connectors";
import { DeviceSyncSection } from "./DeviceSync";
import { IncomingSection } from "./Incoming";
import { ConnectorsSection } from "./ConnectorsSection";
import { MemorySection } from "./Memory";
import { LookPicker } from "./Looks";
import { showWhole } from "../look";
import { PRIVACY_URL, VERSION } from "../store";
import { Button, Card, Icon, Chip, Field, Input, Row, useTheme, Title } from "../ui";

export function SettingsScreen({ app, nav, connectors }: { app: CrewbitState; nav: Nav; connectors: ConnectorsHandle }) {
  const t = useTheme();
  // Sent here from a chat to connect something: that part comes first.
  const [connectFirst] = useState(nav.intent?.kind === "connect");
  useEffect(() => {
    if (nav.intent?.kind === "connect") nav.clearIntent();
  }, [nav]);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
      <Title>Settings</Title>
      {(
        [
          ["routines", "Routines", "Reports and plans your Things make on their own"],
          ["local", "Local AI", "Models on this phone and your other devices"],
        ] as const
      ).map(([tab, name, about]) => (
        <Card key={tab} onPress={() => nav.go(tab)} label={name}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <Icon name={tab} color={t.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: "600" }}>{name}</Text>
              <Text style={{ color: t.muted, fontSize: 13 }}>{about}</Text>
            </View>
            <Icon name="next" color={t.muted} size={18} />
          </View>
        </Card>
      ))}
      <Section title="Look">
        <LookPicker />
        {t.look.characters && <Button title="Back to the simple version" onPress={() => showWhole(false)} />}
      </Section>
      {connectFirst && <ConnectorsSection app={app} connectors={connectors} />}
      <DeviceSyncSection />
      <IncomingSection app={app} connectors={connectors} />
      <Providers app={app} />
      <MemorySection app={app} />
      <WebResearch />
      {!connectFirst && <ConnectorsSection app={app} connectors={connectors} />}
      <GitHubSync app={app} />
      <RunMode app={app} />
      <AboutSection />
      <Button
        title="Reset Things & Kins to defaults"
        kind="danger"
        onPress={() =>
          Alert.alert("Reset Things and Kins?", "The built-in Things come back. Your own Things and all Kins will be removed.", [
            { text: "Cancel", style: "cancel" },
            { text: "Reset", style: "destructive", onPress: app.resetPresets },
          ])
        }
      />
    </ScrollView>
  );
}

/** What stays on the phone and what doesn't, in the app itself, and the full policy. */
function AboutSection() {
  const t = useTheme();
  return (
    <Section title="Privacy">
      <Text style={{ color: t.muted, lineHeight: 21 }}>
        Your chats, memories, tasks and keys stay on this phone. With a model on your own devices, so do your questions. Something is sent only when you choose an online model, let a Thing search the web, or connect an account, and then only to that service. Thingkin has no accounts, no ads and no tracking.
      </Text>
      <Row>
        {PRIVACY_URL ? <Button title="Privacy policy" onPress={() => void Linking.openURL(PRIVACY_URL!)} /> : null}
      </Row>
      <Text style={{ color: t.muted, fontSize: 13 }}>Thingkin {VERSION}. AI can be wrong: check what matters.</Text>
    </Section>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ padding: 18, gap: 12, borderRadius: t.r, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
      <Title size={18}>{title}</Title>
      {children}
    </View>
  );
}

export function Note({ children, color, ok }: { children: ReactNode; color?: string; ok?: boolean }) {
  const t = useTheme();
  return <Text style={{ color: ok ? t.ok : color ?? t.muted, fontSize: 13, lineHeight: 19 }}>{children}</Text>;
}

// ---------------------------------------------------------------------------

function Providers({ app }: { app: CrewbitState }) {
  const t = useTheme();
  const [editing, setEditing] = useState<Provider | null>(null);
  const [adding, setAdding] = useState(false);

  if (editing) return <ProviderEditor app={app} initial={editing} onDone={() => setEditing(null)} />;

  return (
    <Section title="AI providers">
      <Note>Keys stay on this phone and go only to that provider. They are never synced to GitHub.</Note>
      {app.providers.map((p) => (
        <Pressable
          key={p.id}
          onPress={() => setEditing(p)}
          style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderTopWidth: 1, borderColor: t.border }}
        >
          <Text style={{ color: t.text, flex: 1 }}>{p.name}</Text>
          <Text style={{ color: p.apiKey || p.kind === "local" ? t.ok : t.warn, fontSize: 13 }}>{p.kind === "local" ? "on this phone" : p.apiKey ? "✓ key set" : "no key"}</Text>
        </Pressable>
      ))}
      {adding ? (
        <Row>
          {PROVIDER_TEMPLATES.map((tpl) => (
            <Chip
              key={tpl.id}
              label={tpl.name}
              onPress={() => {
                const id = app.providers.some((p) => p.id === tpl.id) ? newId(tpl.id) : tpl.id;
                setAdding(false);
                setEditing({ id, name: tpl.name, kind: tpl.kind, baseUrl: tpl.baseUrl, apiKey: "", ...(tpl.supportsTools === false && { supportsTools: false }) });
              }}
            />
          ))}
        </Row>
      ) : (
        <Button title="+ Add provider" onPress={() => setAdding(true)} />
      )}
    </Section>
  );
}

function ProviderEditor({ app, initial, onDone }: { app: CrewbitState; initial: Provider; onDone: () => void }) {
  const t = useTheme();
  const [p, setP] = useState(initial);
  const [status, setStatus] = useState("");
  const template = PROVIDER_TEMPLATES.find((x) => x.id === initial.id.split("_")[0]);

  return (
    <Section title={initial.name}>
      {template?.note ? <Note color={t.accent}>{template.note}</Note> : null}
      <Field label="Name">
        <Input value={p.name} onChangeText={(v) => setP({ ...p, name: v })} />
      </Field>
      {p.kind === "openai-compatible" && (
        <Field label="API URL">
          <Input value={p.baseUrl} onChangeText={(v) => setP({ ...p, baseUrl: v })} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        </Field>
      )}
      <Field label="API key">
        <Input
          value={p.apiKey}
          onChangeText={(v) => setP({ ...p, apiKey: v })}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          placeholder="Paste your key"
        />
      </Field>
      {template?.keyUrl ? (
        <Text style={{ color: t.accent }} onPress={() => void Linking.openURL(template.keyUrl!)}>
          Get a key →
        </Text>
      ) : null}
      {status ? <Note>{status}</Note> : null}
      <View style={{ gap: 8 }}>
        <Button
          title="Save"
          kind="primary"
          onPress={() => {
            app.saveProvider({ ...p, name: p.name.trim() || "Provider", baseUrl: p.baseUrl.trim(), apiKey: p.apiKey.trim() });
            onDone();
          }}
        />
        {p.kind === "openai-compatible" && (
          <Button
            title="Test"
            onPress={async () => {
              setStatus("Checking…");
              try {
                setStatus(`✓ Connected - ${(await listModels(app.fetch, p)).length} models available.`);
              } catch (err) {
                setStatus(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        )}
        <Button title="Cancel" onPress={onDone} />
        <Button
          title="Remove"
          kind="danger"
          onPress={() =>
            Alert.alert(`Remove ${p.name}?`, "Things using it will stop working until you pick another provider.", [
              { text: "Cancel", style: "cancel" },
              {
                text: "Remove",
                style: "destructive",
                onPress: () => {
                  app.deleteProvider(p.id);
                  onDone();
                },
              },
            ])
          }
        />
      </View>
    </Section>
  );
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------

function GitHubSync({ app }: { app: CrewbitState }) {
  const t = useTheme();
  const [gh, setGh] = useState<GitHubSettings>(app.github);
  const [status, setStatus] = useState<{ text: string; color?: string }>({ text: "" });
  const valid = /^[\w.-]+\/[\w.-]+$/.test(gh.repo.trim()) && gh.token.trim() !== "";

  const save = async () => {
    setStatus({ text: "Checking…" });
    try {
      const repo = await new GitHubStore(gh, app.fetch, {}).checkRepo();
      if (!repo.private) {
        setStatus({ text: `${gh.repo} is PUBLIC - anyone could read your chats. Make it private first.`, color: t.danger });
        return;
      }
      app.setGitHub({ ...gh, enabled: true });
      setStatus({ text: `✓ Connected to private repo ${gh.repo}.`, color: t.ok });
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : String(err), color: t.danger });
    }
  };

  return (
    <Section title="GitHub sync">
      <Note>
        Saves Things, Kins and chats as JSON in a private GitHub repo so every device shares them. See the
        README for how to create the repo and a fine-grained token (Contents: read and write).
      </Note>
      <Field label="Repository (owner/name)">
        <Input value={gh.repo} onChangeText={(v) => setGh({ ...gh, repo: v.trim() })} autoCapitalize="none" autoCorrect={false} placeholder="you/crewbit-data" />
      </Field>
      <Field label="Access token">
        <Input value={gh.token} onChangeText={(v) => setGh({ ...gh, token: v.trim() })} autoCapitalize="none" autoCorrect={false} secureTextEntry placeholder="github_pat_…" />
      </Field>
      <Field label="Folder">
        <Input value={gh.folder} onChangeText={(v) => setGh({ ...gh, folder: v.trim() })} autoCapitalize="none" autoCorrect={false} />
      </Field>
      {status.text ? <Note color={status.color}>{status.text}</Note> : null}
      {app.github.enabled && app.sync.state === "error" ? <Note color={t.danger}>{app.sync.message}</Note> : null}
      {app.github.enabled && app.sync.state === "ok" && app.sync.at ? (
        <Note>Last synced {new Date(app.sync.at).toLocaleTimeString()}.</Note>
      ) : null}
      <View style={{ gap: 8 }}>
        <Button title="Save & sync" kind="primary" disabled={!valid} onPress={() => void save()} />
        {app.github.enabled && (
          <>
            <Button title={app.sync.state === "syncing" ? "Syncing…" : "Sync now"} onPress={() => void app.syncNow()} />
            <Button title="Turn off sync" kind="danger" onPress={() => app.setGitHub({ ...app.github, enabled: false })} />
          </>
        )}
      </View>
    </Section>
  );
}

// ---------------------------------------------------------------------------

function RunMode({ app }: { app: CrewbitState }) {
  const [server, setServer] = useState(app.server);
  const [status, setStatus] = useState("");

  return (
    <Section title="Where Things run">
      <Row>
        <Chip label="Directly from this phone" selected={app.runMode === "direct"} onPress={() => app.setRunMode("direct")} />
        <Chip label="Through a Thingkin server" selected={app.runMode === "server"} onPress={() => app.setRunMode("server")} />
      </Row>
      {app.runMode === "server" && (
        <>
          <Field label="Server URL">
            <Input value={server.url} onChangeText={(v) => setServer({ ...server, url: v.trim() })} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.20:8787" />
          </Field>
          <Field label="Server access token">
            <Input value={server.token} onChangeText={(v) => setServer({ ...server, token: v })} autoCapitalize="none" autoCorrect={false} secureTextEntry />
          </Field>
          <Button
            title="Save & test"
            kind="primary"
            onPress={async () => {
              app.setServer(server);
              setStatus("Checking…");
              try {
                setStatus(`✓ Connected to ${(await fetchServerInfo(app.fetch, server)).name}.`);
              } catch (err) {
                setStatus(`Could not reach server: ${err instanceof Error ? err.message : String(err)}`);
              }
            }}
          />
          {status ? <Note>{status}</Note> : null}
        </>
      )}
    </Section>
  );
}

const KEY_FIELD: Record<Exclude<SearchService, "own">, "tavilyKey" | "serperKey" | "braveKey"> = {
  tavily: "tavilyKey",
  serper: "serperKey",
  brave: "braveKey",
};
const KEY_LINK: Record<Exclude<SearchService, "own">, string> = {
  tavily: "https://app.tavily.com",
  serper: "https://serper.dev",
  brave: "https://api-dashboard.search.brave.com",
};

function WebResearch() {
  const t = useTheme();
  const [cfg, setCfg] = useState<ResearchConfig | null>(null);
  useEffect(() => {
    void loadResearchConfig().then(setCfg);
  }, []);
  if (!cfg) return null;
  const update = (patch: Partial<ResearchConfig>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    void saveResearchConfig(next);
  };
  const service = SEARCH_SERVICES.find((s) => s.id === cfg.search)!;
  const keyed = cfg.search === "own" ? null : cfg.search;
  return (
    <Section title="Web & research">
      <Note>
        Things with "Search the web" on can search the internet and read pages. Things with Research papers &
        Wikipedia can search 250M+ scholarly papers and Wikipedia. Both work with no setup. Claude Things use
        Claude's own web search; other Things use the service below.
      </Note>
      <Field label="Search service for non-Claude Things">
        <Row>
          {SEARCH_SERVICES.map((s) => (
            <Chip key={s.id} label={s.name} selected={cfg.search === s.id} onPress={() => update({ search: s.id })} />
          ))}
        </Row>
      </Field>
      <Note>{service.note}</Note>
      {!keyed && <OwnSearchSettings cfg={cfg} update={update} />}
      {keyed && (
        <>
      <Field label={`${service.name} API key${service.needsKey ? "" : " (optional)"}`}>
        <Input
          value={cfg[KEY_FIELD[keyed]] ?? ""}
          onChangeText={(v) => update({ [KEY_FIELD[keyed]]: v.trim() || undefined })}
          placeholder={service.needsKey ? "Required" : "Empty = free shared allowance"}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
      </Field>
      <Pressable onPress={() => void Linking.openURL(KEY_LINK[keyed])}>
        <Text style={{ color: t.accent, fontSize: 13 }}>Get a key at {KEY_LINK[keyed].replace("https://", "")} ›</Text>
      </Pressable>
        </>
      )}
      <Field label="OpenAlex key for paper search (optional)">
        <Input
          value={cfg.openalexKey ?? ""}
          onChangeText={(v) => update({ openalexKey: v.trim() || undefined })}
          placeholder="Empty = free shared allowance"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
      </Field>
      <Field label="Finnhub key for stock prices (optional)">
        <Input
          value={cfg.finnhubKey ?? ""}
          onChangeText={(v) => update({ finnhubKey: v.trim() || undefined })}
          placeholder="Empty = Yahoo Finance, no key needed"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
      </Field>
      <Note>
        Without a key, everyone on your network shares a small daily allowance; a free key from openalex.org gives you
        your own. Keys stay on this phone and are never synced. Search queries and the links Things open are sent to
        these services, and the phone opens web pages directly.
      </Note>
      <Field label="Posts on X">
        <Note>
          Ask any Thing with "Search the web" on, for example: top 10 posts on X about home batteries. Without a token, a
          web search looks for posts, which can't rank them by likes. With your own X token, posts from the last 7 days
          are ranked by likes, reposts and replies. X charges for this.
        </Note>
        <Note>{X_STEPS.map((s, i) => `${i + 1}. ${s}`).join("\n")}</Note>
        <Pressable onPress={() => void Linking.openURL("https://console.x.com")}>
          <Text style={{ color: t.accent, fontSize: 13 }}>Open console.x.com ›</Text>
        </Pressable>
        <Input
          value={cfg.xToken ?? ""}
          onChangeText={(v) => update({ xToken: v.trim() || undefined })}
          placeholder="X Bearer Token (optional)"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
      </Field>
      {cfg.xToken ? (
        <>
          <Field label="Posts to compare per search">
            <Row>
              {X_COMPARE.map((n) => (
                <Chip
                  key={n}
                  label={`${n} (up to $${xCost({ xCompare: n }).toFixed(2)})`}
                  selected={(cfg.xCompare ?? X_DEFAULTS.compare) === n}
                  onPress={() => update({ xCompare: n })}
                />
              ))}
            </Row>
          </Field>
          <Field label="Most searches a day">
            <Row>
              {X_PER_DAY.map((n) => (
                <Chip key={n} label={String(n)} selected={(cfg.xPerDay ?? X_DEFAULTS.perDay) === n} onPress={() => update({ xPerDay: n })} />
              ))}
            </Row>
          </Field>
          <Note>
            At most ${(xCost(cfg) * (cfg.xPerDay ?? X_DEFAULTS.perDay)).toFixed(2)} a day for lists of ten, at X's prices of
            December 2026.
          </Note>
        </>
      ) : null}
    </Section>
  );
}

/** Thingkin Search: the user's own sites and search computer, and a way to try it. */
function OwnSearchSettings({ cfg, update }: { cfg: ResearchConfig; update: (patch: Partial<ResearchConfig>) => void }) {
  const t = useTheme();
  const [site, setSite] = useState("");
  const [searx, setSearx] = useState(cfg.searx ?? "");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState("");
  const sites = cfg.sites ?? [];
  const plain = { autoCapitalize: "none", autoCorrect: false, inputMode: "url" } as const;
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text }}>Never use a search company</Text>
          <Text style={{ color: t.muted, fontSize: 12 }}>Otherwise Tavily helps out when nothing is found.</Text>
        </View>
        <Switch accessibilityLabel="Never use a search company" value={!!cfg.ownOnly} onValueChange={(v) => update({ ownOnly: v || undefined })} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text }}>Search the whole web</Text>
          <Text style={{ color: t.muted, fontSize: 12 }}>Asks Purili, a small European search engine with its own index. It builds no profiles and deletes its logs, which hold your internet address and the search, after 7 days.</Text>
        </View>
        <Switch accessibilityLabel="Search the whole web" value={asksWholeWeb(cfg)} onValueChange={(v) => update({ wholeWeb: v })} />
      </View>
      <Field label="Sites you trust (optional)">
        {sites.length > 0 && (
          <Row>
            {sites.map((s) => (
              <Chip key={s} label={`${s.replace(/^https?:\/\/(www\.)?|\/$/g, "")} ✕`} onPress={() => update({ sites: sites.filter((x) => x !== s) })} />
            ))}
          </Row>
        )}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Input value={site} onChangeText={setSite} {...plain} placeholder="bbc.com/news" />
          </View>
          <Button
            title="Add"
            disabled={!site.trim() || sites.length >= 12}
            onPress={() => {
              const address = siteAddress(site);
              if (!address) return Alert.alert("That isn't a public web address.");
              update({ sites: [...new Set([...sites, address])] });
              setSite("");
            }}
          />
        </View>
        <Note>This phone reads their latest headlines itself and looks through them when you ask something.</Note>
      </Field>
      <Field label="Your own SearXNG server (optional)">
        <Input
          value={searx}
          onChangeText={setSearx}
          {...plain}
          placeholder="http://192.168.1.20:8888"
          onEndEditing={() => {
            const v = searx.trim();
            if (v && !/^https?:\/\/[^\s/]+/.test(v)) return Alert.alert("Start the address with http:// or https://");
            update({ searx: v || undefined });
          }}
        />
        <Note>SearXNG is a free program for a computer at home that asks Google, Bing and others for you.</Note>
        <Pressable onPress={() => void Linking.openURL("https://docs.searxng.org/admin/installation.html")}>
          <Text style={{ color: t.accent, fontSize: 13 }}>How to install it ›</Text>
        </Pressable>
      </Field>
      <Field label="Try a search">
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Input value={query} onChangeText={setQuery} placeholder="electric cars" />
          </View>
          <Button
            title="Try"
            disabled={!query.trim()}
            onPress={() => {
              setFound("Searching…");
              trySearch({ fetch: appFetch, native: true }, cfg, query).then(
                (text) => setFound([...text.matchAll(/^\*\*\[(.*?)\]\(/gm)].map((m) => `• ${m[1]}`).join("\n") || "Nothing found."),
                (err) => setFound(err instanceof Error ? err.message : String(err)),
              );
            }}
          />
        </View>
        {found ? <Note>{found}</Note> : null}
      </Field>
    </>
  );
}
