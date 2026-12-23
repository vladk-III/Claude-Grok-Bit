// Lets screens send the user to another tab, straight into a guided flow.
export type Tab = "chat" | "agents" | "crews" | "routines" | "local" | "settings";
export type Intent = { kind: "new-agent" } | { kind: "new-crew"; agentIds?: string[] };
export interface Nav {
  go(tab: Tab, intent?: Intent): void;
  intent: Intent | null;
  clearIntent(): void;
}
