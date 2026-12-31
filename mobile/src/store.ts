// What differs in the version for Google Play, set while it is built (see docs/google-play.md).
import app from "../app.json";

export const FOR_PLAY = process.env.EXPO_PUBLIC_STORE === "play";
export const VERSION = app.expo.version;
export const REPORT_TO = { url: process.env.EXPO_PUBLIC_REPORT_URL, field: process.env.EXPO_PUBLIC_REPORT_FIELD };
export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL;
/** Google Play wants a way to report answers in the app; other versions have it once there is an address. */
export const CAN_REPORT = FOR_PLAY || !!REPORT_TO.url;
