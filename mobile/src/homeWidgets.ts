// Keeps the home-screen widgets in step with the apps, both ways.
import { useEffect, useRef } from "react";
import { AppState, Linking, Platform } from "react-native";
import { readAppLink, storeOps, widgetApp, type MiniAppStore } from "@crewbit/shared";
import { homeWidgets } from "../modules/home-widgets";
import type { Nav } from "./nav";

/** `store` is null until the app has loaded. */
export function useHomeWidgets(store: MiniAppStore | null, nav: Nav) {
  const go = useRef(nav.go);
  go.current = nav.go;

  // The name on a widget opens its app; everything else happens in the widget.
  useEffect(() => {
    if (!store) return;
    const open = (url: string | null) => {
      const link = readAppLink(url);
      if (link && store.list().some((a) => a.id === link.id)) go.current("apps", { kind: "app", ...link });
    };
    void store.ready.then(() => Linking.getInitialURL()).then(open);
    const sub = Linking.addEventListener("url", (e) => open(e.url));
    return () => sub.remove();
  }, [store]);

  useEffect(() => {
    if (!store || !homeWidgets) return;
    const widgets = homeWidgets;
    // For agents asked to put an app there; only the phone's owner can place it.
    store.homeScreen = (app) => {
      show();
      if (Platform.OS === "ios") return `iPhones don't let an app place its own widget. Hold an empty spot on the home screen, tap Edit, then Add Widget, pick Crewbit, and choose **${app.name}** by holding the widget and tapping Edit Widget.`;
      let asked = false;
      try {
        asked = widgets.pin(app.id);
      } catch {
        /* not while Crewbit is in the background */
      }
      return asked ? `Your phone asks now whether to add **${app.name}** to the home screen. You can use it right there.` : `Hold an empty spot on the home screen, tap Widgets, and pick Crewbit. It asks which app to show: choose **${app.name}**.`;
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      clearTimeout(timer);
      timer = undefined;
      widgets.setApps(store.list().map((a) => widgetApp(a, store.dataOf(a.id))));
    };
    // One at a time, or a tap could be stored twice.
    let work: Promise<void> = store.ready;
    const takeTaps = () => {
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
    const changed = store.subscribe(() => {
      timer ??= setTimeout(show, 300);
    });
    const active = AppState.addEventListener("change", (s) => {
      if (s === "active") takeTaps();
      else if (timer) show();
    });
    const tapped = widgets.onTap(takeTaps);
    return () => {
      store.homeScreen = undefined;
      clearTimeout(timer);
      changed();
      active.remove();
      tapped.remove();
    };
  }, [store]);
}
