import assert from "node:assert/strict";
import { test } from "node:test";
import { thinkSplitter } from "./local";

test("thinkSplitter routes <think> blocks to thinking, even split across chunks", () => {
  let text = "";
  let think = "";
  const feed = thinkSplitter((t) => (text += t), (t) => (think += t));
  for (const c of ["<th", "ink>Let me", " reason</th", "ink>\n\nThe answer", " is <b>42</b>."]) feed(c);
  assert.equal(think, "Let me reason");
  assert.equal(text, "\n\nThe answer is <b>42</b>.");
});

test("thinkSplitter passes through text that only looks like a tag start", () => {
  let text = "";
  const feed = thinkSplitter((t) => (text += t), () => {});
  feed("a < b and c <t");
  feed("hen d");
  assert.equal(text, "a < b and c <then d");
});
