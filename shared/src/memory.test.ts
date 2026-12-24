import assert from "node:assert/strict";
import { test } from "node:test";
import { freshSuggestions, layoutOf, looksSecret, memoryPrompt, newMemory, noticed, outlineOf, parseReview, isOwnAddress, statedByUser, staysHome, taskOf, toldToRemember } from "./memory";
import { blankAgent } from "./presets";
import type { ChatMessage } from "./types";

const u = (text: string): ChatMessage => ({ id: `u${text}`, role: "user", text, createdAt: 0 });
const a = (text: string): ChatMessage => ({ id: `a${text}`, role: "agent", agentName: "Sage", text, createdAt: 0 });
const TABLE = "## Quick answer\nBuy the first.\n\n## Side by side\n| Phone | Price | Battery |\n|---|---|---|\n| A | 1 | 2 |\n| B | 3 | 4 |\n\n**Verdict**\n- one\n- two\n- three";

test("'remember that…' is kept; look-alikes aren't", () => {
  assert.deepEqual(toldToRemember("Please remember that I'm vegetarian."), { kind: "fact", text: "I'm vegetarian." });
  assert.equal(toldToRemember("remember: always answer in bullet points")?.kind, "style");
  assert.equal(toldToRemember("Don't forget my sister is called Ana")?.text, "My sister is called Ana");
  for (const no of ["Remember when we went to Rome?", "remember to buy milk", "Do you remember my name?", "Remember the time I fell", "I remember that song", "remember me"])
    assert.equal(toldToRemember(no), null, no);
});

test("lasting statements are noticed, questions and passing remarks aren't", () => {
  assert.equal(statedByUser("I prefer short answers. What's the weather?")[0].text, "I prefer short answers.");
  assert.equal(statedByUser("From now on, use metric units")[0].kind, "style");
  assert.equal(statedByUser("I'm allergic to peanuts, so what can I bake?").length, 0); // a question; the review catches it
  assert.equal(statedByUser("I'm allergic to peanuts. What can I bake?")[0].kind, "fact");
  assert.equal(statedByUser("My dog is called Rex")[0].kind, "fact");
  for (const no of ["What is the capital of France?", "Book a table for two", "my car is broken", "I'm going to the shop"]) assert.deepEqual(statedByUser(no), [], no);
});

test("secrets are never suggested", () => {
  for (const s of ["my password is hunter2", "card 4111 1111 1111 1111", "my pin is 1234", "key sk-abcdefghijklmnopqrstu"]) assert.ok(looksSecret(s), s);
  assert.ok(!looksSecret("I live in Porto and was born in 1990"));
  assert.deepEqual(freshSuggestions([{ kind: "fact", text: "My password is hunter2" }], [], []), []);
});

test("an outline keeps the shape and drops the content", () => {
  const o = outlineOf(TABLE)!;
  assert.match(o, /## Quick answer/);
  assert.match(o, /\| Phone \| Price \| Battery \|/);
  assert.match(o, /about 3 bullets/);
  assert.doesNotMatch(o, /Buy the first|\| A \|/);
  assert.equal(outlineOf("Just a paragraph.\n\nAnd another."), null);
});

test("a layout is suggested after praise, after reshaping, and for repeated kinds of request", () => {
  const ask = "Compare the iPhone and the Pixel";
  assert.equal(noticed([u(ask), a(TABLE), u("Perfect, thanks!"), a("You're welcome")], [], "often")[0].text, ask);
  assert.equal(noticed([u(ask), a("plain text"), u("put that in a table"), a(TABLE)], [], "often")[0].kind, "format");
  assert.equal(noticed([u("Kia vs Skoda"), a(TABLE)], [ask], "often")[0].kind, "format");
  assert.equal(noticed([u("Kia vs Skoda"), a(TABLE)], [ask], "sometimes").length, 0);
  assert.equal(noticed([u("Tell me of Rome"), a("Long text"), u("shorter please"), a("Text")], [], "often")[0].text, "I like short, to-the-point answers");
  assert.deepEqual(noticed([u(ask), a(TABLE), u("Perfect!"), a("ok")], [], "off"), []);
  assert.equal(layoutOf([u(ask), { ...a(TABLE), id: "x" }], "x")?.text, ask);
});

test("known and declined things aren't asked again; changes update", () => {
  const known = [newMemory({ kind: "fact", text: "I live in Porto" }), newMemory({ kind: "format", text: "Compare A and B", outline: "x" })];
  assert.deepEqual(freshSuggestions([{ kind: "fact", text: "I live in Porto." }, { kind: "format", text: "Kia vs Skoda", outline: "y" }], known, []), []);
  assert.deepEqual(freshSuggestions([{ kind: "fact", text: "I have a cat" }], known, ["i have a cat."]), []);
  assert.equal(freshSuggestions([{ kind: "fact", text: "I live in Porto with my sister Ana" }], known, [])[0].replaces, known[0].id);
});

test("the reviewer's reply is read leniently, and small models can't make things up", () => {
  const chat = [u("I teach maths in Leeds and need a quiz on fractions")];
  assert.deepEqual(parseReview("<think></think>\n- FACT: I teach maths in Leeds\nFACT: I own a yacht in Monaco", chat, true).map((s) => s.text), ["I teach maths in Leeds"]);
  const poem = [u("I need a poem on the sea by tomorrow, I'm tired today")];
  assert.deepEqual(parseReview("FACT: I need a poem on the sea\nFACT: I'm tired today", poem, true), []);
  assert.deepEqual(parseReview("NONE", chat, false), []);
  assert.deepEqual(parseReview("FACT: I have a dog called Rex", chat, false), []); // the prompt's own example
});

test("agents get preferences, facts and only the layout that fits, within the limit", () => {
  const m = [
    newMemory({ kind: "style", text: "I like short answers" }),
    newMemory({ kind: "fact", text: "I live in Porto" }),
    newMemory({ kind: "format", text: "Compare the iPhone and the Pixel", outline: "| Thing | Price |" }),
  ];
  const cmp = memoryPrompt(m, "Kia vs Skoda", 1000);
  assert.match(cmp, /I like short answers[\s\S]*Price/);
  assert.doesNotMatch(memoryPrompt(m, "write a poem", 1000), /Price/);
  assert.equal(memoryPrompt([], "hi", 1000), "");
  const many = Array.from({ length: 80 }, (_, i) => newMemory({ kind: "fact", text: `Fact number ${i} about something long enough` }));
  assert.ok(memoryPrompt([...many, newMemory({ kind: "fact", text: "My bike is a Trek" })], "fix my bike", 500).includes("Trek"));
  assert.ok(memoryPrompt(many, "x", 500).length < 1100);
  assert.equal(taskOf("Compare A and B"), taskOf("A vs B"));
});

test("only the user's own devices count as home", () => {
  for (const u of ["http://localhost:11434/v1", "http://127.0.0.1:59054", "http://192.168.1.20:8787", "http://10.0.0.2/v1", "http://172.20.1.1", "http://my-pc:11434", "http://mac.local:1234/v1", "http://100.101.2.3", "http://[::1]:80"]) assert.ok(isOwnAddress(u), u);
  for (const u of ["", "https://api.deepseek.com/v1", "http://10.evil.com", "http://localhost.evil.com", "http://localhost@evil.com", "http://localhost:1@evil.com", "http://evil.com\\@localhost", "http://172.32.0.1", "http://100.200.1.1", "https://8.8.8.8"]) assert.ok(!isOwnAddress(u), u);
  const p = (id: string, kind: "local" | "anthropic" | "openai-compatible", baseUrl = "") => ({ id, name: id, kind, baseUrl, apiKey: "" });
  const providers = [p("l", "local"), p("c", "anthropic"), p("o", "openai-compatible", "http://localhost:11434/v1"), p("d", "openai-compatible", "https://api.deepseek.com/v1")];
  const on = (provider: string, model = "m") => ({ ...blankAgent(provider), provider, model });
  assert.ok(staysHome([on("l"), on("o")], providers));
  assert.ok(!staysHome([on("l"), on("c")], providers)); // the online one would read the other's reply
  assert.ok(!staysHome([on("d")], providers));
  assert.ok(!staysHome([on("o", "gpt-oss:120b-cloud")], providers));
  assert.ok(!staysHome([on("gone")], providers));
  assert.ok(staysHome([on("o")], providers, "http://192.168.1.20:8787"));
  assert.ok(!staysHome([on("o")], providers, "https://my-server.example"));
});
