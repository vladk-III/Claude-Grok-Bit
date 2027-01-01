// Types shared by the engine, the server, the web app and the mobile app.

import type { Added } from "./apps/tasks";
import type { DayDraft } from "./apps/schedule";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * How requests are sent to a provider.
 * - anthropic:          the Claude API (via the Anthropic SDK)
 * - openai-compatible:  any `/chat/completions` API - OpenAI, DeepSeek,
 *                       Gemini, OpenRouter, Fireworks, Groq, Ollama, ...
 * - local:              a model downloaded from Hugging Face that runs on this
 *                       device (web app, WebGPU)
 */
export type ProviderKind = "anthropic" | "openai-compatible" | "local";

/** An AI provider the user has configured, with their own API key. */
export interface Provider {
  id: string;
  name: string;
  kind: ProviderKind;
  /** API root, e.g. https://api.deepseek.com/v1. Unused for anthropic. */
  baseUrl: string;
  /** Kept on the device only - never synced to GitHub. */
  apiKey: string;
  /** False for servers that ignore tool definitions (connectors are then not offered). */
  supportsTools?: boolean;
  /** Accepts a `grammar` that the reply has to follow (llama.cpp's format). */
  grammar?: boolean;
  /** How much its models can read at once, for providers without tools. */
  contextTokens?: number;
}

/** One persona: a system prompt plus model settings. */
export interface Agent {
  id: string;
  name: string;
  emoji: string;
  color: string;
  /** Short one-line description shown in pickers. */
  tagline: string;
  systemPrompt: string;
  /** Provider id; see Provider. */
  provider: string;
  /** Model id as the provider names it, e.g. claude-opus-5-5. */
  model: string;
  /** Thinking effort (Claude models only). */
  effort: Effort;
  /** Let the agent search the web and read pages. */
  webSearch: boolean;
  /** Connectors (see connectors.ts) whose read-only tools this agent may use. */
  connectors?: string[];
  /** Recipe skills it has, by id (skills.ts). Ones the user made exist only on their own device. */
  skills?: string[];
  /** What kind of Thing it is, which decides the skills it can learn; guessed from its name when not set. */
  kind?: "helper" | "finder" | "planner" | "writer" | "coder";
  /** False: it never asks another Thing for a skill it lacks. */
  friends?: boolean;
  /**
   * Crew researcher: answers first on each message, always searches, and shares
   * numbered sources the rest of the crew can use (so they needn't search again).
   */
  scout?: boolean;
  /** What the user thought of its latest answers, oldest first (team.ts). */
  record?: Verdict[];
  /** Given another chance at this time: earlier answers no longer count against it. */
  spared?: number;
  /** Which one in its line it is, after replacements. The first has none. */
  gen?: number;
}

/** The user's opinion of one answer. */
export interface Verdict {
  at: number;
  good: boolean;
  /** The message it is about. */
  msg: string;
  /** The crew it answered in. */
  crew?: string;
  /** What was wrong; an id from team.ts. */
  why?: string;
}

/** An agent the user let go, kept on this device to bring back. */
export interface FormerAgent extends Agent {
  gone: { at: number; places: { crew: Crew; at: number; sumsUp: boolean }[]; replacedBy?: string };
}

/**
 * How a crew's agents take turns on each user message.
 * - parallel:   everyone answers the user independently, at the same time.
 * - relay:      agents answer one after another, each seeing earlier answers.
 * - roundtable: like relay, repeated for several rounds - a discussion/debate.
 * - chain:      each does one step of a piece of research (engine/chain.ts):
 *               clear up the request, plan, look things up, find gaps, write.
 * - director:   one plans and makes up helpers, who work one after another for
 *               hours, each result checked (engine/mission.ts).
 */
export type CrewMode = "parallel" | "relay" | "roundtable" | "chain" | "director";

export interface Crew {
  id: string;
  name: string;
  agentIds: string[];
  mode: CrewMode;
  /** Number of rounds for roundtable mode (1-5). */
  rounds: number;
  /** Optional agent that reads everything and writes a final answer. */
  synthesizerId?: string;
  /** How far a helper chain goes. Thorough unless it says quick. */
  depth?: "quick" | "thorough";
  /** Longest time a director crew works on one job, unless the message says otherwise. */
  hours?: number;
}

/** One message in a conversation. Agent messages carry the agent id. */
/** A picture in a message. The picture itself stays on the device it was added on (see PictureStore). */
export interface Picture {
  id: string;
  width: number;
  height: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "agent";
  agentId?: string;
  /** Name snapshot, so transcripts still read well if the agent is deleted. */
  agentName?: string;
  /** Model snapshot, for the record. */
  model?: string;
  text: string;
  pictures?: Picture[];
  /** What the pictures show, written down for agents that can't see them. */
  seen?: string;
  thinking?: string;
  searches?: string[];
  /** Connector tools the agent used, for display. */
  tools?: { label: string; ok: boolean }[];
  /** What the agent is doing right now, shown until its reply starts. */
  status?: string;
  /** An app it built or changed, to open from the chat. */
  appId?: string;
  /** Entries it added to the user's apps, to take back from the chat. */
  added?: Added[];
  /** A schedule it drafted, to accept from the chat. */
  draft?: DayDraft;
  /** It asked the user something it needs before the work starts (helper chains). */
  asks?: boolean;
  error?: string;
  /** The user's opinion of this answer. */
  rating?: "good" | "bad";
  inputTokens?: number;
  outputTokens?: number;
  createdAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  crewId: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  /** A job shows on the work board; a chat only with who it is with. Older ones have none. */
  kind?: "job" | "chat";
  /** How many messages the user has seen. Older chats have none and count as seen. */
  seen?: number;
  /** Taken off the board. */
  away?: boolean;
  /** Written while agents were busy with something else; not sent yet. */
  waiting?: { text: string; pictures?: Picture[] };
}

/** fact: about the user. style: how they like answers. format: a layout to use again. */
export type MemoryKind = "fact" | "style" | "format";

/** Something the user agreed to have remembered in every chat. */
export interface Memory {
  id: string;
  kind: MemoryKind;
  /** In the user's words; for a layout, the request it was made for. */
  text: string;
  /** Layouts only: the answer's shape. */
  outline?: string;
  createdAt: number;
  updatedAt: number;
}

/** Everything needed to run one user message through a crew. */
export interface RunRequest {
  /** Agents taking part. Sent in full so the runner stays stateless. */
  agents: Agent[];
  /** Others it may ask for a skill nobody taking part has. */
  friends?: Agent[];
  /** Providers those agents use (keys may be blank when a server fills them in). */
  providers: Provider[];
  crew: Pick<Crew, "agentIds" | "mode" | "rounds" | "synthesizerId" | "depth" | "hours"> & {
    /** Nobody is there to answer, as in scheduled reports: don't ask, get on with it. */
    noQuestions?: boolean;
  };
  /** Full history, ending with the new user message. */
  history: ChatMessage[];
  /** What the user had remembered, for every agent's prompt. */
  memories?: Memory[];
  /** The pictures in the history, by id: JPEG data, base64-encoded. */
  pictures?: Record<string, string>;
}

/** Events emitted while a run streams. */
export type RunEvent =
  | { type: "turn_start"; turnId: string; agentId: string; agentName: string; model: string }
  | { type: "text"; turnId: string; text: string }
  | { type: "thinking"; turnId: string; text: string }
  | { type: "search"; turnId: string; query: string }
  | { type: "tool"; turnId: string; label: string; ok: boolean }
  | { type: "app"; turnId: string; appId: string }
  | { type: "added"; turnId: string; entry: Added }
  | { type: "draft"; turnId: string; draft: DayDraft }
  | { type: "asks"; turnId: string }
  /** What the pictures in a user message show; turnId is that message's id. */
  | { type: "seen"; turnId: string; text: string }
  /** What's happening now ("Searching the web"), until the reply starts. */
  | { type: "status"; turnId: string; text: string }
  | {
      type: "turn_end";
      turnId: string;
      stopReason: string | null;
      inputTokens: number;
      outputTokens: number;
    }
  | { type: "error"; turnId?: string; message: string }
  | { type: "done" };

export interface ServerInfo {
  ok: true;
  name: string;
  requiresToken: boolean;
  /** Provider kinds the server has its own keys for. */
  serverKeys: ProviderKind[];
}
