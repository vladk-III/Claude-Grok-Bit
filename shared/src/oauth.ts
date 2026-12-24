// "Sign in with …" for services that hand out tokens (OAuth 2 with PKCE).
// Every sign-in comes back to one page of the web app, oauth.html, which passes
// the result on to the web app's window or, for the phone app, opens the app.
import type { FetchLike } from "./engine/adapter";

export const OAUTH_REDIRECT = "https://vladk-iii.github.io/Claude-Grok-Bit/oauth.html";

/** What a platform supplies: randomness, hashing and a way to show the sign-in page. */
export interface OAuthDevice {
  fetch: FetchLike;
  randomBytes(n: number): Uint8Array;
  sha256(text: string): Promise<Uint8Array>;
  /** Where sign-ins return to; the phone app and the public website share one address. */
  redirect: string;
  /** Marks the state so oauth.html knows where to send the user back to. */
  statePrefix: "web" | "app";
  /** Opens the page and resolves with the address it returned to. */
  authorize(url: string, state: string): Promise<string>;
}

export interface OAuthClient {
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret?: string;
  scope?: string;
  /** Extra parameters for the sign-in page. */
  params?: Record<string, string>;
  /** Service the token is for (RFC 8707), sent at every step. */
  resource?: string;
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  scope: string;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function base64url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = Math.min(4, Math.ceil(((bytes.length - i) * 4) / 3));
    for (let c = 0; c < chars; c++) out += B64[(n >> (18 - 6 * c)) & 63];
  }
  return out;
}

const form = (fields: Record<string, string | undefined>) =>
  Object.entries(fields)
    .filter((e): e is [string, string] => e[1] !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

function readQuery(url: string): Record<string, string> {
  const q = url.split("#")[0].split("?")[1] ?? "";
  return Object.fromEntries(
    q.split("&").filter(Boolean).map((p) => {
      const [k, v = ""] = p.split("=");
      return [decodeURIComponent(k), decodeURIComponent(v.replace(/\+/g, " "))];
    }),
  );
}

/** Shows the sign-in page and trades the result for tokens. */
export async function signIn(device: OAuthDevice, client: OAuthClient): Promise<OAuthTokens> {
  const state = `${device.statePrefix}.${base64url(device.randomBytes(24))}`;
  const verifier = base64url(device.randomBytes(48));
  const url = `${client.authorizeUrl}${client.authorizeUrl.includes("?") ? "&" : "?"}${form({
    response_type: "code",
    client_id: client.clientId,
    redirect_uri: device.redirect,
    scope: client.scope,
    state,
    code_challenge: base64url(await device.sha256(verifier)),
    code_challenge_method: "S256",
    resource: client.resource,
    ...client.params,
  })}`;
  const back = readQuery(await device.authorize(url, state));
  if (back.state !== state) throw new Error("The sign-in came back for something else. Please try again.");
  if (back.error || !back.code) {
    throw new Error(back.error === "access_denied" ? "Sign-in was cancelled." : back.error_description || back.error || "Sign-in failed.");
  }
  return token(device.fetch, client, { grant_type: "authorization_code", code: back.code, redirect_uri: device.redirect, code_verifier: verifier });
}

/**
 * Sign-in for a web page that has no secret: the token comes straight back, lasts
 * about an hour and can't be renewed without the user.
 */
export async function signInForToken(device: OAuthDevice, client: OAuthClient): Promise<OAuthTokens> {
  const state = `${device.statePrefix}.${base64url(device.randomBytes(24))}`;
  const url = `${client.authorizeUrl}?${form({ response_type: "token", client_id: client.clientId, redirect_uri: device.redirect, scope: client.scope, state })}`;
  const back = readQuery((await device.authorize(url, state)).replace("#", "?"));
  if (back.state !== state) throw new Error("The sign-in came back for something else. Please try again.");
  if (!back.access_token) throw new Error(back.error === "access_denied" || !back.error ? "Sign-in was cancelled." : back.error);
  return { accessToken: back.access_token, expiresAt: Date.now() + Number(back.expires_in ?? 3600) * 1000, scope: back.scope ?? "" };
}

/** A fresh access token from a refresh token. */
export async function refresh(fetchImpl: FetchLike, client: OAuthClient, tokens: OAuthTokens): Promise<OAuthTokens> {
  const next = await token(fetchImpl, client, { grant_type: "refresh_token", refresh_token: tokens.refreshToken });
  return { ...next, refreshToken: next.refreshToken ?? tokens.refreshToken, scope: next.scope || tokens.scope };
}

/** The sign-in is no longer valid; the user has to sign in again. */
export class SignInExpired extends Error {}

async function token(fetchImpl: FetchLike, client: OAuthClient, fields: Record<string, string | undefined>): Promise<OAuthTokens> {
  const res = await fetchImpl(client.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form({ ...fields, client_id: client.clientId, client_secret: client.clientSecret, resource: client.resource }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !body.access_token) {
    const why = body.error_description || body.error || `error ${res.status}`;
    if (body.error === "invalid_grant") throw new SignInExpired(`The sign-in has ended (${why}). Sign in again.`);
    throw new Error(`Sign-in failed: ${why}`);
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
    scope: body.scope ?? "",
  };
}

/** Whether a token still works for at least a minute. */
export const isFresh = (t: OAuthTokens) => t.expiresAt > Date.now() + 60_000;
