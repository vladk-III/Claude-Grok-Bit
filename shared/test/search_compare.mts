// Asks the app's own search and Tavily the same questions, over the real internet, and
// counts how often what comes back holds the answer. Run: npx tsx shared/test/search_compare.mts
import { createResearchTools, type ResearchConfig } from "../src/research";
import type { FetchLike } from "../src/engine/adapter";

const QUESTIONS: [string, RegExp][] = [
  ["who won the 2026 world cup final", /spain/i],
  ["how to clean a cast iron pan without ruining it", /\b(salt|scrub|dry|oil)\b/i],
  ["Samsung Galaxy S24 Ultra battery capacity mAh", /5,?000\s?mAh/i],
  ["how long to boil an egg for a soft yolk", /\b[4-7]\b.{0,20}min/i],
  ["what temperature should chicken be cooked to", /165|74\s?°?\s?C/i],
  ["how do I reset a Kia Forte oil change light", /\b(reset|ok button|service interval)\b/i],
  ["best time of year to plant garlic", /\b(fall|autumn|october|september|november)\b/i],
  ["how many days in Kyoto for a first visit", /\b(two|three|four|2|3|4)\b.{0,15}days/i],
  ["what is the standard deduction for 2026 single filer", /16,?100/],
  ["who wrote the novel Piranesi", /susanna clarke/i],
  ["how to remove red wine from carpet", /\b(blot|baking soda|vinegar|dish soap|salt)\b/i],
  ["python how to read a json file", /json\.load/],
  ["llama.cpp flash attention flag", /-fa\b|flash-attn/i],
  ["side effects of too much magnesium", /diarrh/i],
  ["how tall is the Burj Khalifa in meters", /82[89]|830/],
];
const get: FetchLike = (url, init) => fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;
const ask = async (cfg: ResearchConfig, q: string) => {
  const t = Date.now();
  const text = await createResearchTools({ fetch: get, config: () => cfg, native: true })("web_search", { query: q, max: 5 }).catch((e: Error) => `FAILED ${e.message}`);
  return { text, s: (Date.now() - t) / 1000 };
};
const wanted = process.argv[2] ? QUESTIONS.slice(0, Number(process.argv[2])) : QUESTIONS;
const score = { own: 0, tavily: 0 };
const time = { own: 0, tavily: 0 };
let refused = 0;
for (const [q, answer] of wanted) {
  const [own, tavily] = await Promise.all([ask({ search: "own", ownOnly: true, wholeWeb: true }, q), ask({ search: "tavily", ...(process.env.TAVILY_KEY && { tavilyKey: process.env.TAVILY_KEY }) }, q)]);
  const body = (s: string) => s.slice(s.indexOf("\n"));
  const ok = { own: !own.text.startsWith("FAILED") && answer.test(body(own.text)), tavily: !tavily.text.startsWith("FAILED") && answer.test(body(tavily.text)) };
  if (tavily.text.startsWith("FAILED")) refused++;
  score.own += +ok.own;
  score.tavily += +ok.tavily;
  time.own += own.s;
  time.tavily += tavily.s;
  console.log(`\n## ${q}\nown ${ok.own ? "ANSWER" : "no answer"} ${own.s.toFixed(1)}s | tavily ${ok.tavily ? "ANSWER" : "no answer"} ${tavily.s.toFixed(1)}s`);
  console.log(own.text.slice(0, 2200));
  if (process.env.BOTH) console.log("--- tavily\n" + tavily.text.slice(0, 900));
}
const n = wanted.length;
console.log(`\nRESULT own ${score.own}/${n}, ${(time.own / n).toFixed(1)}s each | tavily ${score.tavily}/${n}, ${(time.tavily / n).toFixed(1)}s each, ${refused} refused`);
if (score.own < n * 0.6) process.exit(1);
