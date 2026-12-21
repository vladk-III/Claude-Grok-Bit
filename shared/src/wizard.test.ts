import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PROVIDERS, PRESET_AGENTS, blankAgent } from "./presets";
import {
  AGENT_STEPS,
  agentStepIssue,
  applyRole,
  crewStepIssue,
  firstIncompleteStep,
  providerNeedsKey,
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
