import assert from "node:assert/strict";
import { test } from "node:test";
import { withSpoken } from "./voice";

test("what was heard joins the draft like typed text", () => {
  assert.equal(withSpoken("", "what is the weather"), "What is the weather");
  assert.equal(withSpoken("Hi ", " tell me  more"), "Hi tell me more");
  assert.equal(withSpoken("Done.", "next one"), "Done. Next one");
  assert.equal(withSpoken("Line\n", "two"), "Line\nTwo");
  assert.equal(withSpoken("Hello", ", world"), "Hello, world");
  assert.equal(withSpoken("Keep", "  "), "Keep");
});
