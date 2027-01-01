// Settings → Connectors: connect messages, email, calendar, files, Google and other
// apps, and pick which agents may use each.
import { FOR_PLAY } from "../store";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState, type ReactNode } from "react";
import { Linking, Platform, Pressable, View } from "react-native";
import { Text } from "../text";
import {
  APP_SERVICES,
  GOOGLE_SETUP_URL,
  OAUTH_REDIRECT,
  appIdFor,
  checkMail,
  connectApp,
  connectorsFor,
  googleCan,
  mailServiceFor,
  parseGoogleClient,
  signInToGoogle,
  withConnector,
  type AppService,
  type ConnectorId,
  type GoogleAccount,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { ConnectorsHandle } from "../../App";
import {
  accounts,
  cancelSignIn,
  googleSignIn,
  googleVia,
  chatMessages,
  listFiles,
  mailConnect,
  oauthDevice,
  pickAndAddFiles,
  removeFile,
  requestCalendar,
  requestTexts,
  textsSupported,
  type StoredFile,
} from "../connectors";
import { Button, Chip, Field, Input, Row, useTheme, IconText } from "../ui";
import { Note, Section } from "./SettingsScreen";

interface Props {
  app: CrewbitState;
  connectors: ConnectorsHandle;
}
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const open = (url: string) => void Linking.openURL(url);

export function ConnectorsSection(props: Props) {
  return (
    <Section title="Connectors">
      <Note>
        Connect something, then pick which Things may use it. Things can read by themselves; sending or changing anything
        always asks you first. What they read goes to that Thing's AI provider, or stays on the phone with an on-device
        model.
      </Note>
      <Texts {...props} />
      <Chats {...props} />
      <Email {...props} />
      <PhoneCalendar {...props} />
      <Files {...props} />
      <Google {...props} />
      <Apps {...props} />
    </Section>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: 10, paddingTop: 12, borderTopWidth: 1, borderColor: t.border }}>
      <IconText style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>{title}</IconText>
      {children}
    </View>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Text style={{ color: t.accent, fontWeight: "600" }}>{n}.</Text>
      <Text style={{ color: t.text, flex: 1 }}>{children}</Text>
    </View>
  );
}

/** Connected isn't enough: each agent has to be allowed. */
function WhoMayUse({ app, ids }: { app: CrewbitState; ids: ConnectorId[] }) {
  const t = useTheme();
  const agents = app.agents.filter((a) => {
    const offered = connectorsFor(app.providers.find((p) => p.id === a.provider));
    return ids.some((id) => offered.some((c) => c.id === id));
  });
  const uses = (a: (typeof agents)[number]) => ids.every((id) => a.connectors?.includes(id));
  const set = (a: (typeof agents)[number], on: boolean) => app.saveAgent(ids.reduce((x, id) => withConnector(x, id, on), a));
  const none = !agents.some(uses);
  const all = agents.length > 0 && agents.every(uses);
  return (
    <View style={{ gap: 6 }}>
      <Note color={none ? t.accent : undefined}>{none ? "No Thing may use this yet. Tap who may:" : "Things that may use it:"}</Note>
      <Row>
        <Chip label="All Things" selected={all} onPress={() => agents.forEach((a) => set(a, !all))} />
        {agents.map((a) => (
          <Chip key={a.id} label={`${a.emoji} ${a.name}`} selected={uses(a)} onPress={() => set(a, !uses(a))} />
        ))}
      </Row>
    </View>
  );
}

/** The newest few results, exactly as an agent gets them. */
function Preview({ connectors, tool }: { connectors: ConnectorsHandle; tool: string }) {
  const [text, setText] = useState<string | null>(null);
  const show = async () => {
    try {
      const out = await connectors.host.run(tool, { max: 5 });
      if (!out.startsWith("[")) return setText(out);
      const rows = JSON.parse(out) as Record<string, unknown>[];
      setText(rows.map((r) => `${r.date} · ${r.from ?? `to ${r.to}`}${r.app ? ` (${r.app})` : ""}: ${r.subject ?? r.text}`).join("\n"));
    } catch (err) {
      setText(message(err));
    }
  };
  if (text === null) return <Button title="Show the latest Things would see" onPress={() => void show()} />;
  return (
    <Pressable onPress={() => setText(null)}>
      <Note>{text}</Note>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------

function Texts({ app, connectors }: Props) {
  const [status, setStatus] = useState("");
  const { texts, contacts } = connectors.state;
  const ask = async () => {
    const ok = await requestTexts();
    setStatus(ok ? "" : "Text messages weren't allowed. You can change that in the phone's Settings → Apps → Thingkin → Permissions.");
    await connectors.refresh();
  };
  if (FOR_PLAY) return null; // Google Play keeps texts for messaging apps.
  return (
    <Block title="Text messages">
      {!textsSupported ? (
        <Note>{Platform.OS === "ios" ? "iPhones don't let any app read texts." : "Available in the Android app."}</Note>
      ) : !texts ? (
        <>
          <Note>Android asks twice: for your texts, and for your contacts, so Things can find “Mom” instead of a number.</Note>
          <Button title="Connect text messages" kind="primary" onPress={() => void ask()} />
        </>
      ) : (
        <>
          <Note ok>✓ Connected</Note>
          {!contacts && <Button title="Also find texts by contact name" onPress={() => void ask()} />}
          <WhoMayUse app={app} ids={["texts"]} />
          <Preview connectors={connectors} tool="texts_search" />
        </>
      )}
      {status ? <Note>{status}</Note> : null}
    </Block>
  );
}

function Chats({ app, connectors }: Props) {
  const [started, setStarted] = useState(false);
  if (!chatMessages) return null;
  const { chats } = connectors.state;
  return (
    <Block title="📨 WhatsApp and other chat apps">
      {chats ? (
        <>
          <Note ok>✓ Connected: new messages from now on, kept on this phone for 30 days</Note>
          <WhoMayUse app={app} ids={["messages"]} />
          <Preview connectors={connectors} tool="messages_search" />
          <Button
            title="Disconnect and delete kept messages"
            kind="danger"
            onPress={() => {
              chatMessages!.setOn(false);
              setStarted(false);
              void connectors.refresh();
            }}
          />
        </>
      ) : (
        <>
          <Note>
            Works for WhatsApp, Messenger, Signal, Telegram, Instagram, Google Messages chats and others. Thingkin reads
            them from their notifications, so only messages that arrive from now on, and not the ones you send. One-time
            codes are skipped.
          </Note>
          <Button
            title={started ? "Open the phone's setting again" : "Connect chat apps"}
            kind="primary"
            onPress={() => {
              chatMessages!.setOn(true);
              chatMessages!.openAccessSettings();
              setStarted(true);
            }}
          />
          {started && (
            <>
              <Step n={1}>Switch on “Allow notification access” for Thingkin, then come back.</Step>
              <Step n={2}>
                If it's greyed out or says “Restricted setting”: open App info below, tap ⋮ at the top right, then “Allow
                restricted settings”, and try step 1 again. Android does this for apps that didn't come from a store.
              </Step>
              <Button title="Open App info" onPress={() => chatMessages!.openAppInfo()} />
            </>
          )}
        </>
      )}
    </Block>
  );
}

function Email({ app, connectors }: Props) {
  const mail = accounts.get().mail;
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [host, setHost] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  if (!mailConnect) {
    return (
      <Block title="✉️ Email">
        <Note>Connect it under Google or Other apps below.</Note>
      </Block>
    );
  }
  if (mail) {
    return (
      <Block title="✉️ Email">
        <Note ok>✓ {mail.address}</Note>
        {!mail.smtpHost && <Note>Things can read this account, but not send from it.</Note>}
        <WhoMayUse app={app} ids={["gmail"]} />
        <Preview connectors={connectors} tool="email_search" />
        <Button title="Disconnect" kind="danger" onPress={() => void accounts.setMail(null)} />
      </Block>
    );
  }

  const service = mailServiceFor(address);
  const known = service && service !== "microsoft" ? service : null;
  const complete = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address.trim());
  const connect = async () => {
    setBusy(true);
    setStatus("Signing in…");
    const account = {
      address: address.trim(),
      // Google shows the password in groups of four; the spaces aren't part of it.
      password: known ? password.replace(/\s/g, "") : password.trim(),
      imapHost: known?.imapHost ?? host.trim(),
      smtpHost: known?.smtpHost ?? "",
    };
    try {
      await checkMail(mailConnect!, account);
      await accounts.setMail(account);
      setStatus("");
      setPassword("");
    } catch (err) {
      setStatus(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Block title="✉️ Email">
      <Note>Works with Gmail, Yahoo, iCloud, Fastmail and most others. Takes about a minute.</Note>
      <Field label="Your email address">
        <Input value={address} onChangeText={setAddress} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="you@gmail.com" />
      </Field>
      {service === "microsoft" ? (
        <Note>Outlook and Hotmail don't allow this any more. Connect Composio under “Other apps” below: it signs you in to Outlook the usual way.</Note>
      ) : complete ? (
        <>
          <Note>
            {known?.name ?? "Your email service"} lets you make a separate password just for Thingkin. Your normal one stays private, and
            you can cancel this one at any time.
          </Note>
          {known ? (
            <>
              <Button title={`Open ${known.name}'s app password page`} onPress={() => open(known.passwordUrl)} />
              {known.steps.map((s, i) => (
                <Step key={s} n={i + 1}>
                  {s}
                </Step>
              ))}
              {known.name === "Gmail" && (
                <Note>
                  Google says it isn't available? Turn on 2-Step Verification first:{" "}
                  <Text style={{ textDecorationLine: "underline" }} onPress={() => open("https://myaccount.google.com/signinoptions/two-step-verification")}>
                    open that page
                  </Text>
                  . Some work and school accounts don't allow it at all.
                </Note>
              )}
            </>
          ) : (
            <Field label="IMAP server (your email service's help page has it)">
              <Input value={host} onChangeText={setHost} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="imap.example.com" />
            </Field>
          )}
          <Field label="App password">
            <Input value={password} onChangeText={setPassword} autoCapitalize="none" autoCorrect={false} secureTextEntry placeholder="Paste it here" />
          </Field>
          <Button title="Connect email" kind="primary" disabled={busy || !password.trim() || (!known && !host.trim())} onPress={() => void connect()} />
        </>
      ) : null}
      {status ? <Note>{status}</Note> : null}
    </Block>
  );
}

function PhoneCalendar({ app, connectors }: Props) {
  const [status, setStatus] = useState("");
  return (
    <Block title="📅 Calendar">
      {connectors.state.calendar ? (
        <>
          <Note ok>✓ Connected to the calendars on this phone, including synced Google ones</Note>
          <WhoMayUse app={app} ids={["calendar"]} />
        </>
      ) : (
        <Button
          title="Connect phone calendar"
          kind="primary"
          onPress={async () => {
            if (!(await requestCalendar())) setStatus("The calendar wasn't allowed. You can change that in the phone's Settings → Apps → Thingkin → Permissions.");
            await connectors.refresh();
          }}
        />
      )}
      {status ? <Note>{status}</Note> : null}
    </Block>
  );
}

function Files({ app, connectors }: Props) {
  const t = useTheme();
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [status, setStatus] = useState("");
  const reload = async () => {
    setFiles(await listFiles());
    await connectors.refresh();
  };
  useEffect(() => {
    void listFiles().then(setFiles);
  }, []);
  return (
    <Block title="📁 Files">
      {files.map((f) => (
        <View key={f.name} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{ color: t.text, flex: 1 }} numberOfLines={1}>
            {f.name} <Text style={{ color: t.muted, fontSize: 12 }}>{Math.max(1, Math.round(f.text.length / 1000))}k chars</Text>
          </Text>
          <Pressable
            hitSlop={10}
            accessibilityLabel={`Remove ${f.name}`}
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
          setStatus((await pickAndAddFiles()).join(" "));
          await reload();
        }}
      />
      {files.length > 0 && <WhoMayUse app={app} ids={["files"]} />}
      {status ? <Note>{status}</Note> : null}
    </Block>
  );
}

function Google({ app }: Props) {
  const google = accounts.get().google;
  const [setup, setSetup] = useState(false);
  const [pasted, setPasted] = useState("");
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState("");
  const client = parseGoogleClient(pasted);
  const ids: ConnectorId[] = (["gmail", "calendar", "drive"] as const).filter((what) => googleCan(google, what));

  /** `account`: the user's own client; without it Thingkin's. */
  const connect = async (account?: GoogleAccount) => {
    const via = account ? account.via : googleVia;
    setStatus(via === "android" ? "" : "Finish signing in in the browser, then come back.");
    try {
      await accounts.setGoogle(await (via ? googleSignIn(via) : signInToGoogle(oauthDevice, account!)));
      setStatus("");
      setPasted("");
    } catch (err) {
      setStatus(message(err));
    }
  };

  return (
    <Block title="🗃️ Google Drive, Docs, Gmail and Calendar">
      {google?.tokens ? (
        <>
          <Note ok={!google.expired}>
            {google.expired
              ? "Google ended the sign-in."
              : ids.length === 0
                ? "No access was allowed. Sign in again and tick the boxes Google shows."
                : `✓ ${ids.map((id) => ({ gmail: "Gmail", calendar: "Calendar", drive: "Drive" })[id as "gmail"]).join(", ")}${googleCan(google, "docs") ? ", writing in Docs" : ""}`}
          </Note>
          {ids.length > 0 && !googleCan(google, "docs") ? <Note>Sign in again to let Things write in your Google Docs too (they always ask first).</Note> : null}
          {ids.length > 0 && <WhoMayUse app={app} ids={ids} />}
          {(google.expired || ids.length < 3 || !googleCan(google, "docs")) && <Button title="Sign in again" kind="primary" onPress={() => void connect(google)} />}
          <Button title="Disconnect" kind="danger" onPress={() => void accounts.setGoogle(null)} />
        </>
      ) : googleVia && !setup ? (
        <>
          <Note>Things can then read your email, calendar and files, and send emails and write in Google Docs after your OK.</Note>
          <Button title="Sign in with Google" kind="primary" onPress={() => void connect()} />
          <Note>Google shows a warning that it hasn't checked this app. That's because Thingkin is a small private project: tap Advanced, then Go to Thingkin, and tick every box.</Note>
          <Button title="Use my own Google key instead" onPress={() => setSetup(true)} />
        </>
      ) : !setup ? (
        <>
          <Note>
            For Drive, Docs, Sheets and Slides. For email and calendar alone, the options above are quicker. Easiest for
            all of Google: Composio, under Other apps.
          </Note>
          <Button title="Set up Google" onPress={() => setSetup(true)} />
        </>
      ) : (
        <>
          <Note>Google lets you make a private key that only works for your own account. You do this once; it's easier on a computer.</Note>
          <Step n={1}>Open Google's setup page and follow it. It switches on Gmail, Calendar and Drive for you.</Step>
          <Button title="Open Google's setup page" onPress={() => open(GOOGLE_SETUP_URL)} />
          <Step n={2}>Where it asks for a redirect URI, paste this address:</Step>
          <Button
            title={copied ? "✓ Address copied" : "Copy the address"}
            onPress={() => {
              void Clipboard.setStringAsync(OAUTH_REDIRECT);
              setCopied(true);
            }}
          />
          <Step n={3}>Copy the client ID and the client secret it shows, and paste both here:</Step>
          <Input value={pasted} onChangeText={setPasted} multiline autoCapitalize="none" autoCorrect={false} placeholder={"1234….apps.googleusercontent.com\nGOCSPX-…"} style={{ minHeight: 80 }} />
          {pasted.trim() && !client ? <Note>Both are needed: the ID ends in .apps.googleusercontent.com, the secret starts with GOCSPX-.</Note> : null}
          <Button title="Sign in with Google" kind="primary" disabled={!client} onPress={() => void connect(client!)} />
        </>
      )}
      {status ? <Note>{status}</Note> : null}
    </Block>
  );
}

function Apps({ app }: Props) {
  const t = useTheme();
  const { apps } = accounts.get();
  const [opened, setOpened] = useState<string | null>(null);
  const done = () => setOpened(null);
  return (
    <Block title="🧩 Other apps">
      <Note>
        Ready-made connections to Slack, Outlook, Notion and many more. Works with cloud models such as Claude; on-device
        models are too small for it.
      </Note>
      {apps.map((a) => (
        <View key={a.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <IconText icon={a.icon} style={{ color: t.text }} fill>
            {a.name} <Text style={{ color: t.ok, fontSize: 12 }}>✓ {a.tools.length} tools</Text>
          </IconText>
          <Button title="Disconnect" kind="danger" onPress={() => void accounts.removeApp(a.id)} />
        </View>
      ))}
      {apps.length > 0 && <WhoMayUse app={app} ids={["apps"]} />}
      {APP_SERVICES.filter((s) => !apps.some((a) => a.id === s.id)).map((s) =>
        opened === s.id ? (
          <ConnectService key={s.id} service={s} onDone={done} />
        ) : (
          <View key={s.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <IconText icon={s.icon} style={{ color: t.text }}>
                {s.name}
                {s.id === "composio" ? <Text style={{ color: t.ok, fontSize: 12 }}> Recommended</Text> : null}
              </IconText>
              <Note>{s.description}</Note>
            </View>
            <Button title="Connect" onPress={() => setOpened(s.id)} />
          </View>
        ),
      )}
      {opened === "own" ? <ConnectService onDone={done} /> : <Button title="+ Another service (MCP address)" onPress={() => setOpened("own")} />}
    </Block>
  );
}

function ConnectService({ service, onDone }: { service?: AppService; onDone(): void }) {
  const t = useTheme();
  const [url, setUrl] = useState(service?.url ?? "");
  const [key, setKey] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const auth = service?.auth;
  const wrongKey = auth?.kind === "key" && auth.looksLike && key.trim() !== "" && !auth.looksLike.test(key.trim());

  const connect = async () => {
    const value = key.trim();
    setBusy(true);
    setStatus(value ? "Connecting…" : "Finish signing in in the browser, then come back.");
    try {
      const header = value
        ? { name: auth?.kind === "key" ? auth.header : "Authorization", value: `${auth?.kind === "key" ? (auth.prefix ?? "") : "Bearer "}${value}` }
        : undefined;
      const taken = [...accounts.get().apps, ...APP_SERVICES].map((a) => a.id);
      await accounts.saveApp(
        await connectApp(oauthDevice, {
          id: service?.id ?? appIdFor(url, taken),
          name: service?.name ?? url.replace(/^https?:\/\//, "").split("/")[0],
          icon: service?.icon ?? "🔌",
          url: url.trim(),
          header,
        }),
      );
      onDone();
    } catch (err) {
      setStatus(message(err));
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 10, padding: 12, borderRadius: t.r, borderWidth: 1, borderColor: t.accent }}>
      <IconText icon={service?.icon ?? "🔌"} style={{ color: t.text, fontWeight: "600" }}>
        {service?.name ?? "Another service"}
      </IconText>
      {!service && (
        <Field label="MCP address">
          <Input value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://mcp.example.com/mcp" />
        </Field>
      )}
      {auth?.kind === "key" && (
        <>
          {auth.steps.map((s, i) => (
            <Step key={s} n={i + 1}>
              {s}
            </Step>
          ))}
          <Button title={`Open ${service!.name}`} onPress={() => open(auth.keyUrl)} />
        </>
      )}
      {auth?.kind !== "oauth" && (
        <Field label={auth ? "Key" : "Key (leave empty to sign in instead)"}>
          <Input value={key} onChangeText={setKey} autoCapitalize="none" autoCorrect={false} secureTextEntry placeholder="Paste it here" />
        </Field>
      )}
      {wrongKey ? <Note color={t.accent}>That doesn't look like the right key. Check step 2.</Note> : null}
      <Note>What Things ask for goes through {service?.name ?? "this service"}.</Note>
      <Button
        title={auth?.kind === "oauth" ? `Sign in to ${service!.name}` : "Connect"}
        kind="primary"
        disabled={busy || !/^https:\/\//.test(url.trim()) || (auth?.kind === "key" && !key.trim())}
        onPress={() => void connect()}
      />
      <Button
        title="Cancel"
        onPress={() => {
          cancelSignIn();
          onDone();
        }}
      />
      {status ? <Note>{status}</Note> : null}
    </View>
  );
}
