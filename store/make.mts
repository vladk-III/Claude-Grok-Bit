// Makes the pictures for the store page: npx tsx store/make.mts → store/out
// Real screenshots come from the "Build for Google Play" action, in store/screens.
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { character } from "../shared/src/characters";
import { house } from "../site/house";

const here = new URL(".", import.meta.url).pathname;
const { chromium } = createRequire(`${execSync("npm root -g").toString().trim()}/`)("playwright");
const css = readFileSync(`${here}../site/static/style.css`, "utf8").replace("url(hanken-grotesk.woff2)", `url(data:font/woff2;base64,${readFileSync(`${here}../site/static/hanken-grotesk.woff2`, "base64")})`);
const pal = (e: string, c: string) =>
  `<svg class="pal" viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round">${character(e, c).map((s) => `<path d="${s.d}" ${s.fill ? `fill="${s.fill}"` : ""} ${s.stroke ? `stroke="${s.stroke}" stroke-width="${s.width}"` : ""}/>`).join("")}</svg>`;

const SHOTS = [
  ["home", "Who can help?", "One tap sets everything up.", "#86c06a", "#17141a", "🔎", "#f97316"],
  ["work", "Hand over the chores", "Your Things work. You see what's done.", "#ffd23f", "#17141a", "🙂", "#ff8462"],
  ["chat", "Plans that leave you evenings", "Ask in your own words.", "#1f4fd1", "#ffffff", "✍️", "#38bdf8"],
  ["team", "Meet your Things", "Each has a job. Together they’re a Kin.", "#ff8462", "#17141a", "🎓", "#8b5cf6"],
  ["local", "The AI runs on your phone", "No account. No tracking. Works offline.", "#17141a", "#ffffff", "🤖", "#ffd23f"],
  ["today", "One calm list for today", "Tasks, plans and reminders together.", "#38bdf8", "#17141a", "🗓️", "#eab308"],
] as const;

mkdirSync(`${here}out`, { recursive: true });
const browser = await chromium.launch();
const draw = async (name: string, width: number, height: number, body: string) => {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<style>${css} body{background:var(--sun);width:${width}px;height:${height}px;overflow:hidden;position:relative}*{animation:none!important}</style>${body}`);
  await page.evaluate("document.fonts.ready");
  await page.screenshot({ path: `${here}out/${name}.png` });
  await page.close();
};
// The house on the left, the words in the sky on the right.
await draw("feature-graphic", 1024, 500, `<style>.house{position:absolute;left:0;bottom:0;width:1024px;margin:0}.house .sun{display:none}</style>${house(pal)}<h1 style="position:absolute;left:562px;top:46px;font-size:52px">The AI that stays home, so you can go out</h1>`);
for (const [i, [shot, title, line, back, ink, emoji, color]] of SHOTS.entries()) {
  const file = `${here}screens/${shot}.jpg`;
  if (!existsSync(file)) { console.log(`No ${shot}.jpg yet`); continue; }
  await draw(`${i + 1}-${shot}`, 1080, 1920, `<div style="position:absolute;inset:0;background:${back};color:${ink}"><div style="padding:84px 80px 0"><h1 style="font-size:88px;line-height:1.02">${title}</h1><p style="font-size:42px;line-height:1.3;margin-top:20px">${line}</p></div><div style="position:absolute;left:50%;top:480px;width:800px;margin-left:-400px"><div style="position:absolute;right:-90px;top:-196px;width:250px;height:250px;z-index:-1">${pal(emoji, color)}</div><img src="data:image/jpeg;base64,${readFileSync(file, "base64")}" style="width:800px;border-radius:64px;border:14px solid #17141a;display:block;box-sizing:content-box;margin-left:-14px"></div></div>`);
}
await browser.close();
