"""The Den on an Android emulator: cards, giving and swapping a skill, putting a Kin together, and talking.

Usage: house_check.py path/to/app.apk
"""
import sys
import time

from phone import close_app, fail, find, install, launch, save, saved, screenshot, scroll_to, shell, tap, wait_for

MODEL = "Llama-3.2-3B-Instruct-Q4_K_M.gguf"


def thing(id, name, emoji, color, tagline, **more):
    return {"id": id, "name": name, "emoji": emoji, "color": color, "tagline": tagline, "systemPrompt": f"You are {name}.", "provider": "local", "model": MODEL, "effort": "low", "webSearch": False, "connectors": [], "skills": [], **more}


def state():
    return saved("crewbit:v1") or {}


def skills_of(id):
    return next((a.get("skills") or [] for a in state().get("agents", []) if a["id"] == id), [])


install(sys.argv[1])
close_app()
state_now = state()
state_now.update({
    "agents": [
        thing("meal", "Chef", "🍳", "#10b981", "Plans meals and days", skills=["recipes"]),
        thing("find", "Finder", "🔎", "#3b82f6", "Looks things up", webSearch=True, skills=["weather", "books"]),
        thing("bud", "Buddy", "⚡", "#f97316", "Helps with everyday things"),
        thing("lost", "Scribble", "✍️", "#ec4899", "Writes letters", model="not-here.gguf"),
    ],
    "seenPresets": ["bit", "researcher", "skeptic", "coder", "creative", "sidekick", "judge"],
    "crews": [], "conversations": [], "activeId": None, "runMode": "direct",
    "providers": [{"id": "local", "name": "On this device", "kind": "local", "baseUrl": "", "apiKey": ""}],
})
save({"crewbit:v1": state_now, "crewbit:gguf-models": [{"file": MODEL, "repo": "a/b", "sizeBytes": 2019377696, "downloadedAt": 1}]})
launch()
wait_for("the Den, first thing", lambda: find(text="Talk to Chef"), 90)
time.sleep(2)
screenshot("house")
if not find(text="Llama 3.2 3B"):
    fail("the card doesn't say the model")
scroll_to("Choose a model for Scribble")
print("OK: a Thing without its model says what to do")

tap(scroll_to("Give Buddy a skill", up=True))
wait_for("the little shop", lambda: find(text="A skill for Buddy"), 20)
time.sleep(1)
screenshot("spot")
tap(wait_for("the weather", lambda: find(text="Give Weather to Buddy"), 10))
wait_for("Buddy knows the weather", lambda: skills_of("bud") == ["weather"], 20)

# A full one: what is there makes room.
tap(scroll_to("Books, a skill of Finder", up=True))
tap(wait_for("swapping", lambda: find(text="Swap it"), 20))
time.sleep(1)
tap(wait_for("something else", lambda: find(text="Give Exchange rates to Finder") or find(text="Give Dictionary to Finder"), 10))
wait_for("swapped", lambda: "books" not in skills_of("find") and len(skills_of("find")) == 2, 20)

# A Kin, by tapping who is in it.
for _ in range(4):
    shell("input swipe 500 900 500 2300 200")
time.sleep(1)
tap(wait_for("the button", lambda: find(text="New Kin"), 20))
wait_for("choosing", lambda: find(text="Who works together?"), 20)
tap(find(text="Finder"))
time.sleep(1)
tap(find(text="Chef"))
time.sleep(1)
screenshot("gather")
tap(find(text="Next"))
wait_for("the last look", lambda: find(text="Kin name"), 20)
screenshot("review")
# Changing the order and back; both arrows have to be on the screen.
tap(wait_for("the arrow down", lambda: find(text="Move Finder down"), 10))
wait_for("Chef first", lambda: find(text="1. Chef"), 10)
tap(find(text="Move Finder up"))
wait_for("Finder first again", lambda: find(text="1. Finder"), 10)
tap(find(text="Just save"))
wait_for("the Kin", lambda: [c["agentIds"] for c in state().get("crews", []) if len(c["agentIds"]) > 1] == [["find", "meal"]], 20)
time.sleep(1)
scroll_to("Talk to Finder & Chef")
screenshot("kins")

tap(scroll_to("Open Chef", up=True))
wait_for("the large card", lambda: find(text="Put in a Kin"), 20)
time.sleep(1)
screenshot("thing")
shell("input keyevent KEYCODE_BACK")
tap(wait_for("back in the Den", lambda: find(text="Talk to Chef"), 20))
wait_for("a chat with Chef", lambda: find(text="Chat with Chef") or find(text="Chef"), 20)
time.sleep(1)
screenshot("chat")
shell("input keyevent KEYCODE_BACK")
wait_for("and back again", lambda: find(text="Talk to Chef"), 20)

# Deleting: one from its page, and back; then a Thing and a Kin at once, and back.
tap(scroll_to("Open Chef", up=True))
tap(wait_for("the trash can", lambda: find(text="Delete Chef"), 20))
wait_for("Chef is gone", lambda: "meal" not in [a["id"] for a in state().get("agents", [])], 20)
screenshot("deleted")
before = ["meal", "find", "bud", "lost"]
tap(wait_for("the way back", lambda: find(text="Undo"), 10))
wait_for("Chef is back", lambda: [a["id"] for a in state().get("agents", [])] == before, 20)
for _ in range(4):
    shell("input swipe 500 900 500 2300 200")
tap(wait_for("deleting several", lambda: find(text="Delete Things or Kins"), 20))
wait_for("choosing who goes", lambda: find(text="Who should go?"), 20)
tap(scroll_to("Scribble"))
time.sleep(1)
tap(scroll_to("Finder & Chef"))
time.sleep(1)
screenshot("delete")
tap(wait_for("the button", lambda: find(text="Delete 2"), 10))
wait_for("both are gone", lambda: len(state().get("agents", [])) == 3 and not any(len(c["agentIds"]) > 1 for c in state().get("crews", [])), 20)
tap(wait_for("the way back again", lambda: find(text="Undo"), 10))
wait_for("both are back", lambda: [a["id"] for a in state().get("agents", [])] == before and any(c["agentIds"] == ["find", "meal"] for c in state().get("crews", [])), 20)
print("PASS")
