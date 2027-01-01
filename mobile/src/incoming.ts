// Finding tasks in new messages by itself: when Thingkin opens, and on Android through the
// day with the app closed. Everything is read on this phone, or by an agent on the user's own network.
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { helperDeps, helperFor, INCOMING, IncomingTasks, lookTimes, type FoundTask } from "@crewbit/shared";
import { readSavedState } from "@crewbit/shared/react";
import { backgroundAgents } from "../modules/background-agents";
import { appStore } from "./appStore";
import { begin } from "./background";
import { createNativeToolHost, readConnectorState } from "./connectors";
import { deviceSync } from "./deviceSync";
import { localRuntime, storage, streamingFetch } from "./runtime";

export const incoming = new IncomingTasks(storage, appStore);
export const useIncoming = () => useSyncExternalStore(incoming.subscribe, incoming.get);

const HALF_HOUR = 30 * 60_000;
export const LOOK = "messages:";
/** For Android's alarms, next to the routines. */
export async function lookSchedule() {
  await incoming.ready;
  return lookTimes(incoming.get().prefs).map((h) => ({ id: LOOK + h, name: "New messages", minutes: h * 60, days: [0, 1, 2, 3, 4, 5, 6], lead: 0 }));
}

/** Whether there is anything to look through. */
export const connected = (available: string[]) => INCOMING.filter((s) => available.includes(s.connector));

/** `force`: the user asked for it; otherwise at most every half hour. Resolves with what was found, or null when it wasn't looked. */
export async function lookNow(force = false, onStatus?: (text: string) => void): Promise<FoundTask[] | null> {
  await incoming.ready;
  const { prefs, checkedAt = 0 } = incoming.get();
  if (!force && (!prefs.on || Date.now() - checkedAt < HALF_HOUR)) return null;
  const tools = createNativeToolHost(await readConnectorState());
  if (!connected(tools.available()).length) return null;
  const data = await readSavedState(storage);
  const agent = data && helperFor({}, data);
  const stop = new AbortController();
  const say = (text: string) => (onStatus?.(text), task.status(text));
  const task = begin("New messages", () => stop.abort());
  try {
    // What was ticked in a widget or on the computer is known first. Loaded here, as it needs this file's neighbours too.
    const { syncHomeWidgets } = await import("./homeWidgets");
    await syncHomeWidgets().catch(() => {});
    await deviceSync.sync().catch(() => {});
    const deps = agent && helperDeps(agent, data, { store: appStore, fetch: streamingFetch, runOptions: { local: localRuntime, storage }, signal: stop.signal, ask: () => Promise.resolve(null), onStatus: say });
    const found = await incoming.look({
      tools,
      onStatus: say,
      ...(deps && { ask: (rules, text) => (stop.signal.aborted ? Promise.reject(new Error("Stopped")) : deps.generate({ system: rules, messages: [{ role: "user", content: text + (deps.noThink ? "\n/no_think" : "") }], maxTokens: 160, temperature: 0.1 })) }),
    });
    if (found.length > 0) {
      await syncHomeWidgets().catch(() => {});
      void deviceSync.sync();
      if (AppState.currentState !== "active") {
        const added = found.filter((f) => f.state === "added").length;
        const n = (k: number) => `${k} new task${k === 1 ? "" : "s"}`;
        backgroundAgents?.notifyAt(0, added ? `${n(added)} from your messages` : `${found.length} possible task${found.length === 1 ? "" : "s"} in your messages`, found.map((f) => f.title).join(" · "), null);
        // The widgets follow a moment after the last change; Android may end the app once this is over.
        await new Promise((done) => setTimeout(done, 1000));
      }
    }
    return found;
  } finally {
    task.end();
  }
}
