import assert from "node:assert/strict";
import { test } from "node:test";
import type { FetchLike } from "./engine/adapter";
import { reportText, sendReport } from "./report";

const report = { reason: "harmful", note: " bad advice ", answer: "Do & this = that", model: "small", app: "1.0.0" };

test("a report holds the reason, the note and the answer, and nothing else", () => {
  assert.equal(reportText(report), "Reason: Dangerous or harmful\nNote: bad advice\nModel: small\nApp: 1.0.0\n\nDo & this = that");
  assert.doesNotMatch(reportText({ ...report, note: "" }), /Note/);
});

test("it goes to a form or to a JSON address, only over https", async () => {
  const sent: [string, string][] = [];
  const fetch = (async (url: string, init: { body: string }) => (sent.push([url, init.body]), { ok: true, status: 200 })) as unknown as FetchLike;
  await sendReport(fetch, { url: "https://forms.example/formResponse", field: "entry.1" }, report);
  assert.equal(new URLSearchParams(sent[0][1]).get("entry.1"), reportText(report));
  await sendReport(fetch, { url: "https://x.example/report" }, report);
  assert.equal(JSON.parse(sent[1][1]).report, reportText(report));
  await assert.rejects(sendReport(fetch, { url: "http://x.example" }, report), /nowhere/);
  await assert.rejects(sendReport(fetch, {}, report), /nowhere/);
  assert.equal(sent.length, 2);
});
