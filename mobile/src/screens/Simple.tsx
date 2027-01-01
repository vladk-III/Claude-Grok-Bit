// The app for people who don't want to set anything up: one button does it, then there are
// a few helpers to talk to. See shared/src/simple.ts for what is chosen and why.
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, BackHandler, Linking, Pressable, ScrollView, View } from "react-native";
import { Text } from "../text";
import {
  ago,
  checkWeb,
  connectOnline,
  contactOf,
  jobOf,
  makePals,
  ONLINE_GUIDE,
  PALS_KEY,
  pickDownloaded,
  pickModel,
  readPalIds,
  readyAgents,
  readyPeople,
  SETUP,
  sizeText,
  timeLeft,
  WEB_TEXT,
  withWeb,
  type Contact,
  type IconName,
} from "@crewbit/shared";
import type { CrewbitState } from "@crewbit/shared/react";
import type { ConnectorsHandle } from "../../App";
import { keepGoing } from "../background";
import { appFetch, loadResearchConfig, nativeResearch } from "../connectors";
import { ensureLocalProvider } from "../local/agent";
import { cancelDownload, deleteGguf, downloadedGguf, downloadGguf, freeDiskBytes, LOCAL_PROVIDER_ID, partOf, warmUp, type GgufModel } from "../local/gguf";
import { thisPhone } from "../local/speed";
import { showWhole } from "../look";
import type { Nav, Tab } from "../nav";
import { localRuntime, storage } from "../runtime";
import { PRIVACY_URL } from "../store";
import { Button, Card, Icon, IconButton, Press, Title, useTheme } from "../ui";
import { AppsScreen } from "./AppsScreen";
import { ChatScreen } from "./ChatScreen";
import { ConnectorsSection } from "./ConnectorsSection";
import { GuideCard, MoreSearches, SearchGuide } from "./Guide";
import { LookPicker } from "./Looks";
import { Face } from "./People";
import { Pals } from "./Welcome";

export function SimpleApp({ app, nav, tab, connectors }: { app: CrewbitState; nav: Nav; tab: Tab; connectors: ConnectorsHandle }) {
  const [models, setModels] = useState<GgufModel[] | null>(null);
  const refresh = useCallback(async () => setModels(await downloadedGguf()), []);
  useEffect(() => void refresh(), [refresh]);
  /** Stays true until the user has seen that it worked. */
  const [setting, setSetting] = useState(false);
  const [more, setMore] = useState(false);
  if (!models) return null;
  const ready = readyAgents(app, localRuntime ? models.map((m) => m.file) : []);
  const people = readyPeople(app.people, ready);

  if (more)
    return (
      <Page title="Web search" onBack={() => setMore(false)}>
        <SearchGuide onDone={() => setMore(false)} />
      </Page>
    );
  if (tab === "chat") return <ChatScreen app={app} nav={nav} connectors={connectors} onOpenSettings={() => nav.go("settings")} simple={{ onMoreSearches: () => setMore(true) }} />;
  if (setting || !people.length)
    return (
      <Setup
        app={app}
        onStart={() => setSetting(true)}
        onDone={() => void refresh().then(() => setSetting(false))}
      />
    );
  if (tab === "settings") return <SimpleSettings app={app} nav={nav} connectors={connectors} ready={ready} models={models} onSearches={() => setMore(true)} onRemoved={refresh} />;
  if (tab === "apps")
    return (
      <View style={{ flex: 1 }}>
        <Back onPress={() => nav.go("work")} />
        <AppsScreen app={app} nav={nav} />
      </View>
    );
  return <Home app={app} nav={nav} people={people} onMoreSearches={() => setMore(true)} />;
}

function Back({ onPress, title = "Back" }: { onPress(): void; title?: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, minHeight: 52 }}>
      <Icon name="back" color={t.text} size={22} />
      <Text style={{ color: t.text, fontSize: 17 }}>{title}</Text>
    </Pressable>
  );
}

function Page({ title, onBack, children }: { title: string; onBack(): void; children: ReactNode }) {
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);
  return (
    <View style={{ flex: 1 }}>
      <Back onPress={onBack} title={title} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  );
}

const Say = ({ children }: { children: ReactNode }) => {
  const t = useTheme();
  return <Text style={{ color: t.muted, fontSize: 18, lineHeight: 26, textAlign: "center" }}>{children}</Text>;
};

// ---- setting it up --------------------------------------------------------------------

type Stage =
  | { at: "start" }
  | { at: "get"; done: number; left: string | null }
  | { at: "lost"; done: number }
  | { at: "wake" }
  | { at: "web" }
  | { at: "done"; web: string }
  | { at: "stuck"; why: "storage" | "load" | "other"; text: string }
  | { at: "online" };
interface Plan {
  repo: string;
  file: string;
  sizeBytes: number;
  /** Here already, in whole or in part. */
  here: number;
  have: boolean;
}

/** What to run on this phone: something it has, or the best download for it. */
async function planFor(not: string[]): Promise<Plan | { problem: "memory" | "storage"; text: string }> {
  const phone = await thisPhone();
  const have = pickDownloaded(await downloadedGguf(), phone, not);
  if (have) return { ...have, here: have.sizeBytes, have: true };
  const free = await freeDiskBytes();
  const first = pickModel(phone, null, not);
  // What an earlier try left takes no extra room.
  const left = "offer" in first ? await partOf(first.offer.file) : 0;
  const pick = pickModel(phone, free === null ? null : free + left, not);
  if ("offer" in pick) return { repo: pick.offer.model.repo, file: pick.offer.file, sizeBytes: pick.offer.sizeBytes, here: left && "offer" in first && first.offer.file === pick.offer.file ? left : 0, have: false };
  return pick.problem === "memory"
    ? { problem: "memory", text: SETUP.tooSmall }
    : { problem: "storage", text: SETUP.full(sizeText(pick.needBytes), sizeText(pick.freeBytes)) };
}

function Setup({ app, onStart, onDone }: { app: CrewbitState; onStart(): void; onDone(): void }) {
  const t = useTheme();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [stage, setStage] = useState<Stage>({ at: "start" });
  const not = useRef<string[]>([]);
  const again = useRef<(() => void) | null>(null);
  const appRef = useRef(app);
  appRef.current = app;

  const look = useCallback(async () => {
    if (!localRuntime) return setStage({ at: "online" });
    const p = await planFor(not.current);
    if ("problem" in p) return setStage(p.problem === "memory" ? { at: "online" } : { at: "stuck", why: "storage", text: p.text });
    setPlan(p);
    setStage({ at: "start" });
  }, []);
  useEffect(() => void look(), [look]);

  const addPals = async (provider: string, model: string) => {
    const ids = readPalIds(await storage.getItem(PALS_KEY));
    const made = makePals(appRef.current.agents, ids, provider, model);
    await storage.setItem(PALS_KEY, JSON.stringify(made.ids));
    made.pals.forEach((a) => appRef.current.saveAgent(a));
  };
  const finish = async () => {
    setStage({ at: "web" });
    setStage({ at: "done", web: WEB_TEXT[await checkWeb(nativeResearch)] });
  };

  const run = async (p: Plan) => {
    let stopped = false;
    onStart();
    const task = keepGoing(SETUP.title, () => {
      stopped = true;
      void cancelDownload(true);
      again.current?.();
    });
    await activateKeepAwakeAsync("setup").catch(() => {});
    try {
      let from = p.here / p.sizeBytes;
      const began = Date.now();
      const first = from;
      while (!p.have && !stopped) {
        try {
          setStage({ at: "get", done: from, left: null });
          let shown = 0;
          await downloadGguf(p, (f) => {
            from = f;
            if (Date.now() - shown < 400) return;
            shown = Date.now();
            task.status(`${Math.floor(f * 100)}%`);
            setStage({ at: "get", done: f, left: timeLeft((f - first) / (1 - first), (Date.now() - began) / 1000) });
          });
          break;
        } catch (err) {
          if (stopped) break;
          const text = err instanceof Error ? err.message : String(err);
          if (/^Not enough storage/.test(text)) return setStage({ at: "stuck", why: "storage", text: SETUP.noRoom });
          if (/^Download failed \(4/.test(text)) return setStage({ at: "stuck", why: "other", text: SETUP.gone });
          // Most likely the connection. What has arrived stays; go on by itself when it's back.
          setStage({ at: "lost", done: from });
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 10_000);
            again.current = () => {
              clearTimeout(timer);
              resolve();
            };
          });
          again.current = null;
        }
      }
      if (stopped) return void look();
      setStage({ at: "wake" });
      try {
        await warmUp(p.file, {});
      } catch {
        return setStage({ at: "stuck", why: "load", text: SETUP.wontStart });
      }
      ensureLocalProvider(appRef.current);
      await addPals(LOCAL_PROVIDER_ID, p.file);
      task.done(SETUP.doneShort);
      await finish();
    } finally {
      task.end();
      void deactivateKeepAwake("setup").catch(() => {});
    }
  };

  const smaller = async () => {
    if (!plan) return;
    not.current = [...not.current, plan.file];
    await deleteGguf(plan.file);
    await look();
  };

  if (stage.at === "online")
    return (
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }} keyboardShouldPersistTaps="handled">
        <Pals size={54} />
        <Say>{localRuntime ? SETUP.tooSmall : SETUP.noModelsHere}</Say>
        <GuideCard
          guide={ONLINE_GUIDE}
          onKey={async (key) => {
            const { provider, model } = await connectOnline(appFetch, key);
            onStart();
            app.saveProvider(provider);
            await addPals(provider.id, model);
            await finish();
          }}
        />
        <Whole />
      </ScrollView>
    );

  const bar = stage.at === "get" || stage.at === "lost" ? stage.done : stage.at === "wake" || stage.at === "web" ? 1 : null;
  const title = { start: SETUP.hello, get: SETUP.getting, lost: SETUP.lost, wake: SETUP.waking, web: SETUP.web, done: SETUP.done, stuck: SETUP.stuck }[stage.at];
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 26 }}>
      <Pals mood={stage.at === "done" ? "done" : "busy"} />
      <Title size={30} style={{ textAlign: "center" }}>{title}</Title>
      {bar !== null && (
        <View accessible accessibilityRole="progressbar" accessibilityLabel={`${Math.floor(bar * 100)}%`} style={{ gap: 10 }}>
          <View style={{ height: 18, borderRadius: 9, backgroundColor: t.panel2, overflow: "hidden" }}>
            <View style={{ height: 18, borderRadius: 9, width: `${Math.max(3, bar * 100)}%`, backgroundColor: stage.at === "lost" ? t.warn : t.accentFill }} />
          </View>
          {stage.at === "get" && (
            <Text style={{ color: t.text, fontSize: 18, textAlign: "center" }}>{[`${Math.floor(bar * 100)}%`, stage.left].filter(Boolean).join(", ")}</Text>
          )}
        </View>
      )}
      {stage.at === "start" && (
        <>
          <Say>{!plan ? SETUP.checking : plan.have ? SETUP.haveIt : plan.here ? SETUP.goOn(sizeText(plan.here), sizeText(plan.sizeBytes)) : SETUP.about(sizeText(plan.sizeBytes))}</Say>
          <Big title={plan?.here && !plan.have ? SETUP.resume : SETUP.go} disabled={!plan} onPress={() => plan && void run(plan)} />
          <Whole />
        </>
      )}
      {stage.at === "get" && <Say>{SETUP.wait}</Say>}
      {stage.at === "lost" && (
        <>
          <Say>{SETUP.lostAbout}</Say>
          <Button title="Try now" onPress={() => again.current?.()} />
        </>
      )}
      {stage.at === "done" && (
        <>
          <Say>{`${SETUP.doneAbout} ${stage.web}`}</Say>
          <Big title={SETUP.meet} onPress={onDone} />
        </>
      )}
      {stage.at === "stuck" && (
        <>
          <Say>{stage.text}</Say>
          <Big title="Try again" onPress={() => void (stage.why === "storage" || !plan ? look() : run(plan))} />
          {stage.why === "load" && <Button title="Use a smaller one" onPress={() => void smaller()} />}
          <Button title={ONLINE_GUIDE.title} onPress={() => setStage({ at: "online" })} />
          <Whole />
        </>
      )}
    </ScrollView>
  );
}

function Big({ title, onPress, disabled }: { title: string; onPress(): void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Press onPress={onPress} disabled={disabled} label={title} style={{ backgroundColor: disabled ? t.panel2 : t.accentFill, borderRadius: t.rb, paddingVertical: 18, paddingHorizontal: 20, alignItems: "center" }}>
      <Text style={{ color: disabled ? t.muted : t.onAccent, fontSize: 19, fontWeight: "700" }}>{title}</Text>
    </Press>
  );
}

const Whole = () => {
  const t = useTheme();
  return (
    <Pressable onPress={() => showWhole(true)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }}>
      <Text style={{ color: t.muted, fontSize: 15, textAlign: "center" }}>{SETUP.whole}</Text>
    </Pressable>
  );
};

// ---- once it works ------------------------------------------------------------------------

function Home({ app, nav, people, onMoreSearches }: { app: CrewbitState; nav: Nav; people: Contact[]; onMoreSearches(): void }) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  const chats = app.conversations.filter((c) => c.messages.length > 0 || c.waiting);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Title size={28} style={{ flex: 1 }}>Who can help?</Title>
        <IconButton name="settings" label="Settings" onPress={() => nav.go("settings")} />
      </View>
      <View style={{ marginHorizontal: -12 }}>
        <MoreSearches onPress={onMoreSearches} />
      </View>
      {app.error ? (
        <Press onPress={app.clearError} style={{ padding: 14, borderRadius: t.r, backgroundColor: t.dangerSoft }}>
          <Text style={{ color: t.danger, fontSize: 16 }}>{app.error}</Text>
        </Press>
      ) : null}
      {people.map((who) => (
        <Card
          key={who.key}
          label={`${who.name}. ${who.agent?.tagline ?? ""}`}
          onPress={() => {
            app.chatWith(who);
            nav.go("chat");
          }}
          style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 16 }}
        >
          <Face who={who} size={64} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[{ color: t.text, fontSize: 21 }, t.head]}>{who.name}</Text>
            <Text style={{ color: t.muted, fontSize: 16, lineHeight: 22 }}>{who.agent?.tagline || who.members.map((m) => m.name).join(", ")}</Text>
          </View>
        </Card>
      ))}
      {chats.length > 0 && <Title size={20} style={{ marginTop: 14 }}>Earlier</Title>}
      {chats.slice(0, all ? undefined : 5).map((c) => {
        const job = jobOf(c, app);
        const who = contactOf(app.crews.find((x) => x.id === c.crewId), app.agents);
        const note = job.state === "working" ? "Working on it" : job.state === "needs" ? "Needs you" : job.fresh ? "New answer" : ago(c.updatedAt);
        return (
          <Press
            key={c.id}
            label={`${c.title}. ${note}`}
            onPress={() => {
              app.selectConversation(c.id);
              nav.go("chat");
            }}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 4 }}
          >
            {who && <Face who={who} size={38} />}
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: t.text, fontSize: 17 }}>{c.title}</Text>
              <Text style={{ color: job.state === "needs" ? t.warn : job.state === "working" ? t.accent : job.fresh ? t.ok : t.muted, fontSize: 14 }}>{note}</Text>
            </View>
          </Press>
        );
      })}
      {chats.length > 5 && !all && <Button title="Show all" onPress={() => setAll(true)} />}
    </ScrollView>
  );
}

function SimpleSettings({ app, nav, connectors, ready, models, onSearches, onRemoved }: { app: CrewbitState; nav: Nav; connectors: ConnectorsHandle; ready: ReturnType<typeof readyAgents>; models: GgufModel[]; onSearches(): void; onRemoved(): Promise<void> }) {
  const t = useTheme();
  const [page, setPage] = useState<"connect" | "look" | null>(nav.intent?.kind === "connect" ? "connect" : null);
  useEffect(() => {
    if (nav.intent?.kind === "connect") nav.clearIntent();
  }, [nav]);
  const [own, setOwn] = useState(false);
  useEffect(() => void loadResearchConfig().then((c) => setOwn(c.search !== "tavily" || !!c.tavilyKey)), []);
  const close = useCallback(() => setPage(null), []);
  const web = ready.some((a) => a.webSearch);
  const used = models.filter((m) => app.agents.some((a) => a.provider === LOCAL_PROVIDER_ID && a.model === m.file));
  const online = ready.some((a) => app.providers.find((p) => p.id === a.provider)?.kind !== "local");

  if (page === "connect")
    return (
      <Page title="Settings" onBack={close}>
        <ConnectorsSection app={app} connectors={connectors} />
      </Page>
    );
  if (page === "look")
    return (
      <Page title="Settings" onBack={close}>
        <Title size={24}>Look</Title>
        <Text style={{ color: t.muted, fontSize: 16, lineHeight: 23 }}>{SETUP.looks}</Text>
        <LookPicker />
      </Page>
    );
  const Line = ({ icon, name, about, onPress }: { icon: IconName; name: string; about: string; onPress(): void }) => (
    <Card onPress={onPress} label={name} style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 18 }}>
      <Icon name={icon} color={t.accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: "600" }}>{name}</Text>
        <Text style={{ color: t.muted, fontSize: 15, lineHeight: 21 }}>{about}</Text>
      </View>
      <Icon name="next" color={t.muted} size={18} />
    </Card>
  );
  return (
    <View style={{ flex: 1 }}>
      <Back onPress={() => nav.go("work")} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 32 }}>
        <Title size={28}>Settings</Title>
        <Card style={{ padding: 18, gap: 12 }}>
          <Title size={19}>Web search</Title>
          <Text style={{ color: t.muted, fontSize: 16, lineHeight: 23 }}>{web ? SETUP.webOn : SETUP.webOff}</Text>
          <Button title={web ? "Turn off" : "Turn on"} kind={web ? "default" : "primary"} onPress={() => withWeb(ready, !web).forEach((a) => app.saveAgent(a))} />
          {web && !own && <Button title="Get more searches, free" onPress={onSearches} />}
        </Card>
        <Line icon="today" name="Calendar, mail and files" about="Let your Things read them, if you want" onPress={() => setPage("connect")} />
        <Line icon="picture" name="Look" about="Colours and shapes" onPress={() => setPage("look")} />
        <Card style={{ padding: 18, gap: 12 }}>
          <Title size={19}>Privacy</Title>
          <Text style={{ color: t.muted, fontSize: 16, lineHeight: 23 }}>{online ? SETUP.privacyOnline : SETUP.privacy}</Text>
          {PRIVACY_URL ? <Button title="Read more" onPress={() => void Linking.openURL(PRIVACY_URL!)} /> : null}
        </Card>
        {used.length > 0 && (
          <Card style={{ padding: 18, gap: 12 }}>
            <Title size={19}>Space on this phone</Title>
            <Text style={{ color: t.muted, fontSize: 16, lineHeight: 23 }}>{SETUP.space(sizeText(used.reduce((n, m) => n + m.sizeBytes, 0)))}</Text>
            <Button
              title="Free up the space"
              onPress={() =>
                Alert.alert("Remove the download?", "Your Things can't answer until you set them up again. Your chats stay.", [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Remove",
                    style: "destructive",
                    onPress: () =>
                      void (async () => {
                        for (const m of used) await deleteGguf(m.file);
                        await onRemoved();
                      })(),
                  },
                ])
              }
            />
          </Card>
        )}
        <Line icon="settings" name="Show everything" about={SETUP.wholeAbout} onPress={() => showWhole(true)} />
      </ScrollView>
    </View>
  );
}
