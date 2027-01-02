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
  ["how do I reset a Kia Forte oil change light", /kia[\s\S]{0,1500}\b(reset|ok button|service interval)\b/i],
  ["best time of year to plant garlic", /\b(fall|autumn|october|september|november)\b/i],
  ["how many days in Kyoto for a first visit", /\b(two|three|four|2|3|4)\b.{0,15}days/i],
  ["what is the standard deduction for 2026 single filer", /16,?100/],
  ["who wrote the novel Piranesi", /susanna clarke/i],
  ["how to remove red wine from carpet", /\b(blot|baking soda|vinegar|dish soap|salt)\b/i],
  ["python how to read a json file", /json\.load/],
  ["llama.cpp flash attention flag", /-fa\b|flash-attn/i],
  ["side effects of too much magnesium", /diarrh/i],
  // Added after the first version of the search had been measured with the ones above and below.
  ["what is the capital of Kazakhstan", /astana/i],
  ["how to unclog a kitchen sink without chemicals", /baking soda|plunger|boiling water|vinegar/i],
  ["when does daylight saving time start in 2027", /march 14/i],
  ["how much protein is in a cup of cooked lentils", /1[78](\.\d)?\s?(g\b|grams)/i],
  ["who directed the movie Arrival", /villeneuve/i],
  ["how often should I water a snake plant", /\b(two|three|2|3|1|4)\b.{0,15}weeks|dry/i],
  ["postgres create index concurrently", /without (locking|blocking)|concurrently/i],
  ["what is the speed limit on the german autobahn", /130|no (general |federal )?(speed )?limit/i],
  ["how to get a passport renewed online in the us", /state\.gov|department of state|DS-82/i],
  ["what causes hiccups", /diaphragm/i],
  ["how tall is the Burj Khalifa in meters", /82[89]|830/],
];
const get: FetchLike = (url, init) => fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;
const clock = async (work: () => Promise<string>) => {
  const t = Date.now();
  const text = await work().catch((e: Error) => `FAILED ${e.message}`);
  return { text, s: (Date.now() - t) / 1000 };
};
const ownSearch = (q: string) => createResearchTools({ fetch: get, config: (): ResearchConfig => ({ search: "own", ownOnly: true, wholeWeb: true }), native: true })("web_search", { query: q, max: 5 });
// Asked directly: inside the app, the own search would step in when Tavily refuses.
const askTavily = async (q: string) => {
  const key = process.env.TAVILY_KEY;
  const res = await fetch("https://api.tavily.com/search", { method: "POST", headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : { "X-Tavily-Access-Mode": "keyless" }) }, body: JSON.stringify({ query: q, max_results: 5 }) });
  if (!res.ok) throw new Error(`Tavily ${res.status}`);
  const data = (await res.json()) as { results: { title: string; url: string; content: string }[] };
  return `\n${data.results.map((r) => `${r.title}\n${r.url}\n${r.content.slice(0, 650)}`).join("\n\n")}`;
};
const wanted = process.argv[2] ? QUESTIONS.slice(0, Number(process.argv[2])) : QUESTIONS;
const score = { own: 0, tavily: 0 };
const time = { own: 0, tavily: 0 };
let refused = 0;
for (const [q, answer] of wanted) {
  const [own, tavily] = await Promise.all([clock(() => ownSearch(q)), clock(() => askTavily(q))]);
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
console.log(`\nRESULT own ${score.own}/${n}, ${(time.own / n).toFixed(1)}s each | tavily ${score.tavily}/${n}, ${(time.tavily / n).toFixed(1)}s each, ${refused} refused${refused ? " (so its score says nothing)" : ""}`);
if (score.own < n * 0.6) process.exit(1);
