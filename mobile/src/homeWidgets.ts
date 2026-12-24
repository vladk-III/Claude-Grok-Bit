// Keeps the home-screen widgets in step with the apps, both ways.
import { useEffect, useRef } from "react";
import { AppState, Linking } from "react-native";
import { homeApp, readAppLink, storeTaps, type MiniAppStore } from "@crewbit/shared";
import { homeWidgets } from "../modules/home-widgets";
import type { Nav } from "./nav";

/** `store` is null until the app has loaded. */
export function useHomeWidgets(store: MiniAppStore | null, nav: Nav) {
  const go = useRef(nav.go);
  go.current = nav.go;

  // A tap on a widget opens its app.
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      clearTimeout(timer);
      timer = undefined;
      widgets.setApps(store.list().map((a) => homeApp(a, store.dataOf(a.id))));
    };
    // One at a time, or a tap could be stored twice.
    let work: Promise<void> = store.ready;
    const takeTaps = () => {
      work = work
        .then(async () => {
          const done = await storeTaps(store, widgets.taps());
          // The new numbers first, so a ticked row doesn't flicker back.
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
      clearTimeout(timer);
      changed();
      active.remove();
      tapped.remove();
    };
  }, [store]);
}
