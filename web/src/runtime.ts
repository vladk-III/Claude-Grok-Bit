// What the whole web app shares: storage, networking, the apps agents built, and syncing.
import { createStore, del, get, set } from "idb-keyval";
import { COMPUTER_URL, DeviceSync, MiniAppStore, SyncProblem, appSource, type FetchLike } from "@crewbit/shared";
import type { KeyValueStorage } from "@crewbit/shared/react";

export const storage: KeyValueStorage = {
  getItem: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  // Fails when it's full, so nothing is said to be saved that isn't.
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* nothing kept here */
    }
  },
};
export const browserFetch = ((url, init) => fetch(url, init)) as FetchLike;
export const appStore = new MiniAppStore(storage);

// A second copy of everything doesn't fit in the storage above.
const synced = createStore("crewbit-sync", "parts");
export const deviceSync = new DeviceSync({
  storage: {
    getItem: async (k) => (await get<string>(k, synced)) ?? null,
    setItem: (k, v) => set(k, v, synced),
    removeItem: (k) => del(k, synced),
  },
  fetch: browserFetch,
  random: (n) => crypto.getRandomValues(new Uint8Array(n)),
  home: {
    url: COMPUTER_URL,
    open: async (seal) => {
      const res = await browserFetch(`${COMPUTER_URL}/api/sync/open`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(seal) }).catch(() => null);
      if (!res) throw new SyncProblem("Thingkin Helper isn't open on this computer.", true);
      if (res.status === 404) throw new SyncProblem("This Thingkin Helper is too old to sync. Download it again and open the new one.");
      if (!res.ok) throw new SyncProblem(((await res.json()) as { error?: { message?: string } }).error?.message ?? "Thingkin Helper couldn't do that.");
    },
  },
});
deviceSync.attach(appSource(appStore, true));
appStore.subscribe(deviceSync.changed);
