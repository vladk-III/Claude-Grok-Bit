// Builds the website: npm run build -w site → site/dist, plain files for any web host.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { character } from "../shared/src/characters";
import { house } from "./house";

/** Filled in by whoever publishes the site. An empty one shows as missing on the page. */
const SITE = {
  app: process.env.SITE_APP ?? "https://vladk-iii.github.io/Claude-Grok-Bit/",
  code: process.env.SITE_CODE ?? "https://github.com/vladk-III/Claude-Grok-Bit",
  /** The store page, once there is one. */
  play: process.env.SITE_PLAY ?? "",
  /** Who is responsible for the app, and how to reach them. */
  owner: process.env.SITE_OWNER ?? "",
  contact: process.env.SITE_CONTACT ?? "",
};

const here = new URL(".", import.meta.url).pathname;
const out = `${here}dist/`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
cpSync(`${here}static`, out, { recursive: true });

const pal = (emoji: string, color: string, name = "") =>
  `<svg class="pal" viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" ${name ? `role="img" aria-label="${name}"` : 'aria-hidden="true"'}>${character(emoji, color)
    .map((s) => `<path d="${s.d}"${s.eye ? ' class="eye"' : ""}${s.fill ? ` fill="${s.fill}"` : ""}${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.width}"` : ""}/>`)
    .join("")}</svg>`;

const PAGES = [
  { file: "index", nav: "", title: "Thingkin", about: "Little AI helpers that run on your own phone and computer, so your plans, notes and questions stay yours." },
  { file: "security", nav: "How it stays private", title: "How Thingkin stays private", about: "What stays on your devices, what leaves them and when, and what isn't solved yet." },
  { file: "community", nav: "Community", title: "The Thingkin community", about: "People who keep their data at home and help others do the same." },
  { file: "privacy", nav: "", title: "Thingkin privacy policy", about: "What the Thingkin app does with your data." },
];

const missing = (what: string) => `<mark>${what}</mark>`;
const values: Record<string, string> = {
  app: SITE.app,
  code: SITE.code,
  owner: SITE.owner || missing("name of the person or company behind Thingkin"),
  contact: SITE.contact ? `<a href="mailto:${SITE.contact}">${SITE.contact}</a>` : missing("contact address"),
  play: SITE.play ? `<a class="button" href="${SITE.play}">Get it on Google Play</a>` : `<span class="soon">Coming to Google Play</span>`,
  house: house(pal),
};
const fill = (html: string) =>
  html
    .replace(/\{pal ([^ }]+) (#[0-9a-f]{6})(?: ([^}]+))?\}/g, (_, e, c, n) => pal(e, c, n))
    .replace(/\{shot (\w+) ([^}]+)\}/g, (_, name, alt) => (existsSync(`${here}static/shots/${name}.jpg`) ? `<img src="shots/${name}.jpg" alt="${alt}" width="720" height="1560" loading="lazy">` : ""))
    .replace(/\{(\w+)\}/g, (all, k) => values[k] ?? all);

for (const page of PAGES) {
  const body = fill(readFileSync(`${here}pages/${page.file}.html`, "utf8"));
  const links = PAGES.filter((p) => p.nav).map((p) => `<a href="${p.file}.html"${p === page ? ' aria-current="page"' : ""}>${p.nav}</a>`).join("");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${page.title}</title>
<meta name="claude:search" content="${page.about} Part of the website for Thingkin, an app with little AI helpers called Things. Bright yellow with black type and little drawn tools as characters.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${page.about}">
<meta property="og:title" content="${page.title}">
<meta property="og:description" content="${page.about}">
<link rel="icon" href="icon.svg">
<link rel="stylesheet" href="style.css">
</head>
<body class="${page.file}">
<header class="band"><nav aria-label="Main"><a class="brand" href="index.html"><img src="icon.svg" alt="" width="30" height="30">Thingkin</a>${links}</nav></header>
<main>
${body}
</main>
<footer class="band"><div class="wide foot">
<p class="big">Your data has a home.<br>It's yours.</p>
<nav aria-label="More"><a href="${SITE.app}">Open the web version</a><a href="security.html">How it stays private</a><a href="community.html">Community</a><a href="privacy.html">Privacy policy</a><a href="${SITE.code}">Source code</a></nav>
</div></footer>
</body>
</html>
`;
  writeFileSync(`${out}${page.file}.html`, html);
}
const empty = Object.entries(SITE).filter(([, v]) => !v).map(([k]) => `SITE_${k.toUpperCase()}`);
console.log(`Built ${PAGES.length} pages in site/dist.${empty.length ? ` Still empty: ${empty.join(", ")}` : ""}`);
