import assert from "node:assert/strict";
import { test } from "node:test";
import { formatLocal, inputJsonSchema, resolveRange, TOOL_SPECS, toolsFor } from "./connectors";

test("resolveRange: defaults to today + 7 days, date-only means whole local days", () => {
  const now = new Date(2026, 11, 20, 14, 30);
  const def = resolveRange(undefined, undefined, now);
  assert.equal(def.from.getTime(), new Date(2026, 11, 20).getTime());
  assert.equal(def.to.getTime(), new Date(2026, 11, 27).getTime());
  const day = resolveRange("2026-12-24", "2026-12-24");
  assert.equal(formatLocal(day.from), "Thu 2026-12-24 00:00");
  assert.equal(formatLocal(day.to), "Thu 2026-12-24 23:59");
  assert.throws(() => resolveRange("tomorrow"), /Not a date/);
});

test("tool schemas are plain JSON Schema objects", () => {
  for (const t of TOOL_SPECS) {
    const s = inputJsonSchema(t);
    assert.equal(s.type, "object", t.name);
    assert.equal(s.$schema, undefined);
  }
});

test("toolsFor needs the connector enabled on the agent AND ready on the device", () => {
  const host = { available: () => ["files" as const], run: async () => "" };
  assert.deepEqual(
    toolsFor(["files", "gmail"], host).map((t) => t.name),
    ["files_list", "files_read", "files_search"],
  );
  assert.deepEqual(toolsFor([], host), []);
  assert.deepEqual(toolsFor(["files"], undefined), []);
});
