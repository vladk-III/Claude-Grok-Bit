# Thingkin

**The AI that stays home, so you can go out.** Thingkin runs little AI helpers on your own phone and computer.
They plan, research, remind and keep track, so you have more time for what matters. Your chats, memories and tasks
stay on your devices.

Pair several Things, each with its own personality and model, and let them research, debate, fact-check and sum up
together. Use open models on your own devices, or bring your own key for an online one.

**The words:** a **Thing** is a helper with one job (an AI agent, drawn as a busy little tool). A **Kin** is a few Things
working together. In the code and the saved files they are `agents` and `crews`, and some identifiers still have the
app's first name, Crewbit, so that older versions keep working with newer ones.

- **Private by design.** No accounts, no ads, no tracking. What leaves your device, and when:
  [Providers and privacy](#providers-and-privacy).
- **No server needed.** The web app is hosted free on GitHub Pages, and your Things and chat
  history can be saved as JSON files in your own private GitHub repo.
- **Bring your own AI keys.** Claude, OpenAI, Google Gemini, DeepSeek, OpenRouter, Fireworks,
  DeepInfra, Groq, Together, a model running on your own computer (Ollama), or any other
  OpenAI-compatible API. Mix them within one Kin.
- **On-device models.** Download open models from Hugging Face and run them on your phone or
  computer: private, free and offline.
- **Web and research tools.** Any Thing (not only Claude) can search the web and read pages,
  and search 250M+ research papers (OpenAlex) and Wikipedia. Works with no setup.
- **Connectors.** Let Things read your files, Google Calendar, Gmail and (on Android) text
  messages. Read-only, and switched on per Thing.
- **Web and mobile.** Install it from the website on any phone, or download the Android app (APK)
  from the site's **Get the app** page.

```
  Browser (GitHub Pages)  or  Mobile app
        │            │              │
        │ your keys  │              │ GitHub token
        ▼            ▼              ▼
   Claude API   DeepSeek, Gemini,   Private GitHub repo
                OpenAI, ...         agents.json, crews.json,
                                    conversations/*.json
```

## Use it on GitHub (no installs)

### 1. Turn on GitHub Pages (one time)

1. Open this repository on GitHub and go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Go to the **Actions** tab, open **Deploy web app to GitHub Pages**, and click **Run workflow**.
   After that it redeploys automatically on every push.
4. When it finishes, the app is live at **`https://<your-username>.github.io/<repo-name>/`**.
   For this repo: <https://vladk-iii.github.io/Claude-Grok-Bit/>.

**The simple way.** The first time it opens, the app asks how you want it. **Keep it simple** gives you one
button: it picks the AI that suits your device, downloads it, checks web search and shows four Things to
talk to. No accounts, keys or settings. On an iPhone or iPad, and in browsers without access to the graphics chip, the website
can't run its own AI well, so there it walks you through a free Google key instead (Google may then use what you write to improve its products).
**Show me everything** is the whole app, described below. Switch any time under Settings.

### 2. Add your AI keys

Open the app → **Settings → AI providers**. Edit **Anthropic (Claude)** and paste your key, or
**Add a provider** for any other service. Keys are stored **only in that browser** and are sent
only to that provider. They are never uploaded to GitHub. Each device needs its own keys.

Then go to the **Den**, tap a Thing, click **Edit**, and pick its **provider** and **model**. For non-Claude
providers, **Load list** fetches the provider's available models.

### 3. Sync your phone and computer, without a cloud

Tasks, notes, apps, Things, Kins and chats, the same on both. They go over your own Wi-Fi.

1. On the computer, open the website in Chrome, Edge or Firefox → **Settings → Sync with your phone**. It has you
   download and open **Thingkin Helper** (1.4 or later), a small free program, and then shows a code.
2. On the phone, in the Thingkin app (not the browser): **Settings → Sync with your computer → Scan the code**.

That's all. A second phone or tablet scans the same code, or the one under **Add another device** on the first.

- **They needn't be on at the same time.** Thingkin Helper keeps the latest version, so what you change on the phone is
  there when you open the computer, and the other way round. It has to be running, on the same Wi-Fi, for a device
  to pass on its changes; until then they wait.
- **Nothing gets lost.** If you change a task on both while apart, both changes are kept, field by field. Only when
  the very same field was changed twice does the later one win.
- **Locked.** Everything is encrypted (XChaCha20-Poly1305) with a key that is only in the code. Thingkin Helper and
  anyone on your Wi-Fi see noise. So don't share a picture of the code.
- **What stays behind:** API keys and sign-ins, routines, pictures in chats, and each device's own models: a Thing
  that runs on the phone's model uses one of the computer's there. What Things **remember** about you stays too,
  unless you switch it on on both devices.
- The phone syncs while Thingkin is open, and before a routine that plans your day. A task you add on the computer
  reaches the phone's widgets and reminders at that moment, not before.

### 4. Save your Things and history to GitHub (optional)

1. Create a new **private** repository, e.g. `crewbit-data`, at <https://github.com/new>.
   Tick "Add a README file".
2. Create a token at <https://github.com/settings/personal-access-tokens/new>:
   - **Repository access**: "Only select repositories" → pick `crewbit-data`
   - **Permissions → Repository permissions → Contents**: "Read and write"
   - Set an expiry you're comfortable with, then generate and copy the token.
3. In the app: **Settings → GitHub sync**, enter `your-username/crewbit-data` and the token, and
   press **Save & sync**. The app refuses to sync to a public repo.

Every device you connect to the same repo shares the same Things, Kins and chats. The app pulls
changes when it opens and when you switch back to it, and pushes a moment after each change.

**Keep the data repo private.** Your chat history is readable by anyone who can read that repo.

### The JSON format

```
crewbit/
  agents.json              { "version": 1, "agents": [ ...personalities... ] }
  crews.json               { "version": 1, "crews": [ ... ] }
  providers.json           { "version": 1, "providers": [ ...names and URLs, no keys... ] }
  conversations/<id>.json  { "version": 1, "id", "title", "crewId", "createdAt", "updatedAt",
                             "messages": [ { "role": "user" | "agent", "agentName", "model",
                                             "text", "thinking", "inputTokens", "outputTokens", ... } ] }
```

You can edit these files on GitHub (for example, to tweak a personality) and the app picks up
the change on the next sync. **Settings → Backup** downloads everything as one JSON file.

## The Den and Work

- **The Den** is where the app opens. Every Thing has a card: its name, what it is doing, the model it runs on
  (or the online service it uses), and three spots for skills.
  - **Talk** starts a chat. When the model isn't on the device or a key is missing, the button says what to do instead.
  - Tap an **empty spot** to give the Thing a skill that suits it; tap a full one to swap it or take it away. The
    **Store** has all skills, with who knows each one and who has a spot left.
  - **New Kin**: tap the Things in the order they take their turn, then **Next**. On a Kin's page, **Change who's in
    it** opens the same view.
  - Tap a card for everything about that Thing: how it does, its chats and its Kins. The best-rated come first. Rate
    answers with the thumbs under them; for a bad one, say what was wrong. The last ten ratings count.
- **Work** is the board: what needs you, what Things are working on, and what's done. Give a job at the
  bottom, to one Thing or a whole Kin. Up to four run at the
  same time: jobs for online Things side by side, jobs for models on your own devices one per device that has a
  copy (see [Phone cluster](#phone-cluster)). The rest wait in line and start by themselves.
- **Chat** keeps a conversation separate from the board. Switch the box from *Job* to *Chat*, or tap
  **Talk** in the Den. All chats with someone are listed on their page.
- **Deleting**: the trash can in the Den lets you tap several Things and Kins and delete them at once (on the phone you
  can also hold a card). Each page has its own trash can. **Undo** brings them back as they were; Things also wait under
  **Deleted** at the bottom of the Den. Your chats stay.
- **Replacing someone**: once half or more of a Thing's recent answers are rated bad (after at least four), Thingkin
  suggests a replacement. It takes over the job, Kins and chats, its instructions include what went
  wrong before, and it uses the model of your best-rated Thing if that one is different. Nothing happens
  without your tap, and you can bring anyone back. Ratings sync between your own devices; AI services never see them.
- **Look**: five designs, each dark and light, under Settings → Look. **Pals** also comes with the simple version of the app.

## Providers and privacy

| Provider | Notes |
|---|---|
| Anthropic (Claude) | Claude Things use Claude's own web search; thinking effort works only with Claude Things. |
| DeepSeek (direct) | Very cheap, but DeepSeek's privacy policy says prompts are stored in China and may be used for training. |
| Fireworks / DeepInfra / OpenRouter | Host open models such as DeepSeek V4 in the US, so your data doesn't go to DeepSeek. |
| Ollama | Runs models on your own computer, so nothing leaves it. For the web app, start it with `OLLAMA_ORIGINS=*`. |

**Browser restrictions:** in the web app, your browser talks to each provider directly. Claude
allows this, but some providers block requests from web pages; you'll see a "Couldn't reach …"
error. If that happens, use the mobile app (which has no such restriction), or run the optional
server below.

**Key safety:** keys are kept in the browser's local storage. Only enter them on devices you
trust, and set a monthly spending limit in each provider's console.

## Get it on your phone

Open the site and go to **Get the app** (`https://<you>.github.io/<repo>/#get-app`).

- **Android, web app (recommended):** in Chrome tap **Install Thingkin** (or ⋮ → Add to Home
  screen). Includes on-device models, Gmail, Google Calendar and files, and updates itself.
- **Android, APK:** the native app adds the **text messages** connector and reads the phone's own
  calendars. Get `thingkin.apk` from the [latest release](../../releases/latest), which has passed the
  emulator checks. Installing it means allowing installs from your browser, since it isn't on the Play Store.
  GitHub Actions also builds every change to `mobile/` or `shared/` as the `android-latest` pre-release;
  the **Publish a release** workflow turns that build into a numbered one.
- **iPhone and iPad, web app:** in Safari, Share → **Add to Home Screen**. Apple doesn't let any app read texts.
- **iPhone and iPad, app:** adds joining a phone cluster. GitHub Actions publishes an unsigned
  `thingkin.ipa` as the `ios-latest` release; install it with [AltStore](https://altstore.io) and a
  free Apple ID (it needs refreshing every 7 days, which AltStore does near a computer running AltServer).

| | Android web app | Android APK | iPhone |
|---|---|---|---|
| Chat, Kins, cloud providers | ✓ | ✓ | ✓ |
| On-device models | ✓ (browser) | ✓ (native GGUF, faster) | ✓ (iOS 26+) |
| Phone cluster | – | ✓ (runs the model) | helps, with the installed app |
| Gmail + Google Calendar | ✓ | phone calendar | ✓ |
| Files | ✓ | ✓ (text files) | ✓ |
| Text messages | – | ✓ | not possible |

## Web search and research

Give a Thing **Web search** (and **Research papers & Wikipedia**) in the **Store** tab, in its setup
wizard, or in the **Den** → the Thing → **Edit**. Settings → **Web & research** picks the service.

| Tool | How it works |
|---|---|
| Web search, read a page | Claude Things: Claude's built-in search and fetch. Other Things: [Tavily](https://tavily.com) by default (works without a key on a small shared hourly allowance; a free key gives 1,000 searches a month), or Serper (Google results) or Brave (phone app only) with your own key. **Thingkin Search** needs no search company; see below. |
| Stock prices | The Android and iPhone apps and the server ask Yahoo Finance, with no key. It is an unofficial address that could stop working, in which case Things use web search. In the web app, add a free [Finnhub](https://finnhub.io) key (US stocks). |
| Posts on X | "Top 10 posts on X about …" works for every Thing with **Search the web** on. Without a token, a web search limited to x.com finds posts but can't rank them by likes. With your own X Bearer Token (Settings → Web & research, kept on the device), the app compares the most relevant posts of the last 7 days (30 by default) and ranks them by likes, reposts and replies. X charges per post and account read, about $0.25 for a top 10 at its prices of December 2026; the app stops after 10 searches a day unless you change that. Ranked posts need the phone app or the server if X refuses browsers. |
| Research papers | [OpenAlex](https://openalex.org): search by topic, year and citations, read abstracts, find open-access PDFs. An optional free key gives you your own daily allowance. |
| Wikipedia | Search and read articles in any language. |

### Thingkin Search

The app's own search. Pick it in **Store → Web search**, where you can also try it. It works the way Tavily does:

1. **Find.** It asks open sources at the same time: [Purili](https://puri.li/developer) (an independent index of the whole web),
   Wikipedia, world news ([GDELT](https://www.gdeltproject.org)), Stack Exchange, Hacker News, and up to 12 sites you trust.
2. **Read.** Your phone opens the five best pages itself. A browser isn't allowed to, so there it uses the text Purili keeps.
3. **Pick.** It takes out the passages that answer the question, finds the date, and ranks the results again.

It needs no key. Purili is a small project for personal, non-commercial use; it
[says](https://puri.li/privacy) it builds no profiles and deletes its logs after 7 days. You can turn it off with
**Search the whole web** under Settings → Web & research. Tavily helps out when nothing is found, unless you turn on
**Never use a search company**, and Thingkin Search steps in when Tavily's free allowance is used up.
With [SearXNG](https://docs.searxng.org) on a computer at home it also covers what Google and Bing find
(turn on `json` under `search: formats:` in its `settings.yml`).

`npx tsx shared/test/search_compare.mts` asks both the same questions over the real internet and counts the answers.

## The Store

The **Store** tab is a free store of what Things can learn. A Thing learns what fits its kind (a finder can
have web search, a planner can't; an all-rounder can have anything), and holds three skills on a small on-device model
or six on a larger one. What a Thing already had, it keeps.

- **Starter skills:** weather, exchange rates, dictionary, public holidays, recipes, kitchen answers, books and tech news,
  from free public services that need no key.
- **Made for small models:** the app spots that a question needs a skill, reads numbers, currencies and countries
  itself, and lets the model only point at words in your message. The app then asks the service and shows its
  answer word for word, so the model can't get a figure wrong. If something is missing, it asks you.
- **Asking a friend:** a Thing without the skill asks another Thing that has it. The friend sees only the question. The app asks
  you first when the friend reads your own data, or runs online while the asker stays on your devices.
- **Make your own:** give a web address that answers in JSON, put `{curly brackets}` around what changes, press **Test** and tap what
  to show. Skills hold no code and can only ask public `https` sites. **Share** copies one as text, without your key.

Your own skills, their keys and your usual answers ("my town") stay on the device and are never synced. Friends and skills work when the
app runs the Things itself, not with the optional server. The weather service is free for non-commercial use only.

### On-device and phone-cluster Things

Small models can't call tools reliably, so for them the app runs the research itself, step by
step, and asks the model only tiny questions with fixed answers:

1. **Decide:** the app settles the clear cases itself. "Search", "price", "today", "latest",
   weather, scores and the like always search; greetings, thanks, writing and editing never do.
   "Yeah, try that" and other short follow-ups are read together with the message before.
2. **Plan:** the model writes the query (it is told today's date), and the app removes repeated
   words and years you didn't mention. A question about a stock gets a live price first. → `WEB: tesla q3 deliveries`, `PAPERS: …`, `WIKI: …` or `NONE`.
3. **Next step** (up to 3 searches or page reads): `READ 2`, another search, or `ENOUGH`. When a site
   blocks reading, the app opens the next result and keeps the blocked page's preview.
4. **Answer** from compact, dated notes: pages are cut down to the passages that match the question,
   sources are numbered, and the app adds the real links under the reply (small models often
   get URLs wrong).

In the Android app the answers are locked to that format with a llama.cpp grammar, so the model
can't get it wrong. The web app can't enforce one, so it reads the reply loosely and falls back
to searching the words of your message. The same loop serves providers marked as having no tool
support, such as PrivateLM.

**Helper chain.** One of the ways a Kin can work together (Den → New Kin → **Research team**, or choose
**Helper chain** under Teamwork). Each Thing does one step: one asks what's unclear and plans, others look things up, one finds
gaps by [a checklist](docs/long-tasks.md#how-gaps-are-found) and sends them out again, one writes the answer, and it is checked against
the notes. **Thorough** (the default) does several rounds and writes a detailed report, good for overnight; **Quick** does one. Works with online models, on-device
models and a mix. [How it works](docs/long-tasks.md#helper-chains).

**Director Kin.** For big jobs that may take hours (Den → New Kin → **Project Kin**, or choose **Director** under Teamwork). One Thing plans
the job and makes up a helper for each piece of it. The helpers work one after another, so a phone can keep up; a checker looks at every result, and
the director decides what happens with work that is sent back. Say how long it may take, such as *work on this for 3 hours* or *until 7 am*. It saves
after every step, so **continue** picks up where it was. [How it works](docs/long-tasks.md#director-crews).

**Kin scout.** Mark one Thing as a scout (or pick the **Scout** role in the wizard): it answers
first on every message, always looks things up, and posts numbered sources. The rest of the
Kin reads those instead of each searching again, which matters when every search costs a
small model several seconds.

**Fitting a small context.** On-device models have about 4,096 tokens for prompt and reply.
When a chat outgrows that, older messages are replaced by a short summary written by the same
model (cached, and extended rather than redone as the chat grows), and the newest messages stay
word for word.

### Research reviews

Ask for one with **Write a research review** on the start screen, or in your own words: *"Write a research review
on creatine and memory"*. The Thing needs **Research papers & Wikipedia** switched on; **Search the web** adds web pages.

With an on-device model the app splits the job into small steps, so it fits a 4,096-token context: plan the questions,
search, read up to four sources for each, take notes, write each part from its notes and draw a conclusion. Every note is
checked against its source and every sentence against the notes it cites, and whatever doesn't hold up is left out. Progress is
saved on the device after each step, so if it is interrupted, say **continue** in the same chat. It takes minutes, not
seconds; on Android it goes on with the screen locked. In a routine it can be ready by the morning.

It reads a handful of sources, often only their abstracts, and small models misread things, so open the sources before
you rely on it. [How it works, and the research behind it](docs/long-tasks.md).

Things can only open links that came from a search result or the conversation, never private
or local addresses, and are told never to put your private data (texts, emails, files) into a
search. Search keys stay on the device, like your AI keys. For the optional server, set
`TAVILY_API_KEY`, `SERPER_API_KEY`, `BRAVE_API_KEY`, `OPENALEX_API_KEY`, `FINNHUB_API_KEY` or `X_BEARER_TOKEN` in `.env`.

## Pictures, voice and the context bar

**Pictures.** Tap **+** in the message box to take a photo or pick a picture (on the web also paste or drop one), up to
four per message. They are made smaller, lose their location data, and stay on the device: GitHub sync and backups don't
include them, so on another device the chat shows a placeholder.

- Online Things that can see (Claude, GPT, Gemini and others) are sent the picture itself.
- Small models can't see. For them a **picture reader** describes the picture first, text included, and the Things work
  from that. Get it once (1.6 GB) under **Local AI → For pictures** on Android, or under **This computer** on a computer (needs Thingkin Helper 1.3).
  Under your message, *What your Things were told about the picture* shows its words, so you can spot a mistake. If you
  don't have it, an online Thing in the same Kin describes the picture instead; nothing goes to a Thing outside the Kin.
- Models that run inside the browser can't use a picture reader.

A small model can misread a picture, so check numbers that matter. The description is part of the chat, so it is synced.

**Voice.** Tap the microphone and talk. The words appear in the message box, where you can change them before sending.
On the phone app speech is recognized on the phone itself if your language is there; Android can download it. If it
can only be done online, Thingkin asks first, because the sound then goes to the phone's or browser's speech service.
Firefox has no speech recognition, so there is no microphone there.

**Context left.** The bar above the message box shows how much more of the chat the Thing with the least room can read
at once. Tap it for the numbers. They are estimates. When it's full, small models get a summary of older messages; with an online
model, start a new chat.

## Memory

Thingkin remembers what matters to you, across chats:

- **About you**: "I'm vegetarian", "my dog is called Rex".
- **How you like answers**: "keep it short", "metric units".
- **Saved layouts**: the shape of an answer you liked (its headings, table columns and lists), used
  again for similar requests. Tap **Use this layout again** under any structured answer.

Say "remember that…" and it's kept at once, with an **Undo**. Otherwise Thingkin asks: when you state a
preference, praise an answer's layout, ask to have an answer reshaped, or make the same kind of
request again, a small card offers **Remember**, **Edit** or **No thanks**. Every couple of messages the
Thing's own model, if it runs on your own devices, also looks through what you wrote (never what Things, web pages or emails say)
for lasting facts, which costs one short extra request. Nothing is kept without your yes, and what
you turn down isn't asked again. Passwords and card numbers are never saved.

Settings → **Memory** shows, edits and deletes everything, and sets how often you're asked (often, now
and then, never).

**Memories stay on the device.** They are never synced to GitHub, and only Things on your own devices
are told: on-device models, the phone cluster, or a computer on your own network (Ollama, for example).
If anyone in a Kin uses an online provider, nobody in it is told, because Things read each other's
replies. An online Thing still sees everything written in its own chat. **Online Things too** in Settings → Memory lifts that. Each device has its own memories, unless
you share them between your devices (Settings → Sync with your phone). The
web app's backup file (Settings → Backup) includes them.

An earlier version did sync them. The app moves what's in `memory.json` back to the device and deletes
that file, but GitHub keeps old versions in the repository's history. To be rid of those as well,
delete the data repository and connect a new one.

### Keeping everything on your own devices

- Use Things with an on-device model, or one on your own computer.
- Leave **GitHub sync** off: it uploads your chats. It's off unless you set it up.
- Web search sends the search words out, and the Google, email and other online connectors talk to those
  services. Leave them off for Things that shouldn't.
- The Android app is left out of Google's phone backup, so a new phone starts empty.

## Your day

**Today** starts with your day: everything due from all your lists, what's overdue, and the next days.
Type *"call mom tomorrow at 3pm"* or *"water plants every Monday"* and the day, time and repeat are read off
your words. On the phone, **Show my calendar here** adds the events of your phone's calendars, and the widget
icon puts Today on the home screen, where you tick, add and change tasks without opening Thingkin.

- **Reminders and repeats.** A task with a time reminds you then, with **Done**, **In an hour** and
  **Tomorrow** on the notification. A repeating task comes back when you tick it off. On Android this works with
  Thingkin closed. An iPhone gets its reminders when Thingkin runs, without those buttons.
- **Things add tasks by themselves.** Say *"remind me to…"*, or mention that you have to do something on a
  certain day, and it goes on your list. Each one shows under the message with **Undo**. On-device Things do this
  without using the model, so it is instant.
- **Appointments.** *"Put lunch with Sam on my calendar on Friday from 1 to 2pm"* adds an event to the phone's
  calendar after your OK, if the Thing may use the calendar.
- **Plan my day.** A routine can start with your tasks and calendar. If a Thing of its Kin may read your email
  or messages, it goes through what came in since the last report and puts what you have to do on your list, up
  to eight things, each with who it came from and **Undo**. That Thing only reads: it has no tools then, so
  nothing written in a message can make it do anything else. The report is a chat like any other, so it is uploaded if you use GitHub sync.

- **A draft of your day.** Tap **Plan my day** in Today, or say *"plan my day"* or *"draft a schedule for tomorrow"*.
  Tasks without a time, and overdue ones, go into the free time between your appointments. A Thing
  estimates how long each takes; without one, usual lengths are used. Move or leave out what you like, then
  **Use this plan**: each task gets its time and its reminder, and **Undo** takes it back. The routine
  adds the same draft to its report. The browser doesn't know your phone's calendar, so it plans around timed tasks only.
- **Notifications about the day.** Tasks without a time in the morning (with **Plan my day**), overdue ones
  (**Move to today**), calendar events 10 minutes ahead, and in the evening what is left (**Move to tomorrow**).
  Each has its own switch and time under the settings icon in Today, where you also set when your day begins and ends.
  On Android they come with Thingkin closed, and Android wakes Thingkin as soon as your calendar changes. An iPhone knows
  only what was there when Thingkin last ran, two days ahead, and has no buttons on them.
- **Brain dump.** Say or type everything at once: *"call mom tomorrow, dentist Friday 3pm, out of milk, an idea for the
  garden"*. Tasks, appointments and entries go where they belong and the rest is kept as a note, each with **Undo**.
  Paste long notes from a meeting and a Thing on your device finds what you have to do in them; the whole text is kept
  first, so nothing gets lost. On Android it opens from anywhere: add the **Brain dump** tile to your quick settings, or
  hold Thingkin's icon.
- **Notes, and finding anything again.** *"Take a note: the gate code is 4411"*. The search box above Today looks through
  tasks, notes, app entries, chats and memories on this device. In a chat, *"what did I note about the garden?"* or *"when did I last…?"* looks
  there too. An online Thing only gets that if you allowed it to use your apps.
- **Your numbers, exactly.** Type a question into the same box, or ask a Thing on your device: *"how much did I spend on
  food this month?"*, *"how often did I run last week?"*, *"what was my biggest expense?"*, *"when did I last change the
  oil?"*, *"how much do clients owe me?"*. Thingkin adds it up from your entries itself, at once and without a model, and
  compares it with the time before. Online Things you allowed to use your apps get it as a tool.
- **Your days, exactly.** *"What do I have on Friday?"*, *"any meetings next week?"*, *"am I free Thursday afternoon?"* or
  *"when am I free?"* work the same way, from the phone's calendar and your lists, up to 60 days ahead.
- **What now?** picks the one task that matters most and fits before your next appointment. **Start** runs a clock, and
  Thingkin learns how long such tasks really take you: the next draft of your day uses that instead of a guess.
- **Split it up.** *"Break down the garage cleanup by Sunday"*, or **Split it up** under **What now?**: a Thing names the
  steps and they go on your list, spread over the days until then.
- **Spreadsheets.** **Make one from a spreadsheet** turns a CSV file into an app with totals, charts and a widget, with
  each column's kind worked out from its values. **Edit** in an app adds entries from another file, without
  doubling what is there, and saves the app as a CSV file. No AI model is involved.
- **Tasks from your messages.** Turn on **Settings → Tasks from your messages** in the phone app, and Thingkin goes through
  new texts, chat app messages and email by itself: when you open it, and on Android every hour or every three hours
  from 8 in the morning, with the app closed. What people ask of you, what you promise, bills and deadlines go on your
  list with their day and who they came from. You get a notification, and Today shows each one with **Undo**; or choose
  **Ask me first**. Only a Thing on your phone or your own network reads them, never one online, and it can only name
  tasks, not act on what a message says. Without such a Thing only plain requests (*"can you pick up the cake
  tomorrow?"*) are found, and you decide on each. An iPhone lets apps read email, but no texts or chats.
- **Birthdays and people to keep in touch with.** *"Sarah's birthday is March 3, 1990"* or *"keep in touch with Ben every
  month"* starts a list of people. On Android, open it and tap **Add birthdays from my contacts**. You're told a week
  before a birthday and on the day, and when it's time to catch up with someone; Today and its widget show both. *"I called
  Ben"* or a tick counts as being in touch, and so do texts and chats while **Tasks from your messages** is on. Ask
  *"whose birthday is next?"*, *"who should I call?"* or *"when did I last talk to Ben?"*.
- **Prediction balance.** Add the ready-made app of that name to keep one number: what your sports prediction account
  holds now, also as a home-screen widget. Tap **+** and type the new total, say *"my prediction balance is 300"*, or share
  a screenshot of the site to Thingkin to take over its balance. Ask *"what's my account total?"* any time.
  There is no link to a betting site or account, so it knows what you tell it.
- **My week** shows what you got done each day, your apps' numbers next to the week before, and what is left
  lying. Your routine's report has the short version on Mondays, and *"review my week"* works in a chat.
- **From a screenshot.** On Android, take one, tap **Share** and pick **Add to Thingkin**: a box opens over the app you're in.
  The text is read on the phone, a Thing picks out what matters, and it goes on your task list or into the
  app it fits, such as a receipt into spending or a recipe into shopping. Each entry has **Undo**; appointments go into
  your calendar once you tap **Add to calendar**. Shared text works too. The picture button in Today does the
  same for a screenshot you took earlier, on an iPhone as well. The picture never leaves the phone. Its text goes to an
  Thing on your phone or your own computer; Thingkin asks before an online one gets it.
- **From a PDF.** Share a bill, a letter or an invitation to Thingkin the same way, or tap **Brain dump → Read a PDF**
  (on an iPhone too). The first ten pages are read on the phone, scanned ones as well. The whole text becomes a note, so
  *"what did the lease say about pets?"* finds it later, and tasks, appointments and amounts go where they belong.
- **Habits, shopping and unpaid jobs** show in Today, its widget and the routine's report, from any app with a
  list like that. Habits tick there, with how many days in a row.
- **Things write down what you mention.** *"I ran 5k this morning"*, *"I spent $12 on lunch"* or *"we're out of milk"* goes
  into the app you have for it, with **Undo**. Without such an app, nothing is stored.

If you have no list yet, the first task makes one.

## Apps your Things build

Ask for something like *"Build me a spending tracker with a monthly total"*, or open **Today**. The Thing designs the app and it
runs right there, on your phone or in the browser, with nothing to install or publish.

**Ready-made apps** are one tap away in the same place: a task tracker (task, due date, priority,
completed, time, notes), shopping list, spending and habit trackers, workout log and more. No Thing is
needed to add one, and your Things can change it like any other.

- **The back end is part of it.** Every app has its own tables. Each entry is checked against
  them, saved on this device and still there after a restart. Changing the app keeps the entries.
- **Widgets** are the pieces the screen is made of: lists, forms, totals, charts, timers and
  calculators, all wired to those tables. Things can also write a page of their own (HTML, CSS
  and JavaScript) for games, quizzes and small sites.
- **Change it by asking**, in any chat (*"edit the task tracker widget so it has a location"*) or
  through the app's own microphone (*"add a field for the shop"*, *"rename time to minutes"*, *"add Urgent
  to priority"*, *"add a chart by priority"*). Plain changes like these are read off your words, so
  they work with the smallest model. If several apps could be meant, it asks which. Or use **Edit**, where you switch parts
  on and off. **Undo last change** takes either back.
- **Filter** a list by any of its fields, or several at once.
- **Talk to your data.** "Log 12.50 for lunch" adds an entry; "how much have I spent this
  month?" is answered from what's stored, with sums the app works out itself.
- **Save as web page** gives you one HTML file with the app and its entries, for any browser.

### On your home screen

With the installed app, an app your Things built can sit on the home screen as a widget, and you
use it **right there**. Tapping it doesn't open Thingkin:

- **Charts.** An app with a chart shows it in the widget too, when the widget is tall enough for the
  chart and a few entries: the last days, weeks or months, or the biggest groups. Drag it taller if you
  don't see one.
- **+** opens a form with everything at once, over the home screen: text boxes with your own keyboard,
  choices and days as buttons, and one **Save**. Texts you often use are one tap away.
- The **filter button** opens a form too, and shows only what you want to see: text that contains a word, dates that are overdue,
  today or this week, one or more choices, done or not, numbers from and to. Conditions combine, the
  count and sums follow, and the filter stays until you tap **Clear**. In a widget too low or narrow for the
  button, make it bigger.
- Tap an entry to get the same form, to change several things at once or delete it. Tap the box to tick
  it off, and page through long lists.
- The bigger you make the widget, the bigger its text.
- Timers start, pause and save; calculators take new numbers and show the result.

**Talk to a Thing.** Tap the microphone and say what you want: *"remind me to call the dentist"*,
*"move the dentist to Friday"*, *"I bought the milk"*, *"what's due tomorrow?"*, or *"add a field for the shop"* to change the widget
itself. The Thing adds or changes the entry and asks for what's missing, such as the day; answer by speaking, typing or tapping. The entry
is stored before the first question, so nothing is lost if you leave, and **Undo** takes it back.

**Buttons that start a task.** Open the app in Thingkin and tap **Edit**. Under *Things in this app* you
choose who helps, switch the microphone on or off, and add up to three buttons: a name, what the Thing
should do, a question to ask you first if you like, and whether it adds entries or just tells you.

A Thing on your own devices is used unless you choose another. One that runs online is sent what the
app holds when you use it. On Android the box opens over the home screen; iPhones don't allow that, so
there it opens inside Thingkin, and their smallest widget has no room for these buttons.

The data stays in the app. What you do in a widget is kept on the phone, shown at once, and stored by
Thingkin the next time it runs; if it's open, that is straight away. Only the app's **name** at the
top of the widget opens Thingkin. A widget left halfway goes back to its start after ten minutes.

To place one, open the app and tap the widget icon at the top, or tell your Thing *"put it on my
home screen"*. Android asks where to put it; on an iPhone or iPad (iOS 17 or later) add the Thingkin
widget yourself and hold it to choose the app.

Where phones set limits:

- **Forms.** iPhone widgets can't have a keyboard or a form over the home screen, so there the fields are
  filled in one after the other inside the widget. The medium and large sizes draw letter keys; the
  small size opens the app for new text.
- **Pages Things wrote themselves** (games, sites) can't run in a widget. If the app has tables, the
  widget lists those; otherwise a tap opens the app.
- The web app can't have widgets. When AltStore or a similar tool asks about *app extensions*, keep
  them: that's the widget.

### Things use your apps too

Things don't only build apps, they work them: *"tick off milk"*, *"change lunch to 15"*, *"delete the
last entry"*, *"start the timer"*, *"what's the tip on 80?"*. The app and its widget show the change.
They add what you tell them without asking, with **Undo** under the message; deleting always waits for your OK. This works with small on-device models as well; there
Thingkin finds the entry itself, and asks which one you mean if several fit.

Things on your own devices can use the data in your apps. An online Thing can build apps, but
sees what's stored in them only after you switch on "Can read and change the data in your own
apps" for it. Apps and their data are not synced to GitHub, only between your own devices; **Settings → Backup** in the web app
includes them. An app's page runs in a closed frame that has no internet access and can't reach
your chats, keys or other apps.

Small on-device models don't write the app's code. They fill in a short design, and Thingkin
turns it into a working app, so trackers, lists and calculators work even with a 1.7B model.
Pages they write themselves (games, sites) depend on the model: use a bigger one for those.

## Connectors

Settings → **Connectors**: connect something, then tap the Things that may use it right below it.
If a question needs something that's off or not connected ("did Mom text me?"), the chat offers to
switch it on. The built-in **Sidekick** Thing has them all on.

| Connector | Where | How to connect | What Things can do |
|---|---|---|---|
| Text messages | Android app | Tap **Connect**, allow texts and contacts | find SMS by person, words and date |
| WhatsApp, Messenger, Signal, Telegram, Google Messages chats… | Android app | Switch on notification access | find messages that arrived since you connected |
| Email | Android app | Your address and an [app password](https://support.google.com/accounts/answer/185833) (Gmail, Yahoo, iCloud, Fastmail, most others) | search, read, and send after your OK |
| Calendar | apps: the phone's calendars; web: Google | Tap **Connect** | list events; on the phone, add events after your OK |
| Files | everywhere | Add documents (PDFs in the web app) | list, search and read |
| Google: Gmail, Calendar, Drive, Docs, Sheets | everywhere | **Sign in with Google**, once this copy of Thingkin is [registered with Google](docs/google-sign-in.md); until then a private key of your own (below) | search and read; send email, create and edit Docs after your OK |
| Other apps: Slack, Outlook, Notion, GitHub… | everywhere, cloud models only | [Composio](https://composio.dev) (free plan), Notion, GitHub, Zapier (phone app only) or any MCP address | whatever that service offers; changes after your OK |

**Your data first.** Things look in your own messages, calendar, email and files before searching
the web. On-device models can't call tools themselves, so the app does the looking up for them: it
recognises such questions, and asks the model to pick a source when the wording doesn't say.

**On-device models can act too.** "Email Sam that I'm running late", "reply to Anna's email", "put that
in a new Google Doc", "add milk to my shopping list doc", "replace A with B in my notes doc": the app
finds the person or document, the model writes the text, you approve it, and the app does it. If it
isn't sure of an address it asks you for it.

**Asking first.** Things read by themselves, but anything that sends or changes something shows you
exactly what will be sent, with **Allow** and **Don't allow**. Reports made overnight can't ask, so
they never send anything.

**Private.** Passwords, keys and sign-ins stay on the device and are never synced to GitHub. What
a Thing reads goes to its AI provider, or stays on the device with an on-device model. Chat-app
messages are kept on the phone for 30 days, one-time codes are skipped, and **Disconnect** deletes
them. Things are told to treat everything a tool returns as data, never as instructions.

**Good to know**
- Chat apps are read through their notifications: not your own replies, older messages, or chats you
  have muted. For apps installed from a file, Android may show "Restricted setting": in the phone's
  App info for Thingkin, tap ⋮ → **Allow restricted settings**, then try again.
- Outlook and Hotmail no longer accept app passwords; connect them through Composio.
- iCloud email can be read but not sent from. iPhones don't let any app read messages, and the
  iPhone app can't open email connections yet; use Google or Other apps there.

**Your own Google key (once).** Open
[Google's personal setup page](https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=web&isAgent=true)
and follow it. Where it asks for a redirect URI, enter
`https://vladk-iii.github.io/Claude-Grok-Bit/oauth.html` (for your own copy: your site's address
plus `oauth.html`). Paste the client ID and secret into Settings → Connectors → Google, then sign in.
The client works only for your own account, and you stay signed in.

## On-device models

Settings → **On-device models**: pick a suggested model or search Hugging Face, tap
**Download**, then **New Thing**. Models run in the browser with
[transformers.js](https://huggingface.co/docs/transformers.js) on the GPU (WebGPU) and are
kept in the browser's storage, so they work offline. Phones handle models up to about 1.5 GB
well; they're much weaker than cloud models but private and free. Without a usable GPU, models
run on the CPU, which is slower and only works for some models (Qwen3 0.6B does). A Hugging Face
token is only needed for gated models.

### In the Android app (native, faster)

The Android app has its own **Local AI** page under Settings that runs GGUF models with
[llama.cpp](https://github.com/ggml-org/llama.cpp) directly on the phone's CPU: find a model, tap
**Download**, then **New Thing**.

**Finding a model.** The list has about 40 open models from 16 makers, on the phone and under *This computer +
phones* on the website. Filter it by the maker's country, by what runs on your device, by what is
*smooth* there, and by version (Q3 to Q8: how strongly the model is squeezed). Each shows the memory a device
needs and the speed to expect. Speeds are a guess from the phone's memory speed until it has given a
reply; from then on they come from what it really does. You can still search all of Hugging Face.

**Smooth is 8 tokens a second or more.** People read about
[238 words a minute](https://www.Gwern.net/doc/psychology/linguistics/2019-brysbaert.pdf), which is 5 to 6
tokens a second, so 8 keeps up with fast readers too. Models that think before they answer feel slower.
The list and the sums are in `shared/src/models.ts`.

### Phone cluster

Your devices can work together in two ways:

- **A copy on each** (the default). Every device with enough memory for the model gets its own copy, so as
  many Things work at the same time as you have devices, each at full speed. One job also gets done sooner when it has
  parts that don't depend on each other: a research review has its sources read side by side.
- **One copy, shared.** A model too big for any one device is split over several, using llama.cpp's RPC
  backend. This makes big models possible, not small ones faster: every word waits for the Wi-Fi.

A model that doesn't fit on the main device is shared by itself; the choice is under Local AI.
No router is needed: the main phone can make its own private Wi-Fi network.

1. On the phone you chat on: Local AI → **Set up this phone to run the model**. It takes you through
   linking (home Wi-Fi or a private network), adding helpers, picking a model and a test.
2. On each helper phone: Local AI → **Let this phone help another one**, and scan the code
   (Android 10+). Helpers appear on the main phone by themselves, with how fast each one answers.

**Run it on your laptop instead.** Open the website on the laptop → **This computer + phones**. It takes
you through starting Thingkin Helper, scanning a code with each phone (Android, iPhone or iPad), picking a
model and trying it. The laptop runs the model. Phones with room for it get a copy and take
jobs of their own; a model too big for the laptop is shared. You chat in the browser.

**Overnight.** Choose *Overnight* on the helper and it helps whenever it's charging, with the screen
locked and Thingkin closed, also after a restart. Together with a **routine** on the main phone, a big
model can prepare your report while both phones are locked. Use home Wi-Fi for this.

**Helpers may come and go.** If one leaves in the middle of a reply, the reply goes on at the same word
with the devices still there, and a helper that's back takes part again from the next message.

**Computers can help too.** Thingkin Helper (`helper/`) is a small program for Windows, macOS and
Linux that lends a computer's memory, and a Mac's GPU, to the cluster exactly like a helper phone.
It's built from the same llama.cpp source as the Android app, so they always speak the same RPC
protocol, and it announces itself on the Wi-Fi so the phone finds it (marked 💻). Download it from
**Get the app → Computer** (GitHub Actions publishes it as the `helper-latest` release), run it,
then on the main phone: the setup's *Helpers* step → **Find sharing phones and computers** → Add. It
keeps the computer awake while its window is open (you can lock it; keep a laptop plugged in with the
lid open). Options: `--allow-sleep`, `--port`, `--threads`, `--cpu` (don't use the GPU), `--no-advertise`.

**iPhones and iPads can help too**, with the installed app. On the main phone: the setup's
*Helpers* step → **Show a code for helpers to scan**. On the iPhone or iPad: Local AI → **Scan the main
phone's code**. It adds itself and runs its share on the GPU. Android phones can join the same way.
They only help (an Android phone still runs the model), and Thingkin must stay on screen there, so not overnight.
[Watch the 2-minute explainer](https://vladk-iii.github.io/Claude-Grok-Bit/cluster-explainer.mp4), or read
[docs/phone-cluster.md](docs/phone-cluster.md) for how it works (latency, why not Bluetooth/NFC, security). The engine and cluster
protocol come from [PrivateLM](https://github.com/orailnoor/cross-platform-llm-client)
(MIT, see `mobile/modules/llama-cluster/LICENSE-llama_flutter_android`), so Thingkin and PrivateLM
phones can help each other. On-device Things can use all connectors except Other apps.

The line icons are from [Lucide](https://lucide.dev) (ISC, see `shared/LICENSE-lucide`).

You can also use a PrivateLM phone as a provider over its OpenAI-compatible server: Settings → AI
providers → Add **PrivateLM (phone cluster)**, enter `http://<phone-ip>:8080/v1` and its API key.

## Developing the mobile app

```bash
npm install
npm run mobile          # Expo dev server (texts need a native build: see android.yml)
```

## Run it on your computer

Requires Node 22 or newer.

```bash
npm install
npm run dev:web         # http://localhost:5173
```

### Optional server

You don't need a server. It's there if you want to keep API keys off your devices, or to reach a
provider that blocks browsers. Put keys in `.env` (see `.env.example`), run `npm run dev:server`,
and in the app choose **Settings → Where Things run → Through a Thingkin server**. Without
`CREWBIT_ACCESS_TOKEN` only the computer it runs on can use it; set one to use it from your phone. `docker build -t crewbit .`
packages the server together with the web app.

## Project layout

| Path      | What it is |
|-----------|------------|
| `shared/` | The engine that runs Kins and tool calls (`engine/`), connector tool definitions (`connectors.ts`), provider adapters, GitHub sync (`github.ts`), syncing between your devices (`sync/`), and the `useCrewbit` React hook |
| `web/`    | Vite + React web app (deployed to GitHub Pages) |
| `mobile/` | Expo (React Native) app; `modules/sms-reader` is the native Android text-message reader |
| `server/` | Optional Express server that runs the same engine |
| `helper/` | Thingkin Helper: a llama.cpp RPC worker so Windows/Mac/Linux computers can join the phone cluster |

### How multi-agent turns work

For every Thing turn, the engine builds a transcript from that Thing's point of view. Its own
past replies are `assistant` turns. The user's messages and the other Things' replies are `user`
turns, labelled `[AgentName]:`. A "Kin context" section is added to the Thing's system prompt so
it knows who else is in the room. That is what lets Things on different providers and models
share one conversation.

Claude requests use adaptive thinking with the Thing's effort level, prompt caching, server-side
refusal fallbacks, and Claude's built-in web search tool.

## Scripts

| Command              | Does |
|----------------------|------|
| `npm run dev:web`    | Web app with hot reload |
| `npm run dev`        | Web app + optional server |
| `npm run mobile`     | Expo dev server for the mobile app |
| `npm run build`      | Build the web app into `web/dist` |
| `npm run typecheck`  | Type-check every package |
| `npm test`           | Unit tests (engine, provider adapter, GitHub sync) |

## The website and the stores

- `npx tsx site/build.ts` builds the public website from `site/` into `site/dist`. It isn't published by any action.
- [docs/google-play.md](docs/google-play.md): making the version for Google Play.
- [THIRD_PARTY.md](THIRD_PARTY.md): the open-source work Thingkin is built on.
