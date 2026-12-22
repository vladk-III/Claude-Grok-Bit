import assert from "node:assert/strict";
import { test } from "node:test";
import { asksForSearch, currentQuestion, dateWithAge, dropSourceList, parseDate, sameSearch, searchIntent, stockSubject, tidyQuery, wantsOnlyPrice, type ChatLine } from "./intent";

const chat = (...texts: string[]): ChatLine[] => texts.map((text, i) => ({ role: i % 2 ? "agent" : "user", text }));
const now = new Date(2026, 11, 22, 9);

test("clear cases are decided without the model", () => {
  for (const m of [
    "Hey, do a websearch for ant stock",
    "Please do the websearch for ANT stock",
    "What's the weather in Denver today?",
    "Who won the Lakers game last night?",
    "look up cheap flights to Rome",
    "Hi! What's the latest iPhone?",
  ]) assert.equal(searchIntent(chat(m)), "search", m);
  for (const m of [
    "Hi, how are you?",
    "Thanks, that helps!",
    "Write me a short poem about today's rain",
    "Fix the grammar: he go to school",
    "Don't search, just tell me: cats or dogs today?",
    "write a binary search function",
  ]) assert.equal(searchIntent(chat(m)), "none", m);
  assert.equal(searchIntent(chat("What is a black hole?")), "unsure");
  assert.equal(searchIntent(chat("Hey, tell me about Nvidia")), "unsure");
});

test("short follow-ups are read in context", () => {
  const offer = "I don't have today's price. I can search for updated details [1].\n\n**Sources**\n[1] [A](https://a.com)";
  assert.equal(searchIntent(chat("Find the stock price for ant stock", offer, "Yeah, go ahead and try that")), "search");
  assert.equal(searchIntent(chat("Please do the websearch for ANT stock", "Do you mean Ant Group?", "Its another company")), "search");
  assert.equal(searchIntent(chat("Who won the Lakers game last night?", "It didn't load.", "try again")), "search");
  assert.equal(searchIntent(chat("Tell me a joke", "Why did the chicken…", "Another one please")), "none");
  assert.equal(searchIntent(chat("Tell me a joke", "Why did the chicken…", "What is a black hole?")), "unsure");
  assert.equal(searchIntent(chat("What's the weather today?", "Snow, 31F [1].", "ok thanks")), "none");
  assert.equal(asksForSearch("don't search the web for this"), false);
});

test("tidyQuery drops repeats and years nobody mentioned", () => {
  assert.equal(
    tidyQuery("ant stock price recent trends 2023 ant market cap ant valuation ant investment ant price 2", "do a websearch for ant stock", now),
    "ant stock price recent trends market cap valuation investment 2",
  );
  assert.equal(tidyQuery("super bowl 2023 winner", "who won the 2023 super bowl", now), "super bowl 2023 winner");
  assert.equal(tidyQuery("Search the web for ANT stock.", "", now), "ANT stock");
  assert.ok(sameSearch("ant stock price today", "ANT stock price 2026"));
  assert.ok(!sameSearch("ant stock", "samsung phone cost"));
});

test("stockSubject finds the company, and leaves other stock alone", () => {
  assert.equal(stockSubject("Hey, do a websearch for ant stock"), "ant");
  assert.equal(stockSubject("What's Apple's stock price today?"), "Apple");
  assert.equal(stockSubject("Ehat is the price of ant stock?"), "ant");
  assert.equal(stockSubject("share price of Berkshire Hathaway"), "Berkshire Hathaway");
  for (const q of ["is the PS5 in stock", "stock photos of dogs", "why is the stock market down", "how to make chicken stock", "weather in Denver"]) {
    assert.equal(stockSubject(q), null, q);
  }
  assert.ok(wantsOnlyPrice("Find the stock price for ant stock"));
  assert.ok(!wantsOnlyPrice("do a websearch for the ant stock price"));
  assert.ok(!wantsOnlyPrice("why did the Apple stock price fall"));
});

test("dates are read and given an age", () => {
  assert.equal(dateWithAge(parseDate("2026-11-27", now)!, now), "Nov 27, 2026, 25 days old");
  assert.equal(dateWithAge(parseDate("Fri, 27 Nov 2026 10:00:00 GMT", now)!, now), "Nov 27, 2026, 25 days old");
  assert.equal(dateWithAge(parseDate("CNBC · 3 days ago", now)!, now), "Dec 19, 2026, 3 days old");
  assert.equal(parseDate("A snippet with no date", now), null);
});

test("dropSourceList removes the model's own list, however it is streamed", () => {
  const run = (text: string, size: number) => {
    let out = "";
    const f = dropSourceList((t) => (out += t));
    for (let i = 0; i < text.length; i += size) f.push(text.slice(i, i + size));
    f.flush();
    return out;
  };
  for (const size of [1, 3, 500]) {
    assert.equal(run("It closed at $148.50 [1].\n\n**Sources**\n[1] A\n", size).trimEnd(), "It closed at $148.50 [1].");
    assert.equal(run("Up 2% [1].\n\nSources: [1] A", size).trimEnd(), "Up 2% [1].");
    assert.equal(run("Sources say it rose.\nSource code is open.", size), "Sources say it rose.\nSource code is open.");
    assert.equal(run("Hi", size), "Hi");
    assert.equal(run("So", size), "So");
  }
});

test("currentQuestion resolves follow-ups", () => {
  assert.equal(currentQuestion(chat("do a websearch for ant stock", "Shall I search?", "Yeah, go ahead and try that")), "do a websearch for ant stock");
  assert.equal(currentQuestion(chat("Find ant stock", "Ant Group?", "Its another company")), "Find ant stock (Its another company)");
  assert.equal(currentQuestion(chat("Weather today?", "Snow.", "What is a black hole?")), "What is a black hole?");
});
