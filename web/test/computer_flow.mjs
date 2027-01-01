// Clicks through "This computer + phones" on the built website with the real
// program and two stand-in phones.
// node web/test/computer_flow.mjs thingkin-helper smol.gguf web/dist [folder for screenshots]
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const [exe, model, dist, shots] = process.argv.slice(2).map((p) => p && path.resolve(p));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "crewbit-"));
const models = path.join(tmp, "data", "models");
fs.mkdirSync(models, { recursive: true });
const FILE = "SmolLM2-135M-Instruct-Q4_K_M.gguf";
const running = [];
const run = (...args) => {
  const p = spawn(exe, args, { stdio: "ignore" });
  running.push(p);
  return p;
};
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".wasm": "application/wasm" };
const site = http
  .createServer((q, r) => {
    const f = path.join(dist, q.url.split("?")[0]);
    const file = fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(dist, "index.html");
    r.setHeader("Content-Type", TYPES[path.extname(file)] ?? "application/octet-stream");
    fs.createReadStream(file).pipe(r);
  })
  .listen(8141);
const step = (what) => console.log("PASS:", what);
let hellos;
const browser = await chromium.launch();
let page;
try {
  page = await (await browser.newContext({ viewport: { width: 1180, height: 900 }, deviceScaleFactor: 2, colorScheme: "dark" })).newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => {
    throw e;
  });
  const shot = (n) => (shots ? page.screenshot({ path: path.join(shots, `computer-${n}.png`) }) : null);
  await page.route("https://huggingface.co/api/models/**/tree/main", (r) =>
    r.fulfill({ json: [{ path: FILE, size: 1, lfs: { size: fs.statSync(model).size } }], headers: { "Access-Control-Allow-Origin": "*" } }),
  );
  await page.route("https://huggingface.co/api/models?**", (r) => r.fulfill({ json: [{ id: "bartowski/SmolLM2-135M-Instruct-GGUF" }], headers: { "Access-Control-Allow-Origin": "*" } }));

  await page.goto("http://localhost:8141/#computer");
  await page.getByText("Waiting for the program").waitFor();
  if (!(await page.getByRole("button", { name: /Next: Phones/ }).isDisabled())) throw new Error("Next isn't locked");
  await shot("1-program");
  step("it waits for the program");

  const phones = [50191, 50192];
  for (const p of phones) run("--no-main", "--no-advertise", "--no-cache", "--cpu", "--threads", "1", "--host", "127.0.0.1", "--port", String(p));
  run("--no-advertise", "--port", "50190", "--models", models);
  await page.getByRole("img", { name: "Code for phones to scan" }).waitFor();
  const code = (await page.locator("code").first().innerText()).trim();
  await shot("2-phones");
  step(`it goes on by itself once it's open, with a code: ${code.replace(/.{8}$/, "…")}`);

  const token = code.split("-")[1];
  const hello = () => {
    for (const [i, port] of phones.entries()) {
      const s = net.connect(50053, "127.0.0.1", () => s.write(JSON.stringify({ name: `Thingkin ${["Pixel 8", "iPad"][i]}`, port, ramMb: 3000, id: `p${i}`, token }) + "\n"));
      s.on("error", () => {});
      s.on("data", () => s.end());
    }
  };
  hello();
  hellos = setInterval(hello, 3000);
  await page.getByText("Pixel 8").waitFor();
  await page.getByText(/connected ·/).nth(1).waitFor();
  await shot("3-joined");
  step("phones that scan it appear");

  await page.getByRole("button", { name: /Next: Model/ }).click();
  await page.getByRole("button", { name: /^Show all/ }).click();
  await page.getByText("Qwen3 4B").waitFor();
  await shot("4-models");
  await page.getByRole("button", { name: "Switzerland" }).click();
  await page.getByText("Swiss AI, Switzerland").waitFor();
  if (await page.getByText("Alibaba, China").count()) throw new Error("the country filter lets others through");
  await page.getByRole("button", { name: /versions$/ }).first().click();
  await page.getByText("Almost the original; big and slow").waitFor();
  await shot("4b-filtered");
  step("models can be filtered by country, each with its versions");
  await page.getByText("Looking for another one?").click();
  await page.getByPlaceholder(/Search Hugging Face/).fill("smol");
  await page.getByPlaceholder(/Search Hugging Face/).press("Enter");
  const found = page.locator(".provider-row", { hasText: "SmolLM2-135M-Instruct" });
  await found.getByRole("button", { name: "Download" }).click();
  await page.getByRole("radio", { checked: true }).waitFor({ timeout: 90000 });
  step("a model downloads and gets picked");

  await page.getByRole("button", { name: /Next: Try it/ }).click();
  await page.getByRole("button", { name: /^Load / }).click();
  await page.getByText(/is ready/).waitFor({ timeout: 60000 });
  await page.getByText("3 jobs can run at the same time").waitFor();
  await shot("5-ready");
  step("it loads here, with room for a copy on each phone");

  await page.getByRole("button", { name: /Start chatting/ }).click();
  await page.locator("textarea").fill("What is the capital of France?");
  await page.locator("textarea").press("Enter");
  await page.getByText(/Paris/).first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  await shot("6-chat");
  step("it answers in the chat");

  await page.getByText("This computer + phones").first().click();
  await page.getByRole("heading", { name: "Phones" }).waitFor();
  await page.getByText(/Last reply/).waitFor();
  await shot("7-overview");
  step("afterwards there's an overview");
  console.log("PASS");
} catch (e) {
  console.log("FAIL:", e.message);
  if (shots) await page?.screenshot({ path: path.join(shots, "computer-fail.png") });
  process.exitCode = 1;
} finally {
  clearInterval(hellos);
  for (const p of running) p.kill("SIGKILL");
  await browser.close();
  site.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
