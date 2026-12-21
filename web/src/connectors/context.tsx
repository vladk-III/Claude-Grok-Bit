// Connector state the web UI needs (file count, Google connection), shared via context.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ToolHost } from "@crewbit/shared";
import { countFiles, createWebToolHost } from "./host";
import { GOOGLE_SCOPES, getClientId, getToken, hasScope, preloadGoogle, tokenValid } from "./google";

export interface GoogleStatus {
  clientId: string;
  connected: boolean;
  expired: boolean;
  calendar: boolean;
  gmail: boolean;
}

interface ConnectorsValue {
  host: ToolHost;
  fileCount: number;
  refreshFiles(): Promise<void>;
  google: GoogleStatus;
  refreshGoogle(): void;
}

const Ctx = createContext<ConnectorsValue | null>(null);

function readGoogle(): GoogleStatus {
  const t = getToken();
  return {
    clientId: getClientId(),
    connected: !!t,
    expired: !!t && !tokenValid(t),
    calendar: hasScope(GOOGLE_SCOPES[0], t),
    gmail: hasScope(GOOGLE_SCOPES[1], t),
  };
}

export function ConnectorsProvider({ children }: { children: ReactNode }) {
  const [fileCount, setFileCount] = useState(0);
  const [google, setGoogle] = useState(readGoogle);
  const state = useRef({ fileCount: 0 });
  const host = useMemo(() => createWebToolHost(state.current), []);

  const refreshFiles = useCallback(async () => {
    const n = await countFiles();
    state.current.fileCount = n;
    setFileCount(n);
  }, []);
  const refreshGoogle = useCallback(() => setGoogle(readGoogle()), []);

  useEffect(() => {
    void refreshFiles();
    preloadGoogle();
    // Notice when the hour-long Google token runs out.
    const t = setInterval(refreshGoogle, 60_000);
    return () => clearInterval(t);
  }, [refreshFiles, refreshGoogle]);

  return <Ctx.Provider value={{ host, fileCount, refreshFiles, google, refreshGoogle }}>{children}</Ctx.Provider>;
}

export function useConnectors(): ConnectorsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useConnectors outside ConnectorsProvider");
  return v;
}
