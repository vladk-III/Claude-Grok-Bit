import assert from "node:assert/strict";
import { test } from "node:test";
import { helperRoom, HERE, LaneDesk, planLanes, type LaneDevice } from "./lanes";

const here: LaneDevice = { id: HERE, name: "This phone", roomMb: 6700 };
const second: LaneDevice = { id: "b", name: "Second phone", roomMb: 5000 };
const old: LaneDevice = { id: "c", name: "Old phone", roomMb: 1500 };
const ids = (lanes: { id: string }[]) => lanes.map((l) => l.id);
const tick = () => new Promise((r) => setTimeout(r));

test("two devices that each fit the model get a copy each", () => {
  assert.deepEqual(ids(planLanes(3500, [here, second, old], "auto")), [HERE, "b"]);
});

test("a model too big for any one is shared by all", () => {
  assert.deepEqual(ids(planLanes(9000, [here, second], "auto")), ["b+here"]);
  assert.deepEqual(ids(planLanes(3500, [here, second], "together")), ["b+here"]);
});

test("a model only a helper can hold stays whole on that helper", () => {
  assert.deepEqual(ids(planLanes(9000, [here, { ...second, roomMb: 12000 }], "auto")), ["b"]);
});

test("the faster device is used first, once it's known", () => {
  assert.deepEqual(ids(planLanes(3000, [here, second], "auto")), [HERE, "b"]);
  assert.deepEqual(ids(planLanes(3000, [{ ...here, speed: 6 }, { ...second, speed: 14 }], "auto")), ["b", HERE]);
});

test("a helper that didn't say how much memory it has doesn't get a whole model", () => {
  assert.equal(helperRoom(null), 0);
  assert.equal(helperRoom(6000), 4950);
});

test("two jobs run at once, a third waits for the first free device", async () => {
  const desk = new LaneDesk();
  const lanes = planLanes(3000, [here, second], "auto");
  const a = await desk.take("m", lanes);
  const b = await desk.take("m", lanes);
  assert.deepEqual([a.lane.id, b.lane.id], [HERE, "b"]);
  let waited = false;
  let c: string | undefined;
  const third = desk.take("m", lanes, { onWait: () => (waited = true) }).then((x) => ((c = x.lane.id), x));
  await tick();
  assert.ok(waited && c === undefined);
  b.done();
  assert.equal((await third).lane.id, "b");
});

test("a lane that has the model is used before one that must load it", async () => {
  const desk = new LaneDesk();
  const lanes = planLanes(3000, [here, second], "auto");
  const a = await desk.take("one", lanes);
  const b = await desk.take("two", lanes);
  a.done();
  b.done();
  assert.equal((await desk.take("two", lanes)).lane.id, "b");
  assert.equal((await desk.take("one", lanes)).lane.id, HERE);
});

test("a shared copy waits for all its devices, and isn't overtaken for ever", async () => {
  const desk = new LaneDesk();
  const alone = planLanes(3000, [here, second], "auto");
  const all = planLanes(9000, [here, second], "auto");
  const a = await desk.take("small", alone);
  const order: string[] = [];
  const big = desk.take("big", all).then((x) => (order.push("big"), x));
  const late = desk.take("small", alone).then((x) => (order.push("late"), x));
  await tick();
  assert.deepEqual(order, []);
  a.done();
  (await big).done();
  await late;
  assert.deepEqual(order, ["big", "late"]);
});

test("stopping while waiting lets the others go on", async () => {
  const desk = new LaneDesk();
  const lanes = planLanes(3000, [here], "auto");
  const a = await desk.take("m", lanes);
  const stop = new AbortController();
  const b = desk.take("m", lanes, { signal: stop.signal });
  const c = desk.take("m", lanes);
  stop.abort();
  await assert.rejects(b, /Stopped/);
  a.done();
  a.done();
  assert.equal((await c).lane.id, HERE);
});
