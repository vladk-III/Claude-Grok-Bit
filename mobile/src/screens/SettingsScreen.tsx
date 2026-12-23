import { useEffect, useState, type ReactNode } from "react";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";
import {
  GitHubStore,
  PROVIDER_TEMPLATES,
  SEARCH_SERVICES,
  fetchServerInfo,
  listModels,
  newId,
  type GitHubSettings,
  type Provider,
  type ResearchConfig,
  type SearchService,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { ConnectorsHandle } from "../../App";
import {
  listFiles,
  loadResearchConfig,
  pickAndAddFiles,
  saveResearchConfig,
  removeFile,
  requestCalendar,
  requestTexts,
  textsSupported,
  type StoredFile,
} from "../connectors";
import { Button, Chip, Field, Input, Row, useTheme } from "../ui";

export function SettingsScreen({ app, connectors }: { app: CrewbitState; connectors: ConnectorsHandle }) {
  const t = useTheme();
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: t.text, fontSize: 24, fontWeight: "700" }}>Settings</Text>
      <Providers app={app} />
      <WebResearch />
      <Connectors connectors={connectors} />
      <GitHubSync app={app} />
      <RunMode app={app} />
      <Button
        title="Reset agents & crews to defaults"
        kind="danger"
        onPress={() =>
          Alert.alert("Reset agents and crews?", "The built-in agents come back. Your own agents and all crews will be removed.", [
            { text: "Cancel", style: "cancel" },
            { text: "Reset", style: "destructive", onPress: app.resetPresets },
          ])
        }
      />
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ padding: 14, gap: 10, borderRadius: 12, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel }}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: "700" }}>{title}</Text>
      {children}
    </View>
  );
}

function Note({ children, color }: { children: ReactNode; color?: string }) {
  const t = useTheme();
  return <Text style={{ color: color ?? t.muted, fontSize: 13 }}>{children}</Text>;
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
          <Text style={{ color: p.apiKey || p.kind === "local" ? "#10b981" : t.accent, fontSize: 13 }}>{p.kind === "local" ? "on this phone" : p.apiKey ? "✓ key set" : "no key"}</Text>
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
            Alert.alert(`Remove ${p.name}?`, "Agents using it will stop working until you pick another provider.", [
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

function Connectors({ connectors }: { connectors: ConnectorsHandle }) {
  const t = useTheme();
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [status, setStatus] = useState("");
  const reload = async () => {
    setFiles(await listFiles());
    await connectors.refresh();
  };
  if (files === null) void reload();
  const { state } = connectors;

  return (
    <Section title="Connectors">
      <Note>
        Let agents read your own data (read-only). Turn a connector on for an agent under Agents. What it reads is sent
        to that agent's AI provider.
      </Note>

      <Text style={{ color: t.text, fontWeight: "700", marginTop: 6 }}>📅 Calendar</Text>
      {state.calendar ? (
        <Note color="#10b981">✓ Connected to the calendars on this phone (including synced Google calendars)</Note>
      ) : (
        <Button
          title="Connect phone calendar"
          onPress={async () => {
            if (!(await requestCalendar())) setStatus("Calendar permission was not granted. You can allow it in Android Settings → Apps → Crewbit.");
            await connectors.refresh();
          }}
        />
      )}

      <Text style={{ color: t.text, fontWeight: "700", marginTop: 6 }}>💬 Text messages</Text>
      {!textsSupported ? (
        <Note>Available in the Android app build. iPhones don't allow any app to read texts.</Note>
      ) : state.texts ? (
        <Note color="#10b981">✓ Agents you allow can search your texts</Note>
      ) : (
        <Button
          title="Connect text messages"
          onPress={async () => {
            if (!(await requestTexts())) setStatus("Text message permission was not granted.");
            await connectors.refresh();
          }}
        />
      )}

      <Text style={{ color: t.text, fontWeight: "700", marginTop: 6 }}>📁 Files</Text>
      {files?.map((f) => (
        <View key={f.name} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{ color: t.text, flex: 1 }} numberOfLines={1}>
            {f.name} <Text style={{ color: t.muted, fontSize: 12 }}>{Math.max(1, Math.round(f.text.length / 1000))}k chars</Text>
          </Text>
          <Pressable
            hitSlop={10}
            onPress={async () => {
              removeFile(f.name);
              await reload();
            }}
          >
            <Text style={{ color: t.danger, fontSize: 18 }}>×</Text>
          </Pressable>
        </View>
      ))}
      <Button
        title="+ Add files"
        onPress={async () => {
          const problems = await pickAndAddFiles();
          setStatus(problems.join(" "));
          await reload();
        }}
      />

      <Text style={{ color: t.text, fontWeight: "700", marginTop: 6 }}>✉️ Gmail</Text>
      <Note>Available in the web app (Settings → Connectors there).</Note>
      {status ? <Note color={t.accent}>{status}</Note> : null}
    </Section>
  );
}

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
      setStatus({ text: `✓ Connected to private repo ${gh.repo}.`, color: "#10b981" });
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : String(err), color: t.danger });
    }
  };

  return (
    <Section title="GitHub sync">
      <Note>
        Saves agents, crews and chats as JSON in a private GitHub repo so every device shares them. See the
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
    <Section title="Where agents run">
      <Row>
        <Chip label="Directly from this phone" selected={app.runMode === "direct"} onPress={() => app.setRunMode("direct")} />
        <Chip label="Through a Crewbit server" selected={app.runMode === "server"} onPress={() => app.setRunMode("server")} />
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

const KEY_FIELD: Record<SearchService, "tavilyKey" | "serperKey" | "braveKey"> = {
  tavily: "tavilyKey",
  serper: "serperKey",
  brave: "braveKey",
};
const KEY_LINK: Record<SearchService, string> = {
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
  const keyField = KEY_FIELD[cfg.search];
  return (
    <Section title="🌐 Web & research">
      <Note>
        Agents with "Search the web" on can search the internet and read pages. Agents with 📚 Research papers &
        Wikipedia can search 250M+ scholarly papers and Wikipedia. Both work with no setup. Claude agents use
        Claude's own web search; other agents use the service below.
      </Note>
      <Field label="Search service for non-Claude agents">
        <Row>
          {SEARCH_SERVICES.map((s) => (
            <Chip key={s.id} label={s.name} selected={cfg.search === s.id} onPress={() => update({ search: s.id })} />
          ))}
        </Row>
      </Field>
      <Note>{service.note}</Note>
      <Field label={`${service.name} API key${service.needsKey ? "" : " (optional)"}`}>
        <Input
          value={cfg[keyField] ?? ""}
          onChangeText={(v) => update({ [keyField]: v.trim() || undefined })}
          placeholder={service.needsKey ? "Required" : "Empty = free shared allowance"}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
      </Field>
      <Pressable onPress={() => void Linking.openURL(KEY_LINK[cfg.search])}>
        <Text style={{ color: t.accent, fontSize: 13 }}>Get a key at {KEY_LINK[cfg.search].replace("https://", "")} ›</Text>
      </Pressable>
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
        your own. Keys stay on this phone and are never synced. Search queries and the links agents open are sent to
        these services, and the phone opens web pages directly.
      </Note>
    </Section>
  );
}
