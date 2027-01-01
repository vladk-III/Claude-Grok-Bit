import { pictures } from "./pictures";
import { useEffect, useMemo } from "react";
import { useCrewbit } from "@crewbit/shared/react";
import { ConnectorsProvider, useConnectors } from "./connectors/context";
import { skills } from "./connectors/host";
import { createLocalRuntime } from "./local/runtime";
import { DesktopShell } from "./shells/DesktopShell";
import { MobileShell } from "./shells/MobileShell";
import { appStore, browserFetch, deviceSync, storage } from "./runtime";
import { SimpleShell, Welcome } from "./shells/SimpleShell";
import { useChosenLook, useSimple } from "./look";
import { useIsPhone } from "./useIsPhone";

/** Browsers keep about 5 million characters per website, and the apps need some of it. */
const SYNC = { sync: deviceSync, room: 3_000_000 };

export default function App() {
  return (
    <ConnectorsProvider>
      <Main />
    </ConnectorsProvider>
  );
}

function Main() {
  const { host } = useConnectors();
  const runOptions = useMemo(() => ({ tools: host, local: createLocalRuntime(), skills }), [host]);
  const app = useCrewbit({ storage, fetch: browserFetch, defaultRunMode: "direct", runOptions, pictures, appStore, deviceSync: SYNC });
  const isPhone = useIsPhone();
  const look = useChosenLook();
  const simple = useSimple();
  const { syncNow, github } = app;

  // Pick up changes made on other devices when coming back to this tab.
  useEffect(() => {
    if (!github.enabled) return;
    const onVisible = () => document.visibilityState === "visible" && void syncNow();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [github.enabled, syncNow]);

  // The Thingkin Helper answers on this computer only, so phones' browsers have nothing to sync with.
  useEffect(() => (app.loaded && !isPhone ? deviceSync.watch(10) : undefined), [app.loaded, isPhone]);

  if (!app.loaded) return app.error ? <p className="empty" role="alert">{app.error}</p> : null;
  if (look === null) return <Welcome />;
  if (simple) return <SimpleShell app={app} />;
  // Phones get their own layout: bottom tabs, full-screen chat list, big tap targets.
  return isPhone ? <MobileShell app={app} /> : <DesktopShell app={app} />;
}
