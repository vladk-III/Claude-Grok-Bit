// Another of the user's devices, for the sync checks: joins with a code and works with the tasks there.
//   npx tsx sync_device.mts serve            a stand-in for Thingkin Helper, on port 50055, that also joins
//   npx tsx sync_device.mts join "<code>"    joins at a real Thingkin Helper
// Reads commands from stdin (add <title> / tick <title> / show) and answers in lines of JSON.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { DeviceSync, MiniAppStore, appSource, decodeSyncLink, encodeSyncLink, typedSyncLink, type FetchLike } from "../../shared/src/index";

const map = new Map<string, string>();
const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
const store = new MiniAppStore(storage);
const say = (x: object) => console.log(JSON.stringify(x));
const boxes = new Map<string, { door: string; parts: Map<string, { rev: string; body: string }> }>();
let n = 0;

if (process.argv[2] === "serve") {
  createServer((req, res) => {
    let text = "";
    req.on("data", (d) => (text += d));
    req.on("end", () => {
      const q = JSON.parse(text);
      const reply = (status: number, json: object) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(json));
      if (req.url === "/open") return boxes.set(q.box, { door: q.door, parts: new Map() }), reply(200, {});
      const box = boxes.get(q.box);
      if (box?.door !== q.door || !box) return reply(403, {});
      if (req.url === "/sync/list") return reply(200, { rev: String(n), parts: Object.fromEntries([...box.parts].map(([k, v]) => [k, v.rev])) });
      const part = box.parts.get(q.name);
      if (req.url === "/sync/get") return part ? reply(200, part) : reply(404, {});
      if ((part?.rev ?? "") !== q.base) return reply(409, {});
      box.parts.set(q.name, { rev: String(++n), body: q.body });
      reply(200, { rev: String(n) });
    });
  }).listen(50055, "0.0.0.0");
}
const url = "http://127.0.0.1:50055";
const serving = process.argv[2] === "serve";
const sync = new DeviceSync({
  storage,
  fetch: fetch as unknown as FetchLike,
  random: (k) => new Uint8Array(randomBytes(k)),
  ...(serving && { home: { url, open: async (seal: object) => boxes.size || fetch(`${url}/open`, { method: "POST", body: JSON.stringify(seal) }) } }),
});
sync.attach(appSource(store, serving));
store.subscribe(sync.changed);
await sync.start(serving ? { hosts: ["10.0.2.2"], port: 50055, name: "Test PC" } : decodeSyncLink(process.argv[3])!);
say({ code: encodeSyncLink(sync.status.link!), typed: typedSyncLink(sync.status.link!) });
sync.watch(2);

const board = () => store.list().find((a) => a.name === "Task tracker") ?? store.list().find((a) => a.tables.some((t) => t.fields.some((f) => f.type === "yesno")));
for await (const line of createInterface({ input: process.stdin })) {
  const [word, ...rest] = line.split(" ");
  const title = rest.join(" ");
  try {
    await sync.sync();
    const app = board();
    const table = app?.tables.find((t) => t.fields.some((f) => f.type === "yesno"));
    if (word === "add") await store.handle(app!.id, { op: "add", table: table!.name, values: { [table!.fields[0].name]: title } });
    const row = table && store.dataOf(app!.id).rows[table.name]?.find((r) => r[table.fields[0].name] === title);
    if (word === "tick") await store.handle(app!.id, { op: "update", table: table!.name, row: row!.id, values: { [table!.fields.find((f) => f.type === "yesno")!.name]: true } });
    await sync.sync();
    say({ state: sync.status.state, apps: store.list().map((a) => ({ id: a.id, name: a.name, rows: store.dataOf(a.id).rows })) });
  } catch (err) {
    say({ error: String(err) });
  }
}
process.exit(0);
