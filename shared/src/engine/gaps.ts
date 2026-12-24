// What is missing from research notes, by fixed criteria instead of a feeling.
//
// The reasons follow the framework of Robinson et al. for finding research gaps:
// too little evidence, weak evidence, contradicting evidence, or evidence about
// something else than what was asked. Coverage goes through the elements of a good
// research question: who, what, compared with what, with which outcome, how long.
// (docs/long-tasks.md has the sources.)
//
// Small models judge this badly, so for them the app checks the notes itself and the
// model only words the question. Models that call tools get the criteria as text.
import { keywords } from "./compact";

export type GapKind = "focus" | "conflict" | "coverage" | "weak" | "few";

export interface Gap {
  /** Names it, so it isn't gone after twice. */
  key: string;
  kind: GapKind;
  /** What's missing, for the user and for the model. */
  missing: string;
  /** Question and search words when the model can't word one. */
  question: string;
  words: string;
  /** Look further into this question instead of adding one. */
  part?: number;
}

export interface GapNote {
  question: number;
  source: number;
  finding: string;
}
export interface GapInput {
  topic: string;
  /** What matters to the user. */
  focus?: string;
  questions: string[];
  notes: GapNote[];
  /** Two findings that contradict each other. */
  conflicts: [GapNote, GapNote][];
  /** What kind of study a source is, "" when it doesn't say. */
  kindOf(source: number): string;
  papers: boolean;
}

/** What detailed research covers, whatever the topic. */
const FACETS: { key: string; covered: RegExp; missing: string; question: (t: string) => string; words: string }[] = [
  {
    key: "harms",
    covered: /\b(side effects?|adverse|harm\w*|risks?|safe(ty)?|unsafe|drawbacks?|downsides?|disadvantages?|complications?|toxic\w*|limitations?)\b/i,
    missing: "risks, side effects or drawbacks",
    question: (t) => `What are the risks and drawbacks of ${t}?`,
    words: "risks safety adverse effects",
  },
  {
    key: "comparison",
    covered: /\b(compared (with|to)|versus|vs\.?|than|placebo|control group|alternatives?|instead of)\b/i,
    missing: "how it compares with alternatives",
    question: (t) => `How does ${t} compare with the alternatives?`,
    words: "compared with alternatives comparison",
  },
  {
    key: "amount",
    covered: /\d\s?(mg|g|grams?|kg|ml|iu|µg|mcg|kwh|kw|hours?|minutes?|times|doses?)\b|\b(dos(e|es|age)|per (day|week|month|year)|how much|costs?|price)\b/i,
    missing: "how much is needed",
    question: (t) => `How much is needed for ${t} to make a difference?`,
    words: "dose amount response",
  },
  {
    key: "duration",
    covered: /\b(long[- ]term|short[- ]term|follow[- ]up|lasting|over time)\b|\d+[- ](day|week|month|year)s?\b|\b(two|three|four|six|eight|ten|twelve) (days|weeks|months|years)\b/i,
    missing: "how long effects take or last",
    question: (t) => `What are the long-term effects of ${t}?`,
    words: "long-term follow-up duration",
  },
  {
    key: "groups",
    covered: /\b(older|younger|elderly|women|men|children|adolescents?|patients?|vegetarians?|athletes?|beginners?|subgroups?|countr(y|ies)|climates?|depend(s|ed|ing) on)\b/i,
    missing: "for whom or where results differ",
    question: (t) => `Do the results of ${t} differ between groups of people?`,
    words: "differences between groups subgroup",
  },
  {
    key: "reasons",
    covered: /\b(because|mechanisms?|due to|explain\w*|by (increasing|reducing|improving|lowering|raising)|pathways?|causes?|energy|role of)\b/i,
    missing: "why or how it works",
    question: (t) => `What explains the effects of ${t}?`,
    words: "mechanism explanation",
  },
];

const STRONG = /meta-analysis|systematic review|randomi[sz]ed trial/;
const GENERAL = /^(want|know|like|need|most|mostly|interested|about|mainly|please|matter|matters|years?|old)$/;

/** The part of the checklist a question is about, if any. */
const facetOf = (question: string) => (/\bavoid\b/i.test(question) ? FACETS[0] : FACETS.find((f) => f.covered.test(question)));

/** Whether a finding made for another question also answers this one: a dose noted while reading about effects. */
export const alsoAnswers = (question: string, finding: string): boolean => {
  const facet = facetOf(question);
  return !!facet && ["harms", "amount", "duration"].includes(facet.key) && facet.covered.test(finding);
};

/** Search words for looking further into a question: "who should avoid it" finds little, "adverse effects" does. */
const better = (question: string) =>
  facetOf(question)?.words ?? keywords(question).slice(0, 4).join(" ");

/** "My dad, who is 70" is in no study; "older adults" is. */
const plainFocus = (focus: string) => {
  const age = Number(focus.match(/\b([6-9]\d)\b/)?.[1] ?? 0);
  return `${focus
    .replace(/\b\w+['’]\w+\b/g, " ")
    .replace(/\b(dad|mom|mum|father|mother|(grand)?parents?|grand(ma|pa|mother|father)|wife|husband|partner|son|daughter|kids?|friend|brother|sister|myself|\d+)\b/gi, " ")}${age ? " older" : ""}`;
};

/** Everything missing that hasn't been tried, the most important first. */
export function findGaps(g: GapInput, tried: string[] = []): Gap[] {
  const all = g.notes.map((n) => n.finding).join(" ");
  const low = all.toLowerCase();
  const gaps: Gap[] = [];

  // Not the right information: what the user cares about doesn't come up.
  if (g.focus) {
    const wanted = keywords(plainFocus(g.focus)).filter((w) => !GENERAL.test(w) && !g.topic.toLowerCase().includes(w));
    const absent = wanted.filter((w) => !low.includes(w.slice(0, Math.max(4, w.length - 2))));
    if (absent.length > 0 && absent.length >= wanted.length / 2) {
      gaps.push({ key: "focus", kind: "focus", missing: `what you asked about: ${absent.slice(0, 4).join(", ")}`, question: `What is known about ${g.topic} and ${absent.slice(0, 3).join(" ")}?`, words: `${g.topic} ${absent.slice(0, 3).join(" ")}` });
    }
  }
  for (const [a, b] of g.conflicts.slice(0, 2)) {
    gaps.push({
      key: `conflict:${Math.min(a.source, b.source)}-${Math.max(a.source, b.source)}`,
      kind: "conflict",
      missing: `why two findings disagree: "${a.finding.slice(0, 160)}" and "${b.finding.slice(0, 160)}"`,
      question: `Why do studies on ${g.topic} disagree?`,
      words: `${g.topic} conflicting results moderators`,
    });
  }
  for (const f of FACETS) if (!f.covered.test(all)) gaps.push({ key: f.key, kind: "coverage", missing: f.missing, question: f.question(g.topic), words: `${g.topic} ${f.words}` });

  for (const [i, question] of g.questions.entries()) {
    const sources = [...new Set(g.notes.filter((n) => n.question === i).map((n) => n.source))];
    if (sources.length > 0 && sources.length < 3) {
      gaps.push({ key: `few:${i}`, kind: "few", part: i, missing: `more than ${sources.length === 1 ? "one source" : "two sources"} on "${question}"`, question, words: `${g.topic} ${better(question)}` });
    } else if (g.papers && sources.length > 0 && !sources.some((n) => STRONG.test(g.kindOf(n)))) {
      gaps.push({ key: `weak:${i}`, kind: "weak", part: i, missing: `a review or trial on "${question}"`, question, words: `${g.topic} ${better(question)} systematic review` });
    }
  }
  return gaps.filter((x) => !tried.includes(x.key));
}

/** The kind of study, from what a paper says about itself; "" when it doesn't. */
export function studyKind(title: string, text: string): string {
  const start = `${title} ${text.slice(0, 2500)}`;
  if (/meta-?analy/i.test(start)) return "meta-analysis";
  if (/systematic(ally)? review/i.test(start)) return "systematic review";
  if (/\brandomi[sz]ed\b|double-blind|placebo-controlled/i.test(start)) return "randomized trial";
  if (/\b(cohort|longitudinal|prospective|follow-up study)\b/i.test(start)) return "cohort study";
  if (/\bcross-sectional|\bsurvey\b/i.test(start)) return "cross-sectional study";
  if (/\bcase (report|series)\b/i.test(start)) return "case report";
  if (/\b(mice|mouse|rats?|in vitro)\b/i.test(title)) return "animal or lab study";
  if (/\b(narrative |literature )?review\b/i.test(title) || /\bthis review\b/i.test(start)) return "review";
  return "";
}

/** How many were studied, e.g. "281 individuals"; "" when it doesn't say. */
export function studySize(text: string): string {
  const m = [...text.slice(0, 4000).matchAll(/\b(\d{1,3}(?:[,\s]\d{3})+|\d+)\s+((?:[a-z-]+\s+){0,3}?(?:participants|individuals|subjects|patients|people|adults|women|men|children|students|volunteers|households|homes))\b/gi)]
    .map((x) => ({ n: Number(x[1].replace(/\D/g, "")), what: x[2].replace(/\s+/g, " ").toLowerCase() }))
    .filter((x) => x.n > 4 && !/\b(of|and|the|in|for|to|from|were|was|with|or)\b/.test(x.what))
    .sort((a, b) => b.n - a.n)[0];
  return m ? `${m.n.toLocaleString("en-US")} ${m.what}` : "";
}

/** The same criteria in words, for models that can weigh them. */
export const GAP_CRITERIA =
  "Go through the notes question by question with these checks:\n" +
  "1. Wrong evidence: is it about other people, places, times or versions than the user means?\n" +
  "2. Contradiction: do findings disagree, and is it explained (who was studied, how much, how long, how it was measured, who paid)?\n" +
  "3. Coverage: is it clear who or what was studied, compared with what, how large the effect is, how much and for how long, for whom it differs, why it happens, and what the risks, costs and limits are?\n" +
  "4. Weak evidence: does an important claim rest on opinion, advertising, a second-hand report or a small study, although a systematic review, trial or official figure may exist?\n" +
  "5. Too little: does an important claim rest on a single source, or lack numbers?";
