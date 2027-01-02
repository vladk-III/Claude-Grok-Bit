// App state shared by the web and mobile apps: agents, crews, providers,
// conversations, persistence, GitHub sync and running crews.
import { hasKeys, joinKeys, KEYS_KEY, splitKeys } from "./secrets";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { applyRunEvent, runOnServer, type ServerSettings } from "./client";
import { AHEAD } from "./agenda";
import type { FetchLike } from "./engine/adapter";
import type { Approval } from "./connectors";
import { MAX_PICTURES } from "./engine/look";
import { copiesOf, isAtHome } from "./engine/local";
import { contextUse } from "./engine/room";
import { runCrew, type RunOptions } from "./engine/run";
import { DEFAULT_GITHUB, GitHubStore, keepLocalChanges, pull, push, type GitHubSettings, type ShaMap, type SyncData } from "./github";
import { isStepwise } from "./connectors";
import {
  MAX_MEMORIES,
  REVIEW_EVERY,
  freshSuggestions,
  layoutOf,
  looksSecret,
  newMemory,
  noticed,
  parseReview,
  reviewRequest,
  speaksOfSelf,
  staysHome,
  toldToRemember,
  type MemoryAsk,
  type MemorySuggestion,
} from "./memory";
import { DEFAULT_PROVIDERS, PRESET_AGENTS, dropBuiltInCrews, newId, normalizeAgent } from "./presets";
import { addToInbox, progressText, readInbox, removeFromInbox, type Routine } from "./routines";
import { MiniAppStore, type AppData } from "./apps/store";
import { dayExtras, habitsOf, type Extra } from "./apps/also";
import { peopleOf, touched } from "./apps/people";
import { splitTask } from "./apps/steps";
import { boardOf, contacts, type Board, type Contact } from "./board";
import { bringBack, letGo, putBack, removeAll, withVerdict, type Picked, type Staff } from "./team";
import { providerNeedsKey, soloCrew } from "./wizard";
import { todoOf } from "./apps/todo";
import { focusNow, learned, nextUp, type Focus, type NextUp } from "./apps/keep";
import { acceptDraft, clockAt, draftNow, roughly, undoDraft, type DayDraft } from "./apps/schedule";
import { helperDeps, helperFor } from "./apps/talk";
import { weekOf, type Week } from "./week";
import type { DeviceSync, SyncState } from "./sync/engine";
import { stateSource } from "./sync/state";
import { localDate, type MiniApp } from "./apps/spec";
import { detail, nameOf, type Added } from "./apps/tasks";
import { dayLines, type DayEvent, type DayLine } from "./apps/today";
import type { Agent, ChatMessage, Conversation, Crew, Memory, Picture, Provider, RunEvent, RunRequest, FormerAgent } from "./types";

/** localStorage on web, AsyncStorage on mobile. */
export interface KeyValueStorage {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem?(key: string): void | Promise<void>;
}

/** Keeps pictures on this device, apart from the chats: they are too big for the storage above and are never synced. */
export interface PictureStore {
  /** `data`: a JPEG, base64-encoded. */
  put(id: string, data: string): Promise<void>;
  get(id: string): Promise<string | null>;
  /** Something an image element can show; null when the picture isn't on this device. */
  uri(id: string): Promise<string | null>;
  remove(ids: string[]): Promise<void>;
  /** Every picture kept. */
  ids(): Promise<string[]>;
}

/** Pictures per message at most. */
export const MAX_ATTACHED = 4;

/** "direct": call AI providers from this device. "server": go through a Thingkin server. */
export type RunMode = "direct" | "server";

/** Told about each run, so the platform can keep the app alive and show progress. */
export interface RunWatcher {
  /** Called when a run starts; `stop` ends it. */
  start(run: { title: string; conversationId: string; stop(): void }): {
    status(text: string): void;
    /** `reply` is the last answer; empty when it was stopped or failed. */
    finish(result: { reply: string; stopped: boolean }): void;
  };
}

export interface PersistedState {
  agents: Agent[];
  crews: Crew[];
  providers: Provider[];
  conversations: Conversation[];
  activeId: string | null;
  runMode: RunMode;
  server: ServerSettings;
  github: GitHubSettings;
  /** Agents the user let go. They stay on this device, to bring back. */
  former: FormerAgent[];
  /** Built-in agents this device has already been offered (so deleted ones stay deleted). */
  seenPresets?: string[];
  /** Scheduled lookups. They belong to this device and aren't synced. */
  routines: Routine[];
  /** What the user had remembered, for every agent. */
  memories: Memory[];
  /** How often to suggest remembering something, what was turned down, and whether online models may see memories (off unless the user says so). */
  memoryPrefs: { ask: MemoryAsk; skipped: string[]; sinceReview: number; online?: boolean };
}

export interface SyncStatus {
  state: "off" | "syncing" | "ok" | "error";
  message?: string;
  at?: number;
}

const STORAGE_KEY = "crewbit:v1";
const DAMAGED_KEY = "crewbit:v1:damaged";
const SHAS_KEY = "crewbit:github-shas";

const pictureIds = (c: Conversation) => [...c.messages, c.waiting].flatMap((m) => m?.pictures?.map((p) => p.id) ?? []);

function freshConversation(crewId: string, kind: "job" | "chat" = "chat"): Conversation {
  const now = Date.now();
  return { id: newId("chat"), title: "New chat", crewId, messages: [], createdAt: now, updatedAt: now, kind, seen: 0 };
}

// Presets that existed before seenPresets was tracked.
/** A model that runs on the user's own devices. */
type Home = { provider: Provider; model: string };

/** Jobs at the same time, wherever they run: more would only slow one another down and pile up costs. */
const MAX_RUNS = 4;
const ORIGINAL_PRESETS = ["bit", "researcher", "skeptic", "coder", "creative", "judge"];

function load(raw: string, base: PersistedState): PersistedState {
  const saved = JSON.parse(raw) as Partial<PersistedState> & { connection?: { serverUrl?: string; token?: string } };
  // Offer built-ins added since this device last saved, without reviving deleted ones.
  const seen = new Set(saved.seenPresets ?? ORIGINAL_PRESETS);
  const agents = (saved.agents ?? base.agents).map(normalizeAgent);
  for (const a of PRESET_AGENTS) if (!seen.has(a.id) && !agents.some((x) => x.id === a.id)) agents.push(a);
  return {
    ...base,
    ...saved,
    seenPresets: PRESET_AGENTS.map((x) => x.id),
    ...dropBuiltInCrews(saved.crews ?? base.crews, agents, saved.routines ?? base.routines),
    agents,
    providers: saved.providers?.length ? saved.providers : base.providers,
    server: saved.server ?? { url: saved.connection?.serverUrl ?? base.server.url, token: saved.connection?.token ?? "" },
    github: { ...DEFAULT_GITHUB, ...saved.github },
  };
}

const initialState = (runMode: RunMode = "direct", serverUrl = ""): PersistedState => ({
  agents: PRESET_AGENTS,
  crews: [],
  providers: DEFAULT_PROVIDERS,
  former: [],
  conversations: [],
  activeId: null,
  runMode,
  server: { url: serverUrl, token: "" },
  github: DEFAULT_GITHUB,
  routines: [],
  memories: [],
  memoryPrefs: { ask: "often", skipped: [], sinceReview: 0 },
});

/** Everything saved, with the user's keys put back in their places. */
async function readState(storage: KeyValueStorage): Promise<((base: PersistedState) => PersistedState) | null> {
  const raw = await storage.getItem(STORAGE_KEY);
  let keys: string | null = null;
  try {
    keys = await storage.getItem(KEYS_KEY);
    keysUnread.delete(storage);
  } catch {
    keysUnread.add(storage);
  }
  if (!raw) return null;
  try {
    load(raw, initialState());
  } catch {
    // Damaged. What is there stays, under another name, before anything new is saved.
    await storage.setItem(DAMAGED_KEY, raw);
    return null;
  }
  return (base) => joinKeys(load(raw, base), keys);
}
/** Where the keys are there but couldn't be opened this time: not to be replaced by nothing. */
const keysUnread = new WeakSet<KeyValueStorage>();

/** Keys first: chats without their keys could be saved, but not the other way round. */
async function saveState(storage: KeyValueStorage, state: PersistedState) {
  const { open, keys } = splitKeys(state);
  if (keysUnread.has(storage) && !hasKeys(keys)) return storage.setItem(STORAGE_KEY, JSON.stringify(open));
  try {
    if ((await storage.getItem(KEYS_KEY)) !== keys) await storage.setItem(KEYS_KEY, keys);
  } catch {
    // No safe place for them right now; losing them, or the chats, would be worse.
    return storage.setItem(STORAGE_KEY, JSON.stringify(state));
  }
  await storage.setItem(STORAGE_KEY, JSON.stringify(open));
}

/** The saved state, for work done without the app's screens; null if there is none. */
export async function readSavedState(storage: KeyValueStorage): Promise<PersistedState | null> {
  return (await readState(storage))?.(initialState()) ?? null;
}

/** Whether these agents may be told what the user had remembered. */
const mayKnow = (s: PersistedState, agents: Agent[]) =>
  !!s.memoryPrefs.online || staysHome(agents, s.providers, s.runMode === "server" ? s.server.url : undefined);

/** An action an agent wants to take, waiting for the user's answer. */
export interface PendingApproval extends Approval {
  id: string;
  agentName: string;
  conversationId: string;
}
export type ApprovalAnswer = "allow" | "allow-chat" | "deny";

export function useCrewbit(options: {
  storage: KeyValueStorage;
  fetch: FetchLike;
  defaultRunMode?: RunMode;
  defaultServerUrl?: string;
  /** Connector tools and on-device models this platform offers. */
  runOptions?: RunOptions;
  watcher?: RunWatcher;
  pictures?: PictureStore;
  /** The apps agents built, when something besides this screen works with them too. */
  appStore?: MiniAppStore;
  /** Keeps this device in step with the user's others; `room`: how many characters of chats fit here. */
  deviceSync?: { sync: DeviceSync; room: number };
}) {
  const { storage, fetch: fetchImpl } = options;
  const [appStore] = useState(() => options.appStore ?? new MiniAppStore(storage));
  const apps = useSyncExternalStore(appStore.subscribe, appStore.list, appStore.list);
  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<PersistedState>(() => initialState(options.defaultRunMode, options.defaultServerUrl));
  const [runningIds, setRunningIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sync, setSync] = useState<SyncStatus>({ state: "off" });
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const answersRef = useRef(new Map<string, { chat: string; answer(ok: boolean): void }>());
  /** Kinds of action allowed for the rest of a chat, until the app is closed. */
  const allowedRef = useRef(new Set<string>());
  const answerApproval = useCallback((id: string, answer: ApprovalAnswer) => {
    setApprovals((list) => {
      const a = list.find((x) => x.id === id);
      if (a?.kind && answer === "allow-chat") allowedRef.current.add(`${a.conversationId}|${a.kind}`);
      return list.filter((x) => x.id !== id);
    });
    answersRef.current.get(id)?.answer(answer !== "deny");
    answersRef.current.delete(id);
  }, []);
  /** The chats agents are writing in, known at once, unlike runningIds; and the models each uses on the user's own devices. */
  const runsRef = useRef(new Map<string, { controller: AbortController; home: Home[] }>());
  /** What starts when there's room, in order. */
  const queueRef = useRef<{ conv: Conversation; crew: Crew }[]>([]);
  const [queue, setQueue] = useState<string[]>([]);
  const pictureStore = options.pictures;
  /** Pictures waiting to be sent with the next message. */
  const [attached, setAttached] = useState<Picture[]>([]);
  const attachedRef = useRef(attached);
  attachedRef.current = attached;
  /** Things to maybe remember, waiting for a yes or no. */
  const [suggestions, setSuggestions] = useState<(MemorySuggestion & { conversationId: string })[]>([]);
  /** Just remembered because the user said so; can be undone. */
  const [remembered, setRemembered] = useState<Memory | null>(null);
  const reviewRef = useRef<{ stop(): void; done: Promise<void> } | null>(null);
  const runOptionsRef = useRef(options.runOptions);
  runOptionsRef.current = options.runOptions;
  const watcherRef = useRef(options.watcher);
  watcherRef.current = options.watcher;
  /** False once the screens are gone; a run may still be going then. */
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  /** Synced changes in our state, waiting to be stored. */
  const storedRef = useRef<{ done(): void; failed(err: Error): void }[]>([]);
  /** Inbox chats now in our state, to clear from the inbox once that is saved. */
  const receivedRef = useRef<string[]>([]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const stateReadRef = useRef(false);
  const shasRef = useRef<ShaMap>({});
  const syncChain = useRef<Promise<unknown>>(Promise.resolve());

  // ---- persistence --------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const saved = await readState(storage);
        stateReadRef.current = true;
        if (saved && !cancelled) {
          setState(saved);
          // Pictures whose chat is gone, or that were never sent.
          if (pictureStore) {
            const chats = [...saved(initialState()).conversations, ...(await readInbox(storage))];
            const used = new Set(chats.flatMap(pictureIds));
            const old = (await pictureStore.ids()).filter((id) => !used.has(id) && !attachedRef.current.some((p) => p.id === id));
            if (old.length > 0) await pictureStore.remove(old);
          }
        }
        const shas = await storage.getItem(SHAS_KEY);
        if (shas) shasRef.current = JSON.parse(shas) as ShaMap;
      } catch {
        // Couldn't be read: saving now would put an empty app over the user's chats.
        if (!stateReadRef.current) {
          if (!cancelled) setError("Your chats couldn't be opened, so nothing will be saved for now. Close Thingkin completely and open it again.");
          return;
        }
      }
      if (!cancelled) setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [storage, pictureStore]);

  // Save (debounced, so streaming tokens don't hammer storage).
  useEffect(() => {
    if (!loaded) return;
    // Those whose change is in this state; later ones wait for the next.
    const waiting = [...storedRef.current];
    const t = setTimeout(async () => {
      const received = receivedRef.current.filter((id) => state.conversations.some((c) => c.id === id));
      storedRef.current = storedRef.current.filter((w) => !waiting.includes(w));
      try {
        await saveState(storage, state);
        waiting.forEach((w) => w.done());
        if (received.length > 0) {
          await removeFromInbox(storage, received);
          receivedRef.current = receivedRef.current.filter((id) => !received.includes(id));
        }
      } catch {
        /* storage full or unavailable */
        waiting.forEach((w) => w.failed(new Error("This device's storage is full.")));
      }
    }, 400);
    return () => clearTimeout(t);
  }, [state, loaded, storage]);

  // ---- syncing with the user's other devices -------------------------------

  const deviceSync = options.deviceSync?.sync;
  const room = options.deviceSync?.room ?? 0;
  useEffect(() => {
    if (!loaded || !deviceSync) return;
    return deviceSync.attach(
      stateSource({
        get: () => stateRef.current,
        set: (change) =>
          new Promise<void>((done, failed) => {
            storedRef.current.push({ done, failed });
            setState((s) => {
              const next = change(s);
              return { ...next, activeId: next.conversations.some((c) => c.id === s.activeId) ? s.activeId : null };
            });
          }),
        memories: () => deviceSync.sharesMemories,
        busy: (id) => runsRef.current.has(id),
        room,
      }),
    );
  }, [loaded, deviceSync, room]);
  useEffect(() => {
    if (loaded && !runningIds.length) deviceSync?.changed();
  }, [loaded, runningIds, deviceSync, state.agents, state.crews, state.providers, state.conversations, state.memories]);

  // ---- GitHub sync --------------------------------------------------------

  const syncData = (s: PersistedState): SyncData => ({
    agents: s.agents,
    crews: s.crews,
    providers: s.providers,
    conversations: s.conversations,
    memories: s.memories,
  });

  /** Run a sync job after any job already in flight; jobs never overlap. */
  const enqueue = useCallback(
    (job: (store: GitHubStore) => Promise<void>) => {
      const gh = stateRef.current.github;
      if (!gh.enabled || !gh.repo || !gh.token) return Promise.resolve();
      const run = async () => {
        setSync({ state: "syncing" });
        try {
          await job(new GitHubStore(gh, fetchImpl, shasRef.current));
          setSync({ state: "ok", at: Date.now() });
        } catch (err) {
          setSync({ state: "error", message: err instanceof Error ? err.message : String(err), at: Date.now() });
        }
        try {
          await storage.setItem(SHAS_KEY, JSON.stringify(shasRef.current));
        } catch {
          /* ignore */
        }
      };
      const next = syncChain.current.then(run, run);
      syncChain.current = next;
      return next;
    },
    [fetchImpl, storage],
  );

  /** Pull changes from GitHub, then push local changes. */
  const syncNow = useCallback(
    () =>
      enqueue(async (store) => {
        const before = syncData(stateRef.current);
        const pulled = await pull(store, before);
        // The user, or an agent, may have gone on writing in the meantime.
        const merge = (s: PersistedState) => {
          const data = keepLocalChanges(before, syncData(s), pulled);
          // A device with an older version may still have the built-in crews there.
          return { ...s, ...data, ...dropBuiltInCrews(data.crews, data.agents, s.routines) };
        };
        const merged = syncData(merge(stateRef.current));
        setState((s) => {
          const next = merge(s);
          return { ...next, activeId: next.conversations.some((c) => c.id === s.activeId) ? s.activeId : null };
        });
        await push(store, merged);
      }),
    [enqueue],
  );

  // Pull once on start and whenever sync settings change.
  const ghKey = `${state.github.enabled}|${state.github.repo}|${state.github.token}|${state.github.folder}`;
  useEffect(() => {
    if (!loaded) return;
    if (!state.github.enabled) {
      setSync({ state: "off" });
      return;
    }
    void syncNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, ghKey]);

  // Push local changes a moment after they happen (not mid-run).
  useEffect(() => {
    if (!loaded || runningIds.length || !state.github.enabled) return;
    const t = setTimeout(() => void enqueue((store) => push(store, syncData(stateRef.current)).then(() => {})), 2500);
    return () => clearTimeout(t);
  }, [loaded, runningIds, state.agents, state.crews, state.providers, state.conversations, state.github.enabled, enqueue]);

  // ---- conversations & runs -----------------------------------------------

  const active = useMemo(
    () => state.conversations.find((c) => c.id === state.activeId) ?? null,
    [state.conversations, state.activeId],
  );
  const activeCrew = useMemo(
    () => state.crews.find((c) => c.id === active?.crewId) ?? state.crews[0] ?? null,
    [state.crews, active],
  );

  const patchConversation = useCallback((id: string, fn: (c: Conversation) => Conversation) => {
    setState((s) => ({ ...s, conversations: s.conversations.map((c) => (c.id === id ? fn(c) : c)) }));
  }, []);

  const newConversation = useCallback(
    (crewId?: string) => {
      const conv = freshConversation(crewId ?? activeCrew?.id ?? state.crews[0]?.id ?? "");
      setState((s) => ({ ...s, conversations: [conv, ...s.conversations], activeId: conv.id }));
      return conv.id;
    },
    [activeCrew, state.crews],
  );

  /** Adds chats that were finished without the screens (routines). */
  const receiveInbox = useCallback(async () => {
    const waiting = (await readInbox(storage)).filter((c) => !receivedRef.current.includes(c.id));
    if (waiting.length === 0) return;
    receivedRef.current.push(...waiting.map((c) => c.id));
    setState((s) => {
      const byId = new Map(s.conversations.map((c) => [c.id, c]));
      for (const c of waiting) byId.set(c.id, { ...c, kind: c.kind ?? "job", seen: c.seen ?? 0 });
      return { ...s, conversations: [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt) };
    });
  }, [storage]);
  useEffect(() => {
    if (loaded) void receiveInbox();
  }, [loaded, receiveInbox]);

  // ---- memory --------------------------------------------------------------

  const suggest = useCallback((found: Omit<MemorySuggestion, "id">[], conversationId: string) => {
    const s = stateRef.current;
    if (s.memoryPrefs.ask === "off" || s.memories.length >= MAX_MEMORIES) return;
    setSuggestions((list) => {
      const others = list.map((x) => x.text);
      const fresh = freshSuggestions(found, s.memories, [...s.memoryPrefs.skipped, ...others]);
      return [...list, ...fresh.map((x) => ({ ...x, conversationId }))].slice(0, 3);
    });
  }, []);

  /** After a reply: notice what may be worth keeping, and now and then let the agent's model look. */
  const lookForMemories = useCallback(
    (conv: { id: string; messages: ChatMessage[] }, agent: Agent | undefined) => {
      const s = stateRef.current;
      const { ask, sinceReview } = s.memoryPrefs;
      if (ask === "off") return;
      const earlier = s.conversations
        .flatMap((c) => c.messages.filter((m) => m.role === "user").map((m) => m.text))
        .slice(-300);
      const lastText = conv.messages.filter((m) => m.role === "user").pop()?.text;
      const own = earlier.lastIndexOf(lastText ?? "");
      suggest(noticed(conv.messages, earlier.filter((_, i) => i !== own), ask), conv.id);

      const since = sinceReview + 1;
      const due = !!agent && mayKnow(s, [agent]) && since >= REVIEW_EVERY[ask] && speaksOfSelf(conv.messages, since);
      setState((x) => ({ ...x, memoryPrefs: { ...x.memoryPrefs, sinceReview: due ? 0 : since } }));
      if (!due) return;
      const controller = new AbortController();
      const request = reviewRequest(agent, s.providers, conv.messages, s.memories);
      const strict = isStepwise(request.providers[0]);
      let answer: ChatMessage[] = [];
      const onEvent = (e: RunEvent) => void (answer = applyRunEvent(answer, e));
      const run =
        s.runMode === "server"
          ? runOnServer(fetchImpl, s.server, request, onEvent, controller.signal)
          : runCrew(request, onEvent, controller.signal, fetchImpl, { local: runOptionsRef.current?.local });
      const done = run
        .then(() => {
          if (!controller.signal.aborted) suggest(parseReview(answer[0]?.text ?? "", conv.messages, strict), conv.id);
        })
        .catch(() => {}); // only a suggestion: nothing to tell the user
      reviewRef.current = { stop: () => controller.abort(), done };
    },
    [fetchImpl, suggest],
  );

  const keepLayout = useCallback((messageId: string) => {
    const conv = stateRef.current.conversations.find((c) => c.messages.some((m) => m.id === messageId));
    const layout = conv && layoutOf(conv.messages, messageId);
    if (!layout) return;
    const memory = newMemory(layout);
    setState((s) => ({ ...s, memories: [...s.memories, memory] }));
    setRemembered(memory);
  }, []);

  const stop = useCallback((chatId: string) => runsRef.current.get(chatId)?.controller.abort(), []);

  /** Adds a picture (JPEG, base64) to the next message. */
  const attach = useCallback(
    async (picture: { data: string; width: number; height: number }) => {
      if (!pictureStore) return;
      if (attachedRef.current.length >= MAX_ATTACHED) {
        setError(`You can send up to ${MAX_ATTACHED} pictures with a message.`);
        return;
      }
      const it: Picture = { id: newId("pic"), width: picture.width, height: picture.height };
      attachedRef.current = [...attachedRef.current, it];
      try {
        await pictureStore.put(it.id, picture.data);
        setAttached((list) => [...list, it]);
      } catch {
        attachedRef.current = attachedRef.current.filter((p) => p.id !== it.id);
        setError("The picture couldn't be saved on this device. Is its storage full?");
      }
    },
    [pictureStore],
  );
  const detach = useCallback(
    (id: string) => {
      setAttached((list) => list.filter((p) => p.id !== id));
      void pictureStore?.remove([id]).catch(() => {});
    },
    [pictureStore],
  );

  /** The models a crew uses on the user's own devices. */
  const homeModels = (crew: Crew): Home[] => {
    const s = stateRef.current;
    if (s.runMode === "server") return [];
    const mine = s.agents.filter((a) => crew.agentIds.includes(a.id) || crew.synthesizerId === a.id);
    return mine.flatMap((a) => {
      const provider = s.providers.find((p) => p.id === a.provider);
      return provider && isAtHome(provider) ? [{ provider, model: a.model }] : [];
    });
  };
  const atHome = () => [...runsRef.current.values()].filter((r) => r.home.length > 0).length;
  /** Room right now, without having to look for other devices. */
  const roomNow = (home: Home[]) => runsRef.current.size < MAX_RUNS && (home.length === 0 || atHome() === 0);
  const startNext = (i: number) => {
    const [next] = queueRef.current.splice(i, 1);
    setQueue(queueRef.current.map((q) => q.conv.id));
    const s = stateRef.current;
    const w = next.conv.waiting!;
    void deliverRef.current({ ...next.conv, ...s.conversations.find((c) => c.id === next.conv.id) }, s.crews.find((c) => c.id === next.crew.id) ?? next.crew, w.text, w.pictures ?? [], true);
  };
  /** Starts what can start: online agents at once, ones at home as long as a device is free. */
  const startWhatFits = () => {
    for (let i = 0, home = false; i < queueRef.current.length; ) {
      const models = homeModels(queueRef.current[i].crew);
      if (roomNow(models) && !(home && models.length)) startNext(i);
      else {
        home ||= models.length > 0;
        i++;
      }
    }
  };
  const lookingRef = useRef(false);
  /** The same, after asking how many of the user's devices can take the next one. */
  const lookForRoom = async () => {
    if (lookingRef.current) return;
    lookingRef.current = true;
    try {
      for (;;) {
        const next = queueRef.current.find((q) => homeModels(q.crew).length > 0);
        if (!next || runsRef.current.size >= MAX_RUNS) return;
        const { provider, model } = homeModels(next.crew)[0];
        const copies = await copiesOf(provider, model, runOptionsRef.current?.local);
        const i = queueRef.current.indexOf(next);
        if (i < 0) continue;
        if (runsRef.current.size >= MAX_RUNS || atHome() >= copies) return;
        startNext(i);
      }
    } finally {
      lookingRef.current = false;
    }
  };
  const lookRef = useRef(lookForRoom);
  lookRef.current = lookForRoom;
  // A helper may come back while something waits.
  useEffect(() => {
    if (!queue.length) return;
    const id = setInterval(() => void lookRef.current(), 20_000);
    return () => clearInterval(id);
  }, [queue.length]);

  /** Sends what is written to a chat's crew; without room for it (`now` says there is), it waits for its turn. */
  const deliver = useCallback(
    async (conv: Conversation, crew: Crew, text: string, pictures: Picture[], now = false) => {
      const s = stateRef.current;
      const trimmed = text.trim() || (pictures.length > 1 ? "What do you see in these pictures?" : pictures.length > 0 ? "What do you see in this picture?" : "");
      if (!trimmed || runsRef.current.has(conv.id)) return;
      setError(null);
      const home = homeModels(crew);
      if (!now && (!roomNow(home) || (home.length > 0 && queueRef.current.some((q) => homeModels(q.crew).length > 0)))) {
        const waiting = { text: trimmed, ...(pictures.length > 0 && { pictures }) };
        const title = conv.messages.length === 0 ? trimmed.slice(0, 60) : conv.title;
        queueRef.current = [...queueRef.current.filter((q) => q.conv.id !== conv.id), { conv: { ...conv, title, waiting }, crew }];
        setQueue(queueRef.current.map((q) => q.conv.id));
        patchConversation(conv.id, (c) => ({ ...c, waiting, title, away: false, updatedAt: Date.now() }));
        void lookRef.current();
        return;
      }
      const controller = new AbortController();
      runsRef.current.set(conv.id, { controller, home });

      // "Remember that…" is kept right away, so this very answer knows it too.
      const told = toldToRemember(trimmed);
      const memory = told && !looksSecret(told.text) ? newMemory(told) : null;
      setRemembered(memory);
      if (memory) setState((x) => ({ ...x, memories: [...x.memories, memory] }));
      const memories = memory ? [...s.memories, memory] : s.memories;

      const userMsg: ChatMessage = { id: newId("msg"), role: "user", text: trimmed, ...(pictures.length > 0 && { pictures }), createdAt: Date.now() };
      const history = [...conv.messages, userMsg];
      const convId = conv.id;
      patchConversation(convId, (c) => ({
        ...c,
        messages: history,
        title: c.messages.length === 0 ? trimmed.slice(0, 60) : c.title,
        updatedAt: Date.now(),
        seen: history.length,
        away: false,
        waiting: undefined,
      }));

      const needed = new Set([...crew.agentIds, ...(crew.synthesizerId ? [crew.synthesizerId] : [])]);
      const agents = s.agents.filter((a) => needed.has(a.id));
      const friends = s.runMode === "server" ? [] : s.agents.filter((a) => !needed.has(a.id) && !providerNeedsKey(s.providers.find((p) => p.id === a.provider)));
      const usedProviders = new Set([...agents, ...friends].map((a) => a.provider));
      const request: RunRequest = {
        // What the user thinks of them is nobody else's business.
        agents: agents.map(({ record: _r, spared: _s, ...a }) => a),
        ...(friends.length > 0 && { friends: friends.map(({ record: _r, spared: _s, ...a }) => a) }),
        providers: s.providers.filter((p) => usedProviders.has(p.id)),
        crew: {
          agentIds: crew.agentIds.filter((id) => agents.some((a) => a.id === id)),
          mode: crew.mode,
          rounds: crew.rounds,
          depth: crew.depth,
          hours: crew.hours,
          synthesizerId: agents.some((a) => a.id === crew.synthesizerId) ? crew.synthesizerId : undefined,
        },
        history,
        ...(memories.length > 0 && mayKnow(s, agents) && { memories: memories.slice(-200) }),
      };
      const title = conv.messages.length === 0 ? trimmed.slice(0, 60) : conv.title;
      let messages = history;
      let agentName = "";
      const onEvent = (event: RunEvent) => {
        if (event.type === "error" && !event.turnId) setError(event.message);
        messages = applyRunEvent(messages, event);
        if (event.type === "turn_start") agentName = event.agentName;
        const progress = progressText(event, agentName);
        if (progress) watched?.status(progress);
        patchConversation(convId, (c) => ({ ...c, messages: applyRunEvent(c.messages, event), updatedAt: Date.now() }));
      };

      setRunningIds([...runsRef.current.keys()]);
      const watched = watcherRef.current?.start({ title, conversationId: convId, stop: () => controller.abort() });
      try {
        // An on-device model can only do one thing at a time.
        if (reviewRef.current) {
          reviewRef.current.stop();
          await reviewRef.current.done;
          reviewRef.current = null;
        }
        const recent = history.flatMap((m) => m.pictures ?? []).slice(-MAX_PICTURES);
        if (pictureStore && recent.length > 0) {
          request.pictures = {};
          for (const p of recent) {
            const data = await pictureStore.get(p.id).catch(() => null);
            if (data) request.pictures[p.id] = data;
          }
        }
        appStore.kept = () => ({ chats: stateRef.current.conversations, memories: stateRef.current.memories ?? [], except: [...runsRef.current.keys()] });
        if (s.runMode === "server") {
          await runOnServer(fetchImpl, s.server, request, onEvent, controller.signal);
        } else {
          await runCrew(request, onEvent, controller.signal, fetchImpl, {
            ...runOptionsRef.current,
            apps: appStore,
            storage,
            confirm: (a) => {
              if (a.kind && allowedRef.current.has(`${convId}|${a.kind}`)) return Promise.resolve(true);
              const id = newId("ok");
              setApprovals((list) => [...list, { ...a, id, conversationId: convId }]);
              return new Promise((resolve) => answersRef.current.set(id, { chat: convId, answer: resolve }));
            },
          });
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      } finally {
        runsRef.current.delete(convId);
        setRunningIds([...runsRef.current.keys()]);
        // Stopped while a question was open: the answer is no.
        for (const [id, a] of answersRef.current) {
          if (a.chat !== convId) continue;
          a.answer(false);
          answersRef.current.delete(id);
        }
        setApprovals((list) => list.filter((a) => a.conversationId !== convId));
        // Save before finishing: with the phone locked, the timer of the usual
        // save stands still once no agents work.
        const updatedAt = Date.now();
        try {
          if (mountedRef.current) {
            const now = stateRef.current;
            const conversations = now.conversations.map((c) => (c.id === convId ? { ...c, messages, updatedAt } : c));
            await saveState(storage, { ...now, conversations });
          } else {
            // The app was swiped away meanwhile: leave the chat for when it's opened again.
            await addToInbox(storage, { ...conv, title, messages, updatedAt, seen: history.length, waiting: undefined });
          }
        } catch {
          /* storage full or unavailable */
        }
        // The next one begins before this one counts as finished, or a locked phone would end the work in between.
        startWhatFits();
        void lookRef.current();
        const reply = messages.slice(history.length).filter((m) => m.text.trim()).pop()?.text ?? "";
        watched?.finish({ reply, stopped: controller.signal.aborted });
        if (reply && !controller.signal.aborted && mountedRef.current) {
          lookForMemories({ id: convId, messages }, agents.find((a) => a.id === (crew.synthesizerId ?? crew.agentIds[0])) ?? agents[0]);
        }
      }
    },
    [appStore, fetchImpl, lookForMemories, patchConversation, pictureStore, storage],
  );
  const deliverRef = useRef(deliver);
  deliverRef.current = deliver;

  const takeAttached = () => {
    const pictures = attachedRef.current;
    attachedRef.current = [];
    setAttached([]);
    return pictures;
  };

  /** Writes in the open chat. */
  const send = useCallback(
    async (text: string) => {
      const s = stateRef.current;
      if ((!text.trim() && attachedRef.current.length === 0) || (s.activeId && runsRef.current.has(s.activeId))) return;
      let conv = s.conversations.find((c) => c.id === s.activeId) ?? null;
      const crew = s.crews.find((c) => c.id === conv?.crewId) ?? activeCrew;
      if (!crew) {
        setError("Set up a Kin first, so someone can answer.");
        return;
      }
      if (!conv) {
        const created = freshConversation(crew.id);
        conv = created;
        setState((x) => ({ ...x, conversations: [created, ...x.conversations], activeId: created.id }));
      }
      await deliver(conv, crew, text, takeAttached());
    },
    [activeCrew, deliver],
  );

  /** The crew behind an agent or crew someone picked; an agent's own is made when it has none yet. */
  const crewFor = useCallback((who: Pick<Contact, "agent" | "crew">): Crew => {
    if (who.crew) return who.crew;
    const { crew, isNew } = soloCrew(who.agent!, stateRef.current.crews, newId("crew"));
    if (isNew) {
      stateRef.current = { ...stateRef.current, crews: [...stateRef.current.crews, crew] };
      setState((s) => ({ ...s, crews: s.crews.some((c) => c.id === crew.id) ? s.crews : [...s.crews, crew] }));
    }
    return crew;
  }, []);

  /** Gives someone a job for the board. Resolves when it is over, or in line. */
  const startJob = useCallback(
    (who: Pick<Contact, "agent" | "crew">, text: string) => {
      const crew = crewFor(who);
      const conv = freshConversation(crew.id, "job");
      setState((s) => ({ ...s, conversations: [conv, ...s.conversations] }));
      return deliver(conv, crew, text, []);
    },
    [crewFor, deliver],
  );
  /** Opens an empty chat with someone. */
  const chatWith = useCallback(
    (who: Pick<Contact, "agent" | "crew">) => {
      const conv = freshConversation(crewFor(who).id);
      setState((s) => ({ ...s, conversations: [conv, ...s.conversations.filter((c) => c.messages.length > 0 || c.waiting)], activeId: conv.id }));
      return conv.id;
    },
    [crewFor],
  );
  /** Starts what was left waiting when the app was closed. */
  const startWaiting = useCallback(
    (id: string) => {
      const s = stateRef.current;
      const conv = s.conversations.find((c) => c.id === id);
      const crew = s.crews.find((c) => c.id === conv?.crewId) ?? s.crews[0];
      if (conv?.waiting && crew) void deliver(conv, crew, conv.waiting.text, conv.waiting.pictures ?? []);
    },
    [deliver],
  );

  /** Marks a chat as read. */
  const see = useCallback(
    (id: string) => {
      const c = stateRef.current.conversations.find((x) => x.id === id);
      if (c && c.seen !== c.messages.length) patchConversation(id, (x) => ({ ...x, seen: x.messages.length }));
    },
    [patchConversation],
  );

  const board: Board = useMemo(
    () => boardOf({ conversations: state.conversations, crews: state.crews, agents: state.agents, runningIds, queue, approvals }),
    [state.conversations, state.crews, state.agents, runningIds, queue, approvals],
  );
  const people = useMemo(() => contacts({ agents: state.agents, crews: state.crews }), [state.agents, state.crews]);

  // How full the open chat is.
  const context = useMemo(() => {
    if (!activeCrew) return null;
    const agents = state.agents.filter((a) => activeCrew.agentIds.includes(a.id) || a.id === activeCrew.synthesizerId);
    return contextUse({
      agents,
      mode: activeCrew.mode,
      providers: state.providers,
      local: options.runOptions?.local,
      messages: active?.messages ?? [],
      memories: mayKnow(state, agents) ? state.memories : undefined,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.messages, activeCrew, state.agents, state.providers, state.memories, state.memoryPrefs.online, state.runMode, options.runOptions]);

  const upsert = <T extends { id: string }>(list: T[], item: T) =>
    list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];

  return {
    loaded,
    agents: state.agents,
    crews: state.crews,
    providers: state.providers,
    conversations: state.conversations,
    routines: state.routines,
    receiveInbox,
    runMode: state.runMode,
    server: state.server,
    github: state.github,
    active,
    activeCrew,
    /** The chats agents are writing in. */
    runningIds,
    /** Chats whose turn comes next. */
    queue,
    board,
    /** Everyone to talk to. */
    people,
    startJob,
    chatWith,
    startWaiting,
    /** Takes something out of the line: a new job goes away, a message in a chat goes unsent. */
    cancelWaiting: (id: string) => {
      queueRef.current = queueRef.current.filter((q) => q.conv.id !== id);
      setQueue(queueRef.current.map((q) => q.conv.id));
      setState((s) => ({ ...s, conversations: s.conversations.flatMap((c) => (c.id !== id ? [c] : c.messages.length ? [{ ...c, waiting: undefined }] : [])) }));
    },
    see,
    /** Takes a job off the board; it stays among the chats. */
    putAway: (id: string) => patchConversation(id, (c) => ({ ...c, away: true, seen: c.messages.length })),
    /** The user's opinion of an answer; null takes it back. */
    rate: (chatId: string, messageId: string, good: boolean | null, why?: string) =>
      setState((s) => {
        const chat = s.conversations.find((c) => c.id === chatId);
        const message = chat?.messages.find((m) => m.id === messageId);
        if (!chat || !message) return s;
        const verdict = good === null ? null : { at: message.createdAt, good, crew: chat.crewId, ...(why && { why }) };
        return {
          ...s,
          conversations: s.conversations.map((c) => (c === chat ? { ...c, messages: c.messages.map((m) => (m === message ? { ...m, rating: good === null ? undefined : good ? ("good" as const) : ("bad" as const) } : m)) } : c)),
          agents: s.agents.map((a) => (a.id === message.agentId ? withVerdict(a, messageId, verdict) : a)),
        };
      }),
    former: state.former,
    letGo: (id: string, next?: Agent) => setState((s) => letGo(s, id, next)),
    /** Deletes Things and Kins at once; `putBack` with the team from before undoes it. */
    removeAll: (ids: Picked) => setState((s) => removeAll(s, ids)),
    putBack: (was: Staff, ids: Picked) => setState((s) => putBack(s, was, ids)),
    bringBack: (id: string) => setState((s) => bringBack(s, id)),
    /** Removes a former agent for good. */
    forget: (id: string) => setState((s) => ({ ...s, former: s.former.filter((f) => f.id !== id) })),
    /** Earlier answers no longer count against it. */
    spare: (id: string) => setState((s) => ({ ...s, agents: s.agents.map((a) => (a.id === id ? { ...a, spared: Date.now() } : a)) })),
    error,
    /** Actions waiting for the user's OK, oldest first. */
    approvals,
    answerApproval,
    /** Has an agent on the user's own devices read something for the app; null when there is none. */
    homeReader: (signal: AbortSignal, onStatus?: (text: string) => void) => {
      const s = stateRef.current;
      const agent = helperFor({}, s);
      if (!agent) return null;
      const deps = helperDeps(agent, s, { store: appStore, fetch: fetchImpl, runOptions: { ...runOptionsRef.current, storage }, signal, ask: () => Promise.resolve(null), onStatus });
      return { agent, ask: (rules: string, text: string) => deps.generate({ system: rules, messages: [{ role: "user", content: text + (deps.noThink ? "\n/no_think" : "") }], maxTokens: 600, temperature: 0.1 }) };
    },
    /** Apps the user's agents built, and the store that keeps their data. */
    apps,
    appStore,
    memories: state.memories,
    memoryAsk: state.memoryPrefs.ask,
    setMemoryAsk: (ask: MemoryAsk) => {
      if (ask === "off") setSuggestions([]);
      setState((s) => ({ ...s, memoryPrefs: { ...s.memoryPrefs, ask } }));
    },
    /** Whether online models may see memories too; otherwise only models on the user's own devices. */
    memoryOnline: !!state.memoryPrefs.online,
    setMemoryOnline: (online: boolean) => setState((s) => ({ ...s, memoryPrefs: { ...s.memoryPrefs, online } })),
    /** Whether the open chat's agents are told what's remembered. */
    memoryUsed: mayKnow(
      state,
      state.agents.filter((a) => activeCrew?.agentIds.includes(a.id) || a.id === activeCrew?.synthesizerId),
    ),
    /** Something to maybe remember from the open chat; ask the user. */
    suggestion: suggestions.find((x) => x.conversationId === state.activeId) ?? null,
    /** `text` when the user changed the wording; null for "no thanks". */
    answerSuggestion: (id: string, text: string | null) => {
      const it = suggestions.find((x) => x.id === id);
      setSuggestions((list) => list.filter((x) => x.id !== id));
      if (!it) return;
      setState((s) => {
        if (!text?.trim()) return { ...s, memoryPrefs: { ...s.memoryPrefs, skipped: [...s.memoryPrefs.skipped, it.text].slice(-100) } };
        const m = newMemory({ ...it, text });
        const old = s.memories.find((x) => x.id === it.replaces);
        return { ...s, memories: old ? s.memories.map((x) => (x === old ? { ...m, id: old.id, createdAt: old.createdAt } : x)) : [...s.memories, m] };
      });
    },
    /** What was just kept because the user said so, until undone or dismissed. */
    remembered,
    dismissRemembered: (undo: boolean) => {
      if (undo && remembered) setState((s) => ({ ...s, memories: s.memories.filter((m) => m.id !== remembered.id) }));
      setRemembered(null);
    },
    keepLayout,
    saveMemory: (m: Memory) => setState((s) => ({ ...s, memories: upsert(s.memories, { ...m, updatedAt: Date.now() }) })),
    deleteMemory: (id: string) => setState((s) => ({ ...s, memories: s.memories.filter((m) => m.id !== id) })),
    clearMemories: () => setState((s) => ({ ...s, memories: [] })),
    sync,
    fetch: fetchImpl,
    clearError: () => setError(null),
    send,
    stop,
    /** Whether pictures can be sent here. */
    canAttach: !!pictureStore,
    attached,
    attach,
    detach,
    /** Where to show a picture from; null when it isn't on this device. */
    pictureUri: (id: string) => pictureStore?.uri(id).catch(() => null) ?? Promise.resolve(null),
    showError: setError,
    /** How much of its reading room the open chat takes up; null without a crew. */
    context,
    newConversation,
    syncNow,
    selectConversation: (id: string | null) => setState((s) => ({ ...s, activeId: id })),
    deleteConversation: (id: string) => {
      const gone = stateRef.current.conversations.find((c) => c.id === id);
      if (gone) void pictureStore?.remove(pictureIds(gone)).catch(() => {});
      queueRef.current = queueRef.current.filter((q) => q.conv.id !== id);
      setQueue(queueRef.current.map((q) => q.conv.id));
      stop(id);
      setState((s) => ({
        ...s,
        conversations: s.conversations.filter((c) => c.id !== id),
        activeId: s.activeId === id ? null : s.activeId,
      }));
    },
    setConversationCrew: (convId: string, crewId: string) => patchConversation(convId, (c) => ({ ...c, crewId })),
    saveAgent: (agent: Agent) => setState((s) => ({ ...s, agents: upsert(s.agents, agent) })),
    deleteAgent: (id: string) =>
      setState((s) => ({
        ...s,
        agents: s.agents.filter((a) => a.id !== id),
        crews: s.crews.map((c) => ({
          ...c,
          agentIds: c.agentIds.filter((x) => x !== id),
          synthesizerId: c.synthesizerId === id ? undefined : c.synthesizerId,
        })),
      })),
    saveCrew: (crew: Crew) => setState((s) => ({ ...s, crews: upsert(s.crews, crew) })),
    deleteCrew: (id: string) => setState((s) => ({ ...s, crews: s.crews.filter((c) => c.id !== id) })),
    saveRoutine: (routine: Routine) => setState((s) => ({ ...s, routines: upsert(s.routines, routine) })),
    deleteRoutine: (id: string) => setState((s) => ({ ...s, routines: s.routines.filter((r) => r.id !== id) })),
    saveProvider: (provider: Provider) => setState((s) => ({ ...s, providers: upsert(s.providers, provider) })),
    deleteProvider: (id: string) => setState((s) => ({ ...s, providers: s.providers.filter((p) => p.id !== id) })),
    setRunMode: (runMode: RunMode) => setState((s) => ({ ...s, runMode })),
    setServer: (server: ServerSettings) => setState((s) => ({ ...s, server })),
    setGitHub: (github: GitHubSettings) => {
      // A different repo or folder starts from a clean slate.
      const old = stateRef.current.github;
      if (old.repo !== github.repo || old.folder !== github.folder) shasRef.current = {};
      setState((s) => ({ ...s, github }));
    },
    resetPresets: () => setState((s) => ({ ...s, agents: PRESET_AGENTS, crews: [] })),
    /** Agents, crews, providers (without keys) and chats, for a backup file. */
    exportData: () => {
      const s = stateRef.current;
      return {
        app: "crewbit",
        version: 1,
        exportedAt: new Date().toISOString(),
        agents: s.agents,
        former: s.former,
        crews: s.crews,
        providers: s.providers.map(({ apiKey: _k, ...p }) => p),
        conversations: s.conversations,
        memories: s.memories,
        apps: appStore.dump(),
      };
    },
    importData: (data: Partial<SyncData> & { former?: FormerAgent[]; apps?: { app: MiniApp; data: AppData }[] }) => {
      if (Array.isArray(data.apps)) void appStore.restore(data.apps).catch((err: Error) => setError(err.message));
      setState((s) => {
        const keys = new Map(s.providers.map((p) => [p.id, p.apiKey]));
        const convs = new Map(s.conversations.map((c) => [c.id, c]));
        for (const c of data.conversations ?? []) convs.set(c.id, c);
        return {
          ...s,
          agents: data.agents?.map(normalizeAgent) ?? s.agents,
          former: [...s.former, ...(data.former ?? []).filter((f) => !s.former.some((x) => x.id === f.id))],
          crews: data.crews ?? s.crews,
          providers: data.providers?.map((p) => ({ ...p, apiKey: keys.get(p.id) ?? "" })) ?? s.providers,
          conversations: [...convs.values()].sort((a, b) => b.updatedAt - a.updatedAt),
          memories: [...s.memories, ...(data.memories ?? []).filter((m) => !s.memories.some((x) => x.id === m.id))],
        };
      });
    },
  };
}

export type CrewbitState = ReturnType<typeof useCrewbit>;

/** The day over all lists, kept up to date while it is on screen. */
export function useDay(store: MiniAppStore, events: DayEvent[]): DayLine[] {
  const [lines, setLines] = useState<DayLine[]>([]);
  useEffect(() => {
    const show = () => setLines(dayLines(store.list().map((app) => ({ app, rows: store.dataOf(app.id).rows })), events, Date.now()));
    show();
    const timer = setInterval(show, 60_000);
    const stop = store.subscribe(show);
    return () => (clearInterval(timer), stop());
  }, [store, events]);
  return lines;
}

/** Habits, shopping and unpaid jobs for the day, when the user wants them there. */
export function useDayExtras(store: MiniAppStore): Extra[] {
  const [list, setList] = useState<Extra[]>([]);
  useEffect(() => {
    const show = () => setList(store.day.more ? dayExtras(store.list().map((app) => ({ app, rows: store.dataOf(app.id).rows })), Date.now()) : []);
    show();
    const timer = setInterval(show, 60_000);
    const stop = store.subscribe(show);
    return () => (clearInterval(timer), stop());
  }, [store]);
  return list;
}

/** Ticks a habit off for today, or takes that back. */
export async function tickHabit(store: MiniAppStore, x: Extra) {
  if (x.done && x.kind === "habit") return void (await store.handle(x.app, { op: "remove", table: x.table, row: x.done }));
  const app = store.get(x.app);
  const table = app?.tables[x.at];
  const people = x.kind === "touch" && table ? peopleOf(table) : null;
  const person = people && store.dataOf(x.app).rows[x.table]?.find((r) => r.id === x.row);
  if (person) return void (await store.handle(x.app, { op: "update", table: x.table, row: person.id, values: touched(people, person, new Date()) }));
  const habit = app && table && habitsOf(app, table);
  if (habit) await store.handle(x.app, { op: "add", table: x.table, values: { [habit.what.name]: x.title, [habit.day.name]: localDate() } });
}

/** What the user is working on, kept up to date while it is on screen. */
export function useFocus(store: MiniAppStore): { focus: Focus | null; minutes: number } {
  const [now, setNow] = useState(() => ({ focus: focusNow(store), at: Date.now() }));
  useEffect(() => {
    const show = () => setNow({ focus: focusNow(store), at: Date.now() });
    show();
    const timer = setInterval(show, 10_000);
    const stop = store.subscribe(show);
    return () => (clearInterval(timer), stop());
  }, [store]);
  return { focus: now.focus, minutes: now.focus ? Math.max(0, Math.floor((now.at - now.focus.startedAt) / 60_000)) : 0 };
}
/** The task to do now. `skip`: those the user passed on. */
export function useNext(store: MiniAppStore, events: DayEvent[], skip: string[]): NextUp | null {
  const lines = useDay(store, events);
  return useMemo(() => {
    const past = learned(store);
    return nextUp(lines, (t) => past(t)?.minutes ?? roughly(t).minutes ?? 30, new Date(), skip);
  }, [lines, store, skip]);
}
/** The last seven days in numbers. */
export function useWeek(store: MiniAppStore): Week {
  const get = () => weekOf(store.list().map((app) => ({ app, rows: store.dataOf(app.id).rows })));
  const [week, setWeek] = useState(get);
  useEffect(() => (setWeek(get()), store.subscribe(() => setWeek(get()))), [store]);
  return week;
}

/** A draft of the day, as the user is changing it and as it is in their lists. */
export function useDraft(store: MiniAppStore, draft: DayDraft) {
  const [, again] = useState(0);
  const [changed, setChanged] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => store.subscribe(() => again((n) => n + 1)), [store]);
  const slots = draftNow(store, draft);
  const accepted = slots.length > 0 && slots.some((s) => s.on);
  const shown = slots.filter((s) => (accepted ? s.on : changed[s.row] !== null)).map((s) => ({ ...s, time: (!accepted && changed[s.row]) || s.time })).sort((a, b) => (a.time < b.time ? -1 : 1));
  const during = (work: () => Promise<void>) => async () => {
    setBusy(true);
    await work().finally(() => setBusy(false));
  };
  return {
    slots: shown,
    accepted,
    busy,
    /** The day has gone by, so there is nothing to accept any more. */
    over: draft.day < localDate(),
    move: (row: string, minutes: number) => {
      const s = shown.find((x) => x.row === row);
      if (s) setChanged((c) => ({ ...c, [row]: clockAt(Math.min(1425, Math.max(0, Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3, 5)) + minutes))) }));
    },
    leaveOut: (row: string) => setChanged((c) => ({ ...c, [row]: null })),
    accept: during(() => acceptDraft(store, draft, shown)),
    undo: during(() => undoDraft(store, shown)),
  };
}

/** What agents added, as it is now; entries taken back or deleted since are left out. */
export function useAdded(store: MiniAppStore, added: Added[]): { entry: Added; title: string; detail: string }[] {
  const [, again] = useState(0);
  useEffect(() => store.subscribe(() => again((n) => n + 1)), [store]);
  return added.flatMap((entry) => {
    const app = store.get(entry.app);
    const table = app?.tables.find((t) => t.name === entry.table);
    const row = table && store.dataOf(entry.app).rows[table.name]?.find((r) => r.id === entry.row);
    return app && table && row ? [{ entry, title: nameOf(table, row), detail: detail(app, table, row).trim().split("\n").filter((x) => !x.toLowerCase().endsWith(`: ${nameOf(table, row).toLowerCase()}`)).join(" · ") }] : [];
  });
}

/** Splits a task into steps with an agent on the user's own devices, if there is one. */
export function useSplit(app: Pick<CrewbitState, "appStore" | "homeReader" | "agents" | "providers">, onProblem: (text: string) => void) {
  const [status, setStatus] = useState("");
  const [added, setAdded] = useState<Added[]>([]);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const can = useMemo(() => !!app.homeReader(new AbortController().signal), [app.agents, app.providers]);
  const start = async (task: { app: string; table: string; row: string; title: string }) => {
    const control = (stop.current = new AbortController());
    const reader = app.homeReader(control.signal, (s) => setStatus(s.replace(/…$/, "")));
    if (!reader) return;
    setStatus("Finding the steps");
    setAdded([]);
    try {
      const table = app.appStore.get(task.app)?.tables.find((t) => t.name === task.table);
      const due = table && todoOf(table)?.due.name;
      const row = app.appStore.dataOf(task.app).rows[task.table]?.find((r) => r.id === task.row);
      const got = await splitTask(app.appStore, { title: task.title, ...(due && row?.[due] ? { due: String(row[due]) } : {}) }, reader.ask);
      setAdded(got);
      if (!got.length) onProblem("Your Thing found no steps for that one.");
    } catch (err) {
      if (!control.signal.aborted) onProblem(`Splitting it up didn't work: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setStatus("");
    }
  };
  return { can, status, added, start };
}

/** The calendar, read again each time `on` begins; undefined when there is none to look in. */
export function useCalendar(store: MiniAppStore, on: boolean): DayEvent[] | undefined {
  const [events, setEvents] = useState<DayEvent[]>();
  useEffect(() => {
    if (!on) return;
    let gone = false;
    void store.events?.(AHEAD).then((e) => gone || setEvents(e)).catch(() => {});
    return () => void (gone = true);
  }, [store, on]);
  return events;
}

/** Goes up whenever an entry in one of the apps changes, for what counts or searches them. */
export function useEntries(store: MiniAppStore): number {
  const [version, again] = useState(0);
  useEffect(() => store.subscribe(() => again((n) => n + 1)), [store]);
  return version;
}

const OFF: SyncState = { state: "off", memories: false, left: 0 };
/** How syncing with the user's other devices is going. */
export function useSyncState(sync: DeviceSync | undefined): SyncState {
  return useSyncExternalStore(sync?.subscribe ?? (() => () => {}), sync?.get ?? (() => OFF), sync?.get ?? (() => OFF));
}
export * from "./skillform";
