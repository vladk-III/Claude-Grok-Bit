"""The version for Google Play: starts, opens every page, has no leftovers of the parts that
aren't in it, and offers to report an answer. Its pictures are the ones for the store."""
import base64
import sys

from phone import *

NOW = int(time.time() * 1000)


def picture(name):
    """Full size, in pieces: a line of the log can only be so long."""
    img = Image.open(io.BytesIO(adb("exec-out", "screencap", "-p", binary=True))).convert("RGB")
    out = io.BytesIO()
    img.resize((1080, img.height * 1080 // img.width), Image.LANCZOS).save(out, "JPEG", quality=88)
    text = base64.b64encode(out.getvalue()).decode()
    for i in range(0, len(text), 30000):
        print(f"PIC {name} {i // 30000:03} {text[i:i + 30000]}", flush=True)


def agent(id, name, emoji, color, tagline):
    return {"id": id, "name": name, "emoji": emoji, "color": color, "tagline": tagline, "systemPrompt": "Be brief.", "provider": "local", "model": "small", "effort": "low", "webSearch": False}


def chat(id, title, crew, ago, *messages, kind="job", seen=9):
    at = NOW - ago * 60000
    return {"id": id, "title": title, "crewId": crew, "kind": kind, "createdAt": at, "updatedAt": at, "seen": seen,
            "messages": [{"id": f"{id}{i}", "createdAt": at + i * 1000, **m} for i, m in enumerate(messages)]}


def says(who, name, text, **more):
    return {"role": "agent", "agentId": who, "agentName": name, "text": text, **more}


PLAN = """Here's a week that keeps your evenings free:

- **Monday:** book the dentist, 10 minutes
- **Tuesday:** draft the budget while it's quiet, 9 to 11
- **Wednesday:** groceries on the way home
- **Thursday:** finish the budget and send it
- **Friday:** nothing planned. Keep it that way.

The budget is the only thing with a deadline, so it gets your two best mornings."""

install(sys.argv[1])
clean_home()
close_app()
save({"crewbit:look": "pals"}, raw=True)
save({
    "crewbit:v1": {
        "agents": [
            agent("side", "Sidekick", "✍️", "#38bdf8", "Your calendar, tasks and mail"),
            agent("res", "Researcher", "🔎", "#f97316", "Finds sources and current facts"),
            agent("chef", "Chef", "🍽️", "#ef4444", "Meals from what's in the fridge"),
            agent("home", "Homebody", "🏠", "#eab308", "Repairs, chores and bills"),
            agent("coach", "Coach", "🏋️", "#10b981", "A plan you can keep up with"),
            agent("tutor", "Tutor", "🎓", "#8b5cf6", "Explains it until it clicks"),
        ],
        "crews": [{"id": c, "name": n, "agentIds": [c], "mode": "relay", "rounds": 1, "solo": True} for c, n in (("side", "Sidekick"), ("res", "Researcher"), ("chef", "Chef"), ("home", "Homebody"))],
        "seenPresets": ["bit", "researcher", "skeptic", "coder", "creative", "sidekick", "judge"], "providers": [{"id": "local", "name": "On this device", "kind": "local", "baseUrl": "", "apiKey": ""}], "github": {"enabled": False, "repo": "", "token": "only-a-test", "folder": ""}, "activeId": None, "runMode": "direct", "routines": [],
        "conversations": [
            chat("a", "Plan my week around what's due", "side", 4, {"role": "user", "text": "Plan my week around what's due"}, says("side", "Sidekick", PLAN)),
            chat("b", "Dinners for four days, no shopping", "chef", 40, {"role": "user", "text": "Dinners for four days, no shopping"}, says("chef", "Chef", "Is anyone coming over this week, or is it just the two of you?", asks=True)),
            chat("c", "Compare three heat pumps", "res", 90, {"role": "user", "text": "Compare three heat pumps"}, says("res", "Researcher", "The middle one costs a little more and saves the most over ten years."), seen=1),
            chat("d", "Why does the boiler lose pressure?", "home", 200, {"role": "user", "text": "Why does the boiler lose pressure?"}, says("home", "Homebody", "Usually a slow leak or a tired expansion vessel. Check the valve first."), seen=1),
        ],
    },
})
# The look with characters is the simple version, until the whole app is asked for.
save({"crewbit:gguf-models": [{"file": "small", "repo": "a/b", "sizeBytes": 3106738272, "downloadedAt": 1}]})
launch()
wait_for("the simple version", lambda: find(text="Who can help?"), 90)
time.sleep(3)
picture("home")
tap(find(text="Settings"))
wait_for("its settings", lambda: find(text="Calendar, mail and files"), 20)
time.sleep(1)
picture("simple-settings")
tap(scroll_to("Show everything"))
# Still in Settings, where the way back is.
wait_for("the way back", lambda: find(text="Back to the simple version"), 30)
tap(find(text="Work"))
wait_for("the board", lambda: find(text="Plan my week around what's due"), 90)
time.sleep(3)
picture("work")
tap(find(text="Plan my week around what's due"))
flag = wait_for("a way to report the answer", lambda: find(text="Report this answer"), 30)
time.sleep(1)
picture("chat")
tap(flag)
tap(wait_for("the reasons", lambda: find(text="Dangerous or harmful"), 20))
wait_for("what would be sent", lambda: find(text="This is all that is sent, to the people who make Thingkin:"), 20)
screenshot("report")
tap(find(text="Cancel"))
time.sleep(1)
shell("input keyevent 4")
time.sleep(1)
tap(wait_for("the Den", lambda: find(text="Den"), 20))
wait_for("the agents", lambda: find(text="Homebody"), 20)
time.sleep(1)
picture("team")
tap(find(text="Today"))
time.sleep(3)
picture("today")
assert not find(text="Get birthdays from my contacts"), "offers contacts, which this version can't read"
tap(find(text="Settings"))
wait_for("Settings", lambda: find(text="Local AI"), 20)
time.sleep(1)
picture("settings")
tap(find(text="Local AI"))
time.sleep(4)
picture("local")
shell("input keyevent 4")
wait_for("back in Settings", lambda: find(text="Local AI"), 20)
# A drag that starts on a text box scrolls the page too.
before = scroll_to("Folder", tries=25)
shell(f"input swipe 500 {before[1] + 130} 500 {before[1] - 400} 400")
time.sleep(1)
after = find(text="Folder")
print("  Folder went from", before, "to", after)
assert not after or after[1] < before[1] - 200, "the page doesn't scroll when the finger starts on a text box"
assert scroll_to("Privacy", tries=25), "no word on privacy in Settings"
screenshot("privacy")

# The key from an older version is locked away now, and years of chats still open: more than Android reads in one piece.
state = saved("crewbit:v1")
assert state["github"]["token"] == "", "the token is still in the open"
assert (saved("crewbit:keys", raw=True) or "").startswith("crewbit-sealed:"), "the keys aren't encrypted"
close_app()
state["conversations"].append(chat("long", "A very long one", "res", 300, *[says("res", "Researcher", "word " * 10000) for _ in range(60)], seen=60))
text = json.dumps(state)
size = 400000
pieces = [text[i:i + size] for i in range(0, len(text), size)]
save({"crewbit:v1": f"crewbit-parts:a:{len(pieces)}", **{f"crewbit:v1:part-a{i}": p for i, p in enumerate(pieces)}}, raw=True)
for _ in range(2):  # as put there, then as the app saved it itself
    launch()
    tap(wait_for("the app with a lot of chats", lambda: find(text="Work"), 90))
    wait_for("the board", lambda: find(text="Plan my week around what's due"), 90)
    wait_for("it saved again", lambda: (saved("crewbit:v1", raw=True) or "").startswith("crewbit-parts:"), 30)
    assert scroll_to("A very long one"), "the long chat is gone"
    time.sleep(3)
    print("chats kept as", saved("crewbit:v1", raw=True)[:40])
    close_app()

info = shell(f"dumpsys package {PKG}")
asked = set(re.findall(r"android\.permission\.(\w+)", info[info.index("requested permissions:"):info.index("install permissions:")]))
bad = asked & {"READ_SMS", "READ_CONTACTS", "USE_EXACT_ALARM", "REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", "SYSTEM_ALERT_WINDOW", "READ_EXTERNAL_STORAGE", "WRITE_EXTERNAL_STORAGE"}
assert not bad, f"asks for {bad}"
crashes = shell("logcat -d -b crash")
assert PKG not in crashes, crashes[-3000:]
print("OK: every page opens, nothing crashed, permissions as planned")
