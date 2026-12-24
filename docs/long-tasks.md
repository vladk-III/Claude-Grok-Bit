# How a small model finishes a big job

Why models get stuck or run out of room on long jobs, what research suggests doing about it, and how Crewbit's
on-device **research reviews** put it to use.

## The problem

A model only sees its *context window*: instructions, the conversation and everything it has looked up so far. On a phone
that is about 4,096 tokens by default, roughly 3,000 words. One paper is longer than that. Two things go wrong on a long job:

- **It runs out.** Search results and pages pile up until something has to be cut, and what is cut may be what mattered.
- **It gets worse before it runs out.** Models use the beginning and end of a long input better than
  [the middle](https://arxiv.org/abs/2307.03172), and a [survey of small models](https://arxiv.org/pdf/2409.15790) found
  that longer inputs hurt them more.

Getting stuck is a separate problem: a model that decides each next step itself can repeat a search, stop too early, or
build on its own mistake.

## What context optimizers do

| Approach | Idea | Evidence |
|---|---|---|
| **Drop old results** | Once a page has been used, hide it and keep only a line about it | [JetBrains Research](https://arxiv.org/abs/2508.21433) found this about halved the cost of coding agents and did as well as having a model write summaries |
| **Compact** | Summarize the conversation when it gets long and go on from the summary | [ReSum](https://arxiv.org/abs/2509.13313) reports 4.5% better results on average for web research agents |
| **Fixed-size memory** | Read piece by piece, rewriting one short memory each time | [MemAgent](https://arxiv.org/abs/2507.02259) answered questions about texts of up to 3.5 million tokens with an 8K window |
| **Notes outside the context** | Save findings to a file and load only what the next step needs | Recommended in [Anthropic's guide to context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) |
| **Separate helpers** | Each helper starts with an empty context and hands back a short summary | Same guide |

## What keeps a model from getting stuck

- **Tiny steps, each checked.** [MAKER](https://arxiv.org/abs/2511.09030) completed a task of over a million steps by
  splitting it as far as it would go and checking every step. Small models were enough.
- **Plan first.** [STORM](https://arxiv.org/abs/2402.14207) collects questions and writes an outline before the article.
  [LitLLMs](https://arxiv.org/html/2412.15249v2) found that planning first cut invented references by 18–26%.
- **Choose the evidence before writing.** [Attribute First, then Generate](https://arxiv.org/abs/2403.17104) picks the source
  passages first, so each sentence has a source from the start.
- **Check apart from the draft.** In [Chain-of-Verification](https://arxiv.org/abs/2309.11495) facts are checked without the
  draft in view, so its mistakes aren't repeated.
- **Good sources can matter more than size.** [OpenScholar](https://arxiv.org/abs/2411.14199), an 8B open model with search
  and self-feedback, was 5% more correct than GPT-4o on its authors' benchmark of literature questions.

## How Crewbit writes a research review

The app runs the job, and the model does one small thing at a time. No step sees the whole job.

1. **Plan.** The model splits the topic into up to four questions with search words.
2. **Search.** The app searches papers (and the web, if you allow it), and sorts the results by how well they fit.
3. **Read.** For each question it opens up to four sources: the free full text if there is one, otherwise the abstract. Only the
   passages about the questions go to the model, which writes a note of one or two sentences per question. All questions about
   one source follow each other, and the text comes *before* the question: the engine keeps what it has read as long as a prompt
   starts the same, so the text is read once.
4. **Check the note.** Every number has to be in the text, and the note may not say the opposite of the sentence it came
   from. If it fails, the source's own sentence takes its place. A finding that was bent
   towards the question (blood pressure where the source says triglycerides) is caught the same way.
5. **Fill gaps.** A question with too few sources gets one more search in other words. In a helper chain, a
   [checklist](#how-gaps-are-found) finds what else is missing.
6. **Write.** Each part is written only from its own notes. Sentences that no note supports are removed, wrong source numbers
   are corrected, and advice the sources didn't give is left out. "Two sources agree" has to be true of each of them.
7. **Conclude.** The same again for what the sources say together.

The number of steps is limited from the start, so it can't go round in circles. Everything is saved on the device after each
step: if the app is closed or you tap Stop, say **continue** in the same chat within a week and it picks up where it was.

## Helper chains

A crew whose teamwork is **Helper chain** gives each step to an agent of its own:

1. **Asks what's unclear, then plans** (the first member). At most one round of questions, and only when the request could mean
   very different things. "Go ahead" skips it. Scheduled reports never ask.
2. **Looks things up** (every other member who can search). Each question is separate work with an empty context: a reader
   sees the brief and its question, not the conversation or what the others found.
3. **Finds gaps** (a member with no other job), by [fixed criteria](#how-gaps-are-found). Each gap becomes a question for the readers.
4. **Writes the answer** (whoever is chosen for the final answer, otherwise the first member), from the notes alone.
5. **Checks it.** The one who looked for gaps compares the draft with the notes, the writer corrects it, and the app removes links
   that aren't in the notes.

The chat shows one short line per step. The notes are under *thinking*, and aren't sent along with later messages. One agent can also
play every part. If a member uses a small on-device model, the whole crew follows the fixed steps above, with the checks done by
the app.

### Thorough or quick

A chain is **thorough** unless you choose **Quick** (Teamwork → How detailed?).

| | Quick | Thorough |
|---|---|---|
| Looks for gaps | once, up to 2 questions | small models: up to 4 times, 3 questions each; others: up to 3 times, 4 questions each |
| Reads per question (small models) | up to 4 sources | up to 7, and 3 more where the evidence stays thin |
| Notes per source | the finding | the finding, then a second look for amounts, duration, comparison, side effects and limits |
| Report | one paragraph per question | several paragraphs, what each answer rests on, a table of the sources side by side |

Thorough research stops early when no gap is left, or when the last open question brings no new note. On a phone's own model it can take hours. A scheduled
report starts two hours ahead per topic the first time, and afterwards one and a half times as long ahead as the last one took. Android lets it
work for up to eight hours at a time. If it is cut off, it goes on where it was.

### How gaps are found

"What is missing?" is a vague question, and small models answer it badly. So there is a checklist. The reasons come from a
[framework by Robinson and colleagues](https://www.ncbi.nlm.nih.gov/books/NBK126708/) for finding gaps in systematic reviews: they
name the part of the question that is open (who, what, compared with what, outcome) and why the evidence falls short.
[GRADE](https://doi.org/10.1016/j.jclinepi.2010.04.026), used to rate medical evidence, looks at much the same things.

| Checked | A gap when | What happens |
|---|---|---|
| **Right evidence** | What you said matters to you isn't in the notes | A question about exactly that |
| **Contradiction** | Two findings say the opposite | A question about why: who was studied, how much, how long |
| **Coverage** | Nothing on risks, alternatives, amount, duration, differences between groups, or reasons | A question for each |
| **Weak evidence** | No review or trial for an answer | A search for one |
| **Too little** | Fewer than three sources for an answer | Another search and more reading |

With small models the app goes through the list itself, by looking for words and counting sources, and the model only words the question. Once
the list is done, the model may add one question of its own. Larger models get the list as instructions. The chat shows each question with
what was missing.

We found no study showing that such a checklist by itself makes research agents more thorough. What has been tested is going back to the
plan with what was found, as in [WebWeaver](https://arxiv.org/abs/2509.13312), and the rounds here do that.

Why the app passes the work on, and why there are checks in between: in
[one comparison of 180 setups](https://arxiv.org/html/2512.08296v2), agents working independently amplified errors about 17 times,
against about 4 times with a coordinator. [Another study](https://arxiv.org/abs/2604.02460) found that a single agent often
does as well for the same amount of thinking. A chain is for questions with several parts, not for quick ones.

## Agents that call tools

Claude and other online models decide for themselves what to look up, and every result used to be sent again with each further
step. Once the results add up (30,000 characters, or 25,000 tokens of input with Claude), older ones are now
cleared:

- With **Claude**, by the API's own [context editing](https://platform.claude.com/docs/en/build-with-claude/context-editing). Its
  thinking is tied to the conversation as it was sent, so the app doesn't change earlier messages itself. It covers tools the app runs,
  not Claude's built-in web search.
- With **other providers**, by the app. The start of each old result stays, with a note on how to see the rest.

If the agent asks for a cleared result again, the app hands it over without a second lookup.

## What it can't do

- The checks catch made-up numbers, sources and turned-around findings. They compare words, so a **subtle misreading can
  get through**.
- It reads a handful of sources, not everything. It is a starting point, **not a systematic review**, and no basis for
  medical decisions.
- Many papers have only their abstract for free. The source list says which ones.
- It takes a while. With Qwen3 1.7B on a 4-core computer without a graphics card, a trial review took about
  4 minutes in 24 steps, and a helper chain on a broader topic about 7 minutes in 38 steps, none with a prompt of more than
  4,000 characters. The same question on **thorough** took 8 to 13 minutes in three trials (51 to 66 steps), with only 15 papers to find. With the
  whole of OpenAlex to search, expect longer. Putting the text before the question took the same review from 381 to 244 seconds; that is one run of
  each, and the two wrote different notes. A phone will differ.
- A larger model writes better text. The steps stay the same.
