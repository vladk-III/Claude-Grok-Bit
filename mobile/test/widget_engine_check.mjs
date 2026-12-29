// Checks that the home-screen widget's program does the same in QuickJS, as on a phone,
// as it does here: random taps on a few apps, each step compared.
//   cmake -S modules/home-widgets/android -B build && cmake --build build
//   node test/widget_engine_check.mjs build/crewbitwidget
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../modules/home-widgets/android/src/main/assets/crewbit-widget.js", import.meta.url));
createRequire(import.meta.url)("../plugins/with-widget-engine.js").writeEngine();
(0, eval)(readFileSync(file, "utf8"));
const { crewbitView, crewbitPress, crewbitForm, crewbitReminders } = globalThis;

let seed = 11;
Math.random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const field = (name, type, options) => ({ name, type, ...(options && { options }) });
const app = (id, tables, widgets, rows = {}) => JSON.stringify({ app: { id, name: "Crème 🍰 app", currency: "€", tables, widgets }, rows: Object.fromEntries(tables.map((t) => [t.name, rows[t.name] ?? []])), kept: {}, older: {}, talk: true, buttons: [{ id: "b1", name: "Plan – für mich" }], marks: [".", ","] });
const now = new Date(2026, 2, 28, 23, 0).getTime(); // the night the clocks change in Europe
const many = Array.from({ length: 1500 }, (_, i) => ({ id: `row_${i}`, at: now - i * 7e6, what: `Kaffee ${i % 9} ☕`, amount: (i * 37) % 1000 / 10, date: new Date(now - i * 7e6).toISOString().slice(0, 10), kind: pick(["Food", "Fun"]), paid: i % 3 === 0 }));
const apps = [
  app("app_a", [{ name: "expenses", fields: [field("what", "text"), field("amount", "money"), field("date", "date"), field("kind", "choice", ["Food", "Fun"]), field("paid", "yesno")] }],
    [{ kind: "total", table: "expenses", how: "sum", field: "amount", when: "month" }, { kind: "total", table: "expenses", how: "average", field: "amount", when: "all" }, { kind: "chart", table: "expenses", how: "sum", field: "amount", by: "week" }, { kind: "list", table: "expenses" }], { expenses: many }),
  app("app_b", [{ name: "log", fields: [field("minutes", "number"), field("date", "date"), field("note", "long")] }], [{ kind: "timer", table: "log", field: "minutes" }]),
  app("app_c", [], [{ kind: "calc", inputs: [{ name: "bill", value: 50 }], results: [{ name: "tip", formula: "", tree: ["f", "round", ["*", ["v", "bill"], ["n", 0.15]], ["n", 2]] }] }]),
  app("app_d", [{ name: "tasks", fields: [field("task", "text"), field("due", "date"), field("reminder", "time"), field("repeat", "choice", ["Daily", "Weekly", "Monthly"]), field("done", "yesno")] }], [{ kind: "total", table: "tasks", how: "count", when: "late" }, { kind: "list", table: "tasks" }],
    { tasks: Array.from({ length: 40 }, (_, i) => ({ id: `row_t${i}`, at: now - i, task: `Tâche ${i}`, due: `2026-0${3 + (i % 2)}-${10 + (i % 20)}`, reminder: i % 3 ? null : "09:30", repeat: ["Daily", "Weekly", "Monthly", null][i % 4], done: i % 5 === 0 })) }),
];
const extras = [
  app("app_e", [{ name: "log", fields: [field("habit", "choice", ["Lesen 📖", "Sport"]), field("date", "date")] }], [], { log: [{ id: "row_h1", at: now, habit: "Sport", date: "2026-03-27" }, { id: "row_h2", at: now, habit: "Sport", date: "2026-03-26" }] }),
  app("app_f", [{ name: "jobs", fields: [field("client", "text"), field("price", "money"), field("date", "date"), field("paid", "yesno")] }], [], { jobs: [{ id: "row_j1", at: now, client: "Zoë", price: 1250.5, date: "2026-03-01", paid: false }] }),
];
const day = { from: "08:00", to: "20:00", morning: { on: true, at: "08:00" }, late: { on: true, at: "10:00" }, evening: { on: true, at: "20:00" }, events: { on: true, minutes: 10 }, more: true };
// The day: the lists with things due, as todayApp gathers them, and a calendar.
apps.push(JSON.stringify({ app: { id: "today", name: "Today", tables: [], widgets: [] }, rows: {}, kept: {}, older: {}, talk: true, buttons: [], marks: [".", ","], day, inside: [apps[3], ...extras].map((a) => JSON.parse(a)), events: [{ title: "Frühstück 🥐", start: now + 36e5 * 12, end: now + 36e5 * 13, place: "Café" }, { title: "Feiertag", start: now - 23 * 36e5, end: now + 36e5, allDay: true }] }));
const lines = [];
const expected = [];
const same = (text) => text.replace(/op_\w+|row_[a-z0-9]{9,}|(?<=\d{15}-\d{5})\w{6}/g, "#");
for (const text of apps) {
  for (const [width, height, typing] of [[314, 134, "keys"], [300, 330, "keys"], [240, 220, "form"], [340, 590, "form"]]) {
    let place = "";
    const ops = [];
    for (let i = 0; i < 60; i++) {
      const at = now + i * 5000;
      const view = crewbitView(text, JSON.stringify(ops), place, JSON.stringify({ now: at, width, height, typing }));
      lines.push(["crewbitView", text, JSON.stringify(ops), place, JSON.stringify({ now: at, width, height, typing })]);
      expected.push(view);
      lines.push(["crewbitReminders", text, JSON.stringify(ops), String(at)]);
      expected.push(crewbitReminders(text, JSON.stringify(ops), String(at)));
      const acts = [...view.matchAll(/"(?:act|back)":"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`)).filter((a) => !/^(open|talk|run:)/.test(a));
      let act = pick(acts);
      if (act.startsWith("sheet:")) {
        const form = crewbitForm(text, JSON.stringify(ops), place, act, String(at));
        lines.push(["crewbitForm", text, JSON.stringify(ops), place, act, String(at)]);
        expected.push(form);
        const f = JSON.parse(form);
        const some = (x) => (x.kind === "check" ? pick([true, false]) : x.kind === "pick" ? [pick(x.options).id] : x.kind === "range" ? ["1", pick(["", "90.5"])] : x.kind === "number" ? "12.5" : x.kind === "date" ? x.value ?? "" : pick(["", "Größe 🎂"]));
        act = pick([f.remove?.act, "", ""]) || `put:${JSON.stringify({ kind: f.kind, table: f.table, row: f.row, values: Object.fromEntries(f.fields.map((x) => [x.name, some(x)])) })}`;
      }
      const out = crewbitPress(text, JSON.stringify(ops), place, act, String(at));
      lines.push(["crewbitPress", text, JSON.stringify(ops), place, act, String(at)]);
      expected.push(out);
      const next = JSON.parse(out);
      place = next.place;
      ops.push(...next.ops.map((o) => JSON.parse(o.text)));
    }
  }
}
const started = Date.now();
const run = spawnSync(process.argv[2], [file], { input: lines.map((l) => l.join("\t")).join("\n") + "\n", encoding: "utf8", maxBuffer: 1 << 28 });
assert.equal(run.status, 0, run.stderr);
const got = run.stdout.trimEnd().split("\n");
assert.equal(got.length, expected.length);
got.forEach((g, i) => assert.equal(same(g), same(expected[i]), `${lines[i][0]} ${lines[i].slice(3)}`));
console.log(`PASS: ${got.length} calls the same in QuickJS, ${((Date.now() - started) / got.length).toFixed(1)} ms each`);
