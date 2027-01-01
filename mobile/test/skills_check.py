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
tap(wait_for("the Team tab", lambda: find(text="Team"), 60))
tap(wait_for("the Skills button", lambda: find(text="Skills"), 30))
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
if len(silent) > 2 or not found:
    print("  on screen:", " | ".join(texts())[-900:])
    fail(f"no answer from: {', '.join(silent) or 'the own search'}")
print("PASS", "silent: " + ", ".join(silent) if silent else "")
