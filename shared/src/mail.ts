// Email with an app password: the user enters their address and one password made
// for this app, and it works with Gmail, Yahoo, iCloud, Fastmail and most others.
// Speaks IMAP (reading) and SMTP (sending) over a TLS connection, which only the
// phone app can open; browsers can't. Reading never changes anything: mailboxes
// are opened read-only and messages stay unread.
import { formatLocal } from "./connectors";
import { gmailQuery } from "./google";
import { htmlToText } from "./research";

export interface EmailSearch {
  query?: string;
  from?: string;
  days?: number;
  unread?: boolean;
  max?: number;
}
export interface OutgoingEmail {
  to: string;
  subject: string;
  body: string;
}

export interface MailAccount {
  address: string;
  password: string;
  imapHost: string;
  /** Empty when sending isn't possible. */
  smtpHost: string;
}

/** A TLS connection. Text is bytes, one character each (0-255). */
export interface MailSocket {
  write(bytes: string): Promise<void>;
  /** The next bytes, or null once the server has hung up. */
  read(): Promise<string | null>;
  close(): void;
}
export type MailConnect = (host: string, port: number) => Promise<MailSocket>;

export interface MailService {
  name: string;
  imapHost: string;
  smtpHost: string;
  /** Page where an app password is made. */
  passwordUrl: string;
  steps: string[];
}

const SERVICES: { domains: RegExp; service: MailService }[] = [
  {
    domains: /^(gmail|googlemail)\.com$/,
    service: {
      name: "Gmail",
      imapHost: "imap.gmail.com",
      smtpHost: "smtp.gmail.com",
      passwordUrl: "https://myaccount.google.com/apppasswords",
      steps: ["Sign in, type Thingkin as the app name and tap Create.", "Copy the 16 letters Google shows and paste them here."],
    },
  },
  {
    domains: /^(yahoo\.[a-z.]+|ymail\.com|rocketmail\.com)$/,
    service: {
      name: "Yahoo Mail",
      imapHost: "imap.mail.yahoo.com",
      smtpHost: "smtp.mail.yahoo.com",
      passwordUrl: "https://login.yahoo.com/account/security",
      steps: ["Under Security, choose Generate app password and name it Thingkin.", "Copy the password and paste it here."],
    },
  },
  {
    domains: /^(icloud|me|mac)\.com$/,
    service: {
      name: "iCloud Mail",
      imapHost: "imap.mail.me.com",
      smtpHost: "",
      passwordUrl: "https://account.apple.com/account/manage",
      steps: ["Under Sign-In and Security, choose App-Specific Passwords and add one named Thingkin.", "Copy the password and paste it here."],
    },
  },
  {
    domains: /^(fastmail\.(com|fm))$/,
    service: {
      name: "Fastmail",
      imapHost: "imap.fastmail.com",
      smtpHost: "smtp.fastmail.com",
      passwordUrl: "https://app.fastmail.com/settings/security",
      steps: ["Under App passwords, add one named Thingkin with Mail access.", "Copy the password and paste it here."],
    },
  },
];
const MICROSOFT = /^(outlook|hotmail|live|msn)\.[a-z.]+$/;

/** How to connect an address: its service, "microsoft" (needs another way), or null when unknown. */
export function mailServiceFor(address: string): MailService | "microsoft" | null {
  const domain = address.trim().toLowerCase().split("@")[1] ?? "";
  if (MICROSOFT.test(domain)) return "microsoft";
  return SERVICES.find((s) => s.domains.test(domain))?.service ?? null;
}

// ---- connection ------------------------------------------------------------------------

const TIMEOUT_MS = 25_000;

class Lines {
  private buffer = "";
  constructor(private socket: MailSocket) {}

  private async more() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("The email server took too long to answer.")), TIMEOUT_MS);
    });
    try {
      const chunk = await Promise.race([this.socket.read(), late]);
      if (chunk === null) throw new Error("The email server closed the connection.");
      this.buffer += chunk;
    } finally {
      clearTimeout(timer);
    }
  }
  async line(): Promise<string> {
    let end: number;
    let from = 0;
    while ((end = this.buffer.indexOf("\r\n", from)) < 0) {
      from = Math.max(0, this.buffer.length - 1);
      await this.more();
    }
    const line = this.buffer.slice(0, end);
    this.buffer = this.buffer.slice(end + 2);
    return line;
  }
  async bytes(n: number): Promise<string> {
    while (this.buffer.length < n) await this.more();
    const out = this.buffer.slice(0, n);
    this.buffer = this.buffer.slice(n);
    return out;
  }
}

/** An IMAP reply: its text, with each block of raw data replaced by {i}. */
interface Reply {
  text: string;
  data: string[];
}

const quoted = (s: string) => {
  // eslint-disable-next-line no-control-regex
  if (/[^\x20-\x7e]/.test(s)) throw new Error("Only plain letters, digits and symbols can be used here.");
  return `"${s.replace(/["\\]/g, "\\$&")}"`;
};

async function withImap<T>(connect: MailConnect, account: MailAccount, work: (run: (command: string) => Promise<Reply[]>) => Promise<T>): Promise<T> {
  const socket = await connect(account.imapHost, 993);
  try {
    const lines = new Lines(socket);
    await lines.line(); // greeting
    let n = 0;
    const readReply = async (): Promise<Reply> => {
      const reply: Reply = { text: "", data: [] };
      for (;;) {
        const line = await lines.line();
        const size = line.match(/\{(\d+)\}$/);
        if (!size) return { ...reply, text: reply.text + line };
        reply.text += `${line.slice(0, size.index)}{${reply.data.length}}`;
        reply.data.push(await lines.bytes(Number(size[1])));
      }
    };
    const run = async (command: string): Promise<Reply[]> => {
      const tag = `A${++n}`;
      // Words with accents go as raw bytes, which the server asks for one at a time.
      const parts = command.split("\u0000");
      await socket.write(`${tag} ${parts[0]}\r\n`);
      const out: Reply[] = [];
      for (let i = 1; ; ) {
        const r = await readReply();
        if (r.text.startsWith("+") && i < parts.length) await socket.write(`${parts[i++]}\r\n`);
        else if (r.text.startsWith(`${tag} OK`)) return out;
        else if (r.text.startsWith(`${tag} `)) throw new ImapError(r.text.slice(tag.length + 1).replace(/^(NO|BAD) (\[[^\]]*\] )?/, ""));
        else out.push(r);
      }
    };
    try {
      await run(`LOGIN ${quoted(account.address)} ${quoted(account.password)}`);
    } catch (err) {
      if (!(err instanceof ImapError)) throw err;
      throw new Error(`The email server didn't accept the password (${err.message}). Use an app password, not your normal one.`);
    }
    const result = await work(run);
    await socket.write(`A${++n} LOGOUT\r\n`).catch(() => {});
    return result;
  } finally {
    socket.close();
  }
}
class ImapError extends Error {}

/** Gmail keeps archived mail only in "All Mail", whose name depends on the language. */
async function openMailbox(run: (c: string) => Promise<Reply[]>, gmail: boolean) {
  let box = '"INBOX"';
  if (gmail) {
    const all = (await run('LIST "" "*"')).find((r) => /\\All\b/.test(r.text));
    box = all?.text.match(/("(?:[^"\\]|\\.)*"|\S+)$/)?.[1] ?? box;
  }
  await run(`EXAMINE ${box}`); // read-only
}

const isGmail = (a: MailAccount) => a.imapHost === "imap.gmail.com";
const IMAP_MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

function searchCommand(account: MailAccount, s: EmailSearch, now = new Date()): string {
  const wire = (text: string) => {
    const t = text.replace(/[\r\n\u0000]/g, " ").trim();
    // eslint-disable-next-line no-control-regex
    if (!/[^\x20-\x7e]/.test(t)) return quoted(t);
    const bytes = toBytes(t);
    return `{${bytes.length}}\u0000${bytes}`;
  };
  const criteria: string[] = [];
  if (isGmail(account)) criteria.push(`X-GM-RAW ${wire(gmailQuery(s))}`);
  else {
    if (s.unread) criteria.push("UNSEEN");
    if (s.days) {
      const since = new Date(now.getTime() - s.days * 864e5);
      criteria.push(`SINCE ${since.getDate()}-${IMAP_MONTHS[since.getMonth()]}-${since.getFullYear()}`);
    }
    if (s.from) criteria.push(`FROM ${wire(s.from)}`);
    for (const w of (s.query ?? "").split(/\s+/).filter(Boolean)) criteria.push(`TEXT ${wire(w)}`);
    if (criteria.length === 0) criteria.push("ALL");
  }
  const text = criteria.join(" ");
  return `UID SEARCH ${text.includes("\u0000") ? "CHARSET UTF-8 " : ""}${text}`;
}

export async function searchMail(connect: MailConnect, account: MailAccount, input: EmailSearch): Promise<string> {
  const rows = await withImap(connect, account, async (run) => {
    await openMailbox(run, isGmail(account));
    const found = (await run(searchCommand(account, input))).find((r) => /^\* SEARCH/i.test(r.text));
    const uids = (found?.text.match(/\d+/g) ?? []).map(Number).sort((a, b) => b - a).slice(0, input.max ?? 10);
    if (uids.length === 0) return [];
    const replies = await run(
      `UID FETCH ${uids.join(",")} (UID FLAGS INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] BODY.PEEK[TEXT]<0.4000>)`,
    );
    return replies
      .filter((r) => /\bFETCH\b/i.test(r.text) && r.data.length > 0)
      .map((r) => {
        // Servers may answer in any order; each block follows its own name.
        const block = (name: RegExp) => r.data[Number(r.text.match(name)?.[1] ?? -1)] ?? "";
        const mail = parseMessage(`${block(/HEADER\.FIELDS[^\]]*\] \{(\d+)\}/i)}\r\n${block(/BODY\[TEXT\](?:<\d+>)? \{(\d+)\}/i)}`);
        const at = new Date(imapDate(r.text.match(/INTERNALDATE "([^"]+)"/i)?.[1] ?? ""));
        return {
          at: at.getTime() || 0,
          row: {
            id: r.text.match(/\bUID (\d+)/i)?.[1] ?? "",
            from: mail.from,
            subject: mail.subject,
            date: Number.isNaN(at.getTime()) ? "" : formatLocal(at),
            unread: !/\\Seen\b/i.test(r.text),
            snippet: mail.text.replace(/\s+/g, " ").trim().slice(0, 200),
          },
        };
      });
  });
  if (rows.length === 0) return "No emails match.";
  return JSON.stringify(rows.sort((a, b) => b.at - a.at).map((r) => r.row));
}

export async function readMail(connect: MailConnect, account: MailAccount, id: string): Promise<string> {
  if (!/^\d+$/.test(id)) throw new Error("No such email. Use an id from email_search.");
  const raw = await withImap(connect, account, async (run) => {
    await openMailbox(run, isGmail(account));
    return (await run(`UID FETCH ${id} (UID BODY.PEEK[]<0.400000>)`)).find((r) => r.data.length > 0)?.data[0];
  });
  if (!raw) throw new Error("That email is no longer there.");
  const m = parseMessage(raw);
  return [`From: ${m.from}`, `To: ${m.to}`, `Date: ${m.date}`, `Subject: ${m.subject}`, "", m.text.trim()].join("\n");
}

/** Signs in once, to tell the user right away whether it works. */
export async function checkMail(connect: MailConnect, account: MailAccount): Promise<void> {
  await withImap(connect, account, (run) => openMailbox(run, isGmail(account)));
}

export async function sendMail(connect: MailConnect, account: MailAccount, mail: OutgoingEmail): Promise<string> {
  if (!account.smtpHost) throw new Error("Sending isn't available for this email account.");
  const recipients = addressesIn(mail.to);
  const message = buildMessage(mail, account.address);
  const socket = await connect(account.smtpHost, 465);
  try {
    const lines = new Lines(socket);
    const reply = async (ok: string) => {
      let line: string;
      do line = await lines.line();
      while (line[3] === "-");
      if (!line.startsWith(ok)) throw new Error(`The email server refused: ${line}`);
    };
    const say = async (text: string, ok: string) => {
      await socket.write(`${text}\r\n`);
      await reply(ok);
    };
    await reply("2");
    await say("EHLO crewbit.local", "2");
    await say(`AUTH PLAIN ${btoa(`\u0000${account.address}\u0000${account.password}`)}`, "2");
    await say(`MAIL FROM:<${account.address}>`, "2");
    for (const r of recipients) await say(`RCPT TO:<${r}>`, "2");
    await say("DATA", "3");
    // A line with only a dot would end the message early.
    await say(`${message.replace(/^\./gm, "..")}\r\n.`, "2");
    await socket.write("QUIT\r\n").catch(() => {});
    return `Sent to ${recipients.join(", ")}.`;
  } finally {
    socket.close();
  }
}

// ---- messages ----------------------------------------------------------------------------

function addressesIn(to: string): string[] {
  const list = to.split(/[,;]/).map((a) => (a.match(/<([^<>]+)>/)?.[1] ?? a).trim()).filter(Boolean);
  const bad = list.find((a) => !/^[^\s@<>"(),:;\\]+@[^\s@<>"(),:;\\]+\.[^\s@<>"(),:;\\]+$/.test(a));
  if (list.length === 0 || bad) throw new Error(`Not an email address: ${bad ?? to}`);
  return list;
}

const toBytes = (text: string) => Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join("");
const wrap = (b64: string) => b64.replace(/.{76}(?=.)/g, "$&\r\n");
const encodeHeader = (text: string) => {
  const t = text.replace(/[\r\n]+/g, " ");
  // eslint-disable-next-line no-control-regex
  if (!/[^\x20-\x7e]/.test(t)) return t;
  // Split between characters, as one encoded word may hold only 75 bytes.
  return (t.match(/.{1,14}/gsu) ?? []).map((part) => `=?UTF-8?B?${btoa(toBytes(part))}?=`).join("\r\n ");
};

/** A plain-text email, ready to send. The recipients can't smuggle in other headers. */
export function buildMessage(mail: OutgoingEmail, from?: string, now = new Date()): string {
  return [
    ...(from ? [`From: ${from}`] : []),
    `To: ${addressesIn(mail.to).join(", ")}`,
    `Subject: ${encodeHeader(mail.subject)}`,
    `Date: ${now.toUTCString().replace("GMT", "+0000")}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(btoa(toBytes(mail.body.replace(/\r?\n/g, "\r\n")))),
  ].join("\r\n");
}

/** IMAP's "23-Dec-2026 10:00:00 +0100", in a form every JavaScript engine reads. */
function imapDate(text: string): number {
  const m = text.trim().match(/^(\d{1,2})-(\w{3})-(\d{4}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/);
  if (!m) return NaN;
  const month = String(IMAP_MONTHS.indexOf(m[2]) + 1).padStart(2, "0");
  return Date.parse(`${m[3]}-${month}-${m[1].padStart(2, "0")}T${m[4]}${m[5]}:${m[6]}`);
}

function decodeText(bytes: string, charset: string): string {
  const raw = Uint8Array.from(bytes, (c) => c.charCodeAt(0));
  try {
    return new TextDecoder(charset || "utf-8").decode(raw);
  } catch {
    // Not every phone knows the older Western alphabets; there each byte is its own letter.
    return /8859-1\b|1252|ascii/i.test(charset) ? bytes : new TextDecoder().decode(raw);
  }
}
const unQuotedPrintable = (s: string) =>
  s.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
const unBase64 = (s: string) => {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, "");
  // The text may have been cut anywhere.
  return atob(clean.slice(0, clean.length - (clean.length % 4 === 1 ? 1 : 0)));
};

export function decodeHeader(text: string): string {
  return text
    .replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, "$1")
    .replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, charset: string, kind: string, body: string) =>
      decodeText(kind.toLowerCase() === "b" ? unBase64(body) : unQuotedPrintable(body.replace(/_/g, " ")), charset),
    );
}

interface ParsedMail {
  from: string;
  to: string;
  subject: string;
  date: string;
  text: string;
}

/** Headers and readable text of an email, which may have been cut short. */
export function parseMessage(raw: string): ParsedMail {
  const { headers, text } = readPart(raw, 0);
  const h = (name: string) => decodeHeader(headers[name] ?? "");
  return { from: h("from"), to: h("to"), subject: h("subject"), date: h("date"), text };
}

function readPart(raw: string, depth: number): { headers: Record<string, string>; text: string; html: boolean } {
  const split = raw.match(/\r?\n\r?\n/);
  const head = split ? raw.slice(0, split.index) : raw;
  const body = split ? raw.slice(split.index! + split[0].length) : "";
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (m) headers[m[1].toLowerCase()] ??= m[2];
  }
  const type = headers["content-type"] ?? "text/plain";
  const boundary = type.match(/boundary="?([^";]+)"?/i)?.[1];
  if (/^multipart\//i.test(type) && boundary && depth < 8) {
    const parts = `\r\n${body}`
      .split(new RegExp(`\\r?\\n--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))
      .slice(1)
      .filter((p) => !p.startsWith("--"))
      .map((p) => readPart(p.replace(/^[ \t]*\r?\n/, ""), depth + 1))
      .filter((p) => p.text.trim());
    const best = /^multipart\/alternative/i.test(type) ? [parts.find((p) => !p.html) ?? parts[0]].filter(Boolean) : parts;
    return { headers, text: best.map((p) => p.text.trim()).join("\n\n"), html: false };
  }
  if (/attachment/i.test(headers["content-disposition"] ?? "") || !/^text\/(plain|html)/i.test(type)) {
    const name = `${headers["content-disposition"] ?? ""};${type}`.match(/name="?([^";]+)"?/i)?.[1];
    return { headers, text: name ? `[Attachment: ${decodeHeader(name)}]` : "", html: false };
  }
  const encoding = (headers["content-transfer-encoding"] ?? "").toLowerCase();
  const bytes = encoding.includes("base64") ? unBase64(body) : encoding.includes("quoted") ? unQuotedPrintable(body) : body;
  const decoded = decodeText(bytes, type.match(/charset="?([\w-]+)"?/i)?.[1] ?? "utf-8");
  const html = /^text\/html/i.test(type);
  return { headers, text: html ? htmlToText(decoded).text : decoded, html };
}
