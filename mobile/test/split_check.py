"""A phone (an Android emulator) that has to share a model with Thingkin Helper on this machine measures
both devices, picks the fastest split and answers with it.

Usage: split_check.py app.apk model.gguf path/to/thingkin-helper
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
helper = subprocess.Popen([tool, "--host", "0.0.0.0", "--no-advertise", "--no-cache"], stdout=subprocess.DEVNULL)
time.sleep(2)

now = int(time.time() * 1000)
JOB = "Explain in detail how bread is made."
save({
    "crewbit:v1": {
        "agents": [{
            "id": "a", "name": "Tester", "emoji": "T", "color": "#3b82f6", "tagline": "", "systemPrompt": "Answer at length.",
            "provider": "local", "model": name, "effort": "low", "webSearch": False,
        }],
        "crews": [{"id": "c", "name": "Crew", "agentIds": ["a"], "mode": "relay", "rounds": 1}],
        "providers": [{"id": "local", "name": "On this device", "kind": "local", "baseUrl": "", "apiKey": ""}],
        "conversations": [{"id": "j", "title": JOB, "crewId": "c", "messages": [], "createdAt": now, "updatedAt": now, "kind": "job", "waiting": {"text": JOB}}],
        "activeId": None, "runMode": "direct", "routines": [],
    },
    # Said to be too big for either device, so that it has to be shared.
    "crewbit:gguf-models": [{"file": name, "repo": "test", "sizeBytes": 40_000_000_000}],
    "crewbit:cluster": {"enabled": True, "workers": [{"name": "Test PC", "host": "10.0.2.2", "port": 50052, "ramMb": 8000, "id": "pc"}]},
})
adb("logcat", "-G", "8M")
adb("logcat", "-c")
launch()


def lines(text):
    return [x.split("LlamaJNI", 1)[1].lstrip(" :") for x in adb("logcat", "-d").splitlines() if "LlamaJNI" in x and re.search(text, x)]


def answered():
    chats = (saved("crewbit:v1") or {}).get("conversations", [])
    return [m["text"] for c in chats for m in c.get("messages", []) if m["role"] != "user" and len(m.get("text", "")) > 40]


try:
    tap(wait_for("the Work tab", lambda: find(text="Work"), 90))
    wait_for("the job that didn't start", lambda: find(text="Not started yet"), 90)
    tap(scroll_to("Start it"))
    try:
        wait_for("both devices are measured", lambda: len(lines(r"Cluster: .* has room for")) >= 2, 120)
        wait_for("a split is chosen", lambda: lines(r"Cluster: about .* per word"), 30)
        said = wait_for("the job is answered", answered, 5 * 60)
    finally:
        print("\n".join(lines("Cluster")))
    print("  ", said[0][:120].replace("\n", " "))
finally:
    helper.kill()
screenshot("split")
print("PASS")
