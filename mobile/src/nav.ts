// Lets screens send the user to another tab, straight into a guided flow. `draft`
// is a message typed before there was anyone to answer it; it comes back to the chat box.
export type Tab = "chat" | "agents" | "crews" | "apps" | "routines" | "local" | "settings";
export type Intent = { kind: "new-agent" } | { kind: "new-crew"; agentIds?: string[]; draft?: string } | { kind: "draft"; text: string; send?: boolean } | { kind: "app"; id: string; add?: boolean; plan?: boolean } | { kind: "connect" };
export interface Nav {
  go(tab: Tab, intent?: Intent): void;
  intent: Intent | null;
  clearIntent(): void;
}
