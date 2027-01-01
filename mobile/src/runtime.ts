// What the app and its background work share: storage, networking, models.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getRandomBytes } from "expo-crypto";
import { fetch as expoFetch } from "expo/fetch";
import * as SecureStore from "expo-secure-store";
import { ACCOUNT_KEYS, fromBase64, KEYS_KEY, partedStorage, RESEARCH_CONFIG_KEY, SKILLS_KEY, sealedStorage, toBase64, type FetchLike } from "@crewbit/shared";
import type { KeyValueStorage } from "@crewbit/shared/react";
import { Platform } from "react-native";
import { llamaSupported } from "../modules/llama-cluster";
import { createNativeLocalRuntime } from "./local/gguf";

// Keys, passwords and sign-ins are encrypted. What opens them is in the phone's
// own safe (Android Keystore, iOS Keychain), which no backup or other app can read.
const SAFE = "crewbit-storage-key";
let safe: Promise<Uint8Array> | undefined;
/** Also for work done with the phone locked, so it can't ask for a fingerprint. */
export const storageKey = () =>
  (safe ??= (async () => {
    const at = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
    const had = await SecureStore.getItemAsync(SAFE, at);
    if (had) return fromBase64(had);
    const key = getRandomBytes(32);
    await SecureStore.setItemAsync(SAFE, toBase64(key), at);
    return key;
  })().catch((err) => {
    safe = undefined;
    throw err;
  }));

export const storage: KeyValueStorage = Platform.OS === "web" ? AsyncStorage : sealedStorage(partedStorage(AsyncStorage), [KEYS_KEY, RESEARCH_CONFIG_KEY, SKILLS_KEY, ...ACCOUNT_KEYS], storageKey, getRandomBytes);
// On-device GGUF models (Android app only; undefined elsewhere).
export const localRuntime = llamaSupported() ? createNativeLocalRuntime() : undefined;
// expo/fetch supports streaming response bodies, which the chat stream needs.
export const streamingFetch = ((url, init) => expoFetch(url, init)) as FetchLike;
