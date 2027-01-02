// Lets screens send the user to another tab, straight into a guided flow. `draft`
// is a message typed before there was anyone to answer it; it comes back to the chat box.
export type Tab = "work" | "team" | "chat" | "agents" | "crews" | "skills" | "apps" | "routines" | "local" | "settings";
export type Intent = { kind: "new-agent" } | { kind: "new-crew"; agentIds?: string[]; draft?: string } | { kind: "draft"; text: string; send?: boolean } | { kind: "app"; id: string; add?: boolean; plan?: boolean } | { kind: "connect" } | { kind: "edit-agent" | "edit-crew"; id: string } | { kind: "gather"; agentIds: string[]; /** The Kin to change; without it, a new one. */ crewId?: string } | { kind: "member"; /** Empty for the whole team. */ key: string };
export interface Nav {
  go(tab: Tab, intent?: Intent): void;
  intent: Intent | null;
  clearIntent(): void;
  /** From a chat or a page of settings to the tab it was opened from. */
  back(): void;
}
