"""The skill store on an Android emulator: every starter skill asks its real service, a Thing learns one,
and the app's own web search finds something.

Usage: skills_check.py path/to/app.apk
"""
import re
import sys
import time

from phone import fail, find, install, saved, screenshot, scroll_to, shell, tap, wait_for, write

SKILLS = ["Weather", "Exchange rates", "Dictionary", "Public holidays", "Recipes", "Kitchen answers", "Books", "Tech news"]


def screen():
    shell("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml")
    return shell("cat /sdcard/ui.xml")


def texts():
    return [t for t in re.findall(r' text="([^"]+)"', screen()) if t.strip()]


install(sys.argv[1])
tap(wait_for("the Store tab", lambda: find(text="Store"), 60))
wait_for("the store", lambda: find(text="Make your own"), 30)
time.sleep(1)
screenshot("store")

silent = []
for name in SKILLS:
    tap(scroll_to(f"Open {name}"))
    wait_for(f"{name} opens", lambda: find(text="Who knows it"), 20)
    if name == "Weather":
        screenshot("skill")
        tap(wait_for("somebody to give it to", lambda: find(text="Give"), 10))
        wait_for("a Thing knows it", lambda: any("weather" in (a.get("skills") or []) for a in (saved("crewbit:v1") or {}).get("agents", [])), 20)
    tap(scroll_to("Try it"))
    time.sleep(3)
    answer = None
    for _ in range(8):
        shell("input swipe 500 1900 500 900 300")
        time.sleep(1)
        now = texts()
        if any("Source" in t for t in now):
            answer = now
            break
    print(f"{'OK' if answer else 'NO ANSWER'}: {name}:", " | ".join(texts())[-700:], flush=True)
    if name in ("Weather", "Recipes") or not answer:
        screenshot("answer-" + name.split()[0].lower())
    if not answer:
        silent.append(name)
    shell("input keyevent KEYCODE_BACK")
    wait_for("back in the store", lambda: find(text="Who knows it") is None, 15)
    for _ in range(4):
        shell("input swipe 500 900 500 2300 200")

tap(wait_for("make your own", lambda: find(text="Make your own"), 20))
wait_for("the form", lambda: find(text="Make a skill"), 20)
time.sleep(1)
screenshot("make")
shell("input keyevent KEYCODE_BACK")
time.sleep(1)

# The web search of the app itself: the whole web, with what the pages say.
for _ in range(4):
    shell("input swipe 500 900 500 2300 200")
tap(scroll_to("Open Web search"))
wait_for("Web search opens", lambda: find(text="Who knows it"), 20)
tap(scroll_to("Thingkin Search"))
wait_for("the choice is kept", lambda: saved("crewbit:research", raw=True), 20)
tap(scroll_to("Best time to plant garlic"))
time.sleep(1)
write("best time to plant garlic")
shell("input keyevent KEYCODE_BACK")
time.sleep(1)
tap(scroll_to("Search"))
web = None
for _ in range(14):
    time.sleep(2)
    web = next((t for t in texts() if re.search(r"(?i)\b(fall|autumn|october|september|november)\b", t)), None)
    if web:
        break
    shell("input swipe 500 1700 500 1300 300")
raw_links = any("](http" in t for t in texts())
print("WHOLE WEB:", " | ".join(texts())[-1500:], flush=True)
screenshot("whole-web")
tap(wait_for("the Store tab again", lambda: find(text="Store"), 10))
wait_for("the front of the store", lambda: find(text="Make your own"), 15)

tap(wait_for("the Settings tab", lambda: find(text="Settings"), 20))
tap(scroll_to("Thingkin Search", tries=40))
time.sleep(1)
at = scroll_to("electric cars", tries=10)
tap(at)
time.sleep(1)
write("electric cars")
shell("input keyevent KEYCODE_BACK")
time.sleep(1)
tap(scroll_to("Try"))
found = None
for _ in range(10):
    time.sleep(2)
    found = next((t for t in texts() if t.startswith("•")), None)
    if found:
        break
print("OWN SEARCH:", found, flush=True)
screenshot("search")
# A service can be down for a while; most of them being silent is the app's fault.
if raw_links:
    raise SystemExit("FAIL: the results show their codes instead of links")
if len(silent) > 2 or not found or not web:
    print("  on screen:", " | ".join(texts())[-900:])
    fail(f"no answer from: {', '.join(silent) or 'the own search'}")
print("PASS", "silent: " + ", ".join(silent) if silent else "")
