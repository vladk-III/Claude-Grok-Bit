import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, BackHandler, Platform, ScrollView, Share, Switch, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { addSheet, appFromSheet, toCsv, canTalk, answerPage, appPage, APP_IDEAS, buildRequest, peopleOf, planningFor, readyApp, widgetChoices, widgetTitle, withEdits, withPlanning, type MiniApp, type MiniAppStore, type PageReply } from "@crewbit/shared";
import { useEntries, type CrewbitState } from "@crewbit/shared/react";
import { homeWidgets } from "../../modules/home-widgets";
import { addBirthdays, contactsAvailable } from "../birthdays";
import type { Nav } from "../nav";
import { openTalk } from "../Talk";
import { AppButtons, AppHelpers } from "./AppHelpers";
import { Finder } from "./DayTools";
import { Today } from "./Today";
import { Button, Chip, Field, Icon, IconButton, Input, Press, Row, styles, useTheme, IconText, Glyph } from "../ui";

/** The apps the user's agents built: open, change, keep or delete them. */
export function AppsScreen({ app, nav }: { app: CrewbitState; nav: Nav }) {
  const t = useTheme();
  const [openId, setOpenId] = useState<string | null>(null);
  // Counts requests to add an entry, so a second tap on a widget's + works too.
  const [adding, setAdding] = useState(0);
  const [idea, setIdea] = useState("");
  /** Counts requests to draft the day, from a notification. */
  const [planning, setPlanning] = useState(0);
  useEffect(() => {
    if (nav.intent?.kind === "app") {
      setOpenId(nav.intent.id);
      if (nav.intent.plan) setPlanning((n) => n + 1);
      setAdding((n) => (nav.intent?.kind === "app" && nav.intent.add ? n + 1 : 0));
      nav.clearIntent();
    }
  }, [nav]);

  useEntries(app.appStore);
  const open = app.apps.find((a) => a.id === openId);
  if (open) return <OpenApp key={open.id} mini={open} app={app} store={app.appStore} nav={nav} adding={adding} onBack={() => { setOpenId(null); setAdding(0); }} />;

  const build = (what: string) => {
    const text = buildRequest(what);
    if (!app.activeCrew) return nav.go("crews", { kind: "new-crew", draft: text });
    app.newConversation();
    nav.go("chat", { kind: "draft", text, send: true });
  };
  const buildIdea = () => {
    if (idea.trim()) build(idea);
  };

  const addReady = (x: (typeof APP_IDEAS)[number]) => {
    const made = readyApp(x, app.apps.map((a) => a.name));
    void app.appStore.save(made).then(() => setOpenId(made.id));
  };

  const fromSheet = async () => {
    try {
      const file = await pickSheet();
      if (!file) return;
      const got = await appFromSheet(app.appStore, file.name, file.text);
      setOpenId(got.app.id);
      if (got.left) Alert.alert("Not everything fit", `The first ${got.rows} rows are in ${got.app.name}; ${got.left} are left out.`);
    } catch (err) {
      Alert.alert("Couldn't read it", say(err));
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
      <Finder app={app} nav={nav} onOpen={setOpenId} />
      <Today app={app} nav={nav} onOpen={setOpenId} planning={planning} />
      <Text style={{ color: t.text, fontSize: 24, fontWeight: "600", marginTop: 10 }}>Apps</Text>
      {app.apps.length ? (
        <View style={{ gap: 10 }}>
          {app.apps.map((a) => {
            const n = Object.values(app.appStore.dataOf(a.id).rows).reduce((sum, r) => sum + r.length, 0);
            return (
              <Press key={a.id} onPress={() => setOpenId(a.id)} label={`Open ${a.name}`} style={[styles.card, { flexDirection: "row", alignItems: "center", gap: 14, borderColor: t.border, backgroundColor: t.panel }]}>
                <Glyph icon={a.icon} color={t.text} size={24} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>{a.name}</Text>
                  <Text style={{ color: t.muted, fontSize: 13 }}>{a.tables.length === 0 ? "No stored entries" : `${n} ${n === 1 ? "entry" : "entries"}`}</Text>
                </View>
                <Icon name="next" color={t.muted} size={18} />
              </Press>
            );
          })}
        </View>
      ) : null}
      <Text style={{ color: t.muted, lineHeight: 20 }}>Describe an app and your agents build it, with a place to store its data. Both stay on this device.</Text>
      <Input value={idea} onChangeText={setIdea} placeholder="An app that…" accessibilityLabel="What should the app do?" onSubmitEditing={buildIdea} returnKeyType="go" />
      <Button title="Build" kind="primary" disabled={!idea.trim() || app.running} onPress={buildIdea} />
      <Text style={{ color: t.muted, lineHeight: 20, marginTop: 4 }}>Or add a ready-made one. You and your agents can change it afterwards.</Text>
      <Row>
        {APP_IDEAS.map((x) => (
          <Chip key={x.name} label={`${x.icon} ${x.name}`} onPress={() => addReady(x)} />
        ))}
      </Row>
      <Button title="Make one from a spreadsheet" onPress={() => void fromSheet()} />
    </ScrollView>
  );
}

const say = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** Lets the user pick a CSV file; null when they changed their mind. */
async function pickSheet(): Promise<{ name: string; text: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
  if (res.canceled) return null;
  const { name, uri } = res.assets[0];
  if (/\.(xlsx?|ods|numbers)$/i.test(name)) throw new Error("Save it as CSV first: in Google Sheets, Excel or Numbers, choose Download, Export or Save as, then CSV.");
  const text = await new File(uri).text();
  if (text.includes("\u0000")) throw new Error("This isn't a text file. Save the spreadsheet as CSV first.");
  return { name, text };
}
/** Writes a file to a folder the user picks; on an iPhone they choose where it goes. */
async function saveTo(fileName: string, mime: string, text: string, about: string) {
  try {
    if (Platform.OS === "ios") {
      const file = new File(Paths.cache, fileName);
      file.create({ overwrite: true });
      file.write(text);
      await Share.share({ url: file.uri });
      return;
    }
    const folder = await Directory.pickDirectoryAsync().catch(() => null);
    if (!folder) return;
    folder.createFile(fileName, mime).write(text);
    Alert.alert("Saved", `${fileName} is in the folder you picked. ${about}`);
  } catch (err) {
    Alert.alert("Couldn't save it", say(err));
  }
}

/** Android places the widget itself; on an iPhone only the user can. */
function addToHomeScreen(mini: MiniApp) {
  if (!homeWidgets) return;
  if (Platform.OS === "ios") {
    if (!homeWidgets.available()) return Alert.alert("Widgets aren't available", "They need iOS 17 or later, and the app that installed Crewbit has to keep its app extension. Install Crewbit again and choose to keep it when asked.");
    return Alert.alert(`Put ${mini.name} on your home screen`, `Hold an empty spot on the home screen, tap Edit, then Add Widget, and search for Crewbit. Hold the new widget and tap Edit Widget to choose ${mini.name}.`);
  }
  if (!homeWidgets.pin(mini.id)) Alert.alert(`Put ${mini.name} on your home screen`, `Hold an empty spot on the home screen, tap Widgets, and pick Crewbit. It asks which app to show.`);
}

function OpenApp({ mini, app, store, nav, adding, onBack }: { mini: MiniApp; app: CrewbitState; store: MiniAppStore; nav: Nav; adding: number; onBack: () => void }) {
  const t = useTheme();
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState("");
  const change = (text: string) => nav.go("chat", { kind: "draft", text });
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (editing) setEditing(false);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [editing, onBack]);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 6, paddingVertical: 4, borderBottomWidth: 1, borderColor: t.border }}>
        <IconButton name="back" label="All apps" onPress={onBack} />
        <IconText icon={mini.icon} numberOfLines={1} style={{ color: t.text, fontWeight: "600", fontSize: 17 }} fill>
          {mini.name}
        </IconText>
        {canTalk(mini) ? <IconButton name="mic" label="Talk to your agent" onPress={() => openTalk(mini.id)} /> : null}
        {homeWidgets ? <IconButton name="widget" label="Add to home screen" onPress={() => addToHomeScreen(mini)} /> : null}
        <Button title="Change" onPress={() => change(`Change ${mini.name}: `)} />
        <Button title={editing ? "Close" : "Edit"} onPress={() => setEditing(!editing)} />
      </View>
      {problem && !editing ? (
        <View style={{ margin: 12, padding: 12, gap: 10, borderRadius: 12, backgroundColor: t.warnSoft }}>
          <Text style={{ color: t.text }}>Something in this app went wrong: {problem}</Text>
          <Button title="Ask to fix it" onPress={() => change(`Fix ${mini.name}. It reports this error: ${problem}`)} />
        </View>
      ) : null}
      {!editing && !mini.help?.plain && planningFor(mini) ? (
        <View style={{ margin: 12, marginBottom: 0, padding: 12, gap: 10, borderRadius: 12, backgroundColor: t.panel2 }}>
          <Text style={{ color: t.text, lineHeight: 20 }}>This list can also remind you at a set time and bring tasks back every day, week or month. Your entries stay as they are.</Text>
          <Row>
            <Button title="Add them" kind="primary" onPress={() => void store.save(withPlanning(mini))} />
            <Button title="No thanks" onPress={() => void store.setHelp(mini.id, { ...mini.help, plain: true })} />
          </Row>
        </View>
      ) : null}
      {editing ? <EditApp mini={mini} app={app} store={store} onDone={() => setEditing(false)} onDeleted={onBack} /> : <><AppButtons mini={mini} />{contactsAvailable && mini.tables.some((x) => peopleOf(x)?.birthday) ? <Contacts /> : null}<AppFrame key={mini.updatedAt} mini={mini} store={store} adding={adding} onProblem={setProblem} /></>}
    </View>
  );
}

/** Above a list of people: the birthdays the phone knows already. */
function Contacts() {
  const t = useTheme();
  const [said, setSaid] = useState("");
  const add = async () => {
    try {
      const got = await addBirthdays();
      setSaid(!got ? "Android didn't allow the contacts. You can change that in the phone's Settings → Apps → Crewbit → Permissions." : !got.found ? "There are no birthdays in your contacts." : got.added ? `Added ${got.added}. New ones in your contacts follow by themselves.` : "They are all here already.");
    } catch (err) {
      setSaid(say(err));
    }
  };
  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 10, gap: 6, alignItems: "flex-start" }}>
      <Button title="Add birthdays from my contacts" onPress={() => void add()} />
      {said ? <Text style={{ color: t.muted, fontSize: 13 }}>{said}</Text> : null}
    </View>
  );
}

/** Runs the app's page shut off from the internet and the rest of Crewbit: only messages go in and out. */
function AppFrame({ mini, store, adding, onProblem }: { mini: MiniApp; store: MiniAppStore; adding: number; onProblem: (text: string) => void }) {
  const t = useTheme();
  const ref = useRef<WebView>(null);
  const html = useMemo(() => appPage(mini, store.dataOf(mini.id), { colors: t, dark: t.bg === "#0f1012" }), [mini, store, t]);
  const reply = (r: PageReply) => {
    // As a string inside a script: quotes and line separators escaped.
    const text = JSON.stringify(JSON.stringify(r)).replace(/\u2028|\u2029/g, " ");
    ref.current?.injectJavaScript(`window.__receive&&window.__receive(JSON.parse(${text}));true;`);
  };
  const ready = useRef(false);
  const added = useRef(0);
  const openForm = () => {
    if (!ready.current || adding === added.current) return;
    added.current = adding;
    if (adding) reply({ crewbit: 1, type: "add" });
  };
  useEffect(openForm, [adding]);
  useEffect(() => {
    onProblem("");
    let sent = store.dataOf(mini.id);
    return store.subscribe(() => {
      const data = store.dataOf(mini.id);
      if (data !== sent) reply({ crewbit: 1, type: "data", data: (sent = data) });
    });
  }, [mini.id, store, html]);
  if (Platform.OS === "web") return <Text style={{ color: t.muted, padding: 16 }}>Apps open in the phone app and the web app.</Text>;
  return (
    <WebView
      ref={ref}
      source={{ html }}
      style={{ flex: 1, backgroundColor: t.bg }}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(r) => r.url === "about:blank" || r.url.startsWith("data:text/html")}
      setSupportMultipleWindows={false}
      allowFileAccess={false}
      domStorageEnabled={false}
      incognito
      textZoom={100}
      onMessage={(e) => {
        try {
          void answerPage(store, mini.id, JSON.parse(e.nativeEvent.data), reply, onProblem, () => {
            ready.current = true;
            openForm();
          });
        } catch {
          /* not one of ours */
        }
      }}
    />
  );
}

const PART = { form: "Form", list: "List", total: "Number", chart: "Chart", timer: "Timer", calc: "Calculator", page: "Page" } as const;

function EditApp({ mini, app, store, onDone, onDeleted }: { mini: MiniApp; app: CrewbitState; store: MiniAppStore; onDone: () => void; onDeleted: () => void }) {
  const t = useTheme();
  const [name, setName] = useState(mini.name);
  const [choices, setChoices] = useState(() => widgetChoices(mini));

  const saveFile = async () => {
    const html = appPage(mini, store.dataOf(mini.id), { standalone: true });
    await saveTo(`${mini.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.html`, "text/html", html, "It opens in any browser and holds the entries you have now.");
  };
  const saveSheet = async (table: MiniApp["tables"][number]) => {
    const name = mini.tables.length > 1 ? `${mini.name} ${table.name}` : mini.name;
    await saveTo(`${name.replace(/[^\p{L}\p{N}]+/gu, "-")}.csv`, "text/csv", toCsv(table, store.dataOf(mini.id).rows[table.name] ?? []), "It opens in any spreadsheet app.");
  };
  const readSheetIn = async () => {
    try {
      const file = await pickSheet();
      if (!file) return;
      const got = await addSheet(store, mini.id, file.text);
      Alert.alert(got.added === 1 ? "1 entry added" : `${got.added} entries added`, [got.skipped && `${got.skipped} were here already.`, got.ignored.length && `This app has no place for: ${got.ignored.join(", ")}.`].filter(Boolean).join(" ") || undefined);
    } catch (err) {
      Alert.alert("Couldn't add it", say(err));
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <AppHelpers mini={mini} app={app} store={store} />
      <View style={{ height: 1, backgroundColor: t.border, marginVertical: 22 }} />
      <Field label="Name">
        <Input value={name} maxLength={40} onChangeText={setName} />
      </Field>
      <Text style={{ color: t.text, fontWeight: "600", fontSize: 16, marginBottom: 6 }}>What it shows</Text>
      {choices.map((c, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderTopWidth: 1, borderColor: t.border }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontSize: 15 }}>{widgetTitle(c.widget)}</Text>
            <Text style={{ color: t.muted, fontSize: 12 }}>{PART[c.widget.kind]}</Text>
          </View>
          <Switch accessibilityLabel={widgetTitle(c.widget)} value={c.on} onValueChange={(on) => setChoices(choices.map((x, j) => (j === i ? { ...x, on } : x)))} trackColor={{ true: t.accentFill, false: t.border }} />
        </View>
      ))}
      <View style={{ gap: 10, marginTop: 20 }}>
        <Button
          title="Save"
          kind="primary"
          disabled={!name.trim() || !choices.some((c) => c.on)}
          onPress={() => {
            void store.save(withEdits(mini, { name, widgets: choices.filter((c) => c.on).map((c) => c.widget) }));
            onDone();
          }}
        />
        {mini.previous ? (
          <Button
            title="Undo last change"
            onPress={() => {
              void store.undo(mini.id);
              onDone();
            }}
          />
        ) : null}
        {mini.tables.length ? <Button title="Add entries from a spreadsheet" onPress={() => void readSheetIn()} /> : null}
        {mini.tables.map((x) => <Button key={x.name} title={mini.tables.length > 1 ? `Save ${x.name} as a spreadsheet` : "Save as a spreadsheet"} onPress={() => void saveSheet(x)} />)}
        <Button title="Save as web page" onPress={() => void saveFile()} />
        <Button
          title="Delete"
          kind="danger"
          onPress={() =>
            Alert.alert(`Delete ${mini.name}?`, "Everything stored in it goes too. This can't be undone.", [
              { text: "Keep it", style: "cancel" },
              {
                text: "Delete",
                style: "destructive",
                onPress: () => {
                  void store.remove(mini.id);
                  onDeleted();
                },
              },
            ])
          }
        />
      </View>
    </ScrollView>
  );
}
