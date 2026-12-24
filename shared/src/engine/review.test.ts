import assert from "node:assert/strict";
import { test } from "node:test";
import { connectorOffer } from "../connect";
import { blankAgent } from "../presets";
import { createResearchTools, withResearch } from "../research";
import type { Provider, RunRequest } from "../types";
import type { FetchLike } from "./adapter";
import { checkDraft, checkNote, citedSentences, contradicts, planFrom, reviewTopic, sentencesOf, spellOut, type Note } from "./review";
import { runCrew } from "./run";

const user = (text: string) => ({ role: "user" as const, text });
const topic = (...texts: string[]) => reviewTopic(texts.map(user));

test("reviewTopic knows when a review is asked for, and on what", () => {
  assert.equal(topic("Write a research review on creatine and memory"), "creatine and memory");
  assert.equal(topic("Can you please write me a literature review about sleep and test scores?"), "sleep and test scores");
  assert.equal(topic("Research review: vitamin D in winter"), "vitamin D in winter");
  assert.equal(topic("Do a deep dive into solid-state batteries, please"), "solid-state batteries");
  assert.equal(topic("review the research on intermittent fasting using multiple sources"), "intermittent fasting");
  assert.equal(topic("Synthesize several studies on the effects of coffee on sleep"), "the effects of coffee on sleep");
  // What came before says what "this" is.
  assert.equal(topic("Does creatine help memory?", "write a research review on this"), "Does creatine help memory");
  assert.equal(topic("Write a research review"), "");
});

test("reviewTopic leaves other questions alone", () => {
  for (const text of [
    "What is a literature review?",
    "How do I write a research review on sleep?",
    "Proofread my literature review on sleep",
    "Shorten the introduction of my research report about bees",
    "Summarize this article",
    "Any good restaurant reviews in Rome?",
    "What does research say about naps?",
  ])
    assert.equal(topic(text), null, text);
});

test("planFrom reads the plan and makes up for what is missing", () => {
  const parts = planFrom("1. Does creatine improve memory? | creatine memory trial\nIs creatine safe? | side effects\nnonsense", "creatine and memory");
  assert.deepEqual(parts.map((p) => p.question), ["Does creatine improve memory?", "Is creatine safe?"]);
  // Search words that lost the topic get it back.
  assert.match(parts[1].queries[0], /creatine/);
  assert.ok(planFrom("", "creatine and memory").length >= 2);
});

test("sentencesOf keeps abbreviations, decimals and citations together", () => {
  assert.deepEqual(sentencesOf("Smith et al. Found a rise of 0.29 points. It held in adults [2]. Others differ. [3]"), [
    "Smith et al. Found a rise of 0.29 points.",
    "It held in adults [2].",
    "Others differ [3].",
  ]);
});

const ABSTRACT =
  "CONTEXT: Creatine is popular with athletes. Creatine supplementation improved measures of memory compared with placebo (SMD = 0.29). " +
  "Older adults (66-76 years) improved more than younger ones. Creatine did not influence measures of verbal fluency.";

test("checkNote keeps what the text says and corrects what it doesn't", () => {
  assert.equal(
    checkNote("The text reports that creatine supplementation improved memory compared with placebo (SMD = 0.29).", ABSTRACT)?.finding,
    "Creatine supplementation improved memory compared with placebo (SMD = 0.29).",
  );
  // A made-up number and a turned-around finding both give way to the source's own sentence.
  const own = "Creatine supplementation improved measures of memory compared with placebo (SMD = 0.29).";
  assert.equal(checkNote("Creatine supplementation improved measures of memory by 45% compared with placebo.", ABSTRACT)?.finding, own);
  assert.equal(checkNote("Creatine influenced measures of verbal fluency.", ABSTRACT)?.finding, "Creatine did not influence measures of verbal fluency.");
  assert.equal(checkNote("Bananas contain plenty of potassium.", ABSTRACT), null);
  assert.equal(checkNote("The text does not provide information on safety.", ABSTRACT), null);
});

test("checkNote notices a finding bent towards the question", () => {
  const text =
    "Intermittent fasting (IF) improved lipid profiles, including triglycerides (TG). However, short-term IF may have resulted in a temporary elevation of TG in adults. " +
    "In addition, IF significantly reduced diastolic blood pressure (DBP) but had no significant effect on systolic blood pressure (SBP).";
  assert.match(spellOut(text), /short-term Intermittent fasting may have resulted in a temporary elevation of triglycerides in adults/);
  const question = "Who should avoid intermittent fasting for blood pressure?";
  const bent = checkNote("Short-term intermittent fasting may result in a temporary elevation of blood pressure in adults.", text, question)!;
  assert.match(bent.finding, /elevation of triglycerides/);
  const right = "Intermittent fasting significantly reduced diastolic blood pressure but had no significant effect on systolic blood pressure.";
  assert.equal(checkNote(right, text, question)!.finding, right);
});

test("contradicts notices denials and opposite directions", () => {
  assert.ok(contradicts("Fasting lowered blood pressure.", "Fasting did not lower blood pressure."));
  assert.ok(contradicts("Fasting increased blood pressure.", "Fasting reduced blood pressure."));
  assert.ok(!contradicts("Fasting lowers blood pressure.", "Fasting reduced blood pressure in adults."));
});

const notes: Note[] = [
  { source: 1, question: 0, finding: "Creatine supplementation improved memory in older adults (SMD = 0.88).", quote: "Creatine improved memory in older adults (SMD = 0.88)." },
  { source: 2, question: 0, finding: "Creatine did not change reasoning scores in 123 participants.", quote: "Creatine did not change reasoning scores in 123 participants." },
];

test("checkDraft drops what the notes don't bear out and repairs citations", () => {
  const { text, dropped } = checkDraft(
    "Creatine supplementation improved memory in older adults [1]. Reasoning scores did not change in 123 participants [1]. " +
      "Creatine improved memory by 40% in older adults [1]. Older adults should take creatine for memory every day [1]. " +
      "Creatine cures Alzheimer's disease in most patients [2]. Creatine supplementation improved memory in older adults [1].",
    notes,
  );
  assert.equal(text, "Creatine supplementation improved memory in older adults [1]. Reasoning scores did not change in 123 participants [2].");
  assert.equal(dropped, 2);
});

test("checkDraft drops an agreement that isn't one", () => {
  assert.equal(checkDraft("Two sources agree that creatine did not improve memory or reasoning scores [1][2].", notes).text, "");
  const both: Note[] = [notes[0], { source: 3, question: 0, finding: "Creatine improved memory in adults.", quote: "Creatine improved memory in adults." }];
  assert.match(checkDraft("The sources agree that creatine improved memory in adults [1][3].", both).text, /\[1\]\[3\]/);
  assert.equal(checkDraft("One source improved memory in older adults, which one source does not address [1][2].", notes).text, "");
});

test("citedSentences puts citations at the end, wherever the model put them", () => {
  assert.deepEqual(citedSentences("[7] The sources agree. [2] However, effects vary. More is needed. [5] Additionally, [8] highlights that side effects are common. [4] and [2] indicate that vegetarians gain more."), [
    "The sources agree [7].",
    "However, effects vary [2].",
    "More is needed.",
    "Additionally, one source highlights that side effects are common [8][5].",
    "Two sources indicate that vegetarians gain more [4][2].",
  ]);
  assert.deepEqual(citedSentences("They differ, with [1] focusing on sleep."), ["They differ, with one source focusing on sleep [1]."]);
  assert.deepEqual(citedSentences("Memory [1] and reasoning [2] improved. It held in adults [3]."), ["Memory [1] and reasoning [2] improved.", "It held in adults [3]."]);
});

// ---- a whole review, with a pretend model and pretend papers ----------------------------

const PAPERS = [
  ["W1001", "Creatine and memory in older adults", "Creatine supplementation improved memory in 66 older adults compared with placebo in this trial of twelve weeks."],
  ["W1002", "Creatine and reasoning in students", "Creatine did not improve memory or reasoning scores in 123 students who took it for six weeks."],
  ["W1003", "Safety of creatine supplements", "Creatine caused stomach complaints in 12 of 200 adults, and no serious side effects were reported at usual doses."],
] as const;
const work = ([id, title, abstract]: (typeof PAPERS)[number]) => ({
  id: `https://openalex.org/${id}`,
  title,
  publication_year: 2023,
  cited_by_count: 5,
  doi: `https://doi.org/10.1/${id}`,
  authorships: [{ author: { display_name: "A. Author" } }],
  abstract_inverted_index: Object.fromEntries(abstract.split(" ").map((w, i) => [w, [i]])),
  open_access: { is_oa: false },
});
const openAlex: FetchLike = async (url) => {
  const one = String(url).match(/works\/(W\d+)/)?.[1];
  const body = one ? work(PAPERS.find((p) => p[0] === one)!) : { meta: { count: 3 }, results: PAPERS.map(work) };
  return new Response(JSON.stringify(body));
};

/** Answers each kind of step the way a small model would, and remembers what it was sent. */
function pretendModel(seen: string[], stopAfter = Infinity): FetchLike {
  return async (_url, init) => {
    const messages = JSON.parse(String(init?.body)).messages as { role: string; content: string }[];
    const all = messages.map((m) => m.content).join("\n");
    seen.push(all);
    if (seen.length > stopAfter) throw new Error("connection lost");
    let reply = "NOTHING";
    if (all.includes("You plan a research review")) reply = "Does creatine improve memory? | creatine memory\nIs creatine safe? | creatine safety side effects";
    else if (all.includes("You take notes")) {
      const paper = PAPERS.find((p) => all.includes(`Text from "${p[1]}"`))!;
      reply = /safe\?/.test(all) === (paper[0] === "W1003") ? `The text reports that ${paper[2][0].toLowerCase()}${paper[2].slice(1)}` : "NOTHING";
    } else if (all.includes("You write")) reply = [...all.matchAll(/^\[(\d+)\] (.*)\.$/gm)].map((m) => `${m[2]} [${m[1]}].`).join(" ") + " Creatine doubles memory in 90% of people [1].";
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: reply }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  };
}

const request = (...texts: string[]): RunRequest => ({
  agents: [
    { ...blankAgent("a"), name: "Bit", provider: "p", model: "small", connectors: ["research"] },
    { ...blankAgent("b"), name: "Bo", provider: "p", model: "small", connectors: ["research"] },
  ],
  providers: [{ id: "p", name: "P", kind: "openai-compatible", baseUrl: "http://x/v1", apiKey: "k", supportsTools: false, grammar: true } as Provider],
  crew: { agentIds: ["a"], mode: "relay", rounds: 1 },
  history: texts.map((text, i) => ({ id: `u${i}`, role: "user" as const, text, createdAt: i })),
});

async function run(req: RunRequest, model: FetchLike, storage?: Map<string, string>) {
  let text = "";
  const errors: string[] = [];
  const tools = withResearch(undefined, createResearchTools({ fetch: openAlex, config: () => ({ search: "tavily" }), native: true }));
  await runCrew(
    req,
    (e) => {
      if (e.type === "text") text += e.text;
      if (e.type === "error") errors.push(e.message);
    },
    new AbortController().signal,
    model,
    { tools, ...(storage && { storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v) } }) },
  );
  return { text, errors };
}

test("a small model writes a review in small steps, with checked sentences and sources", async () => {
  const seen: string[] = [];
  const { text, errors } = await run(request("Write a research review on creatine and memory"), pretendModel(seen));
  assert.deepEqual(errors, []);
  assert.match(text, /^# Creatine and memory/);
  assert.match(text, /## Does creatine improve memory\?\n\nCreatine .*\[1\]/);
  assert.match(text, /## Is creatine safe\?\n\nCreatine caused stomach complaints in 12 of 200 adults/);
  assert.doesNotMatch(text, /90%/);
  assert.match(text, /abstract only/);
  assert.match(text, /\*\*Sources\*\*\n\[1\] \[/);
  // No step comes near what a 4,096-token model can hold.
  assert.ok(Math.max(...seen.map((s) => s.length)) < 6000);
});

test("a review that was cut off goes on where it was", async () => {
  const storage = new Map<string, string>();
  const first: string[] = [];
  const cut = await run(request("Write a research review on creatine and memory"), pretendModel(first, 5), storage);
  assert.equal(cut.errors.length, 1);
  const second: string[] = [];
  const { text } = await run(request("Write a research review on creatine and memory", "continue"), pretendModel(second), storage);
  assert.ok(!second.some((s) => s.includes("You plan a research review")), "the plan isn't made again");
  assert.match(text, /## Is creatine safe\?/);
  assert.equal(storage.get("crewbit:review"), "null");
  // Once finished, "continue" is an ordinary message again.
  const third: string[] = [];
  await run(request("Write a research review on creatine and memory", "continue"), pretendModel(third), storage);
  assert.ok(!third.some((s) => s.includes("You take notes")));
});

test("without a topic or a way to search, the agent says what it needs", async () => {
  assert.match((await run(request("Write a research review"), pretendModel([]))).text, /What should the research review be about\?/);
  const req = request("Write a research review on creatine");
  req.agents[0].connectors = [];
  assert.match((await run(req, pretendModel([]))).text, /switch on \*\*Research papers\*\*/);
});

test("in a crew answering at the same time, one agent writes the review", async () => {
  const req = request("Write a research review on creatine and memory");
  req.crew = { agentIds: ["a", "b"], mode: "parallel", rounds: 1 };
  const { text } = await run(req, pretendModel([]));
  assert.equal(text.match(/^# Creatine/gm)?.length ?? text.split("# Creatine and memory").length - 1, 1);
  assert.match(text, /leaving this review to Bit/);
});

test("the chat offers to switch research on when a review needs it", () => {
  const host = withResearch(undefined, async () => "");
  const messages = [{ id: "u", role: "user" as const, text: "Write a research review on sleep", createdAt: 0 }];
  const agent = { ...blankAgent("a"), connectors: [] };
  assert.equal(connectorOffer(messages, [agent], host, "web")?.connector.id, "research");
  assert.equal(connectorOffer(messages, [{ ...agent, connectors: ["research"] }], host, "web"), null);
});

test("search words in another script and sentences without an end are left out", () => {
  const plan = planFrom("Is creatine safe for older adults? | creatine, safety, older成年人s\nDoes creatine help memory? | creatine memory 人群差异", "creatine");
  assert.deepEqual(plan.map((p) => p.queries[0]), ["creatine safety older", "creatine memory"]);
  const notes = [{ source: 1, question: 0, finding: "Creatine may benefit memory in older adults with and without training.", quote: "" }];
  assert.equal(checkDraft("Creatine may benefit memory in older adults, but the [1]. Creatine may benefit older adults while and memory [1].", notes).kept, 0);
  assert.equal(checkDraft("Creatine may benefit memory in older adults with and without training [1].", notes).kept, 1);
});
