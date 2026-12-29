// Birthdays from the phone's contacts, into the user's own list of people.
import { PermissionsAndroid } from "react-native";
import { importBirthdays } from "@crewbit/shared";
import { readBirthdays, smsAvailable } from "../modules/sms-reader";
import { appStore } from "./appStore";
import { storage } from "./runtime";

/** Only Android's contacts can be read so far. */
export const contactsAvailable = smsAvailable;
const KEY = "crewbit:birthdays";
const CONTACTS = PermissionsAndroid.PERMISSIONS.READ_CONTACTS;

async function take(known: string[]) {
  const got = await importBirthdays(appStore, await readBirthdays(), known);
  await storage.setItem(KEY, JSON.stringify({ at: Date.now(), names: got.names }));
  return got;
}
const saved = async () => JSON.parse((await storage.getItem(KEY)) || "null") as { at: number; names: string[] } | null;

/** Asks for the contacts and adds the birthdays in them; null when that isn't allowed. */
export async function addBirthdays(): Promise<{ added: number; app: string; found: number } | null> {
  if ((await PermissionsAndroid.request(CONTACTS)) !== PermissionsAndroid.RESULTS.GRANTED) return null;
  const got = await take([]);
  return { ...got, found: got.names.length };
}

/** Once a day, for contacts that were added since the user asked for it. */
export async function refreshBirthdays(): Promise<void> {
  if (!contactsAvailable) return;
  const last = await saved();
  if (last && Date.now() - last.at > 864e5 && (await PermissionsAndroid.check(CONTACTS))) await take(last.names);
}
