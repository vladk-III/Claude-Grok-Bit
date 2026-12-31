import assert from "node:assert/strict";
import { test } from "node:test";
import { character, mix } from "./characters";
import { PRESET_AGENTS } from "./presets";
import { AGENT_EMOJIS } from "./wizard";

test("every icon an agent can have has its own character", () => {
  const drawn = AGENT_EMOJIS.map((e) => JSON.stringify(character(e, "#3b82f6")));
  assert.equal(new Set(drawn).size, AGENT_EMOJIS.length);
  for (const a of PRESET_AGENTS) assert.ok(character(a.emoji, a.color).length > 6);
});

test("any emoji and colour gives a drawing, always the same one", () => {
  assert.deepEqual(character("🎈", "#3b82f6"), character("🎈", "#3b82f6"));
  for (const color of ["red", "", "#fff"]) for (const s of character("🎈", color)) assert.doesNotMatch(JSON.stringify(s), /NaN|undefined/);
  assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
});
