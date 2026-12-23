import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

/** The headless task's name; must match AgentService.kt. */
export const AGENT_TASK = "CrewbitAgents";

interface BackgroundAgentsNative {
  start(): boolean;
  setStatus(title: string, text: string): void;
  /** JSON list of enabled routines: {id, name, minutes, days, lead}. */
  setRoutines(json: string): void;
  notifyAt(at: number, title: string, text: string, chat: string | null): void;
  notificationsAllowed(): boolean;
  takeTappedChat(): string | null;
  addListener(event: "onStop" | "onOpenChat", listener: () => void): { remove(): void };
}

// Android app build only; null in Expo Go, on iOS and on the web.
export const backgroundAgents =
  Platform.OS === "android" ? requireOptionalNativeModule<BackgroundAgentsNative>("BackgroundAgents") : null;
