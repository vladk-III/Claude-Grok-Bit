import assert from "node:assert/strict";
import { test } from "node:test";
import { COMPUTER_PROVIDER, DEFAULT_PROVIDERS, PRESET_AGENTS, blankAgent, dropBuiltInCrews } from "./presets";
import { newRoutine } from "./routines";
import type { Crew } from "./types";
import {
  AGENT_STEPS,
  agentStepIssue,
  applyCrewSuggestion,
  applyRole,
  CREW_SUGGESTIONS,
  clusterStepIssue,
  computerStepIssue,
  crewKeysMissing,
  crewStepIssue,
  crewSuggestions,
  firstIncompleteStep,
  parseTopics,
  providerNeedsKey,
  routineStepIssue,
  soloCrew,
  suggestCrewName,
} from "./wizard";

const local = { id: "local", name: "On this device", kind: "local" as const, baseUrl: "", apiKey: "" };

test("agent wizard: each step stays locked until its input is there", () => {
  let a = applyRole(blankAgent("a1"), null);
  assert.equal(agentStepIssue("role", a, DEFAULT_PROVIDERS), null);
  assert.match(agentStepIssue("identity", a, DEFAULT_PROVIDERS)!, /name/);
  a = { ...a, name: "Sam" };
  assert.equal(agentStepIssue("identity", a, DEFAULT_PROVIDERS), null);
  assert.match(agentStepIssue("prompt", a, DEFAULT_PROVIDERS)!, /sentence/);
  a = { ...a, systemPrompt: "You help me plan trips on a budget." };
  assert.equal(agentStepIssue("prompt", a, DEFAULT_PROVIDERS), null);
  assert.equal(agentStepIssue("brain", a, DEFAULT_PROVIDERS), null);
  assert.equal(firstIncompleteStep(AGENT_STEPS, (s) => agentStepIssue(s, a, DEFAULT_PROVIDERS)), AGENT_STEPS.length - 1);
});

test("agent wizard: a role fills in everything but keeps provider and model", () => {
  const a = applyRole({ ...blankAgent("a2"), model: "x" }, "researcher");
  assert.equal(a.name, "Researcher");
  assert.equal(a.webSearch, true);
  assert.equal(a.model, "x");
  assert.equal(a.id, "a2");
});

test("agent wizard: on-device agents need a downloaded model", () => {
  const a = { ...applyRole(blankAgent("a3"), "assistant"), provider: "local", model: "" };
  assert.match(agentStepIssue("brain", a, [local], [])!, /Download/);
  assert.match(agentStepIssue("brain", { ...a, model: "m.gguf" }, [local], [])!, /isn't downloaded/);
  assert.equal(agentStepIssue("brain", { ...a, model: "m.gguf" }, [local], ["m.gguf"]), null);
  assert.equal(providerNeedsKey(local), false);
  assert.equal(providerNeedsKey(DEFAULT_PROVIDERS[0]), true);
});

test("crew wizard: members, rounds and a name are required; names are suggested", () => {
  const c = { id: "c", name: "", agentIds: [] as string[], mode: "relay" as const, rounds: 2 };
  assert.match(crewStepIssue("members", c, PRESET_AGENTS)!, /at least one/);
  assert.match(crewStepIssue("members", { ...c, agentIds: ["gone"] }, PRESET_AGENTS)!, /at least one/);
  const two = { ...c, agentIds: ["researcher", "skeptic"] };
  assert.equal(crewStepIssue("members", two, PRESET_AGENTS), null);
  assert.match(crewStepIssue("mode", { ...two, mode: "roundtable", rounds: 9 }, PRESET_AGENTS)!, /1 to 5/);
  assert.match(crewStepIssue("name", two, PRESET_AGENTS)!, /name/);
  assert.equal(suggestCrewName(two, PRESET_AGENTS), "Researcher & Skeptic");
});

test("crew suggestions fill every step, and hide when their agents are gone", () => {
  for (const s of CREW_SUGGESTIONS) {
    const c = applyCrewSuggestion({ id: "mine", name: "", agentIds: [], mode: "relay", rounds: 1 }, s.id);
    assert.equal(c.id, "mine");
    for (const step of ["idea", "members", "mode", "name", "review"]) assert.equal(crewStepIssue(step, c, PRESET_AGENTS), null, s.id);
  }
  assert.equal(crewSuggestions(PRESET_AGENTS).length, CREW_SUGGESTIONS.length);
  assert.ok(!crewSuggestions(PRESET_AGENTS.filter((a) => a.id !== "judge")).some((s) => s.synthesizerId === "judge"));
  assert.equal(crewKeysMissing({ agentIds: ["bit"] }, PRESET_AGENTS, DEFAULT_PROVIDERS)[0].id, "anthropic");
  const scratch = applyCrewSuggestion({ id: "mine", name: "x", agentIds: ["bit"], mode: "relay", rounds: 1, synthesizerId: "judge" }, null);
  assert.deepEqual([scratch.name, scratch.agentIds, scratch.synthesizerId], ["", [], undefined]);
});

test("an agent alone reuses its own crew", () => {
  const bit = PRESET_AGENTS.find((a) => a.id === "bit")!;
  const first = soloCrew(bit, [], "new");
  assert.deepEqual([first.isNew, first.crew.id, first.crew.name], [true, "new", "Just Bit"]);
  assert.equal(soloCrew(bit, [first.crew], "other").crew.id, "new");
});

test("built-in crews go away; changed ones and ones a routine uses stay", () => {
  const solo: Crew = { id: "solo-bit", name: "Just Bit", agentIds: ["bit"], mode: "relay", rounds: 1 };
  const debate: Crew = { id: "debate", name: "Debate club", agentIds: ["bit", "skeptic"], mode: "roundtable", rounds: 2, synthesizerId: "judge" };
  const mine: Crew = { id: "crew_1", name: "Mine", agentIds: ["bit"], mode: "relay", rounds: 1 };
  const ids = (x: { crews: Crew[] }) => x.crews.map((c) => c.id);
  assert.deepEqual(ids(dropBuiltInCrews([solo, debate, mine], PRESET_AGENTS, [])), ["crew_1"]);
  assert.deepEqual(ids(dropBuiltInCrews([{ ...solo, name: "Bit!" }, { ...debate, rounds: 3 }], PRESET_AGENTS, [])), ["solo-bit", "debate"]);
  // Deleting an agent had only taken it out of the crew.
  const noJudge = PRESET_AGENTS.filter((a) => a.id !== "judge" && a.id !== "skeptic");
  assert.deepEqual(ids(dropBuiltInCrews([{ ...debate, agentIds: ["bit"], synthesizerId: undefined }], noJudge, [])), []);

  const once = dropBuiltInCrews([solo, debate], PRESET_AGENTS, [{ crewId: "solo-bit" }]);
  assert.deepEqual([ids(once), once.routines[0].crewId], [["solo-bit-kept"], "solo-bit-kept"]);
  assert.deepEqual(dropBuiltInCrews(once.crews, PRESET_AGENTS, once.routines), once);
  // Another device brings the built-in ones back through sync.
  assert.deepEqual(ids(dropBuiltInCrews([solo, ...once.crews], PRESET_AGENTS, once.routines)), ["solo-bit-kept"]);
  assert.deepEqual(ids(dropBuiltInCrews([solo, ...once.crews], PRESET_AGENTS, [{ crewId: "solo-bit" }])), ["solo-bit-kept"]);
});

test("routine wizard: topics, days and somebody to do it are required", () => {
  const crew: Crew = { id: "c", name: "C", agentIds: ["bit"], mode: "relay", rounds: 1 };
  const r = newRoutine("");
  assert.match(routineStepIssue("topics", r, [crew])!, /at least one topic/);
  assert.match(routineStepIssue("topics", { ...r, topics: ["Weather today in …"] }, [crew])!, /…/);
  assert.equal(routineStepIssue("topics", { ...r, topics: parseTopics("- AI news\n\n• Weather today in Oslo") }, [crew]), null);
  assert.match(routineStepIssue("time", { ...r, days: [] }, [crew])!, /day/);
  assert.match(routineStepIssue("who", r, [crew])!, /who/);
  assert.equal(routineStepIssue("who", { ...r, crewId: "c" }, [crew]), null);
});

test("cluster wizard: each step waits for the devices", () => {
  const p = { link: null, onWifi: false, helpers: 0, model: null, when: null, sharing: false };
  for (const step of ["link", "helpers", "model", "when", "join"]) assert.ok(clusterStepIssue(step, p), step);
  assert.match(clusterStepIssue("link", { ...p, link: "wifi" })!, /Wi-Fi/);
  assert.equal(clusterStepIssue("link", { ...p, link: "private" }), null);
  const done = { link: "wifi" as const, onWifi: true, helpers: 1, model: "m.gguf", when: "night" as const, sharing: true };
  for (const step of ["link", "helpers", "model", "night", "done", "when", "join", "ready"]) assert.equal(clusterStepIssue(step, done), null, step);
});

test("computer wizard: program, phones and model unlock in order", () => {
  const p = { connected: false, online: 0, model: null as string | null, loaded: false };
  assert.match(computerStepIssue("program", p)!, /Open Thingkin Helper/);
  p.connected = true;
  assert.equal(computerStepIssue("program", p), null);
  assert.match(computerStepIssue("phones", p)!, /phone/);
  p.online = 1;
  assert.equal(computerStepIssue("phones", p), null);
  assert.match(computerStepIssue("model", p)!, /model/);
  p.model = "a.gguf";
  assert.equal(computerStepIssue("model", p), null);
  assert.match(computerStepIssue("try", p)!, /Load/);
  assert.equal(computerStepIssue("try", { ...p, loaded: true }), null);
  assert.equal(providerNeedsKey(COMPUTER_PROVIDER), false);
});

test("a helper chain needs someone who can look things up", () => {
  const crew = { id: "c", name: "Team", agentIds: ["skeptic", "judge"], mode: "chain" as const, rounds: 1 };
  assert.match(crewStepIssue("mode", crew, PRESET_AGENTS)!, /look things up/);
  assert.equal(crewStepIssue("mode", { ...crew, agentIds: ["skeptic", "researcher"] }, PRESET_AGENTS), null);
});
