import assert from "node:assert/strict";
import test from "node:test";
import { boardOf, chatsWith, contacts, jobOf, lineOf, type Live } from "./board";
import { LOOKS, soft, type Colors } from "./looks";
import { blankAgent } from "./presets";
import { bestFirst, bringBack, crewStanding, goneText, letGo, putBack, removeAll, replacement, standing, withVerdict } from "./team";
import type { Agent, ChatMessage, Conversation, Crew } from "./types";

const agent = (id: string, name: string, more: Partial<Agent> = {}): Agent => ({ ...blankAgent(id), name, model: "small", systemPrompt: `You are ${name}.`, ...more });
const rated = (a: Agent, marks: string, why?: string, crew?: string) =>
  [...marks].reduce((x, m, i) => withVerdict(x, `${a.id}${i}`, { at: i + 1, good: m === "+", ...(m === "-" && why && { why }), ...(crew && { crew }) }), a);
const solo = (id: string, a: Agent): Crew => ({ id, name: `Just ${a.name}`, agentIds: [a.id], mode: "relay", rounds: 1 });

test("opinions add up to a standing, and one can be changed or taken back", () => {
  const a = agent("a", "Scout");
  assert.equal(standing(a).level, "new");
  assert.equal(standing(rated(a, "---")).level, "new");
  assert.equal(standing(rated(a, "+--+")).level, "weak");
  assert.equal(standing(rated(a, "+++++")).level, "strong");
  assert.equal(standing(rated(a, "+++-+-")).level, "steady");
  // Only the latest ten count: someone can recover.
  assert.equal(standing(rated(a, "------++++++++++")).level, "strong");
  const once = rated(a, "-");
  assert.deepEqual(withVerdict(once, "a0", { at: 5, good: true }).record, [{ at: 5, good: true, msg: "a0" }]);
  assert.deepEqual(withVerdict(once, "a0", null).record, []);
  assert.equal(standing({ ...rated(a, "----"), spared: 9 }).of, 0);
  const list = [rated(agent("w", "W"), "----"), a, rated(agent("s", "S"), "+++++")];
  assert.deepEqual(bestFirst(list, standing).map((x) => x.id), ["s", "a", "w"]);
  assert.equal(crewStanding(solo("c", a), [rated(a, "++-+", undefined, "c"), rated(agent("b", "B"), "--")]).of, 4);
});

test("a replacement keeps the job, learns from the mistakes and takes the best model", () => {
  const old = rated(agent("a", "Scout", { connectors: ["gmail"] }), "+---", "wrong");
  const best = rated(agent("b", "Atlas", { model: "big", provider: "p" }), "+++++");
  const { agent: next, changes } = replacement(old, [old, best], "n");
  assert.equal(next.name, "Scout 2");
  assert.equal(next.model, "big");
  assert.deepEqual(next.connectors, ["gmail"]);
  assert.equal(next.record, undefined);
  assert.match(next.systemPrompt, /^You are Scout\.[\s\S]*- Check facts/);
  assert.equal(changes.length, 3);
  // The next in line knows both lessons, each once.
  const third = replacement(rated(rated(next, "----", "long"), "", ""), [next], "m").agent;
  assert.equal(third.name, "Scout 3");
  assert.equal(third.systemPrompt.match(/Check facts/g)!.length, 1);
  assert.match(third.systemPrompt, /Keep it short/);
});

test("letting go empties the places; coming back fills them again", () => {
  const [a, b] = [agent("a", "Scout"), agent("b", "Atlas")];
  const team: Crew = { id: "t", name: "Desk", agentIds: ["b", "a"], mode: "relay", rounds: 1, synthesizerId: "a" };
  const s = { agents: [a, b], crews: [solo("s", a), team], former: [] };
  const without = letGo(s, "a");
  assert.deepEqual(without.agents.map((x) => x.id), ["b"]);
  assert.deepEqual(without.crews, [{ id: "t", name: "Desk", agentIds: ["b"], mode: "relay", rounds: 1 }]);
  const back = bringBack(without, "a");
  assert.deepEqual(back.crews.find((c) => c.id === "t"), team);
  assert.ok(back.crews.some((c) => c.id === "s"));
  assert.equal(back.former.length, 0);

  const next = agent("n", "Scout 2");
  const swapped = letGo(s, "a", next);
  assert.deepEqual(swapped.crews[0], { ...solo("s", next) });
  assert.deepEqual(swapped.crews[1], { ...team, agentIds: ["b", "n"], synthesizerId: "n" });
  // The replacement keeps the places when the first one returns.
  assert.deepEqual(bringBack(swapped, "a").crews, swapped.crews);
});

test("Things and Kins are deleted together, and come back as they were", () => {
  const [a, b, c] = [agent("a", "Scout"), agent("b", "Chef"), agent("c", "Buddy")];
  const kin = (id: string, agentIds: string[], more = {}): Crew => ({ id, name: id, agentIds, mode: "relay", rounds: 1, ...more });
  const s = { agents: [a, b, c], crews: [solo("s", a), kin("Desk", ["b", "a"], { synthesizerId: "a" }), kin("Night", ["b", "c"])], former: [], routines: [{ name: "News", crewId: "Night" }, { name: "Mail", crewId: "s" }] };
  const ids = { agents: ["a"], crews: ["Night"] };
  const after = removeAll(s, ids);
  assert.deepEqual(after.agents.map((x) => x.id), ["b", "c"]);
  assert.deepEqual(after.crews, [kin("Desk", ["b"])]);
  assert.equal(goneText(s, ids), "Deleted Scout and Night. Nobody is left for News, Mail.");
  assert.equal(goneText(s, { agents: ["a", "b", "c"], crews: [] }), "Deleted Scout and 2 more. Nobody is left for News, Mail.");
  // Someone else changed and someone new came in between: both stay.
  const since = { ...after, agents: [b, { ...c, name: "Bud" }, agent("d", "New")] };
  const back = putBack(since, s, ids);
  assert.deepEqual(back.agents.map((x) => x.name), ["Scout", "Chef", "Bud", "New"]);
  assert.deepEqual(back.crews, s.crews);
  assert.equal(back.former.length, 0);
});

const msg = (role: "user" | "agent", more: Partial<ChatMessage> = {}): ChatMessage => ({ id: Math.random().toString(), role, text: "text", createdAt: 1, ...(role === "agent" && { agentName: "Scout" }), ...more });
const chat = (id: string, messages: ChatMessage[], more: Partial<Conversation> = {}): Conversation => ({ id, title: id, crewId: "s", messages, createdAt: 1, updatedAt: 1, ...more });

test("the board sorts work by what it needs", () => {
  const a = agent("a", "Scout");
  const q = msg("user");
  const live: Live = {
    agents: [a],
    crews: [solo("s", a)],
    runningIds: ["run"],
    queue: ["later"],
    approvals: [{ id: "x", conversationId: "ok", agentName: "Scout", title: "Send an email" }],
    conversations: [
      chat("run", [q], { kind: "chat" }),
      chat("later", [], { kind: "job", waiting: { text: "x" } }),
      chat("forgotten", [], { kind: "job", waiting: { text: "x" } }),
      chat("ok", [q, msg("agent")], { kind: "chat" }),
      chat("asks", [q, msg("agent", { asks: true, text: "**Which** year?" })], { kind: "job" }),
      chat("broke", [q, msg("agent", { error: "no key" })], { kind: "job" }),
      chat("fresh", [q, msg("agent")], { kind: "chat", seen: 1 }),
      chat("read", [q, msg("agent")], { kind: "chat", seen: 2 }),
      chat("old", [q, msg("agent")]),
      chat("result", [q, msg("agent", { text: "# Done\n\nSee [this](http://x.y)" })], { kind: "job", seen: 2 }),
      chat("away", [q, msg("agent")], { kind: "job", away: true }),
      chat("blank", [], { kind: "chat" }),
    ],
  };
  const b = boardOf(live);
  const ids = (list: { chat: Conversation }[]) => list.map((j) => j.chat.id);
  assert.deepEqual(ids(b.needs), ["forgotten", "ok", "asks", "broke"]);
  assert.deepEqual(ids(b.working), ["run"]);
  assert.deepEqual(ids(b.next), ["later"]);
  assert.deepEqual(ids(b.done), ["fresh", "result"]);
  assert.equal(jobOf(live.conversations[4], live).line, "Which year?");
  assert.equal(b.done[1].line, "Done See this");
  const [who] = contacts(live).agents;
  assert.equal(chatsWith(who, live).length, 11);
  assert.equal(lineOf(who, live).text, "Needs your OK: Send an email");
  assert.deepEqual(contacts(live).crews, []);
});

/** How well a colour can be read on another; see-through ones are laid over `under`. */
function contrast(front: string, back: string, under = "#000000") {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const alpha = back.length > 7 ? parseInt(back.slice(7), 16) / 255 : 1;
  const solid = rgb(back).map((v, i) => v * alpha + rgb(under)[i] * (1 - alpha));
  const light = (c: number[]) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [light(rgb(front)), light(solid)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test("everything written can be read in every look", () => {
  for (const look of LOOKS) {
    for (const mode of ["dark", "light"] as const) {
      const c = look[mode];
      const check = (front: keyof Colors, back: string, min: number, under?: string) => {
        const n = contrast(c[front], back, under);
        assert.ok(n >= min, `${look.id} ${mode}: ${front} on ${back} is ${n.toFixed(2)}`);
      };
      for (const back of [c.bg, c.panel, c.panel2]) for (const f of ["muted", "accent", "ok", "warn", "danger"] as const) check(f, back, 4.5);
      check("text", c.panel2, 9);
      check("onAccent", c.accentFill, 4.5);
      for (const f of ["accent", "warn", "danger"] as const) check(f, soft(c[f]), 4.5, c.panel);
    }
  }
});
