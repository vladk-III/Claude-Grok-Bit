// Leaves out of the Google Play version what reads texts, contacts and other apps' notifications.
// Changes mobile/package.json, so run it only where the app is built (CI), not in your own copy.
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../package.json", import.meta.url);
const pkg = JSON.parse(readFileSync(file, "utf8"));
pkg.expo = { ...pkg.expo, autolinking: { ...pkg.expo?.autolinking, android: { exclude: ["sms-reader", "chat-messages"] } } };
writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
console.log("Left out: sms-reader, chat-messages");
