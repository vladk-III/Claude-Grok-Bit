// Email over IMAP/SMTP, connector services over MCP, and Google, against stand-ins.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import type { FetchLike } from "./engine/adapter";
import { runCrew } from "./engine/run";
import { accountsHost, createAccounts } from "./accounts";
import { createGoogleTools, docRequests, gmailQuery, parseGoogleClient, type GoogleAccount } from "./google";
import { buildMessage, checkMail, decodeHeader, mailServiceFor, parseMessage, readMail, searchMail, sendMail, type MailAccount, type MailConnect } from "./mail";
import { appToolSpecs, connectApp, runAppTool, type AppConnection } from "./mcp";
import { signInForToken, type OAuthDevice } from "./oauth";
import { blankAgent } from "./presets";
import type { RunEvent } from "./types";

const account: MailAccount = { address: "me@gmail.com", password: 'ab"cd', imapHost: "imap.gmail.com", smtpHost: "smtp.gmail.com" };

/** A mail server that answers each line it's sent; replies arrive in small pieces. */
function mailServer(answer: (line: string) => string, greeting: string) {
  const log: string[] = [];
  const connect: MailConnect = async (host, port) => {
    log.push(`connect ${host}:${port}`);
    let out = greeting;
    let wake: (() => void) | null = null;
    return {
      async write(bytes) {
        log.push(bytes.replace(/\r\n$/, ""));
        out += answer(bytes.replace(/\r\n$/, ""));
        wake?.();
      },
      async read() {
        while (!out) await new Promise<void>((r) => (wake = r));
        const piece = out.slice(0, 7);
        out = out.slice(7);
        return piece;
      },
      close: () => void log.push("close"),
    };
  };
  return { connect, log };
}

const lit = (s: string) => `{${s.length}}\r\n${s}`;
const imap = mailServer((line) => {
  const [tag, cmd] = [line.split(" ")[0], line.slice(line.indexOf(" ") + 1)];
  const ok = `${tag} OK done\r\n`;
  if (cmd.startsWith("LOGIN")) return cmd === 'LOGIN "me@gmail.com" "ab\\"cd"' ? ok : `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`;
  if (cmd.startsWith("LIST")) return `* LIST (\\HasNoChildren) "/" "INBOX"\r\n* LIST (\\All \\HasNoChildren) "/" "[Gmail]/Alle Nachrichten"\r\n${ok}`;
  if (cmd.startsWith("UID SEARCH")) return `* SEARCH 5 9\r\n${ok}`;
  if (cmd.includes("BODY.PEEK[TEXT]")) {
    const mail = (uid: number, from: string, subject: string, text: string) =>
      `* ${uid} FETCH (UID ${uid} FLAGS (${uid === 5 ? "\\Seen" : ""}) INTERNALDATE "2${uid === 5 ? 1 : 3}-Dec-2026 10:00:00 +0000" BODY[HEADER.FIELDS (FROM SUBJECT CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] ${lit(
        `From: ${from}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n`,
      )} BODY[TEXT]<0> ${lit(text)})\r\n`;
    return mail(5, "Old <old@x.com>", "Old", "First") + mail(9, "Delta <a@delta.com>", "=?UTF-8?Q?Your_flight_=E2=9C=88?=", "Gate caf=C3=A9 =\r\nopens 9:00") + ok;
  }
  if (cmd.includes("BODY.PEEK[]")) {
    return `* 9 FETCH (UID 9 BODY[]<0> ${lit('From: a@delta.com\r\nTo: me@gmail.com\r\nSubject: Hi\r\nContent-Type: multipart/alternative; boundary="b1"\r\n\r\n--b1\r\nContent-Type: text/html\r\n\r\n<p>Rich</p>\r\n--b1\r\nContent-Type: text/plain\r\nContent-Transfer-Encoding: base64\r\n\r\nUGxhaW4gd29yZHM=\r\n--b1--\r\n')})\r\n${ok}`;
  }
  return ok;
}, "* OK ready\r\n");

test("email is searched and read over IMAP without changing anything", async () => {
  const rows = JSON.parse(await searchMail(imap.connect, account, { from: "Delta", days: 7 })) as Record<string, unknown>[];
  assert.deepEqual(rows.map((r) => [r.id, r.subject, r.unread, r.snippet]), [
    ["9", "Your flight ✈", true, "Gate café opens 9:00"],
    ["5", "Old", false, "First"],
  ]);
  assert.ok(imap.log.includes('A4 UID SEARCH X-GM-RAW "from:(Delta) newer_than:7d"'), imap.log.join("\n"));
  assert.ok(imap.log.includes('A3 EXAMINE "[Gmail]/Alle Nachrichten"'));
  assert.ok(!imap.log.some((l) => /\b(SELECT|STORE|EXPUNGE)\b|BODY\[/.test(l)));
  assert.match(await readMail(imap.connect, account, "9"), /Subject: Hi\n\nPlain words$/);
  await assert.rejects(readMail(imap.connect, account, "9 STORE"), /No such email/);
  await assert.rejects(checkMail(imap.connect, { ...account, password: "wrong" }), /didn't accept the password.*app password/);
});

test("words with accents reach the mail server as UTF-8", async () => {
  const server = mailServer((line) => {
    if (line.includes("SEARCH")) return "+ go\r\n";
    if (line === "caf\u00c3\u00a9") return "* SEARCH\r\nA3 OK\r\n";
    return `${line.split(" ")[0]} OK\r\n`;
  }, "* OK\r\n");
  assert.equal(await searchMail(server.connect, { ...account, imapHost: "imap.x.com" }, { query: "café" }), "No emails match.");
  assert.ok(server.log.includes("A3 UID SEARCH CHARSET UTF-8 TEXT {5}"));
});

test("sending: the message arrives whole and can't gain other recipients", async () => {
  const smtp = mailServer((line) => (line.startsWith("EHLO") ? "250-hi\r\n250 AUTH\r\n" : line === "DATA" ? "354 go\r\n" : "250 ok\r\n"), "220 hi\r\n");
  assert.equal(await sendMail(smtp.connect, account, { to: "Sam <sam@x.com>", subject: "Grüße", body: "Hello\n.\nBye" }), "Sent to sam@x.com.");
  assert.equal(smtp.log[0], "connect smtp.gmail.com:465");
  const sent = parseMessage(smtp.log.find((l) => l.includes("Subject:"))!.replace(/\r\n\.$/, ""));
  assert.equal(sent.subject, "Grüße");
  assert.equal(sent.text, "Hello\r\n.\r\nBye");
  assert.throws(() => buildMessage({ to: "a@x.com\r\nBcc: b@x.com", subject: "", body: "x" }), /Not an email address/);
  assert.ok(!/\r\nBcc:/.test(buildMessage({ to: "a@x.com", subject: "Hi\r\nBcc: b@x.com", body: "x" })));
  const long = "Ein sehr langer Betreff mit Ümläuten und 🎉 am Ende des Textes";
  assert.equal(decodeHeader(buildMessage({ to: "a@x.com", subject: long, body: "x" }).match(/Subject: ([\s\S]*?)\r\nDate/)![1]), long);
});

test("email services are recognised by address", () => {
  assert.equal((mailServiceFor("Me@Gmail.com") as { name: string }).name, "Gmail");
  assert.equal(mailServiceFor("me@outlook.com"), "microsoft");
  assert.equal(mailServiceFor("me@mycompany.com"), null);
});

// ---- connector services --------------------------------------------------------------------

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } }) as unknown as Awaited<ReturnType<FetchLike>>;

function service() {
  const log: string[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === "/.well-known/oauth-protected-resource/mcp") return json({ resource: "https://mcp.x.com/mcp", authorization_servers: ["https://login.x.com"] });
    if (u.href === "https://login.x.com/.well-known/oauth-authorization-server")
      return json({ authorization_endpoint: "https://login.x.com/go", token_endpoint: "https://login.x.com/token", registration_endpoint: "https://login.x.com/register" });
    if (u.pathname === "/register") return json({ client_id: "c1" }, 201);
    if (u.pathname === "/token") {
      const p = new URLSearchParams(init!.body);
      log.push(p.get("grant_type")!);
      if (p.get("grant_type") === "authorization_code") {
        const challenge = createHash("sha256").update(p.get("code_verifier")!).digest("base64url");
        assert.equal(challenge, state.challenge);
      }
      return json({ access_token: `t${log.length}`, refresh_token: "r", expires_in: 3600 });
    }
    if (u.pathname !== "/mcp") return json({}, 404);
    if (!init?.headers?.Authorization) return json({}, 401);
    const m = JSON.parse(init.body!) as { id?: number; method: string; params: { name?: string; arguments?: unknown } };
    if (m.method === "initialize") return json({ jsonrpc: "2.0", id: m.id, result: {} }, 200, { "mcp-session-id": "s1" });
    assert.equal(init.headers["Mcp-Session-Id"], "s1");
    if (m.method.startsWith("notifications/")) return new Response(null, { status: 202 }) as never;
    const result =
      m.method === "tools/list"
        ? {
            tools: [
              { name: "SLACK_FIND", description: "Find messages", inputSchema: { type: "object", properties: { q: { type: "string" } } }, annotations: { readOnlyHint: true } },
              { name: "SLACK_SEND", description: "Send", inputSchema: { type: "object" } },
            ],
          }
        : { content: [{ type: "text", text: `did ${m.params.name} ${JSON.stringify(m.params.arguments)}` }] };
    if (m.method === "tools/call") log.push(m.params.name!);
    // As a stream, with something else first.
    return new Response(`data: {"jsonrpc":"2.0","method":"notifications/progress"}\n\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result })}\n\n`, {
      headers: { "content-type": "text/event-stream" },
    }) as never;
  };
  const state = { challenge: "" };
  const device: OAuthDevice = {
    fetch: fetchImpl,
    randomBytes: (n) => new Uint8Array(randomBytes(n)),
    sha256: async (t) => new Uint8Array(createHash("sha256").update(t).digest()),
    redirect: "https://app.x/oauth.html",
    statePrefix: "web",
    async authorize(url, st) {
      const u = new URL(url);
      state.challenge = u.searchParams.get("code_challenge")!;
      assert.equal(u.searchParams.get("resource"), "https://mcp.x.com/mcp");
      return `https://app.x/oauth.html?code=abc&state=${encodeURIComponent(st)}`;
    },
  };
  return { fetchImpl, device, log };
}

test("a connector service: sign in, list tools, run one, renew the sign-in", async () => {
  const { device, fetchImpl, log } = service();
  let app = await connectApp(device, { id: "x", name: "X", icon: "🧩", url: "https://mcp.x.com/mcp" });
  assert.deepEqual(app.tools.map((t) => [t.name, t.readOnly]), [["SLACK_FIND", true], ["SLACK_SEND", false]]);
  const store = { list: () => [app], update: async (a: AppConnection) => void (app = a) };
  assert.equal(await runAppTool(fetchImpl, store, "x__SLACK_FIND", { q: "hi" }), 'did SLACK_FIND {"q":"hi"}');
  app.oauth!.tokens.expiresAt = 0;
  await runAppTool(fetchImpl, store, "x__SLACK_FIND", {});
  assert.deepEqual(log, ["authorization_code", "SLACK_FIND", "refresh_token", "SLACK_FIND"]);
  await assert.rejects(connectApp(device, { id: "x", name: "X", icon: "", url: "http://mcp.x.com/mcp" }), /https/);
  await assert.rejects(connectApp({ ...device, authorize: async () => "https://app.x/oauth.html?code=abc&state=other" }, { id: "x", name: "X", icon: "", url: "https://mcp.x.com/mcp" }), /something else/);
});

test("tools that change something run only after the user's OK", async () => {
  const { device, fetchImpl, log } = service();
  const app = await connectApp(device, { id: "x", name: "X", icon: "🧩", url: "https://mcp.x.com/mcp" });
  const run = async (confirm?: () => Promise<boolean>) => {
    log.length = 0;
    const replies: string[] = [];
    let n = 0;
    const model: FetchLike = async (_u, init) => {
      const body = JSON.parse(init!.body!) as { messages: { role: string; content: string }[] };
      replies.push(body.messages.at(-1)!.content);
      const delta =
        n++ === 0
          ? { tool_calls: [{ index: 0, id: "1", function: { name: "x__SLACK_SEND", arguments: '{"text":"hi"}' } }, { index: 1, id: "2", function: { name: "x__SLACK_FIND", arguments: "{}" } }] }
          : { content: "ok" };
      return new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: n === 1 ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`) as never;
    };
    const events: RunEvent[] = [];
    await runCrew(
      {
        agents: [{ ...blankAgent("a"), provider: "p", model: "m", webSearch: false, connectors: ["apps"] }],
        providers: [{ id: "p", name: "P", kind: "openai-compatible", baseUrl: "https://x/v1", apiKey: "k" }],
        crew: { agentIds: ["a"], mode: "relay", rounds: 1 },
        history: [{ id: "u", role: "user", text: "Say hi in Slack", createdAt: 0 }],
      },
      (e) => events.push(e),
      new AbortController().signal,
      model,
      {
        tools: { available: () => ["apps"], extraTools: () => appToolSpecs([app]), run: (name, input) => runAppTool(fetchImpl, { list: () => [app], update: async () => {} }, name, input) },
        confirm,
      },
    );
    return [...log].sort();
  };
  assert.deepEqual(await run(async () => true), ["SLACK_FIND", "SLACK_SEND"]);
  assert.deepEqual(await run(async () => false), ["SLACK_FIND"]);
  assert.deepEqual(await run(undefined), ["SLACK_FIND"]); // nobody there to ask
});

test("Google Docs: light Markdown becomes styled text at the right places", () => {
  const reqs = docRequests("# Trip\n**Pack** warm\n- socks\n- hat\n1. go", 10, true) as Record<string, any>[];
  const text = reqs[0].insertText.text as string;
  assert.equal(text, "\nTrip\nPack warm\nsocks\nhat\ngo");
  const at = (r: { startIndex: number; endIndex: number }) => text.slice(r.startIndex - 10, r.endIndex - 10);
  const heading = reqs.find((r) => r.updateParagraphStyle?.paragraphStyle.namedStyleType === "HEADING_1")!;
  assert.equal(at(heading.updateParagraphStyle.range), "Trip\n");
  assert.equal(at(reqs.find((r) => r.updateTextStyle?.textStyle.bold)!.updateTextStyle.range), "Pack");
  assert.deepEqual(reqs.filter((r) => r.createParagraphBullets).map((r) => at(r.createParagraphBullets.range)), ["socks\nhat\n", "go"]);
});

test("Google Docs: creating, adding, and changing; the approval names the real document", async () => {
  const sent: { url: string; body: any }[] = [];
  const google = { tokens: { accessToken: "t", expiresAt: Date.now() + 1e6, scope: "https://www.googleapis.com/auth/documents https://www.googleapis.com/auth/drive.readonly" }, clientId: "", clientSecret: "" };
  const accounts = createAccounts({ getItem: (k) => (k.includes("google") ? JSON.stringify(google) : null), setItem: () => {} });
  await accounts.load();
  let found = 1;
  const host = accountsHost(accounts, async (url, init) => {
    if (init?.method === "POST") sent.push({ url, body: JSON.parse(init.body!) });
    if (url.endsWith(":batchUpdate")) return json({ replies: [{ replaceAllText: { occurrencesChanged: found } }] });
    if (init?.method === "POST") return json({ documentId: "new1" });
    return json({ title: "Groceries", body: { content: [{ endIndex: 1 }, { endIndex: 30 }] } });
  });
  assert.ok(host.supports!("docs_append"));
  assert.match(await host.run("docs_create", { title: "Plan", content: "Hi" }), /Created "Plan": https:\/\/docs\.google\.com\/document\/d\/new1/);
  assert.equal(await host.target!("docs_append", { id: "d1" }), "Document: Groceries");
  assert.match(await host.run("docs_append", { id: "d1", content: "Milk" }), /Added to "Groceries"/);
  assert.deepEqual(sent.at(-1)!.body.requests[0], { insertText: { location: { index: 29 }, text: "\nMilk" } });
  assert.match(await host.run("docs_replace", { id: "d1", find: "a", replace: "b" }), /Changed 1 place/);
  found = 0;
  await assert.rejects(host.run("docs_replace", { id: "d1", find: "a", replace: "b" }), /isn't in the document/);
});

test("Google through the phone: tokens renew silently, once more after a refusal, and end cleanly", async () => {
  let saved: GoogleAccount = { clientId: "", clientSecret: "", via: "android", tokens: { accessToken: "a", expiresAt: 0, scope: "s" } };
  const asked: (string | undefined)[] = [];
  let end = false;
  const { run } = createGoogleTools(
    async (_u, init) => (init!.headers!.Authorization === "Bearer good" ? json({ files: [] }) : json({ error: {} }, 401)),
    { get: () => saved, set: async (a) => void (saved = a) },
    async (_s, ask, stale) => {
      assert.equal(ask, false);
      if (end) throw Object.assign(new Error("x"), { code: "ERR_GOOGLE_SIGN_IN_NEEDED" });
      asked.push(stale);
      return { accessToken: asked.length > 1 ? "good" : "old", scope: "s" };
    },
  );
  assert.equal(await run("drive_search", {}), "No files match.");
  assert.deepEqual(asked, [undefined, "old"]);
  end = true;
  saved.tokens!.expiresAt = 0;
  await assert.rejects(run("drive_search", {}), /Sign in again/);
  assert.equal(saved.expired, true);
});

test("a web page signs in without a secret", async () => {
  const device = { fetch: async () => json({}), randomBytes: (n: number) => new Uint8Array(randomBytes(n)), sha256: async () => new Uint8Array(), redirect: "https://app.x/oauth.html", statePrefix: "web" as const,
    authorize: async (url: string, st: string) => {
      assert.equal(new URL(url).searchParams.get("response_type"), "token");
      return `https://app.x/oauth.html#state=${encodeURIComponent(st)}&access_token=tok&expires_in=3599&scope=a%20b`;
    } };
  const t = await signInForToken(device, { authorizeUrl: "https://g/auth", tokenUrl: "", clientId: "c", scope: "a b" });
  assert.deepEqual([t.accessToken, t.scope, t.refreshToken], ["tok", "a b", undefined]);
  await assert.rejects(signInForToken({ ...device, authorize: async (_u, st) => `https://app.x/oauth.html#state=${encodeURIComponent(st)}&error=access_denied` }, { authorizeUrl: "https://g/auth", tokenUrl: "", clientId: "c" }), /cancelled/);
});

// ---- Google ----------------------------------------------------------------------------------

test("Google: the client file is read, sign-ins renew themselves, and end cleanly", async () => {
  const id = "123-abc.apps.googleusercontent.com";
  assert.deepEqual(parseGoogleClient(`{"web":{"client_id":"${id}","client_secret":"GOCSPX-a_b-c"}}`), { clientId: id, clientSecret: "GOCSPX-a_b-c" });
  assert.equal(parseGoogleClient(id), null);
  let saved: GoogleAccount = { clientId: id, clientSecret: "s", tokens: { accessToken: "old", refreshToken: "r", expiresAt: 0, scope: "a" } };
  let ended = false;
  const urls: string[] = [];
  const { run: tools } = createGoogleTools(
    async (url, init) => {
      urls.push(url);
      if (url.endsWith("/token")) return ended ? json({ error: "invalid_grant" }, 400) : json({ access_token: "new", expires_in: 3600 });
      assert.equal(init!.headers!.Authorization, "Bearer new");
      return json({ files: [{ id: "1", name: "Budget", mimeType: "application/vnd.google-apps.spreadsheet", modifiedTime: "2026-12-01T10:00:00Z" }] });
    },
    { get: () => saved, set: async (a) => void (saved = a) },
  );
  assert.match(await tools("drive_search", { query: "bob's budget" }), /"name":"Budget","type":"Google Sheet"/);
  assert.match(decodeURIComponent(urls[1]), /fullText contains 'bob\\'s'/);
  assert.equal(saved.tokens!.refreshToken, "r");
  ended = true;
  saved = { ...saved, tokens: { ...saved.tokens!, expiresAt: 0 } };
  await assert.rejects(tools("drive_search", {}), /Sign in again/);
  assert.equal(saved.expired, true);
  assert.equal(gmailQuery({ unread: true }), "is:unread in:inbox");
});
