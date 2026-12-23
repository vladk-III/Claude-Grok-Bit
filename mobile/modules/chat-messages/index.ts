import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

export interface ChatAppMessage {
  app: string;
  /** The group's name; empty in one-to-one chats. */
  chat: string;
  from: string;
  text: string;
  /** Milliseconds since the epoch. */
  date: number;
}

interface ChatMessagesNative {
  isConnected(): boolean;
  /** Turning it off also deletes the messages kept so far. */
  setOn(on: boolean): void;
  openAccessSettings(): void;
  openAppInfo(): void;
  read(sinceMillis: number, limit: number): Promise<ChatAppMessage[]>;
}

// Present only in the Android app build (not in Expo Go, iOS or the web).
export const chatMessages = Platform.OS === "android" ? requireOptionalNativeModule<ChatMessagesNative>("ChatMessages") : null;
