// Speaking into the message box, with the browser's own speech recognition.
import { useCallback, useEffect, useRef, useState } from "react";
import { withSpoken } from "@crewbit/shared";

interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type LocalState = "available" | "downloadable" | "downloading" | "unavailable";
interface RecognitionClass {
  new (): Recognition;
  available?(options: { langs: string[]; processLocally: boolean }): Promise<LocalState>;
  install?(options: { langs: string[]; processLocally: boolean }): Promise<boolean>;
}

const speechClass = (): RecognitionClass | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const OK_KEY = "crewbit:voice-online";
const PROBLEMS: Record<string, string> = {
  "not-allowed": "Thingkin may not use the microphone. Allow it in your browser's site settings, then try again.",
  "service-not-allowed": "This browser doesn't allow speech recognition here. The microphone key on your keyboard works too.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition couldn't be reached. Are you online?",
  "language-not-supported": "Speech recognition doesn't know your language on this device.",
};

/** "ask": the sound would leave this device, and the user hasn't agreed to that yet. */
export type VoiceState = "off" | "ask" | "installing" | "listening";

export function useVoice(draft: string, setDraft: (text: string) => void, onProblem: (text: string) => void) {
  const [state, setState] = useState<VoiceState>("off");
  /** While asking: the browser can fetch the language and then listen without sending anything. */
  const [canInstall, setCanInstall] = useState(false);
  const active = useRef<Recognition | null>(null);
  const lang = navigator.language || "en-US";

  const listen = (local: boolean) => {
    const Speech = speechClass()!;
    const r = new Speech();
    r.lang = lang;
    r.interimResults = true;
    // Chrome on Android repeats itself when it keeps listening, so there it stops at the first pause.
    r.continuous = !/android/i.test(navigator.userAgent);
    if (local) r.processLocally = true;
    const before = draft;
    r.onresult = (e) => {
      if (active.current !== r) return;
      setDraft(withSpoken(before, Array.from(e.results, (x) => x[0].transcript).join(" ")));
    };
    r.onerror = (e) => {
      if (active.current === r && e.error !== "no-speech" && e.error !== "aborted") onProblem(PROBLEMS[e.error] ?? "Speech recognition stopped. Try again.");
    };
    r.onend = () => {
      if (active.current !== r) return;
      active.current = null;
      setState("off");
    };
    active.current = r;
    try {
      r.start();
      setState("listening");
    } catch {
      active.current = null;
      setState("off");
      onProblem("Speech recognition didn't start. Try again.");
    }
  };

  const start = async () => {
    const Speech = speechClass()!;
    const local = (await Speech.available?.({ langs: [lang], processLocally: true }).catch(() => undefined)) ?? "unavailable";
    if (local === "available") return listen(true);
    if (localStorage.getItem(OK_KEY)) return listen(false);
    setCanInstall(local !== "unavailable" && !!Speech.install);
    setState("ask");
  };
  const agree = () => {
    localStorage.setItem(OK_KEY, "yes");
    listen(false);
  };
  const install = async () => {
    setState("installing");
    const ok = await speechClass()!.install!({ langs: [lang], processLocally: true }).catch(() => false);
    if (ok) return listen(true);
    setCanInstall(false);
    setState("ask");
  };
  /** Finishes: what was just said still arrives. */
  const stop = useCallback(() => active.current?.stop(), []);
  /** Ends at once; nothing more is added to the message. */
  const drop = useCallback(() => {
    const r = active.current;
    active.current = null;
    r?.abort();
    setState("off");
  }, []);
  useEffect(() => drop, [drop]);

  return { supported: !!speechClass(), state, canInstall, start, agree, install, stop, drop };
}
