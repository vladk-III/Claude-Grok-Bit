import assert from "node:assert/strict";
import test from "node:test";
import { brainOf, fitsSpot, knownBy, spotsIn, swapSkill, whoCould } from "./house";
import { blankAgent, COMPUTER_PROVIDER } from "./presets";
import { skillList, skillsOf, STARTER_SKILLS } from "./skills";
import type { Agent, Provider } from "./types";

const local: Provider = { id: "local", name: "On this device", kind: "local", baseUrl: "", apiKey: "" };
const claude: Provider = { id: "anthropic", name: "Anthropic", kind: "anthropic", baseUrl: "https://api.anthropic.com", apiKey: "" };
const other: Provider = { id: "x", name: "OpenRouter", kind: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1", apiKey: "k" };
const all = skillList(STARTER_SKILLS);
const thing = (x: Partial<Agent>): Agent => ({ ...blankAgent("a"), name: "Buddy", webSearch: false, connectors: [], skills: [], provider: "local", model: "m", ...x });
const skill = (id: string) => all.find((s) => s.id === id)!;

test("a card says what a Thing runs on, in plain words", () => {
  const say = (provider: string, model: string, have?: string[]) => {
    const b = brainOf({ provider, model }, [local, claude, other, COMPUTER_PROVIDER], have);
    return [b.name, b.where, b.place, b.problem];
  };
  assert.deepEqual(say("local", "Llama-3.2-3B-Instruct-Q4_K_M.gguf", ["Llama-3.2-3B-Instruct-Q4_K_M.gguf"]), ["Llama 3.2 3B", "on this device", "device", undefined]);
  assert.deepEqual(say("local", "Llama-3.2-3B-Instruct-Q4_K_M.gguf", []), ["Llama 3.2 3B", "on this device", "device", "gone"]);
  assert.equal(say("local", "onnx-community/Qwen2.5-0.5B-Instruct")[0], "Qwen2.5 0.5B");
  assert.equal(say("local", "My_Model-7B-Q4_0.gguf")[0], "My Model 7B");
  assert.deepEqual(say("anthropic", "claude-haiku-5-5"), ["Claude Haiku 5.5", "Anthropic", "online", "key"]);
  assert.deepEqual(say("x", "meta-llama/llama-3.3-70b-instruct:free"), ["llama-3.3-70b-instruct:free", "OpenRouter", "online", undefined]);
  assert.equal(say(COMPUTER_PROVIDER.id, "gemma-3-4b-it-Q4_K_M.gguf")[2], "computer");
  assert.equal(say("x", "")[3], "none");
  assert.equal(say("nobody", "m")[3], "none");
});

test("three spots for everyone; what was there before stays", () => {
  const [a, b, c, d] = STARTER_SKILLS.map((s) => s.id);
  assert.deepEqual(spotsIn(thing({ skills: [a] }), all).spots.map((s) => s?.id), [skillsOf(thing({ skills: [a] }), all)[0].id, undefined, undefined]);
  const many = thing({ skills: [a, b, c, d], provider: "anthropic" });
  assert.equal(spotsIn(many, all).spots.length, 3);
  assert.equal(spotsIn(many, all).more, 1);
  const full = thing({ skills: [a, b, c], provider: "anthropic" });
  assert.deepEqual(fitsSpot(full, all, claude, "web").fits, [], "a large model has three spots too");
});

test("a full Thing can swap", () => {
  const [a, b, c, d] = STARTER_SKILLS.map((s) => s.id);
  const full = thing({ skills: [a, b, c] });
  const offered = fitsSpot(full, all, local, "web", skill(a));
  assert.ok(offered.fits.some((s) => s.id === d));
  assert.ok(!offered.fits.some((s) => s.id === a || s.id === b), "nothing it knows already");
  const next = swapSkill(full, skill(a), skill(d));
  assert.deepEqual(skillsOf(next, all).map((s) => s.id).sort(), [b, c, d].sort());
  assert.equal(swapSkill(thing({}), null, skill("web")).webSearch, true);
  // Swapping doesn't get a planner what isn't for planners.
  const meals = thing({ name: "Meal planner", skills: [a, b, c] });
  assert.ok(!fitsSpot(meals, all, local, "web", skill(a)).fits.some((s) => s.id === "web"));
});

test("the store sorts everyone by what a skill means to them", () => {
  const [a, b, c, d] = STARTER_SKILLS.map((s) => s.id);
  const knows = { ...thing({ webSearch: true }), id: "1" };
  const can = { ...thing({}), id: "2" };
  const full = { ...thing({ skills: [a, b, c] }), id: "3" };
  const not = { ...thing({ name: "Meal planner" }), id: "4" };
  const r = whoCould(skill("web"), [not, full, can, knows], all, [local]);
  assert.deepEqual([r.knows, r.can, r.full, r.not.map((x) => x.agent)].map((l) => l.map((x) => x.id)), [["1"], ["2"], ["3"], ["4"]]);
  assert.deepEqual(knownBy([knows, { ...can, skills: [d] }], all).map((s) => s.id).sort(), ["web", d].sort());
});
