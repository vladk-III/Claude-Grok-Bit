"""Two jobs at the same time in an Android emulator: one on the phone's own copy of a model, one on a
copy that Thingkin Helper on this machine holds. Both must be answered, and overlap in time.

Usage: together_check.py app.apk model.gguf path/to/thingkin-helper
"""
import os
import re
import subprocess
import sys
import time

from phone import *

apk, model, tool = sys.argv[1:]
FILES = f"/data/data/{PKG}/files"

install(apk)
shell(f"am force-stop {PKG}")
name = os.path.basename(model)
owner = shell(f"stat -c %u:%g {FILES}").strip()
adb("push", model, f"/data/local/tmp/{name}")
shell(f"mkdir -p {FILES}/models && mv /data/local/tmp/{name} {FILES}/models/ && chown -R {owner} {FILES}/models && restorecon -R {FILES}/models")
helper = subprocess.Popen([tool, "--host", "0.0.0.0", "--no-advertise", "--no-cache", "--threads", "1"], stdout=subprocess.DEVNULL)
time.sleep(2)

agent = {
    "name": "", "emoji": "T", "color": "#3b82f6", "tagline": "", "systemPrompt": "Answer at length.",
    "provider": "local", "model": name, "effort": "low", "webSearch": False,
}
now = int(time.time() * 1000)
JOBS = ["Explain in detail how bread is made.", "Explain in detail how rain forms."]
save({
    "crewbit:v1": {
        "agents": [{**agent, "id": f"a{i}", "name": f"Tester {i}"} for i in range(2)],
        "crews": [{"id": f"c{i}", "name": f"Crew {i}", "agentIds": [f"a{i}"], "mode": "relay", "rounds": 1} for i in range(2)],
        "providers": [{"id": "local", "name": "On this device", "kind": "local", "baseUrl": "", "apiKey": ""}],
        # Left waiting when the app was closed: each has a button to start it.
        "conversations": [
            {"id": f"j{i}", "title": job, "crewId": f"c{i}", "messages": [], "createdAt": now, "updatedAt": now, "kind": "job", "waiting": {"text": job}}
            for i, job in enumerate(JOBS)
        ],
        "activeId": None, "runMode": "direct", "routines": [],
    },
    "crewbit:gguf-models": [{"file": name, "repo": "test", "sizeBytes": os.path.getsize(model)}],
    "crewbit:cluster": {"enabled": True, "workers": [{"name": "Test PC", "host": "10.0.2.2", "port": 50052, "ramMb": 16000, "id": "pc"}]},
})
adb("logcat", "-G", "8M")
adb("logcat", "-c")
launch()
tap(wait_for("the Work tab", lambda: find(text="Work"), 90))
wait_for("the jobs that didn't start", lambda: find(text="Not started yet"), 90)
for i in range(2):
    tap(scroll_to("Start it"))
    wait_for(f"job {i + 1} is on its way", lambda: len([c for c in saved("crewbit:v1")["conversations"] if c.get("waiting")]) == 1 - i, 60)
    for _ in range(3):
        shell("input swipe 500 900 500 1900 200")


def loops():
    """(slot, started or not) of every reply the engine began or finished, in order."""
    found = re.findall(r"(Starting generation loop|Generation loop finished).*?slot=(\d+)", adb("logcat", "-d"))
    return [(int(slot), what.startswith("Start")) for what, slot in found]


def overlapped():
    busy = set()
    for slot, begins in loops():
        busy.add(slot) if begins else busy.discard(slot)
        if len(busy) == 2:
            return True
    return False


def answered():
    chats = {c["id"]: c for c in (saved("crewbit:v1") or {}).get("conversations", [])}
    said = [[m["text"] for m in chats.get(f"j{i}", {}).get("messages", []) if m["role"] != "user" and len(m.get("text", "")) > 40] for i in range(2)]
    return all(said) and said


try:
    wait_for("two replies are written at the same time", overlapped, 4 * 60)
    screenshot("together")
    said = wait_for("both jobs are answered", answered, 5 * 60)
    print("  order:", loops())
    for text in said:
        print("  ", text[0][:120].replace("\n", " "))
finally:
    helper.kill()
time.sleep(3)
screenshot("answered")
print("PASS")
