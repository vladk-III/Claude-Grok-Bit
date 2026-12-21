import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

export interface TextMessage {
  address: string | null;
  body: string | null;
  /** Milliseconds since the epoch. */
  date: number;
  direction: "sent" | "received";
}

interface SmsReaderNative {
  search(query: string | null, sinceMillis: number, limit: number): Promise<TextMessage[]>;
}

// Present only in the Android app build (not in Expo Go, iOS or the web).
const native = Platform.OS === "android" ? requireOptionalNativeModule<SmsReaderNative>("SmsReader") : null;

export const smsAvailable = native !== null;

export function searchTexts(query: string | null, sinceMillis: number, limit: number): Promise<TextMessage[]> {
  if (!native) throw new Error("Text messages can only be read in the Android app.");
  return native.search(query, sinceMillis, limit);
}
