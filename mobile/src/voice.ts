// Speaking into the message box, with the phone's own speech recognition:
// on the phone itself where it can, online only after the user agreed.
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ExpoSpeechRecognitionModule } from "expo-speech-recognition";
import { requireOptionalNativeModule } from "expo";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { withSpoken } from "@crewbit/shared";

// Not imported from the package: that would stop the app from opening where the native part is missing.
const speech = requireOptionalNativeModule<typeof ExpoSpeechRecognitionModule>("ExpoSpeechRecognition");
const available = () => {
  try {
    return !!speech?.isRecognitionAvailable();
  } catch {
    return false;
  }
};
const OK_KEY = "crewbit:voice-online";
const android = Platform.OS === "android";
/** Google's recognizer that works without the internet, part of Android 13 and later. */
const OFFLINE_SERVICE = "com.google.android.as";
const PROBLEMS: Record<string, string> = {
  "not-allowed": "Thingkin may not use the microphone. Allow it in your phone's settings, under Apps → Thingkin.",
  "audio-capture": "The microphone can't be used right now. Is another app recording?",
  network: "Speech recognition couldn't be reached. Are you online?",
  busy: "The phone's speech recognition is busy. Try again in a moment.",
  "language-not-supported": "Speech recognition doesn't know your language on this phone.",
};

/** "ask": the sound would leave this phone, and the user hasn't agreed to that yet. */
export type VoiceState = "off" | "ask" | "installing" | "listening";

const phoneLanguage = () => Intl.DateTimeFormat().resolvedOptions().locale || "en-US";

/** The language to listen in without the internet, or null when the phone can't. */
async function offlineLanguage(): Promise<string | null> {
  const lang = phoneLanguage();
  try {
    if (!speech!.supportsOnDeviceRecognition()) return null;
    if (!android) return lang;
    const { installedLocales } = await speech!.getSupportedLocales({ androidRecognitionServicePackage: OFFLINE_SERVICE });
    const same = (a: string, b: string) => a.replace("_", "-").toLowerCase() === b.toLowerCase();
    return installedLocales.find((l) => same(l, lang)) ?? installedLocales.find((l) => same(l.split(/[-_]/)[0], lang.split("-")[0])) ?? null;
  } catch {
    return null;
  }
}

export function useVoice(draft: string, setDraft: (text: string) => void, onProblem: (text: string) => void, /** For one thing said at a time: called with it after the first pause. */ onSaid?: (text: string) => void) {
  const [state, setState] = useState<VoiceState>("off");
  /** While asking: Android can fetch the language and then listen without the internet. */
  const [canInstall, setCanInstall] = useState(false);
  /** Set while listening. `said`: what the recognizer is sure of. */
  const now = useRef<{ before: string; said: string; shown: string } | null>(null);
  const set = useRef({ setDraft, onProblem, onSaid });
  set.current = { setDraft, onProblem, onSaid };

  useEffect(() => {
    if (!speech) return;
    const subs = [
      speech.addListener("result", (e) => {
        const it = now.current;
        const heard = e.results[0]?.transcript ?? "";
        if (!it || !heard) return;
        const all = withSpoken(it.said, heard);
        if (e.isFinal) it.said = all;
        it.shown = withSpoken(it.before, all);
        set.current.setDraft(it.shown);
      }),
      speech.addListener("error", (e) => {
        if (now.current && !["no-speech", "speech-timeout", "aborted"].includes(e.error)) set.current.onProblem(PROBLEMS[e.error] ?? "Speech recognition stopped. Try again.");
      }),
      speech.addListener("end", () => {
        const said = now.current?.shown.trim();
        now.current = null;
        setState((s) => (s === "listening" ? "off" : s));
        if (said) set.current.onSaid?.(said);
      }),
    ];
    return () => {
      subs.forEach((s) => s.remove());
      if (now.current) speech.abort();
    };
  }, []);

  const listen = async (lang: string, offline: boolean) => {
    setState("off");
    const allowed = offline ? await speech!.requestMicrophonePermissionsAsync() : await speech!.requestPermissionsAsync();
    if (!allowed.granted) return onProblem(PROBLEMS["not-allowed"]);
    now.current = { before: draft, said: "", shown: draft };
    setState("listening");
    speech!.start({
      lang,
      interimResults: true,
      // Older Androids can only listen up to the first pause.
      continuous: !onSaid && (!android || (Platform.Version as number) >= 33),
      requiresOnDeviceRecognition: offline,
      addsPunctuation: true,
    });
  };
  const failed = () => {
    now.current = null;
    setState("off");
    onProblem("Speech recognition didn't start. Try again.");
  };

  const start = async () => {
    try {
      const offline = await offlineLanguage();
      if (offline) return await listen(offline, true);
      if (await AsyncStorage.getItem(OK_KEY)) return await listen(phoneLanguage(), false);
      setCanInstall(android && (Platform.Version as number) >= 33 && speech!.supportsOnDeviceRecognition());
      setState("ask");
    } catch {
      failed();
    }
  };
  const agree = async () => {
    try {
      await AsyncStorage.setItem(OK_KEY, "yes");
      await listen(phoneLanguage(), false);
    } catch {
      failed();
    }
  };
  const install = async () => {
    setState("installing");
    try {
      await speech!.androidTriggerOfflineModelDownload({ locale: phoneLanguage() });
    } catch {
      /* checked below */
    }
    const offline = await offlineLanguage();
    if (offline) return listen(offline, true).catch(failed);
    // Android 13 goes on downloading by itself, without saying when it's done.
    setState("off");
    onProblem("Android may still be downloading the language. Tap the microphone again in a few minutes.");
  };
  /** Finishes: what was just said still arrives. */
  const stop = useCallback(() => speech?.stop(), []);
  /** Ends at once; nothing more is added to the message. */
  const drop = useCallback(() => {
    if (now.current) speech?.abort();
    now.current = null;
    setState("off");
  }, []);
  /** The user typed: that takes over from speaking. */
  const typed = useCallback(
    (text: string) => {
      if (now.current && text !== now.current.shown) drop();
    },
    [drop],
  );

  return { supported: available(), state, canInstall, start, agree, install, stop, drop, typed };
}
