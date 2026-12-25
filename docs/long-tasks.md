# How a small model finishes a big job

Why models get stuck or run out of room on long jobs, what research suggests doing about it, and how Crewbit's
on-device **research reviews**, **helper chains** and **director crews** put it to use.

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

The chain takes on any request, however it is worded. Only small talk, a change to an earlier reply, creative writing, and messages about your own
calendar, email and the like stay with the first agent. It then says that it answered alone; say **research it** to pass the request on after all.
If everyone in the crew can search, the last member checks instead, so nobody checks only their own work.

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

## Director crews

Reviews and chains follow a fixed route. A crew whose teamwork is **Director** (Crews → New crew → **Project crew**) is for any other big job: you
say what you want and how long it may take, and it works until the job is done or the time is up.

| Who | Does |
|---|---|
| **Director** (first member) | Decides which parts the result needs, makes up a helper for each piece of work, and decides what happens when work is sent back |
| **Helpers** (the other members) | Each does one task, with an empty context. The name and the instructions are made up for the task; the model, the tools and what it may access are those of your agent |
| **Checker** (the one you choose, or a member who doesn't search) | Looks at each result before it is used |

One agent can play all of them. They work **one after another**, never at the same time, so a phone only has to run one model at a time. Members
that use the same model save it from being loaded again.

### The loop

1. **Plan the parts** of the finished result, such as *getting there, where to stay, day by day, costs*.
2. **Plan the work for one part.** The director names one to five tasks, each with its own helper: *Fare finder: look up train fares from …*
3. **A helper works.** It sees the job, its task and the passages of earlier results that fit, not the whole conversation.
4. **Checks.** First by the app: is it empty, a refusal, a question, a promise, the same sentence over and over, or without sources? These need no
   model. Then the checker says pass, or what is wrong.
5. **The checker's report goes to the director**, who says what to do differently at the next try. A larger model can also split the task in two or drop it. A result that passes
   goes straight on, because there is nothing to decide.
6. **Write the part** from what passed. Source numbers and figures that aren't in the results are taken out.
7. **Improve** while there is time: the checker names the weakest point of a part, the director plans work to fix it, and the part is written again.
8. **Put it together** with a short summary, what is still open, and the sources.

### What keeps it going for hours, and from going round in circles

- **The app keeps the books, not a model**: what is planned, done, sent back and dropped, and how much time is left.
- **Limits.** A task gets two tries with small models, three with others. A second result that is nearly the same as the first ends the task. A part is improved at most
  three times (five with larger models), and no longer than it gets better.
- **Each part gets a share of the time**, so the last one isn't left out.
- **No internet?** It waits 1, 5 and then 15 minutes and tries again. The helper isn't blamed.
- **Everything is saved after each step.** After Stop, a closed app or the end of the time, say **continue** in the same chat, or *continue for 2 hours*.
- **Nothing is sent or changed while you're away.** Anything that needs your OK is listed at the end under *Waiting for your OK*.

### How long

Choose the longest working time when you make the crew (30 minutes to 7 hours, 2 hours to begin with), or say it in the message: *work on this for 3 hours*, *until 7 am*, *overnight*. It
stops earlier when nothing is left to improve. Seven hours is the limit because Android lets an app work for eight hours at a time, and the end needs some room. On an iPhone or iPad, keep the
app open. The website has to stay open too. Online models cost money per request, so such a crew stops after 250 steps until you say *continue*. A routine can use a director crew: it then starts early enough to have its full time.

Before it starts, the director may ask you one or two things. Say "go ahead" to skip that. In a routine it never asks.

### What to expect from a small model

Tried with a 1.7B model on a computer, with a fixed set of 15 papers in place of a real search, on *a plan for my 70-year-old dad, who wants to start taking creatine* with 25 minutes to work:
five parts, five helper tasks, five results sent back, all parts written after 23 minutes. Three of the five parts
name a source; the report says above the other two that they don't. The checker was sometimes pickier than the task and sometimes missed vague text. Treat such a report as a well-organized first
draft: check doses, prices and dates yourself. A job the papers had nothing on (a train trip) ended with general advice and a list of what is still open.

Early trials led to these rules, which the app enforces:

- Figures that aren't in anything the helper read are taken out, whatever source number stands next to them.
- What has to be looked up comes before what is worked out from it, and figures the director made up in a task don't count as known.
- Nothing is started that can't be finished, and time is kept for writing every part.
- A small director only says what to do differently at the next try. Choosing between trying again, splitting and dropping as well was too much for it.
- A part without sources says so, and "nothing was found" is never reported as "it can't be done".

An hours-long run and a real phone haven't been tried yet. A larger model, on a computer or online, should do better.

### Why it is built like this

- [Magentic-One](https://arxiv.org/abs/2411.04468) works in a similar way: one lead agent plans, hands out work, tracks progress and changes the plan when it stalls.
  There the lead model writes that record itself. A small model can't be relied on for that, so here the app does it.
- A [study of why such teams fail](https://arxiv.org/abs/2503.13657) found 14 kinds of failure in three groups: unclear tasks, agents working at cross purposes, and
  poor checking, including stopping too early. Hence one task per helper, one place where decisions are made, and a check on every result.
- Models are [poor at correcting themselves without outside feedback](https://arxiv.org/abs/2310.01798). So what can be checked without a model is checked by the app. The
  checker is a weaker safeguard, especially when it is the same small model: it can pass bad work or send back good work, which is why tries are limited.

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
