import assert from "node:assert/strict";
import { test } from "node:test";
import { bestOffer, countryOf, COUNTRIES, fileOf, findModels, guessedGbps, MAKERS, needMb, OPEN_MODELS, openModelOf, paceOf, ramGbFor, SMOOTH, versionsOf } from "./models";

const s24 = { totalRamMb: 11200, gbps: 17 };
const small = { totalRamMb: 3700, gbps: 8 };
const by = (id: string) => OPEN_MODELS.find((m) => m.id === id)!;

test("every model has a maker with a country, and its usual version", () => {
  assert.equal(new Set(OPEN_MODELS.map((m) => m.id)).size, OPEN_MODELS.length);
  for (const m of OPEN_MODELS) {
    assert.ok(MAKERS[m.maker], m.id);
    assert.ok(m.sizes.Q4_K_M, m.id);
    const sizes = versionsOf(m).filter((v) => v !== "Q4_0").map((v) => m.sizes[v]!);
    assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b), m.id);
  }
});

test("files are recognised, also ones with dots and dashes in their names", () => {
  for (const m of OPEN_MODELS) for (const v of versionsOf(m)) assert.deepEqual(openModelOf(fileOf(m, v)), { model: m, version: v });
  assert.equal(openModelOf("other.gguf"), null);
});

test("a 4B model fits a 12 GB phone, an 8B one just, a 14B one doesn't", () => {
  assert.ok(bestOffer(by("qwen3-4b"), s24).fits);
  assert.ok(bestOffer(by("qwen3-8b"), s24).fits);
  assert.ok(!bestOffer(by("qwen3-14b"), s24).fits);
  assert.equal(ramGbFor(needMb("Qwen3-4B-Q4_K_M.gguf", by("qwen3-4b").sizes.Q4_K_M!)), 8);
});

test("filters: country, maker, fits, smooth, version, words", () => {
  assert.ok(COUNTRIES.length >= 8);
  assert.ok(findModels({ country: "France" }, s24).every((o) => countryOf(o.model) === "France"));
  assert.ok(findModels({ maker: "IBM" }, s24).every((o) => o.model.maker === "IBM"));
  assert.ok(findModels({ fits: true }, small).every((o) => o.fits));
  assert.ok(findModels({ fits: true }, small).length > 5);
  assert.ok(findModels({ smooth: true }, s24).every((o) => o.tokensPerSecond >= SMOOTH));
  assert.ok(findModels({ version: "Q8_0" }, s24).every((o) => o.version === "Q8_0"));
  assert.deepEqual(findModels({ text: "swiss" }, s24).map((o) => o.model.id), ["apertus-8b"]);
});

test("models that run well come first, the most capable of those on top", () => {
  const list = findModels({}, s24);
  const firstTooBig = list.findIndex((o) => !o.fits);
  assert.ok(list.slice(firstTooBig).every((o) => !o.fits));
  assert.equal(list[0].pace, "smooth");
});

test("smooth is a little faster than people read", () => {
  assert.equal(paceOf(8), "smooth");
  assert.equal(paceOf(6), "reading");
  assert.equal(paceOf(3), "slow");
  assert.equal(guessedGbps(40), 14);
});
