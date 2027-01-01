// Work that goes on without the app's screens: chats that keep running while
// the phone is locked, and routines.
//
// On Android a foreground service (modules/background-agents) keeps the app
// awake while any task here is active. Elsewhere tasks run only while the app
// is open.
import { useSyncExternalStore } from "react";
import { AppState, PermissionsAndroid, Platform } from "react-native";
import {
  addToInbox,
  excerpt,
  helperFor,
  leadMinutes,
  missedDue,
  patchRun,
  readRuns,
  runRoutine,
  type Routine,
  type RoutineData,
  type Crew,
} from "@crewbit/shared";
import { readSavedState, type RunWatcher } from "@crewbit/shared/react";
import { backgroundAgents } from "../modules/background-agents";
import { createNativeToolHost, readConnectorState, skills } from "./connectors";
import { appStore } from "./appStore";
import { deviceSync } from "./deviceSync";
import { dayEvents } from "./dayEvents";
import { localRuntime, storage, streamingFetch } from "./runtime";

/** True where agents carry on with the phone locked and routines start by themselves. */
export const runsInBackground = backgroundAgents !== null;

export interface Task {
  id: number;
  title: string;
  status: string;
  routineId?: string;
  stop(): void;
}

let tasks: readonly Task[] = [];
let nextId = 1;
/** Headless tasks now holding the service open. */
let holds = 0;
let idleWaiters: (() => void)[] = [];
const watchers = new Set<() => void>();

function setTasks(next: readonly Task[]) {
  tasks = next;
  const top = tasks[tasks.length - 1];
  if (top) backgroundAgents?.setStatus(top.title, top.status);
  else {
    idleWaiters.forEach((resolve) => resolve());
    idleWaiters = [];
  }
  watchers.forEach((w) => w());
}

/** Keeps the app awake for some work until `end` is called. */
export function begin(title: string, stop: () => void, routineId?: string) {
  const id = nextId++;
  // Only possible while the app is in front (or already held open).
  if (tasks.length === 0 && holds === 0) backgroundAgents?.start();
  setTasks([...tasks, { id, title, status: "Working…", routineId, stop }]);
  return {
    status: (text: string) => {
      if (tasks.some((t) => t.id === id && t.status !== text)) setTasks(tasks.map((t) => (t.id === id ? { ...t, status: text } : t)));
    },
    end: () => setTasks(tasks.filter((t) => t.id !== id)),
  };
}

export function useTasks(): readonly Task[] {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => tasks,
  );
}

backgroundAgents?.addListener("onStop", () => tasks.forEach((t) => t.stop()));

/** Entry point of the Android service; it runs until this resolves. */
export async function backgroundTask(data?: { routineId?: string; dueAt?: number }): Promise<void> {
  holds++;
  try {
    if (data?.routineId?.startsWith("messages:")) {
      // Loaded here, as it needs this file too.
      await (await import("./incoming")).lookNow().catch(() => {});
    } else if (data?.routineId) {
      const state = await readSavedState(storage);
      const routine = state?.routines.find((r) => r.id === data.routineId);
      if (state && routine) await runNow(routine, state, data.dueAt ?? Date.now());
    }
    if (tasks.length > 0) await new Promise<void>((resolve) => idleWaiters.push(resolve));
  } finally {
    holds--;
  }
}

/** True as well where the app doesn't need to ask. */
export const notificationsAllowed = () => !backgroundAgents || Number(Platform.Version) < 33 || backgroundAgents.notificationsAllowed();

/** Notifications are asked for once by chats, and again whenever a routine is saved. */
export async function askForNotifications(): Promise<void> {
  if (notificationsAllowed()) return;
  await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => {});
}
const ASKED_KEY = "crewbit:asked-notifications";
async function askForNotificationsOnce() {
  if (!backgroundAgents || (await storage.getItem(ASKED_KEY))) return;
  await storage.setItem(ASKED_KEY, "1");
  await askForNotifications();
}

/** Keeps something long going while the phone is locked or shows another app. */
export function keepGoing(title: string, stop: () => void) {
  const task = begin(title, stop);
  void askForNotificationsOnce();
  return {
    ...task,
    /** Says so when it's over and the app isn't in front. */
    done(text: string) {
      if (AppState.currentState !== "active") backgroundAgents?.notifyAt(0, title, text, null);
    },
  };
}

/** Keeps chats running in the background and says when the answer is there. */
export const chatWatcher: RunWatcher = {
  start({ title, conversationId, stop }) {
    const task = begin(title, stop);
    void askForNotificationsOnce();
    return {
      status: task.status,
      finish({ reply, stopped }) {
        if (AppState.currentState !== "active" && !stopped) {
          backgroundAgents?.notifyAt(0, title, reply ? excerpt(reply) : "This one didn't finish. Open Thingkin to see why.", conversationId);
        }
        task.end();
      },
    };
  },
};

// ---- routines ---------------------------------------------------------------

/** Called when a report has been added to the inbox. */
let onReport: (() => void) | null = null;
export function setReportListener(fn: (() => void) | null) {
  onReport = fn;
}

/** Runs a routine now; `dueAt` is the report time it's for. Resolves when it's over, also when it failed. */
export async function runNow(routine: Routine, data: RoutineData, dueAt: number): Promise<void> {
  if (tasks.some((t) => t.routineId === routine.id)) return;
  const controller = new AbortController();
  const task = begin(routine.name, () => controller.abort(), routine.id);
  const startedAt = Date.now();
  try {
    // What came in since the last report that was finished.
    const last = (await readRuns(storage))[routine.id];
    const before = last?.conversationId ? last.readTo : undefined;
    await patchRun(storage, routine.id, (r) => ({
      ...r,
      dueAt,
      startedAt,
      finishedAt: undefined,
      error: undefined,
      attempts: r?.dueAt === dueAt ? r.attempts + 1 : 1,
    }));
    const tools = createNativeToolHost(await readConnectorState());
    // What was ticked in a widget counts, and the widgets and reminders get what is added. Loaded here, as it needs this file too.
    if (routine.plan) await (await import("./homeWidgets")).syncHomeWidgets().catch(() => {});
    // And what was changed on the computer, when it's on.
    if (routine.plan) await deviceSync.sync();
    const found = routine.plan && (await foundInMessages(data, Math.max(before ?? 0, startedAt - (before ? 7 : 1) * 864e5)));
    const report = await runRoutine(routine, data, {
      fetch: streamingFetch,
      runOptions: { tools, local: localRuntime, storage, skills },
      ...(routine.plan && { plan: { apps: appStore, events: await dayEvents().catch(() => undefined), tools, ...(found && { found }), readyAt: dueAt, since: Math.max(before ?? 0, startedAt - (before ? 7 : 1) * 864e5) } }),
      signal: controller.signal,
      onStatus: task.status,
    });
    await addToInbox(storage, report);
    const finishedAt = Date.now();
    await patchRun(storage, routine.id, (r) => ({ ...r!, finishedAt, durationMs: finishedAt - startedAt, conversationId: report.id, ...(routine.plan && { readTo: startedAt }) }));
    onReport?.();
    // The widgets follow a moment after the last change; Android may end the app once this is over.
    if (routine.plan) await new Promise((done) => setTimeout(done, 1000));
    // Early reports wait for their time, so nobody is woken before it.
    if (AppState.currentState !== "active" || dueAt > finishedAt) {
      backgroundAgents?.notifyAt(dueAt, `${routine.name} is ready`, excerpt(report.messages[1].text), report.id);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Finished, though without a report: it isn't tried again by itself until the next time.
    await patchRun(storage, routine.id, (r) => ({ ...r!, finishedAt: Date.now(), error: message })).catch(() => {});
    if (!controller.signal.aborted && AppState.currentState !== "active") {
      backgroundAgents?.notifyAt(dueAt, `${routine.name} didn't finish`, message, null);
    }
  } finally {
    task.end();
  }
}

/** When messages are gone through by themselves, a report tells what came of it instead of reading them again. */
async function foundInMessages(data: RoutineData, since: number) {
  const { incoming, lookNow } = await import("./incoming");
  await incoming.ready;
  if (!incoming.get().prefs.on || !helperFor({}, data)) return undefined;
  await lookNow(true).catch(() => {});
  return incoming.get().found.filter((f) => f.at >= since && f.state !== "no").map((f) => ({ title: f.title + (f.state === "waiting" ? ", waiting for your OK on the Today page" : ""), from: f.from }));
}

/** Hands the schedule to Android, so routines start with the app closed. */
export async function scheduleRoutines(routines: Routine[], crews: Crew[]): Promise<void> {
  if (!backgroundAgents) return;
  const runs = await readRuns(storage);
  const looks = await (await import("./incoming")).lookSchedule();
  backgroundAgents.setRoutines(
    JSON.stringify([
      ...looks,
      ...routines
        .filter((r) => r.enabled && r.days.length > 0)
        .map((r) => ({ id: r.id, name: r.name, minutes: r.minutes, days: r.days, lead: leadMinutes(r, runs[r.id], crews.find((c) => c.id === r.crewId)) })),
    ]),
  );
}

/** Runs reports whose time passed while the app couldn't, one after another. */
export async function catchUp(routines: Routine[], data: RoutineData): Promise<void> {
  const runs = await readRuns(storage);
  for (const r of routines) {
    const due = missedDue(r, runs[r.id]);
    if (due) await runNow(r, data, due);
  }
}
