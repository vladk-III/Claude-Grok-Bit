// What the app and its background work share: storage, networking, models.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { fetch as expoFetch } from "expo/fetch";
import type { FetchLike } from "@crewbit/shared";
import type { KeyValueStorage } from "@crewbit/shared/react";
import { llamaSupported } from "../modules/llama-cluster";
import { createNativeLocalRuntime } from "./local/gguf";

export const storage: KeyValueStorage = AsyncStorage;
// On-device GGUF models (Android app only; undefined elsewhere).
export const localRuntime = llamaSupported() ? createNativeLocalRuntime() : undefined;
// expo/fetch supports streaming response bodies, which the chat stream needs.
export const streamingFetch = ((url, init) => expoFetch(url, init)) as FetchLike;
