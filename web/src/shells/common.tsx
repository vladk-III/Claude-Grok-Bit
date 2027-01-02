import { useMemo, useRef, useState } from "react";
import type { CrewbitState } from "@crewbit/shared/react";

export type Tab = "work" | "team" | "chat" | "agents" | "crews" | "skills" | "apps" | "settings" | "get-app" | "computer";

/**
 * A shortcut into a guided flow, e.g. from the chat screen's quick-start cards. `draft` is a
 * message typed before there was anyone to answer it; it comes back to the chat box.
 */
export type Intent = { kind: "new-agent" } | { kind: "new-crew"; agentIds?: string[]; draft?: string } | { kind: "draft"; text: string; send?: boolean } | { kind: "app"; id: string } | { kind: "connect" } | { kind: "edit-agent" | "edit-crew"; id: string } | { kind: "gather"; agentIds: string[]; /** The Kin to change; without it, a new one. */ crewId?: string } | { kind: "member"; /** Empty for the whole team. */ key: string };

/** The screen a page belongs to, when it has no entry of its own. */
export const UNDER: Partial<Record<Tab, Tab>> = { agents: "team", crews: "team" };

export function useNav(first: Tab) {
  const [tab, setTab] = useState<Tab>(first);
  const [intent, setIntent] = useState<Intent | null>(null);
  const from = useRef<Tab>("team");
  if (tab !== "chat") from.current = UNDER[tab] ?? tab;
  const nav: Nav = useMemo(
    () => ({
      go: (t, i) => {
        setIntent(i ?? null);
        setTab(t);
      },
      intent,
      clearIntent: () => setIntent(null),
      back: () => {
        setIntent(null);
        setTab(from.current);
      },
    }),
    [intent],
  );
  return { tab, setTab, nav };
}

/** Lets screens send the user to another tab (and straight into a flow). */
export interface Nav {
  go(tab: Tab, intent?: Intent): void;
  intent: Intent | null;
  clearIntent(): void;
  /** From a chat to where it was opened. */
  back(): void;
}

/** Open a tab straight from a link such as …/#get-app or …/#settings. */
export function initialTab(): Tab {
  const h = location.hash.slice(1);
  return (["work", "chat", "agents", "crews", "skills", "apps", "settings", "get-app", "computer"] as const).find((t) => t === h) ?? "team";
}

export function SyncBadge({ app, compact }: { app: CrewbitState; compact?: boolean }) {
  if (app.sync.state === "off") return null;
  const label =
    app.sync.state === "syncing" ? "⟳ Syncing…" : app.sync.state === "error" ? "Sync failed" : "✓ Synced to GitHub";
  return (
    <button
      className={`sync-status ${app.sync.state} ${compact ? "compact" : ""}`}
      title={app.sync.message ?? "Sync with GitHub now"}
      aria-label={label}
      onClick={() => void app.syncNow()}
    >
      {compact ? label.split(" ")[0] : label}
    </button>
  );
}
