// The web app's ToolHost: which connectors are ready, and how to run their tools.
import { accountsHost, createAccounts, createSkills, withResearch, type ToolHost } from "@crewbit/shared";
import { filesTool, listFiles } from "./files";
import { browserFetch } from "./oauth";
import { webResearch } from "./research";

const storage = {
  getItem: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode: connected for this session only */
    }
  },
};
export const accounts = createAccounts(storage);
/** The skills in this browser: the starters and the user's own (shared/src/skills.ts). */
export const skills = createSkills(storage, browserFetch);

export function createWebToolHost(state: { fileCount: number }): ToolHost {
  const own = accountsHost(accounts, browserFetch);
  return withResearch(
    {
      ...own,
      available: () => [...(state.fileCount > 0 ? (["files"] as const) : []), ...own.available()],
      run: (name, input) => (name.startsWith("files_") ? filesTool(name, input as never) : own.run(name, input)),
    },
    webResearch,
  );
}

export async function countFiles(): Promise<number> {
  return (await listFiles()).length;
}
