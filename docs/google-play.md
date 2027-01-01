# Thingkin on Google Play

The **Build for Google Play** action makes the app bundle that Google Play takes, checks it, and starts it on an
emulator. It never uploads anything: you do that in Play Console.

## What is different in this version

Google only allows some permissions for apps whose main purpose needs them. This version leaves out:

| Left out | What you notice |
| --- | --- |
| Reading texts (SMS), contacts and other apps' notifications | Agents don't see texts or chat messages, and birthdays aren't filled in from contacts. Share a message to Thingkin, or a screenshot of it. |
| Exact alarms without asking | Reminders can be a few minutes late until you allow "Alarms & reminders". |
| Asking to be left out of battery saving | A button opens Android's list, where you pick Thingkin. |

Every answer has a flag to report it, which Google requires for apps with AI chat. It shows what will be sent before
anything is.

## Set it up once

1. **Decide the app's ID**, like `com.yourname.app`. It can never be changed or used again after the first upload.
2. **Make your upload key** on your own computer (Java's `keytool`):

   ```
   keytool -genkeypair -v -keystore upload.jks -alias crewbit -keyalg RSA -keysize 4096 -validity 10000
   ```

   Keep `upload.jks` and its password somewhere safe, never in this repository.
3. In GitHub: **Settings → Secrets and variables → Actions**.

   | Secrets | |
   | --- | --- |
   | `CREWBIT_UPLOAD_KEYSTORE` | the file as text: `base64 -w0 upload.jks` (Mac: `base64 -i upload.jks`) |
   | `CREWBIT_UPLOAD_PASSWORD` | its password |

   | Variables | |
   | --- | --- |
   | `CREWBIT_PACKAGE` | the ID from step 1 |
   | `PRIVACY_URL` | the public address of your privacy policy |
   | `REPORT_URL` | where reports go: an `https` address that takes JSON, or a Google Form's `…/formResponse` address |
   | `REPORT_FIELD` | only for a Google Form: its question, like `entry.123456` |

4. Run **Actions → Build for Google Play → Run workflow**. The summary says "Ready to upload" or what is missing.
   Download `google-play` from the run and upload the `.aab` in Play Console.

Google signs what people install with its own key (Play App Signing), so the version from Google Play can't be
installed over the one from GitHub. Sync or export first, remove the old one, then install.
