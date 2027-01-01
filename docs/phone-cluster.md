# Phone cluster: how the networking works

This is the technical companion to the 2-minute explainer video:
**[watch it](https://vladk-iii.github.io/Claude-Grok-Bit/cluster-explainer.mp4)** (file:
[`web/public/cluster-explainer.mp4`](../web/public/cluster-explainer.mp4)). Timestamps like **▶ 0:37**
point to the matching part of the video.

## 1. What the cluster does (▶ 0:00 – 0:26)

The Android app's Local AI page (under Settings) runs GGUF models with llama.cpp. When a model doesn't fit in one
phone's memory, the main phone (the one you chat on) uses llama.cpp's **RPC backend** (`ggml-rpc`) to
place some of the model's layers on helper phones:

* Each helper runs `ClusterWorkerService` (process `:cluster`), an `rpc-server` on TCP **50052**,
  advertised over NSD/mDNS as `_privatelm._tcp` (shared with PrivateLM) so the main phone can find it.
* When a model loads, the main phone measures each device's speed and the delay to it, and picks the
  split with the least time per word that fits in memory (▶ 0:16, which still shows the older split by
  memory; see *Which device gets which layers* below). Layer weights are uploaded to each helper once, at load time.
* While generating, each token's hidden state goes main → helper 1 → helper 2 → back. The payload
  per hop is small (a few KB to a few hundred KB), but it happens **for every token**.

## 2. What we learned from WiCi (▶ 0:37)

[WiCi](https://wici.ai/) builds a box that makes a GPU across the room behave like a local one over
Wi-Fi 7. Their write-up, [Making a Nearby GPU Feel Local](https://wici.ai/article/nearby-gpu-feel-local),
makes one point that applies directly here: on a local wireless link the limit is **round trips**, not
bandwidth. They model a remote operation as

```
T = T_local + N · RTT + D / Rate
```

where `N` is the number of round trips, `RTT` the round-trip time (about 1.5 ms on good Wi-Fi), `D`
the data moved and `Rate` the link speed. Their four-layer design follows from that:

| WiCi layer | Idea | Thingkin equivalent |
|---|---|---|
| Compatibility | Apps keep using normal APIs | llama.cpp sees helpers as ordinary `ggml` RPC devices |
| Semantic transport | Cache stable facts, deduplicate payloads, batch/pipeline calls | Helpers cache tensors over 10 MB by hash (`cluster_cache/`), so reloading a model mostly skips the upload (▶ 1:29) |
| Residency | Keep state on the remote device instead of moving it each time | Weights stay on the helper for the whole session; only activations travel per token |
| Network control | Tune the link itself for latency | Low-latency Wi-Fi lock on the main phone, radio keep-awake ping on helpers, and now a **private 5 GHz network** (§4) |

Their [InferSSD article](https://wici.ai/article/running-800b-models-with-inferssd) (streaming
mixture-of-experts weights from fast storage) is noted under future work. HackerNoon has a
[plain-language overview of WiCi Infer](https://hackernoon.com/wici-infer-runs-800b-parameter-ai-models-on-a-laptop-by-streaming-them-from-the-ssd).

For a phone cluster the formula gives a quick budget. With `h` helpers and
**1 round trip per token per helper**, as measured (`ROUND_TRIPS_PER_TOKEN` in `shared/src/pairing.ts`):

```
network overhead per token ≈ h · RTT
```

Two helpers at 5 ms RTT add ~10 ms per token. Under ~40 ms total still reads as smooth text; at
50 ms+ RTT (busy 2.4 GHz router, phones in different rooms) a cluster can be slower than a smaller
model on one phone. This is why the app now **measures and shows** latency (§5) instead of just
listing helpers.

## 3. Choosing a transport (▶ 1:09)

Helpers need each layer slice (often 1–3 GB) once, then low-latency small messages forever.

| Transport | Real throughput | Typical RTT | Verdict |
|---|---|---|---|
| Bluetooth Classic / BLE | ~0.2–2 Mbps | 10–50 ms | 2.5 GB ≈ 3 hours. Too slow for weights, too laggy per token. |
| NFC | 106–424 kbps, phones touching | n/a | Only good for **pairing** (exchanging a short secret). |
| Home router Wi-Fi | 50–500 Mbps | 2–30 ms (varies with load, band, distance) | Works (the original mode), but depends on the router. |
| **Wi-Fi Direct (P2P group)** | ~100–300 Mbps | 2–8 ms | **Chosen.** One phone is the access point; no router needed. |
| LocalOnlyHotspot | similar to Wi-Fi Direct | similar | Random SSID/password we can't choose, and the host loses its own Wi-Fi internet on many phones. |
| Wi-Fi Aware (NAN) | good | good | Only on some phones; no gain over Wi-Fi Direct for a star. |
| Multi-hop mesh | n/a | adds a hop of latency per relay | Not exposed to Android apps; and every relay hop adds RTT, which is exactly what we want to avoid. |

So the answer to "can the host phone host the network?" is **yes**, via Wi-Fi Direct, with the main
phone as group owner. It's a star, not a mesh, and for this workload a star is the better shape:
every helper is one hop from the main phone.

## 4. The private network (▶ 0:52)

Implemented in `mobile/modules/llama-cluster/android/.../PrivateNetwork.kt` and exposed to JS from
`LlamaClusterModule.kt`.

**Host (main phone)**: Local AI → *Set up this phone to run the model* → Private network → **Start a private network**.

1. `removeGroup()` (clears any stale group), then `createGroup()` with a `WifiP2pConfig.Builder`
   (Android 10+): network name `DIRECT-cb-Crewbit-XXXX` (random 4 chars) and a random 10-char WPA2
   passphrase from `SecureRandom`. It asks for the **5 GHz** band first and falls back to auto.
   Android 9 uses the legacy `createGroup()` (system-chosen name and passphrase, still shown).
2. The group owner is always `192.168.49.1`. The phone keeps its normal Wi-Fi connection for
   internet on most devices (concurrent STA + P2P). If they're on different channels the radio
   time-slices (MCC), which adds some latency, so the screen shows the measured number rather than
   a promise.
3. A small **hello server** listens on TCP **50053** and accepts only peers from `192.168.49.0/24`.
   Each helper sends one JSON line `{name, port, ramMb, id}` every 5 s; the host answers `ok`.
   Peers seen in the last 20 s show in the helper list and are **added and enabled automatically**.
4. The screen shows a **QR code** and a typed code (`XXXX-passphrase`). Stopping the network removes
   all `192.168.49.x` helpers from the cluster.

**Helper**: *Let this phone help another one* → **Scan the main phone's code** (or type the code).

1. The QR payload is `crewbit-net:1?n=<name>&p=<pass>&h=<hostIp>` (`encodePairing` /
   `decodePairing` in `shared/src/pairing.ts`; the short typed form expands to the
   `DIRECT-cb-Crewbit-` prefix).
2. The app asks for the battery exemption, starts the RPC worker, then calls
   `connect()` with a `WifiP2pConfig` built from the name and passphrase. No system dialog to pick
   a peer is needed. It waits up to 30 s for the connection, then starts the hello loop.

**Permissions**: `NEARBY_WIFI_DEVICES` (`neverForLocation`) on Android 13+, `ACCESS_FINE_LOCATION`
on Android 12 and lower (Android requires it for Wi-Fi Direct there), `CHANGE_WIFI_STATE`, and
`CAMERA` for the QR scanner (`expo-camera`; the microphone is explicitly blocked).

### Security

`ggml-rpc` has **no authentication or encryption**: anyone who can reach port 50052 can send tensors
to the worker. On a shared home or office network that's a real exposure. The private network fixes
this at the link layer: only phones that have the WPA2 passphrase (shown on the host's screen) can
join, and the hello server ignores anything outside the group's subnet. The router path is still
available as *Home Wi-Fi* in the setup, and is the one to use overnight (below).

### Computers as helpers

`helper/` builds **Thingkin Helper**, a desktop llama.cpp RPC worker (`ggml_backend_rpc_start_server`)
from the same pinned llama.cpp that `fetch-engine.sh` puts in the Android app, so the protocol
(currently RPC 7.0.0) always matches. It:

* lends the GPU when there is one (Metal on a Mac), otherwise the CPU and its RAM (`--cpu` forces CPU);
* keeps a tensor cache (`~/.cache/crewbit-helper`, `~/Library/Caches/CrewbitHelper`,
  `%LOCALAPPDATA%\CrewbitHelper\cache`), so the second load of a model is quick;
* advertises `_privatelm._tcp` with the same TXT keys as a phone (`ram`, `model`, `v`, `id`) plus
  `kind=computer`, through Bonjour on macOS, the Windows DNS-SD API on Windows 10 1809+, or
  `avahi-publish-service` on Linux. The phone's discovery shows it with a 💻, and its free memory
  weights the layer split like any helper.

Without mDNS (Linux without Avahi, guest networks), type the address the helper prints. A computer
can also join the private network as an ordinary Wi-Fi client with the network name and password
the main phone shows, then be added by address (untested). The security note above applies even
more on a computer: run it only on networks you trust, and close it when you're done.

Tested end to end on Linux: a desktop llama.cpp program (`helper/test`) loaded a GGUF with all of its layers on the
helper and answered correctly. The Windows and macOS builds come from CI and haven't been run on
real machines or with a real phone yet.

### iPhone and iPad as helpers

The iOS app (`mobile/modules/llama-cluster/ios`) is a helper only. `scripts/build-ios-engine.sh`
builds ggml (Metal, CPU and RPC) from the same llama.cpp source into an xcframework.

* **Pairing over a shared Wi-Fi**: the main phone shows `crewbit-wifi:1?h=<address>&t=<token>`. The
  helper sends its usual hello (port 50053) with that token every 5 s; the main phone ignores hellos
  without it. The iOS helper then accepts RPC connections only from that address. This isn't
  encryption, so still use a network you trust.
* **Private network**: a sideloaded app can't join a Wi-Fi network by itself (that needs a paid-account
  entitlement), so the app copies the password and asks the person to pick the network in Settings.
* **Locked screen**: iOS pauses apps then, so an iPhone or iPad can't help overnight.
* **One process**: iOS apps can't start a separate worker process, so
  `patches/rpc-server-control.patch` adds a way to stop the RPC server from another thread.
* **Background**: iOS suspends sockets and GPU work, so helping pauses when the app leaves the screen
  and resumes when it returns. A main device using the model at that moment carries on without it
  (see *When helpers leave*).
* **Memory**: iOS caps each app, so the helper offers `os_proc_available_memory()` minus 500 MB, not
  all of the device's RAM.

CI runs the app in an iPad simulator, pairs it with a stand-in main phone, and generates text with
every layer of a small model on it (on the CPU: the simulator's GPU can't run ggml). It hasn't been
tried on a real iPhone or iPad.

### Overnight, with the screens locked

For a routine that runs at night on a model shared across devices. Setup is step by step on both
sides: on the main phone *Set up this phone to run the model*, on the helper *Let this phone help
another one* → **Overnight**. Use home Wi-Fi: a private network ends when Thingkin closes.

**Android helper** (`ClusterWorkerService`): a foreground service in its own process with a wake lock.

* Android starts it again if it ends it (`START_STICKY`), and `ClusterWorkerReceiver` does after the
  phone restarts or the app updates. *Stop* clears that.
* It holds a multicast lock, so it still answers "who is there?" with the screen off.
* Locking takes processor cores away from an app. The worker follows that every 2 s, because more
  threads than cores makes every step wait (`patches/rpc-worker-control.patch`).
* Unplugged and idle for 5 minutes, it pauses: it stops the RPC server and lets the phone sleep.
  Charging starts it again. So it doesn't drain the battery or stay open to other networks by day.

**Main phone**: routines already start by themselves in deep sleep. With a cluster it also:

* looks for helpers that don't answer, for longer while locked, and follows them by id to a new
  address (routers hand those out);
* refuses a model that's too big without the missing helper, instead of running out of memory;
* carries on without a helper that leaves (see *When helpers leave*).

**Wi-Fi**: Android's low-latency lock only works with the screen on, and since Android 14 the older
high-performance lock is treated the same. A radio that has just sent something stays awake though,
so both sides send a byte every 20 ms while working.

**Computers**: Thingkin Helper keeps the computer awake while its window is open (Windows
`SetThreadExecutionState`, macOS power assertion, Linux `systemd-inhibit`); the screen may lock and
turn off. A laptop sleeps when its lid is closed. `--allow-sleep` turns this off.

`mobile/test/overnight_check.py` runs both sides in an Android emulator in deep sleep: as the locked
helper (also after being ended, unplugged and restarted) and as the locked main phone with a helper.
An emulator has no real Wi-Fi radio, so speed with the screen locked still has to be tried on phones.

### A computer as the main device

Thingkin Helper (1.2 and later) can also run the model itself, for the Thingkin website open on that
computer, with phones as helpers. `helper/src/host.cpp` serves it on `127.0.0.1:50054`:

* `/v1/chat/completions` and `/v1/models`: OpenAI's API, so agents use it like any provider
  ("This computer + phones"). It also takes a llama.cpp `grammar`, which the search steps use.
* `/api/…`: status, phones, downloads (with `curl`, resumable) and loading, for the setup screens
  (`web/src/components/ComputerView.tsx`).

Only that computer can connect, and only from the Thingkin website: it checks `Origin`, the `Host`
name (against sites that point their own name at 127.0.0.1) and the content type. Your own copy of the
website needs `--origin https://…`. Browsers may ask before a website reaches the computer; Safari
doesn't allow it at all.

**Pairing** is the phones' existing Wi-Fi code (`crewbit-wifi:1?h=…&t=…`), so phone apps need no change:
they say hello on port 50053 with the code's token every 5 s. The program keeps the token and phones, and
finds ones that moved by their id with its own small mDNS search (`finder.cpp`).

**Splitting** (`plan_layers` in `engine.cpp`): the computer holds the whole model if it fits, chat memory
included. If not, the split is the fastest one, as described next. With *One copy, shared*, every phone gets
a part that matches its memory. `--memory MB` limits what the computer uses.

`helper/test/main_computer.py` checks all this with two stand-in phones, on Windows, macOS and Linux in
CI. `web/test/computer_flow.mjs` clicks through the setup with the real program.

### Which device gets which layers

Writing one word takes each device's work on its layers, plus one wait for every helper that has any:

```
time per word = Σ layersᵢ · cᵢ + Σ waitᵢ (helpers with layers only)
```

`cluster/placement.h`, used by the Android app and Thingkin Helper, does this before loading:

* **Measure** each device: it multiplies 45 MB of made-up 4-bit weights, created on the device itself, with
  one word's numbers, once and sixteen times. The difference is the work, which gives `cᵢ`; the rest is the
  round trip including sending the numbers, `waitᵢ`. It takes about half a second per device, needs no new
  version on the helper, and is remembered for 10 minutes.
* **Choose** the layers per device with the smallest sum that fits in each one's free memory. This is
  exact (dynamic programming), and `helper/test/placement.cpp` compares it with trying every split.
* **Leave out** a helper whose wait costs more than its work saves, and say so.

If a device can't be measured, or the parts don't seem to fit, layers go by memory as before. With
*One copy, shared*, they always do, since that setting is for sparing the main device's memory.

The last step of a layer adds two results. llama.cpp left that to the device with the next layer, so both
were sent; `patches/send-once.patch` adds them first and sends one.

`helper/test/fastest_split.py` puts one of two equal phones behind slow Wi-Fi and checks that it's left out,
and counts what is sent for a long text. `mobile/test/split_check.py` has an Android emulator measure and split. In one test on a single computer (a 1.7B model, two stand-in phones,
one with more memory but 30 ms away), the old split wrote 5.9 words per second and this one 7.3. It has not
been measured on real phones yet, and gains little when devices are alike or the model only just fits.

### Several replies at once

A second reply on the same device gains nothing: both would share the memory speed that limits one. So
Thingkin gives each device at most one reply, and each device with room for the whole model a copy.

* **Phone as the main device** (Android): `shared/src/lanes.ts` plans the *lanes*, the phone itself and each helper that can hold
  the whole model, or all of them together when none can. A reply takes the free lane that has the
  model loaded, then the fastest. The engine keeps one model per lane (`patches/two-at-once.patch`, up to 6).
* **Computer as the main device** (Thingkin Helper 1.6): `Host::sit` in `helper/src/host.cpp` does the same.
* **How it's held on a helper**: with the same RPC protocol, by putting all layers there. The main device keeps
  the word tables and picks the words, so one round trip is added per word.
* **A helper gets its copy over Wi-Fi**, from the main device, when it's first needed. After that it's cached there.
* **If a helper leaves**, its reply goes on elsewhere at the same word, as below.
* **Jobs** wait on the board until a device is free (`lookForRoom` in `shared/src/react.ts`).

`helper/test/several_at_once.py` has three devices answer at once, five replies take turns, and both phones
leave in the middle. `mobile/test/together_check.py` runs two jobs at once in an Android emulator.

### When helpers leave

Phones walk out of range, run out of battery or get closed. A main phone and a main computer
(Thingkin Helper 1.5 and later) treat that the same way:

* **Mid-reply**, the reply goes on at the same word. The model is loaded again with the devices still
  there, reads the chat and the words it had already written, and continues. That costs the time of a
  load; nothing is lost or said twice. It gives up after 5 helpers left during one reply.
* **Needed but gone**: if the model doesn't fit without a helper that answered in the last 10 minutes,
  it waits up to a minute for it, then goes on. After that, the chat says who is missing.
* **Back again**: a returning helper takes part from the next message, also at a new address.
* **Unreliable**: leaving once is forgiven. One that leaves again within the hour, or accepts the
  connection without answering (usually because it's helping another device), sits out for 2 minutes,
  then 4, up to 30, unless the model doesn't fit without it. Loading a model by hand gives every
  helper a fresh start. The rules are in `HelperHealth` (`shared/src/pairing.ts`) and `helper/src/health.h`.
* **Frozen**: a paused app keeps its connection but never answers, so waiting for a reply has a limit
  that grows with the work the helper was sent: 45 seconds for a word, up to 5 minutes for a long
  text (`patches/stalled-helper.patch`). Out of range or switched off is noticed within about 25 seconds.

`helper/test/leaving_phones.py` does all this to a real main computer with stand-in phones. It forces
replies to be a fixed text, so one missing or repeated word fails it. `overnight_check.py main` ends the
helper while a phone (an emulator) writes a reply. None of it has been tried on real phones yet.

## 5. Latency measurement and unreachable helpers (▶ 0:37)

* `latency(endpoints)` (native) measures the **median TCP connect time** over several samples per
  helper. TCP connect is one round trip, so it's a fair RTT proxy without a custom echo protocol.
* `latencyRating()` maps it to *Excellent* (<8 ms), *Good* (<20), *Slow* (<50), *Very slow*, or
  *Unreachable*, and the host screen shows "the network adds about X ms to each word" using
  `tokenOverheadMs()`.
* Before every model load, `applyClusterForLoad()` probes all helpers and **skips unreachable
  ones**, so a helper that walked away doesn't make the load hang. The load message names the
  skipped helpers.

## 6. Limits (honest status)

* Wi-Fi Direct and the cluster have been **built and type-checked but not yet tested on real
  phones**. Device behaviour around concurrent Wi-Fi + P2P varies by manufacturer.
* Joining a private network needs **Android 10+** (the API that connects with a known name and
  passphrase). Hosting works on Android 9+.
* Throughput per helper is shared: the group owner's radio serves every helper, so the first load of
  a big model across 3+ helpers takes longer than the per-link figure suggests.
* Per-token overhead grows linearly with helpers (~2 RTT each). Two helpers is the sweet spot.

## 7. Future ideas

* **NFC tap-to-pair**: send the same `crewbit-net:` payload over NFC (HCE/NDEF) instead of a QR.
* **Pre-seed helper caches**: if the helper downloaded the same GGUF from Hugging Face itself, hash
  its slices locally so the first load skips the upload too.
* **MoE expert streaming** (like WiCi InferSSD): keep only the active experts in RAM and stream the
  rest from flash, which could make big MoE models usable on fewer phones.
* Pipeline the per-token hops (overlap helper N's compute with the next hop's send).

## Sources

* WiCi: <https://wici.ai/>
* "Making a Nearby GPU Feel Local": <https://wici.ai/article/nearby-gpu-feel-local>
* "Running 800B models with InferSSD": <https://wici.ai/article/running-800b-models-with-inferssd>
* HackerNoon on WiCi Infer: <https://hackernoon.com/wici-infer-runs-800b-parameter-ai-models-on-a-laptop-by-streaming-them-from-the-ssd>
* Android Wi-Fi Direct (`WifiP2pManager`, `WifiP2pConfig.Builder`):
  <https://developer.android.com/develop/connectivity/wifi/wifip2p>
* llama.cpp RPC backend: <https://github.com/ggml-org/llama.cpp/tree/master/tools/rpc>
