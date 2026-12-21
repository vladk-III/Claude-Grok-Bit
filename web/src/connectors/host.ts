// The web app's ToolHost: which connectors are ready, and how to run their tools.
import { withResearch, type ConnectorId, type ToolHost } from "@crewbit/shared";
import { filesTool, listFiles } from "./files";
import { webResearch } from "./research";
import { GOOGLE_SCOPES, calendarEvents, getToken, gmailRead, gmailSearch, hasScope } from "./google";

const [CALENDAR_SCOPE, GMAIL_SCOPE] = GOOGLE_SCOPES;

export function createWebToolHost(state: { fileCount: number }): ToolHost {
  return withResearch(personalHost(state), webResearch);
}

function personalHost(state: { fileCount: number }): ToolHost {
  return {
    available() {
      const ready: ConnectorId[] = [];
      if (state.fileCount > 0) ready.push("files");
      // A connected-but-expired Google token still counts: the tool explains how to reconnect.
      const t = getToken();
      if (hasScope(CALENDAR_SCOPE, t)) ready.push("calendar");
      if (hasScope(GMAIL_SCOPE, t)) ready.push("gmail");
      return ready;
    },
    async run(name, input) {
      const i = input as never;
      if (name.startsWith("files_")) return filesTool(name, i);
      if (name === "calendar_events") return calendarEvents(i);
      if (name === "gmail_search") return gmailSearch(i);
      if (name === "gmail_read") return gmailRead(i);
      throw new Error(`${name} isn't available in the web app.`);
    },
  };
}

export async function countFiles(): Promise<number> {
  return (await listFiles()).length;
}
