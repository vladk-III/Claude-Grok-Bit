// Keeps this phone in step with the user's computer and other devices.
import * as FS from "expo-file-system/legacy";
import { getRandomBytes } from "expo-crypto";
import { DeviceSync, appSource, sealedStorage, type FetchLike } from "@crewbit/shared";
import type { KeyValueStorage } from "@crewbit/shared/react";
import { llama } from "../modules/llama-cluster";
import { Platform } from "react-native";
import { appStore } from "./appStore";
import { storageKey } from "./runtime";

const dir = `${FS.documentDirectory}sync/`;
const fileOf = (key: string) => `${dir}${encodeURIComponent(key).replace(/%/g, "_")}.json`;

/** Files: a second copy of everything doesn't fit in the app's other storage. */
const files: KeyValueStorage = {
  async getItem(key) {
    return (await FS.getInfoAsync(fileOf(key))).exists ? FS.readAsStringAsync(fileOf(key)) : null;
  },
  async setItem(key, value) {
    await FS.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    // Whole or not at all, also when Android ends the app meanwhile.
    const part = `${fileOf(key)}.${Math.random().toString(36).slice(2, 8)}`;
    await FS.writeAsStringAsync(part, value);
    await FS.moveAsync({ from: part, to: fileOf(key) });
  },
  removeItem: (key) => FS.deleteAsync(fileOf(key), { idempotent: true }),
};

/** Chats from other devices, in characters: all of them are in memory while the app is open. */
export const SYNC_ROOM = 4_000_000;

export const deviceSync = new DeviceSync({
  // The code that opens the synced data is locked away like the other keys.
  storage: Platform.OS === "web" ? files : sealedStorage(files, ["crewbit:sync"], storageKey, getRandomBytes),
  fetch: ((url, init) => fetch(url, init)) as FetchLike,
  random: getRandomBytes,
  find: async (id) => (await llama?.discover(4000))?.find((p) => p.id === id)?.host ?? null,
});
deviceSync.attach(appSource(appStore));
appStore.subscribe(deviceSync.changed);
