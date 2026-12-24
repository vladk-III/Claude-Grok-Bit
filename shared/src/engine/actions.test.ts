import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolHost } from "../connectors";
import { connectorOffer } from "../connect";
import { blankAgent } from "../presets";
import type { ChatMessage, Provider } from "../types";
import { actionIn, readEmail } from "./actions";
import type { LocalRuntime } from "./local";
import { runCrew } from "./run";

const u = (text: string) => ({ role: "user" as const, text });
const a = (text: string) => ({ role: "agent" as const, text });

test("emails to send are recognised, with who they're for", () => {
  const to = (t: string) => {
    const x = actionIn([u(t)]);
    return x?.kind === "email" ? `${x.to}${x.reply ? " (reply)" : ""}${x.sure ? "" : "?"}` : (x?.kind ?? null);
  };
  assert.equal(to("Send an email to sam@x.com saying I'm late"), "sam@x.com");
  assert.equal(to("Can you please email Sam that I'm running late?"), "Sam");
  assert.equal(to("Send Anna Lee an email about the party"), "Anna Lee");
  assert.equal(to("send a quick email to my landlord asking about the sink"), "landlord");
  assert.equal(to("Reply to Sam's email saying yes"), "Sam (reply)");
  assert.equal(to("reply to the last email from Anna and say thanks"), "Anna (reply)");
  assert.equal(to("Write an email to my boss about sick leave"), "boss?");
  for (const no of ["Did Sam email me?", "any new emails from Sam?", "write me an email template", "email marketing tips", "How do I send an email with an attachment?", "what is email", "Write a poem", "Email me the report", "send it"])
    assert.equal(to(no), null, no);
});

test("documents to make or change are recognised", () => {
  assert.deepEqual(actionIn([u("Create a new Google Doc called Trip plan with a packing list")]), { kind: "doc-create", title: "Trip plan", sure: true });
  assert.equal(actionIn([a("text"), u("put that in a new google doc")])?.kind, "doc-create");
  assert.deepEqual(actionIn([u("Add milk and eggs to my shopping list doc")]), { kind: "doc-append", text: "milk and eggs", doc: "shopping list", sure: true });
  assert.deepEqual(actionIn([u("add this to the doc called Ideas 2026")]), { kind: "doc-append", text: "this", doc: "Ideas 2026", sure: true });
  assert.deepEqual(actionIn([u('Replace "Monday" with "Tuesday" in my meeting notes doc')]), { kind: "doc-replace", find: "Monday", replace: "Tuesday", doc: "meeting notes", sure: true });
  for (const no of ["what's in my budget doc?", "Write a story", "summarize my lease document", "what is a google doc", "add 2 and 3", "take me to the doctor"]) assert.equal(actionIn([u(no)]), null, no);
});

test("a drafted email is read without the model's extras", () => {
  assert.deepEqual(readEmail("<think>x</think>Sure! Here it is:\n**Subject:** Late\n\nHi Sam,\n\nI'm late.\n\nBest,\n[Your Name]", ""), { subject: "Late", body: "Hi Sam,\n\nI'm late.\n\nBest," });
  assert.equal(readEmail("Hi", "Re: X").subject, "Re: X");
});

const local: Provider = { id: "local", name: "On this device", kind: "local", baseUrl: "", apiKey: "" };
async function ask(history: { role: "user" | "agent"; text: string }[], opts: { connectors?: string[]; from?: string[]; ok?: boolean; nobody?: boolean; reply?: string }) {
  const done: { name: string; input: any }[] = [];
  const asked: string[] = [];
  const systems: string[] = [];
  const tools: ToolHost = {
    available: () => ["gmail", "drive"],
    target: async (n) => (n === "docs_append" ? "Document: Shopping list" : undefined),
    run: async (name, input) => {
      if (name === "email_search") return JSON.stringify((opts.from ?? []).map((from, i) => ({ id: `${i}`, from, subject: "Dinner", date: "", snippet: "" })));
      if (name === "email_read") return "Shall we eat at 7?";
      if (name === "drive_search") return JSON.stringify([{ id: "d9", name: "Old shopping list 2020 copy", type: "Google Doc" }, { id: "d1", name: "Shopping list", type: "Google Doc" }, { id: "s", name: "Shopping list", type: "Google Sheet" }]);
      done.push({ name, input });
      return name === "docs_create" ? 'Created "X": https://docs.google.com/document/d/n/edit' : "ok";
    },
  };
  const runtime = {
    async generate(o: { messages: { content: string }[]; onText(t: string): void }) {
      systems.push(o.messages.map((m) => m.content).join("\n"));
      o.onText(opts.reply ?? "Subject: Running late\n\nHi, I'm running late.");
      return { inputTokens: 1, outputTokens: 1 };
    },
  } as unknown as LocalRuntime;
  let text = "";
  const msgs: ChatMessage[] = history.map((m, i) => ({ id: `${i}`, role: m.role, text: m.text, createdAt: 0, ...(m.role === "agent" && { agentId: "a", agentName: "Sage" }) }));
  await runCrew(
    { agents: [{ ...blankAgent("a"), name: "Sage", provider: "local", model: "m", webSearch: false, connectors: opts.connectors ?? ["gmail", "drive"] }], providers: [local], crew: { agentIds: ["a"], mode: "relay", rounds: 1 }, history: msgs },
    (e) => e.type === "text" && (text += e.text),
    new AbortController().signal,
    async () => {
      throw new Error("no network");
    },
    { tools, local: runtime, ...(!opts.nobody && { confirm: async (c) => (asked.push(`${c.title}|${c.detail}`), opts.ok ?? true) }) },
  );
  return { done, asked, text, systems };
}

test("an on-device agent emails someone it finds in the inbox, after the user's OK", async () => {
  const r = await ask([u("Email Sam that I'm running late")], { from: ["Sam Roe <sam@x.com>", "Samantha <samantha@y.com>".replace("Samantha", "Ann")] });
  assert.deepEqual(r.done, [{ name: "email_send", input: { to: "sam@x.com", subject: "Running late", body: "Hi, I'm running late." } }]);
  assert.match(r.asked[0], /To: sam@x\.com\nSubject: Running late\n\nHi, I'm running late\./);
  assert.match(r.text, /^✅ Sent/);
});

test("not allowed, or nobody there to ask: nothing is sent, the draft is shown", async () => {
  const no = await ask([u("Email sam@x.com that I'm late")], { ok: false });
  assert.deepEqual(no.done, []);
  assert.match(no.text, /Not sent[\s\S]*\*\*To:\*\* sam@x\.com/);
  // "Send it" then sends the very same draft, asking again.
  const again = await ask([u("Email sam@x.com that I'm late"), a(no.text), u("ok send it")], {});
  assert.equal(again.done[0].input.body, "Hi, I'm running late.");
  assert.equal(again.asked.length, 1);
  assert.deepEqual((await ask([u("Email sam@x.com that I'm late")], { nobody: true })).done, []);
});

test("an address is never guessed", async () => {
  for (const from of [[], ["Sam Roe <sam@x.com>", "Sam Hill <hill@y.com>"], ["Sam's Shop <no-reply@shop.com>"]]) {
    const r = await ask([u("Email Sam that I'm late")], { from });
    assert.deepEqual([r.done, r.asked], [[], []]);
    assert.match(r.text, /couldn't find an email address/);
    const then = await ask([u("Email Sam that I'm late"), a(r.text), u("it's sam@z.com")], {});
    assert.equal(then.done[0].input.to, "sam@z.com");
  }
});

test("a reply answers the newest email from them", async () => {
  const r = await ask([u("Reply to Sam's email saying yes")], { from: ["Sam <sam@x.com>"], reply: "Subject: ignored\n\nYes, 7 is great." });
  assert.equal(r.done[0].input.subject, "Re: Dinner");
  assert.match(r.systems[0], /Shall we eat at 7\?/);
});

test("documents: exact text is added to the right one, answers are copied as they are", async () => {
  const add = await ask([u("Add milk and eggs to my shopping list doc")], {});
  assert.deepEqual(add.done, [{ name: "docs_append", input: { id: "d1", content: "Milk and eggs" } }]);
  assert.match(add.asked[0], /Document: Shopping list\n\nMilk and eggs/);
  assert.equal(add.systems.length, 0); // no model needed
  const copy = await ask([u("plan a trip"), a("# Lisbon\n- day 1\n- day 2"), u("put that in a new google doc")], {});
  assert.deepEqual(copy.done[0].input, { title: "Lisbon", content: "- day 1\n- day 2" });
  assert.match(copy.text, /\[Open it\]\(https:\/\/docs\.google\.com/);
});

test("without the connector the agent says so, and the chat offers it", async () => {
  const r = await ask([u("Email Sam that I'm late")], { connectors: [] });
  assert.deepEqual(r.done, []);
  assert.match(r.systems[0], /never say it was sent[\s\S]*switch on Email/);
  const offer = connectorOffer([{ id: "1", role: "user", text: "Add milk to my shopping list doc", createdAt: 0 }], [blankAgent("a")], { available: () => [], run: async () => "" }, "web");
  assert.equal(offer?.connector.id, "drive");
});
