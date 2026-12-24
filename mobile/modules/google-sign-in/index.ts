import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import type { NativeGoogle } from "@crewbit/shared";

interface GoogleSignInNative {
  authorize(scopes: string[], ask: boolean, staleToken: string | null): Promise<{ accessToken: string; scope: string }>;
}

// Present only in the Android app build (not in Expo Go, iOS or the web).
const native = Platform.OS === "android" ? requireOptionalNativeModule<GoogleSignInNative>("GoogleSignIn") : null;

export const nativeGoogle: NativeGoogle | undefined = native ? (scopes, ask, staleToken) => native.authorize(scopes, ask, staleToken ?? null) : undefined;
