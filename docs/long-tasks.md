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
   passages about the question go to the model, which writes a note of one or two sentences.
4. **Check the note.** Every number has to be in the text, and the note may not say the opposite of the sentence it came
   from. If it fails, the source's own sentence takes its place. A finding that was bent
   towards the question (blood pressure where the source says triglycerides) is caught the same way.
5. **Fill gaps.** A question with fewer than two notes gets one more search in other words. Never more than one.
6. **Write.** Each part is written only from its own notes. Sentences that no note supports are removed, wrong source numbers
   are corrected, and advice the sources didn't give is left out. "Two sources agree" has to be true of each of them.
7. **Conclude.** The same again for what the sources say together.

The number of steps is limited from the start, so it can't go round in circles. Everything is saved on the device after each
step: if the app is closed or you tap Stop, say **continue** in the same chat within a week and it picks up where it was.

## What it can't do

- The checks catch made-up numbers, sources and turned-around findings. They compare words, so a **subtle misreading can
  get through**.
- It reads a handful of sources, not everything. It is a starting point, **not a systematic review**, and no basis for
  medical decisions.
- Many papers have only their abstract for free. The source list says which ones.
- It takes a while. With Qwen3 1.7B on a 4-core computer without a graphics card, trial reviews took 4 to 6 minutes, in 17 to
  23 steps, none with a prompt of more than 4,000 characters. A phone will differ.
- A larger model writes better text. The steps stay the same.
