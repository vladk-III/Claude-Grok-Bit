// "Other apps": services that offer their tools over the Model Context Protocol
// (MCP). One connection to a service like Composio or Zapier brings Gmail, Outlook,
// Slack, Notion and many more, each connected there with a normal sign-in.
import { keyInTheOpen } from "./net";
import { z } from "zod";
import type { Approval, ToolSpec } from "./connectors";
import type { FetchLike } from "./engine/adapter";
import { sseData } from "./engine/sse";
import { isFresh, refresh, signIn, SignInExpired, type OAuthClient, type OAuthDevice, type OAuthTokens } from "./oauth";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The service says it only reads. */
  readOnly: boolean;
}

/** A connected service. Kept on the device, never synced. */
export interface AppConnection {
  id: string;
  name: string;
  icon: string;
  url: string;
  /** Header with the user's key, for services that use one. */
  header?: { name: string; value: string };
  oauth?: { client: OAuthClient; tokens: OAuthTokens };
  tools: McpTool[];
}

export interface AppService {
  id: string;
  name: string;
  icon: string;
  description: string;
  url: string;
  /** The service turns browsers away, so only the phone app can reach it. */
  phoneOnly?: boolean;
  /** How the user signs in: in a browser window, or with a key they paste. */
  auth: { kind: "oauth" } | { kind: "key"; header: string; prefix?: string; keyUrl: string; steps: string[]; looksLike?: RegExp };
}

export const APP_SERVICES: AppService[] = [
  {
    id: "composio",
    name: "Composio",
    icon: "🧩",
    description: "Gmail, Outlook, Slack, Google Docs, Notion and hundreds more, each with a normal sign-in. Has a free plan.",
    url: "https://connect.composio.dev/mcp",
    auth: {
      kind: "key",
      header: "x-consumer-api-key",
      keyUrl: "https://dashboard.composio.dev",
      steps: [
        "Open Composio, sign up for free and choose the version for yourself (Composio For You).",
        "Open Install, copy your API key (it starts with ck_) and paste it here.",
        "Then ask a Thing, for example, “connect my Gmail”. It gives you a sign-in link.",
      ],
      looksLike: /^ck_/,
    },
  },
  {
    id: "zapier",
    name: "Zapier",
    icon: "⚡",
    description: "Thousands of apps, if you use Zapier. Actions count towards your Zapier plan.",
    url: "https://mcp.zapier.com/api/v1/connect",
    phoneOnly: true,
    auth: { kind: "oauth" },
  },
  {
    id: "notion",
    name: "Notion",
    icon: "📓",
    description: "Your Notion pages and databases.",
    url: "https://mcp.notion.com/mcp",
    auth: { kind: "oauth" },
  },
  {
    id: "github",
    name: "GitHub",
    icon: "🐙",
    description: "Your repositories, issues and pull requests.",
    url: "https://api.githubcopilot.com/mcp/",
    auth: {
      kind: "key",
      header: "Authorization",
      prefix: "Bearer ",
      keyUrl: "https://github.com/settings/personal-access-tokens/new",
      steps: ["Create a token with access to the repositories you want Things to use.", "Copy it and paste it here."],
    },
  },
];

const VERSION = "2025-06-18";
/** More than this and models start picking the wrong one. */
const MAX_TOOLS = 60;
const origin = (url: string) => url.match(/^https?:\/\/[^/]+/)?.[0] ?? url;
const pathOf = (url: string) => url.slice(origin(url).length).split("?")[0].replace(/\/$/, "");

class NeedsSignIn extends Error {
  constructor(readonly metadata?: string) {
    super("This service needs you to sign in.");
  }
}

interface RpcReply {
  id?: number;
  result?: unknown;
  error?: { message?: string };
}

/** One short session with a service: say hello, then ask one thing. */
async function session<T>(fetchImpl: FetchLike, url: string, auth: Record<string, string>, work: (ask: (method: string, params?: unknown) => Promise<unknown>) => Promise<T>): Promise<T> {
  const open = Object.keys(auth).length > 0 && keyInTheOpen(url);
  if (open) throw new Error(open);
  let id = 0;
  let sessionId: string | undefined;
  const post = async (method: string, params: unknown, notify = false) => {
    const mine = notify ? undefined : ++id;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      let res: Awaited<ReturnType<FetchLike>>;
      try {
        res = await fetchImpl(url, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            ...(method !== "initialize" && { "MCP-Protocol-Version": VERSION }),
            ...(sessionId && { "Mcp-Session-Id": sessionId }),
            ...auth,
          },
          body: JSON.stringify({ jsonrpc: "2.0", ...(mine !== undefined && { id: mine }), method, ...(params !== undefined && { params }) }),
        });
      } catch {
        throw new Error(controller.signal.aborted ? "The service took too long to answer." : "Couldn't reach the service. In the web app, some services don't allow it; the phone app can still connect to them.");
      }
      const got = (name: string) => (res as { headers?: { get(n: string): string | null } }).headers?.get(name) ?? undefined;
      if (res.status === 401) throw new NeedsSignIn(got("www-authenticate")?.match(/resource_metadata="([^"]+)"/)?.[1]);
      if (!res.ok) throw new Error(`The service answered with an error (${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
      sessionId = got("mcp-session-id") ?? sessionId;
      if (notify) return undefined;
      let reply: RpcReply | undefined;
      if (got("content-type")?.includes("text/event-stream") && res.body) {
        for await (const data of sseData(res.body)) {
          const m = JSON.parse(data) as RpcReply;
          if (m.id === mine) {
            reply = m;
            break;
          }
        }
      } else reply = (await res.json()) as RpcReply;
      if (!reply) throw new Error("The service didn't answer.");
      if (reply.error) throw new Error(reply.error.message ?? "The service reported an error.");
      return reply.result;
    } finally {
      clearTimeout(timer);
    }
  };
  await post("initialize", { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: "Thingkin", version: "1.0" } });
  await post("notifications/initialized", undefined, true);
  return work((method, params) => post(method, params ?? {}));
}

async function listTools(fetchImpl: FetchLike, url: string, auth: Record<string, string>): Promise<McpTool[]> {
  return session(fetchImpl, url, auth, async (ask) => {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    do {
      const page = (await ask("tools/list", cursor ? { cursor } : {})) as {
        tools: { name: string; description?: string; inputSchema?: Record<string, unknown>; annotations?: { readOnlyHint?: boolean } }[];
        nextCursor?: string;
      };
      for (const t of page.tools) {
        tools.push({
          name: t.name,
          description: (t.description ?? "").slice(0, 2000),
          inputSchema: t.inputSchema ?? { type: "object", properties: {} },
          readOnly: t.annotations?.readOnlyHint === true,
        });
      }
      cursor = page.nextCursor;
    } while (cursor && tools.length < MAX_TOOLS);
    return tools.slice(0, MAX_TOOLS);
  });
}

/** Finds out how to sign in to a service and registers this app with it. */
async function discover(device: OAuthDevice, url: string, metadataUrl?: string): Promise<OAuthClient> {
  const get = async <T>(u: string): Promise<T | null> => {
    try {
      const res = await device.fetch(u, { headers: { Accept: "application/json" } });
      return res.ok ? ((await res.json()) as T) : null;
    } catch {
      return null;
    }
  };
  const first = async <T>(urls: (string | undefined)[]) => {
    for (const u of urls) {
      const found = u ? await get<T>(u) : null;
      if (found) return found;
    }
    return null;
  };
  const wellKnown = (base: string, name: string) => [`${origin(base)}/.well-known/${name}${pathOf(base)}`, `${origin(base)}/.well-known/${name}`];
  const resource = await first<{ resource?: string; authorization_servers?: string[]; scopes_supported?: string[] }>([
    metadataUrl && origin(metadataUrl) === origin(url) ? metadataUrl : undefined,
    ...wellKnown(url, "oauth-protected-resource"),
  ]);
  const server = resource?.authorization_servers?.[0] ?? origin(url);
  const meta = await first<{ authorization_endpoint?: string; token_endpoint?: string; registration_endpoint?: string }>([
    ...wellKnown(server, "oauth-authorization-server"),
    ...wellKnown(server, "openid-configuration"),
  ]);
  const ends = [meta?.authorization_endpoint, meta?.token_endpoint, meta?.registration_endpoint];
  if (!meta || ends.some((e) => !e?.startsWith("https://"))) throw new Error("This service doesn't let apps sign in by themselves. If it offers a key, connect with that.");
  const res = await device.fetch(meta.registration_endpoint!, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Thingkin",
      redirect_uris: [device.redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  const reg = (await res.json().catch(() => ({}))) as { client_id?: string; client_secret?: string; error_description?: string };
  if (!res.ok || !reg.client_id) throw new Error(`The service didn't accept this app: ${reg.error_description ?? res.status}`);
  return {
    authorizeUrl: meta.authorization_endpoint!,
    tokenUrl: meta.token_endpoint!,
    clientId: reg.client_id,
    clientSecret: reg.client_secret,
    scope: resource?.scopes_supported?.join(" ") || undefined,
    resource: resource?.resource ?? url,
  };
}

const bearer = (t: OAuthTokens) => ({ Authorization: `Bearer ${t.accessToken}` });

/** Connects a service: with a key if one is given, else signing in if it asks for that. */
export async function connectApp(
  device: OAuthDevice,
  app: { id: string; name: string; icon: string; url: string; header?: { name: string; value: string } },
): Promise<AppConnection> {
  if (!/^https:\/\//i.test(app.url)) throw new Error("The address has to start with https://");
  const { id, name, icon, url, header } = app;
  const base = { id, name, icon, url, ...(header && { header }) };
  try {
    return { ...base, tools: await listTools(device.fetch, url, header ? { [header.name]: header.value } : {}) };
  } catch (err) {
    if (!(err instanceof NeedsSignIn)) throw err;
    if (header) throw new Error("The service didn't accept this key. Check that you copied all of it.");
    const client = await discover(device, url, err.metadata);
    const tokens = await signIn(device, client);
    return { ...base, oauth: { client, tokens }, tools: await listTools(device.fetch, url, bearer(tokens)) };
  }
}

export interface AppStore {
  list(): AppConnection[];
  update(app: AppConnection): Promise<void>;
}

/** Tool names must be unique across services and fit the AI providers' rules. */
export const appToolName = (app: Pick<AppConnection, "id">, tool: string) => `${app.id}__${tool}`.replace(/[^\w-]/g, "_").slice(0, 64);

/** The tools of every connected service, as an agent sees them. */
export function appToolSpecs(apps: AppConnection[]): ToolSpec[] {
  return apps.flatMap((app) =>
    app.tools.map((t): ToolSpec => {
      const nice = t.name.replace(/^[A-Z]+_(?=[A-Z])/, "").replace(/[_-]+/g, " ").toLowerCase();
      return {
        name: appToolName(app, t.name),
        connector: "apps",
        description: `[${app.name}] ${t.description}`,
        schema: z.looseObject({}),
        jsonSchema: t.inputSchema,
        label: () => `${app.name}: ${nice}`,
        ...(!t.readOnly && {
          confirm: (input: unknown): Approval => ({
            title: `Let ${app.name} do this: ${nice}?`,
            detail: readable(input),
            kind: `${app.id}:${t.name}`,
          }),
        }),
      };
    }),
  );
}

/** Everything that will be sent, one field per line. */
function readable(input: unknown): string {
  const fields = Object.entries((input ?? {}) as Record<string, unknown>);
  return fields.map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v, null, 1)}`).join("\n") || "(no details)";
}

export async function runAppTool(fetchImpl: FetchLike, store: AppStore, toolName: string, input: unknown): Promise<string> {
  for (const app of store.list()) {
    const tool = app.tools.find((t) => appToolName(app, t.name) === toolName);
    if (!tool) continue;
    const again = `The sign-in to ${app.name} has ended. Ask the user to connect it again in Settings → Connectors.`;
    let auth: Record<string, string> = app.header ? { [app.header.name]: app.header.value } : {};
    if (app.oauth) {
      let { tokens } = app.oauth;
      if (!isFresh(tokens) && tokens.refreshToken) {
        try {
          tokens = await refresh(fetchImpl, app.oauth.client, tokens);
        } catch (err) {
          throw err instanceof SignInExpired ? new Error(again) : err;
        }
        await store.update({ ...app, oauth: { ...app.oauth, tokens } });
      }
      auth = bearer(tokens);
    }
    try {
      const result = (await session(fetchImpl, app.url, auth, (ask) => ask("tools/call", { name: tool.name, arguments: input }))) as {
        content?: { type: string; text?: string }[];
        structuredContent?: unknown;
        isError?: boolean;
      };
      const text = (result.content ?? []).map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n") || JSON.stringify(result.structuredContent ?? "Done.");
      if (result.isError) throw new Error(text);
      return text;
    } catch (err) {
      throw err instanceof NeedsSignIn ? new Error(again) : err;
    }
  }
  throw new Error("That app isn't connected any more.");
}

/** Parses saved connections, dropping anything unreadable. */
export function parseApps(raw: string | null): AppConnection[] {
  try {
    const list = JSON.parse(raw ?? "[]") as AppConnection[];
    return Array.isArray(list) ? list.filter((a) => a?.id && a.url && Array.isArray(a.tools)) : [];
  } catch {
    return [];
  }
}

/** An id for a service added by address: "mcp.example.com" becomes "example". */
export function appIdFor(url: string, taken: string[]): string {
  const host = url.replace(/^https?:\/\//i, "").split(/[/:?]/)[0].replace(/^(mcp|api|www)\./, "").split(".")[0].replace(/[^a-z0-9]/gi, "").toLowerCase() || "app";
  let id = host;
  for (let n = 2; taken.includes(id); n++) id = `${host}${n}`;
  return id;
}
