// Connector state the web UI needs (file count, connected accounts), shared via context.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AccountsState, ToolHost } from "@crewbit/shared";
import { accounts, skills, countFiles, createWebToolHost } from "./host";

interface ConnectorsValue {
  host: ToolHost;
  fileCount: number;
  refreshFiles(): Promise<void>;
  accounts: AccountsState;
}

const Ctx = createContext<ConnectorsValue | null>(null);

export function ConnectorsProvider({ children }: { children: ReactNode }) {
  const [fileCount, setFileCount] = useState(0);
  const [connected, setConnected] = useState(accounts.get);
  const state = useRef({ fileCount: 0 });
  const host = useMemo(() => createWebToolHost(state.current), []);

  const refreshFiles = useCallback(async () => {
    const n = await countFiles();
    state.current.fileCount = n;
    setFileCount(n);
  }, []);

  useEffect(() => {
    void refreshFiles();
    const stop = accounts.subscribe(() => setConnected(accounts.get()));
    void accounts.load();
    void skills.load();
    // Another tab connected something or renewed a sign-in.
    const onStorage = (e: StorageEvent) => e.key?.startsWith("crewbit:") && void (accounts.load(true), skills.load(true));
    window.addEventListener("storage", onStorage);
    return () => {
      stop();
      window.removeEventListener("storage", onStorage);
    };
  }, [refreshFiles]);

  return <Ctx.Provider value={{ host, fileCount, refreshFiles, accounts: connected }}>{children}</Ctx.Provider>;
}

export function useConnectors(): ConnectorsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useConnectors outside ConnectorsProvider");
  return v;
}
