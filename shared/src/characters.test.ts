import assert from "node:assert/strict";
import { test } from "node:test";
import { character, mix, type Mood } from "./characters";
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

test("each mood looks different, and every path is one a phone can draw", () => {
  const moods: Mood[] = ["busy", "rest", "think", "ask", "done"];
  for (const e of AGENT_EMOJIS) {
    const all = moods.map((m) => character(e, "#3b82f6", m));
    assert.equal(new Set(all.map((s) => JSON.stringify(s))).size, moods.length, e);
    for (const s of all.flat()) {
      assert.match(s.d, /^M/);
      // A command without its numbers stops a path from being drawn.
      assert.doesNotMatch(s.d, /[a-y](?=[a-z]|$)/i, `${e} ${s.d}`);
      for (const [, x, y] of s.d.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)) assert.ok(+x >= 0 && +x <= 48 && +y >= 0 && +y <= 48, `${e} ${x} ${y}`);
    }
  }
  const light = (m: Mood) => character("🗓️", "#3b82f6", m).some((s) => s.light);
  assert.deepEqual(moods.map(light), [true, false, true, true, true]);
});
