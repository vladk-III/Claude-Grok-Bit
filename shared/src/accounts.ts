// The accounts the user has connected: Google, email and other apps. Kept only on
// this device, like AI keys; never part of the synced data.
import type { ConnectorId, ToolHost } from "./connectors";
import type { FetchLike } from "./engine/adapter";
import { GOOGLE_TOOLS, createGoogleTools, googleCan, type GoogleAccount, type NativeGoogle } from "./google";
import { readMail, searchMail, sendMail, type EmailSearch, type MailAccount, type MailConnect, type OutgoingEmail } from "./mail";
import { appToolSpecs, parseApps, runAppTool, type AppConnection } from "./mcp";

interface Storage {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
}

const GOOGLE_KEY = "crewbit:google-account";
const MAIL_KEY = "crewbit:mail-account";
const APPS_KEY = "crewbit:connected-apps";
/** Shared with the apps agents build until version 1.0, so each could overwrite the other. */
const OLD_APPS_KEY = "crewbit:apps";
/** Where sign-ins and passwords are, for devices that can lock them away. */
export const ACCOUNT_KEYS = [GOOGLE_KEY, MAIL_KEY, APPS_KEY];

export interface AccountsState {
  google: GoogleAccount | null;
  mail: MailAccount | null;
  apps: AppConnection[];
}

export function createAccounts(storage: Storage) {
  let state: AccountsState = { google: null, mail: null, apps: [] };
  const listeners = new Set<() => void>();
  const change = async (next: Partial<AccountsState>) => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
    if ("google" in next) await storage.setItem(GOOGLE_KEY, JSON.stringify(state.google));
    if ("mail" in next) await storage.setItem(MAIL_KEY, JSON.stringify(state.mail));
    if ("apps" in next) await storage.setItem(APPS_KEY, JSON.stringify(state.apps));
  };
  const parse = <T>(raw: string | null): T | null => {
    try {
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  };
  let loading: Promise<void> | null = null;
  return {
    get: () => state,
    /** Reads what was saved; `again` rereads it, after another tab changed it. */
    load(again = false): Promise<void> {
      if (again) loading = null;
      loading ??= (async () => {
        const [google, mail, apps, old] = await Promise.all([GOOGLE_KEY, MAIL_KEY, APPS_KEY, OLD_APPS_KEY].map((k) => storage.getItem(k)));
        state = { google: parse(google), mail: parse(mail), apps: parseApps(apps ?? old) };
        listeners.forEach((l) => l());
      })().catch((err) => {
        loading = null; // tried again next time
        throw err;
      });
      return loading;
    },
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    setGoogle: (google: GoogleAccount | null) => change({ google }),
    setMail: (mail: MailAccount | null) => change({ mail }),
    saveApp: (app: AppConnection) => change({ apps: [...state.apps.filter((a) => a.id !== app.id), app] }),
    removeApp: (id: string) => change({ apps: state.apps.filter((a) => a.id !== id) }),
  };
}
export type Accounts = ReturnType<typeof createAccounts>;

/** Tools of the connected accounts. `connect` opens email connections, where the device can. */
export function accountsHost(accounts: Accounts, fetchImpl: FetchLike, connect?: MailConnect, native?: NativeGoogle): ToolHost {
  const google = createGoogleTools(fetchImpl, { get: () => accounts.get().google, set: accounts.setGoogle }, native);
  const byMail = () => (connect ? accounts.get().mail : null);
  const appStore = { list: () => accounts.get().apps, update: accounts.saveApp };
  return {
    available() {
      const { google: g, apps } = accounts.get();
      const ready: ConnectorId[] = [];
      if (googleCan(g, "calendar")) ready.push("calendar");
      if (byMail() || googleCan(g, "gmail")) ready.push("gmail");
      if (googleCan(g, "drive")) ready.push("drive");
      if (apps.length > 0) ready.push("apps");
      return ready;
    },
    supports(tool) {
      // Google sign-in here only allows reading the calendar.
      if (tool === "calendar_add") return false;
      if (tool.startsWith("docs_")) return googleCan(accounts.get().google, "docs");
      if (tool !== "email_send") return true;
      const mail = byMail();
      return mail ? !!mail.smtpHost : googleCan(accounts.get().google, "send");
    },
    async target(name, input) {
      if (name !== "docs_append" && name !== "docs_replace") return undefined;
      return `Document: ${await google.docTitle((input as { id: string }).id)}`;
    },
    extraTools: () => appToolSpecs(accounts.get().apps),
    async run(name, input) {
      const mail = byMail();
      if (mail && name === "email_search") return searchMail(connect!, mail, input as EmailSearch);
      if (mail && name === "email_read") return readMail(connect!, mail, (input as { id: string }).id);
      if (mail && name === "email_send") return sendMail(connect!, mail, input as OutgoingEmail);
      if ((GOOGLE_TOOLS as readonly string[]).includes(name)) return google.run(name, input);
      return runAppTool(fetchImpl, appStore, name, input);
    },
  };
}
