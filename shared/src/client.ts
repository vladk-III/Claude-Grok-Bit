// Talking to an optional Thingkin server, and folding run events into messages.
import { keyInTheOpen } from "./net";
import type { FetchLike } from "./engine/adapter";
import { sseData } from "./engine/sse";
import type { ChatMessage, RunEvent, RunRequest, ServerInfo } from "./types";

export interface ServerSettings {
  /** Base URL of the Thingkin server, e.g. http://192.168.1.20:8787. */
  url: string;
  token: string;
}

function headers(server: ServerSettings): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (server.token) h.Authorization = `Bearer ${server.token}`;
  return h;
}

function url(server: ServerSettings, path: string): string {
  return server.url.replace(/\/+$/, "") + path;
}

export async function fetchServerInfo(fetchImpl: FetchLike, server: ServerSettings): Promise<ServerInfo> {
  const open = server.token && keyInTheOpen(server.url);
  if (open) throw new Error(open);
  const res = await fetchImpl(url(server, "/api/info"), { headers: headers(server) });
  if (!res.ok) throw new Error(`Server responded ${res.status}`);
  return (await res.json()) as ServerInfo;
}

/** Run on a Thingkin server, calling onEvent for every event until the stream ends. */
export async function runOnServer(
  fetchImpl: FetchLike,
  server: ServerSettings,
  request: RunRequest,
  onEvent: (event: RunEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  // The request holds the user's AI keys.
  const open = keyInTheOpen(server.url);
  if (open) throw new Error(open);
  const res = await fetchImpl(url(server, "/api/run"), {
    method: "POST",
    headers: headers(server),
    body: JSON.stringify(request),
    signal,
  });
  if (!res.ok || !res.body) {
    let detail = "";
    try {
      detail = ((await res.json()) as { error?: string }).error ?? "";
    } catch {
      /* body was not JSON */
    }
    throw new Error(detail || `Server responded ${res.status}`);
  }
  for await (const data of sseData(res.body)) onEvent(JSON.parse(data) as RunEvent);
}

/**
 * Apply a run event to a message list, returning a new list. Each agent turn
 * becomes its own message, keyed by turnId.
 */
export function applyRunEvent(messages: ChatMessage[], event: RunEvent): ChatMessage[] {
  switch (event.type) {
    case "turn_start":
      return [
        ...messages,
        {
          id: event.turnId,
          role: "agent",
          agentId: event.agentId,
          agentName: event.agentName,
          model: event.model,
          text: "",
          createdAt: Date.now(),
        },
      ];
    case "text":
      return update(messages, event.turnId, (m) => ({ ...m, text: m.text + event.text, status: undefined }));
    case "thinking":
      return update(messages, event.turnId, (m) => ({ ...m, thinking: (m.thinking ?? "") + event.text }));
    case "search":
      return update(messages, event.turnId, (m) => ({ ...m, searches: [...(m.searches ?? []), event.query] }));
    case "status":
      return update(messages, event.turnId, (m) => ({ ...m, status: event.text || undefined }));
    case "tool":
      return update(messages, event.turnId, (m) => ({
        ...m,
        tools: [...(m.tools ?? []), { label: event.label, ok: event.ok }],
      }));
    case "app":
      return update(messages, event.turnId, (m) => ({ ...m, appId: event.appId }));
    case "draft":
      return update(messages, event.turnId, (m) => ({ ...m, draft: event.draft }));
    case "added":
      return update(messages, event.turnId, (m) => ({ ...m, added: [...(m.added ?? []), event.entry] }));
    case "seen":
      return update(messages, event.turnId, (m) => ({ ...m, seen: event.text, status: undefined, error: undefined }));
    case "asks":
      return update(messages, event.turnId, (m) => ({ ...m, asks: true }));
    case "turn_end":
      return update(messages, event.turnId, (m) => ({
        ...m,
        status: undefined,
        inputTokens: event.inputTokens,
        outputTokens: event.outputTokens,
      }));
    case "error":
      return event.turnId ? update(messages, event.turnId, (m) => ({ ...m, status: undefined, error: event.message })) : messages;
    default:
      return messages;
  }
}

function update(messages: ChatMessage[], id: string, fn: (m: ChatMessage) => ChatMessage): ChatMessage[] {
  return messages.map((m) => (m.id === id ? fn(m) : m));
}
