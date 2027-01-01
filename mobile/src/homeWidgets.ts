// Keeps the home-screen widgets in step with the apps, both ways.
import { useEffect, useRef } from "react";
import { AppState, Linking, PermissionsAndroid, Platform } from "react-native";
import { dayNotices, readAppLink, remindersIn, clockHere, storeOps, TODAY, todayApp, widgetApp, type DayEvent, type Reminder } from "@crewbit/shared";
import { homeWidgets } from "../modules/home-widgets";
import { appStore as store } from "./appStore";
import { dayEvents } from "./dayEvents";
import type { Nav } from "./nav";
import { openTalk } from "./Talk";

export function useHomeWidgets(loaded: boolean, nav: Nav) {
  const go = useRef(nav.go);
  go.current = nav.go;

  // The name on a widget opens its app; everything else happens in the widget.
  useEffect(() => {
    if (!loaded) return;
    const open = (url: string | null) => {
      const link = readAppLink(url);
      if (!link || (link.id !== TODAY && !store.list().some((a) => a.id === link.id))) return;
      go.current("apps", { kind: "app", id: link.id, add: link.add, plan: link.plan });
      if (link.talk || link.run) openTalk(link.id, link.run);
    };
    void store.ready.then(() => Linking.getInitialURL()).then(open);
    const sub = Linking.addEventListener("url", (e) => open(e.url));
    return () => sub.remove();
  }, [loaded]);

  useEffect(() => {
    if (loaded) void syncHomeWidgets();
  }, [loaded]);
}

// One at a time, or a tap could be stored twice.
let work: Promise<void> = store.ready;
let syncing = false;
store.events = dayEvents;

/** Starts keeping widgets and apps in step, once for all windows. Resolves when what was tapped so far is stored. */
export function syncHomeWidgets(): Promise<void> {
  if (!homeWidgets || syncing) return work;
  syncing = true;
  const widgets = homeWidgets;
  // For agents asked to put an app there; only the phone's owner can place it.
  store.homeScreen = (app) => {
    show();
    if (Platform.OS === "ios") return `iPhones don't let an app place its own widget. Hold an empty spot on the home screen, tap Edit, then Add Widget, pick Thingkin, and choose **${app.name}** by holding the widget and tapping Edit Widget.`;
    let placing = false;
    try {
      placing = widgets.pin(app.id);
    } catch {
      /* not while Thingkin is in the background */
    }
    return placing ? `Your phone asks now whether to add **${app.name}** to the home screen. You can use it right there.` : `Hold an empty spot on the home screen, tap Widgets, and pick Thingkin. It asks which app to show: choose **${app.name}**.`;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let events: DayEvent[] | undefined;
  const show = () => {
    clearTimeout(timer);
    timer = undefined;
    const all = store.list().map((a) => widgetApp(a, store.dataOf(a.id)));
    // An iPhone's widget shows the first one until another is chosen; Android looks in the calendar by itself.
    widgets.setApps(Platform.OS === "ios" ? [...all, todayApp(all, events, Date.now(), store.day)] : [todayApp(all, undefined, Date.now(), store.day), ...all]);
    const tasks = store.list().flatMap((a) => remindersIn(a, store.dataOf(a.id).rows, Date.now()));
    // An iPhone can't look again before it says something, so only what is soon.
    const day = dayNotices(all, events ?? [], store.day, Date.now(), Platform.OS === "ios" ? 2 : 7, clockHere());
    remind([...tasks, ...day].sort((a, b) => a.at - b.at));
  };
  let asked = false;
  let reminding = "";
  const remind = (list: Reminder[]) => {
    const key = JSON.stringify(list);
    if (Platform.OS === "ios" && key !== reminding) widgets.remind(list);
    reminding = key;
    // Android rings by itself, but only when it may show something.
    if (Platform.OS !== "android" || Number(Platform.Version) < 33 || asked || list.length === 0 || AppState.currentState !== "active") return;
    asked = true;
    void PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => {});
  };
  const takeTaps = () => {
    if (Platform.OS === "ios") void dayEvents().then((e) => ((events = e), show())).catch(() => {});
    work = work
      .then(async () => {
        const done = await storeOps(store, widgets.taps());
        // The new numbers first, so what was changed doesn't flicker back.
        show();
        if (done.length) widgets.clearTaps(done);
      })
      .catch((err) => console.warn("Widgets weren't updated:", err));
  };
  takeTaps();
  store.subscribe(() => {
    timer ??= setTimeout(show, 300);
  });
  AppState.addEventListener("change", (s) => {
    if (s === "active") takeTaps();
    else if (timer) show();
  });
  widgets.onTap(takeTaps);
  return work;
}
