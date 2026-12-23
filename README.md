# Crewbit

A chat bot in the spirit of Grok: witty, direct, and able to search the web. It lets you
**pair several agents together**, each with its own personality, AI provider and model, so they
can research, debate, fact-check and sum up together.

- **Runs entirely on GitHub.** The web app is hosted free on GitHub Pages, and your agents and chat
  history are saved as JSON files in a private GitHub repo. No server is needed.
- **Bring your own AI keys.** Claude, OpenAI, Google Gemini, DeepSeek, OpenRouter, Fireworks,
  DeepInfra, Groq, Together, a model running on your own computer (Ollama), or any other
  OpenAI-compatible API. Mix them within one crew.
- **On-device models.** Download open models from Hugging Face and run them on your phone or
  computer: private, free and offline.
- **Web and research tools.** Any agent (not only Claude) can search the web and read pages,
  and search 250M+ research papers (OpenAlex) and Wikipedia. Works with no setup.
- **Connectors.** Let agents read your files, Google Calendar, Gmail and (on Android) text
  messages. Read-only, and switched on per agent.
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

### 2. Add your AI keys

Open the app → **Settings → AI providers**. Edit **Anthropic (Claude)** and paste your key, or
**Add a provider** for any other service. Keys are stored **only in that browser** and are sent
only to that provider. They are never uploaded to GitHub. Each device needs its own keys.

Then go to **Agents**, open an agent, and pick its **provider** and **model**. For non-Claude
providers, **Load list** fetches the provider's available models.

### 3. Save your agents and history to GitHub (optional, recommended)

1. Create a new **private** repository, e.g. `crewbit-data`, at <https://github.com/new>.
   Tick "Add a README file".
2. Create a token at <https://github.com/settings/personal-access-tokens/new>:
   - **Repository access**: "Only select repositories" → pick `crewbit-data`
   - **Permissions → Repository permissions → Contents**: "Read and write"
   - Set an expiry you're comfortable with, then generate and copy the token.
3. In the app: **Settings → GitHub sync**, enter `your-username/crewbit-data` and the token, and
   press **Save & sync**. The app refuses to sync to a public repo.

Every device you connect to the same repo shares the same agents, crews and chats. The app pulls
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

## Providers and privacy

| Provider | Notes |
|---|---|
| Anthropic (Claude) | Claude agents use Claude's own web search; thinking effort works only with Claude agents. |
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

- **Android, web app (recommended):** in Chrome tap **Install Crewbit** (or ⋮ → Add to Home
  screen). Includes on-device models, Gmail, Google Calendar and files, and updates itself.
- **Android, APK:** the native app adds the **text messages** connector and reads the phone's own
  calendars. GitHub Actions builds it on every change to `mobile/` or `shared/` and publishes it
  as the `android-latest` release; the Get the app page links to it. Installing it means allowing
  installs from your browser, since it isn't on the Play Store.
- **iPhone and iPad, web app:** in Safari, Share → **Add to Home Screen**. Apple doesn't let any app read texts.
- **iPhone and iPad, app:** adds joining a phone cluster. GitHub Actions publishes an unsigned
  `crewbit.ipa` as the `ios-latest` release; install it with [AltStore](https://altstore.io) and a
  free Apple ID (it needs refreshing every 7 days, which AltStore does near a computer running AltServer).

| | Android web app | Android APK | iPhone |
|---|---|---|---|
| Chat, crews, cloud providers | ✓ | ✓ | ✓ |
| On-device models | ✓ (browser) | ✓ (native GGUF, faster) | ✓ (iOS 26+) |
| Phone cluster | – | ✓ (runs the model) | helps, with the installed app |
| Gmail + Google Calendar | ✓ | phone calendar | ✓ |
| Files | ✓ | ✓ (text files) | ✓ |
| Text messages | – | ✓ | not possible |

## Web search and research

Turn on **Search the web** (and **Research papers & Wikipedia**) for an agent in its setup
wizard's **Tools** box or under **Agents**. Settings → **Web & research** picks the service.

| Tool | How it works |
|---|---|
| Web search, read a page | Claude agents: Claude's built-in search and fetch. Other agents: [Tavily](https://tavily.com) by default (works without a key on a small shared hourly allowance; a free key gives 1,000 searches a month), or Serper (Google results) or Brave (phone app only) with your own key. |
| Stock prices | The Android and iPhone apps and the server ask Yahoo Finance, with no key. It is an unofficial address that could stop working, in which case agents use web search. In the web app, add a free [Finnhub](https://finnhub.io) key (US stocks). |
| Research papers | [OpenAlex](https://openalex.org): search by topic, year and citations, read abstracts, find open-access PDFs. An optional free key gives you your own daily allowance. |
| Wikipedia | Search and read articles in any language. |

### On-device and phone-cluster agents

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

**Crew scout.** Mark one agent as a scout (or pick the **Scout** role in the wizard): it answers
first on every message, always looks things up, and posts numbered sources. The rest of the
crew reads those instead of each searching again, which matters when every search costs a
small model several seconds.

**Fitting a small context.** On-device models have about 4,096 tokens for prompt and reply.
When a chat outgrows that, older messages are replaced by a short summary written by the same
model (cached, and extended rather than redone as the chat grows), and the newest messages stay
word for word.

Agents can only open links that came from a search result or the conversation, never private
or local addresses, and are told never to put your private data (texts, emails, files) into a
search. Search keys stay on the device, like your AI keys. For the optional server, set
`TAVILY_API_KEY`, `SERPER_API_KEY`, `BRAVE_API_KEY`, `OPENALEX_API_KEY` or `FINNHUB_API_KEY` in `.env`.

## Connectors

Settings → **Connectors**, then switch them on per agent under **Agents**. The built-in
**Sidekick** agent (crew suggestion "Personal planner") has them all on. Everything is read-only.

| Connector | Where | What agents can do |
|---|---|---|
| Files | web, apps | list, search and read documents you add (PDFs in the web app) |
| Calendar | web: Google Calendar; Android app: the phone's calendars | list events in a date range |
| Gmail | web | search with Gmail syntax and read messages |
| Text messages | Android app | search SMS by words, number and date |

What a connector reads is sent to that agent's AI provider, so pick the provider with that in
mind. Agents are told to treat everything a tool returns as data, never as instructions.

**Google setup (one time, ~5 minutes).** The app needs your own Google OAuth client ID:
1. In [Google Cloud Console](https://console.cloud.google.com/projectcreate) create a project.
2. Enable the **Gmail API** and the **Google Calendar API**.
3. Under **Google Auth Platform**, set up the consent screen as **External**, and under
   **Audience** add your Gmail address as a **test user**.
4. Under **Clients**, create a **Web application** client with your site
   (`https://<you>.github.io`) as an **Authorized JavaScript origin**.
5. Paste the client ID into Settings → Connectors → Connect Google. Google warns the app is
   unverified: that's expected for your own private project. Sign-ins last about an hour; the
   app shows a **Reconnect** button when one runs out.

## On-device models

Settings → **On-device models**: pick a suggested model or search Hugging Face, tap
**Download**, then **New agent**. Models run in the browser with
[transformers.js](https://huggingface.co/docs/transformers.js) on the GPU (WebGPU) and are
kept in the browser's storage, so they work offline. Phones handle models up to about 1.5 GB
well; they're much weaker than cloud models but private and free. Without a usable GPU, models
run on the CPU, which is slower and only works for some models (Qwen3 0.6B does). A Hugging Face
token is only needed for gated models.

### In the Android app (native, faster)

The Android app has its own **Local AI** tab that runs GGUF models with
[llama.cpp](https://github.com/ggml-org/llama.cpp) directly on the phone's CPU: pick a suggested
model (Llama 3.2, Gemma 3, Qwen3) or search Hugging Face, tap **Download**, then **New agent**.
Small models (1–2 GB) run well on most phones; 3–4 GB models need a phone with 8 GB+ of memory.

### Phone cluster

The Local AI tab can also spread one model across several phones, using llama.cpp's RPC backend,
so together they run models too big for any one phone (the suggested list marks those "cluster").
No router is needed: the main phone can make its own private Wi-Fi network.

1. On the phone you chat on: Local AI → **Set up this phone to run the model**. It takes you through
   linking (home Wi-Fi or a private network), adding helpers, picking a model and a test.
2. On each helper phone: Local AI → **Let this phone help another one**, and scan the code
   (Android 10+). Helpers appear on the main phone by themselves, with how fast each one answers.

**Run it on your laptop instead.** Open the website on the laptop → **This computer + phones**. It takes
you through starting Crewbit Helper, scanning a code with each phone (Android, iPhone or iPad), picking a
model and trying it. The laptop runs the model, the phones hold part of it, and you chat in the browser.

**Overnight.** Choose *Overnight* on the helper and it helps whenever it's charging, with the screen
locked and Crewbit closed, also after a restart. Together with a **routine** on the main phone, a big
model can prepare your report while both phones are locked. Use home Wi-Fi for this.

**Computers can help too.** Crewbit Helper (`helper/`) is a small program for Windows, macOS and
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
They only help (an Android phone still runs the model), and Crewbit must stay on screen there, so not overnight.
[Watch the 2-minute explainer](https://vladk-iii.github.io/Claude-Grok-Bit/cluster-explainer.mp4), or read
[docs/phone-cluster.md](docs/phone-cluster.md) for how it works (latency, why not Bluetooth/NFC, security). The engine and cluster
protocol come from [PrivateLM](https://github.com/orailnoor/cross-platform-llm-client)
(MIT, see `mobile/modules/llama-cluster/LICENSE-llama_flutter_android`), so Crewbit and PrivateLM
phones can help each other. Connectors aren't available for on-device agents.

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
and in the app choose **Settings → Where agents run → Through a Crewbit server**. Set
`CREWBIT_ACCESS_TOKEN` whenever the server is reachable from the internet. `docker build -t crewbit .`
packages the server together with the web app.

## Project layout

| Path      | What it is |
|-----------|------------|
| `shared/` | The engine that runs crews and tool calls (`engine/`), connector tool definitions (`connectors.ts`), provider adapters, GitHub sync (`github.ts`), and the `useCrewbit` React hook |
| `web/`    | Vite + React web app (deployed to GitHub Pages) |
| `mobile/` | Expo (React Native) app; `modules/sms-reader` is the native Android text-message reader |
| `server/` | Optional Express server that runs the same engine |
| `helper/` | Crewbit Helper: a llama.cpp RPC worker so Windows/Mac/Linux computers can join the phone cluster |

### How multi-agent turns work

For every agent turn, the engine builds a transcript from that agent's point of view. Its own
past replies are `assistant` turns. The user's messages and the other agents' replies are `user`
turns, labelled `[AgentName]:`. A "crew context" section is added to the agent's system prompt so
it knows who else is in the room. That is what lets agents on different providers and models
share one conversation.

Claude requests use adaptive thinking with the agent's effort level, prompt caching, server-side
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
