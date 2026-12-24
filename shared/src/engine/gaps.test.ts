import assert from "node:assert/strict";
import { test } from "node:test";
import { glyphPath, splitGlyph } from "../glyphs";
import { AGENT_EMOJIS, AGENT_ROLES, CREW_MODES, CREW_SUGGESTIONS } from "../wizard";
import { CONNECTORS } from "../connectors";
import { alsoAnswers, findGaps, studyKind, studySize, type GapInput } from "./gaps";

const base: GapInput = { topic: "creatine", questions: ["Does creatine improve memory?"], notes: [], conflicts: [], kindOf: () => "", papers: true };
const note = (source: number, finding: string, question = 0) => ({ source, finding, question });

test("names what the notes leave out, and stops asking once it was tried", () => {
  const input = { ...base, notes: [note(1, "Memory improved compared with placebo after 5 g per day for 6 weeks in older adults."), note(2, "Memory improved."), note(3, "Memory improved by increasing brain energy.")], kindOf: () => "randomized trial" };
  assert.deepEqual(findGaps(input).map((g) => g.key), ["harms"]);
  assert.deepEqual(findGaps(input, ["harms"]), []);
});

test("what the user cares about comes first, then contradictions", () => {
  const a = note(1, "Memory improved.");
  const b = note(2, "Memory did not improve.");
  const gaps = findGaps({ ...base, focus: "it's for my dad with diabetes", notes: [a, b], conflicts: [[a, b]] });
  assert.equal(gaps[0].kind, "focus");
  assert.match(gaps[0].missing, /diabetes/);
  assert.equal(gaps[1].key, "conflict:1-2");
});

test("thin and weak evidence sends the readers back to the same question", () => {
  const one = findGaps({ ...base, notes: [note(1, "Memory improved.")] }).find((g) => g.kind === "few");
  assert.equal(one?.part, 0);
  assert.match(findGaps({ ...base, questions: ["Who should avoid creatine?"], notes: [note(1, "Memory improved.")] }).find((g) => g.kind === "few")!.words, /^creatine risks safety/);
  const three = [1, 2, 3].map((n) => note(n, "Memory improved."));
  assert.match(findGaps({ ...base, notes: three }).find((g) => g.kind === "weak")!.words, /systematic review/);
  assert.equal(findGaps({ ...base, notes: three, kindOf: () => "meta-analysis" }).some((g) => g.kind === "weak"), false);
});

test("reads the kind and size of a study from its abstract", () => {
  assert.equal(studyKind("Creatine and memory: a systematic review and meta-analysis", ""), "meta-analysis");
  assert.equal(studyKind("Creatine and memory", "In a double-blind trial, 45 young adults took part."), "randomized trial");
  assert.equal(studyKind("Creatine", "Creatine is popular."), "");
  assert.equal(studySize("Six trials with 281 individuals were included. 45 young adults dropped out."), "281 individuals");
  assert.equal(studySize("In 2019, 3 groups were compared."), "");
});

test("everything the app offers has a line icon", () => {
  for (const icon of [...AGENT_EMOJIS, ...AGENT_ROLES.map((r) => r.emoji), ...CREW_MODES.map((m) => m.icon), ...CREW_SUGGESTIONS.map((c) => c.icon), ...CONNECTORS.map((c) => c.icon)]) assert.ok(glyphPath(icon), icon);
  assert.deepEqual(splitGlyph("🗂️ Planner"), { icon: "🗂️", text: "Planner" });
  assert.deepEqual(splitGlyph("Planner"), { icon: "", text: "Planner" });
});

test("a finding counts for every question it answers, and family counts as an age group", () => {
  assert.ok(alsoAnswers("What is the optimal dose?", "They took 5 g four times a day."));
  assert.ok(alsoAnswers("Who should avoid it?", "Side effects were more common than with placebo."));
  assert.ok(!alsoAnswers("Does it improve memory?", "They took 5 g four times a day."));
  const dad = { ...base, focus: "Memory, it's for my dad who is 70" };
  assert.ok(!findGaps({ ...dad, notes: [note(1, "Memory improved in older adults.")] }).some((g) => g.kind === "focus"));
  assert.match(findGaps({ ...dad, notes: [note(1, "Strength improved in rowers.")] })[0].missing, /older/);
});
