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
  contacts(): Promise<{ name: string; number: string }[]>;
  birthdays(): Promise<{ name: string; day: string }[]>;
  search(words: string[], senders: string[] | null, sinceMillis: number, limit: number): Promise<TextMessage[]>;
}

// Present only in the Android app build (not in Expo Go, iOS or the web).
const native = Platform.OS === "android" ? requireOptionalNativeModule<SmsReaderNative>("SmsReader") : null;

export const smsAvailable = native !== null;

/** Finds and names senders. Without access to contacts the list is empty and numbers stay numbers. */
export function readContacts(): Promise<{ name: string; number: string }[]> {
  return native?.contacts() ?? Promise.resolve([]);
}

/** Birthdays as the contacts have them: 1990-03-14 or --03-14. */
export function readBirthdays(): Promise<{ name: string; day: string }[]> {
  return native?.birthdays() ?? Promise.resolve([]);
}

/** `senders`: number endings or sender names to limit the search to. */
export function searchTexts(words: string[], senders: string[] | null, sinceMillis: number, limit: number): Promise<TextMessage[]> {
  if (!native) throw new Error("Text messages can only be read in the Android app.");
  return native.search(words, senders, sinceMillis, limit);
}
