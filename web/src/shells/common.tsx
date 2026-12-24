import type { CrewbitState } from "@crewbit/shared/react";

export type Tab = "chat" | "agents" | "crews" | "apps" | "settings" | "get-app" | "computer";

/**
 * A shortcut into a guided flow, e.g. from the chat screen's quick-start cards. `draft` is a
 * message typed before there was anyone to answer it; it comes back to the chat box.
 */
export type Intent = { kind: "new-agent" } | { kind: "new-crew"; agentIds?: string[]; draft?: string } | { kind: "draft"; text: string; send?: boolean } | { kind: "app"; id: string } | { kind: "connect" };

/** Lets screens send the user to another tab (and straight into a flow). */
export interface Nav {
  go(tab: Tab, intent?: Intent): void;
  intent: Intent | null;
  clearIntent(): void;
}

/** Open a tab straight from a link such as …/#get-app or …/#settings. */
export function initialTab(): Tab {
  const h = location.hash.slice(1);
  return (["agents", "crews", "apps", "settings", "get-app", "computer"] as const).find((t) => t === h) ?? "chat";
}

export function SyncBadge({ app, compact }: { app: CrewbitState; compact?: boolean }) {
  if (app.sync.state === "off") return null;
  const label =
    app.sync.state === "syncing" ? "⟳ Syncing…" : app.sync.state === "error" ? "⚠️ Sync failed" : "✓ Synced to GitHub";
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
