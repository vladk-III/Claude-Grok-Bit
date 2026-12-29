"""Syncing with a computer: the emulated phone joins a stand-in for Crewbit Helper on this machine by
typing its code. Tasks and changes go both ways, and what each side did while apart is kept."""
import json
import subprocess
import sys
import time

from phone import *


def rows():
    app = next((a for a in saved("crewbit:apps") or [] if a["name"] == "Task tracker"), None)
    return ((saved(f"crewbit:app:{app['id']}") or {}).get("rows") or {}).get(app["tables"][0]["name"], []) if app else []


def open_computer():
    p = subprocess.Popen(["npx", "tsx", "mobile/test/sync_device.mts", "serve"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    return p, json.loads(p.stdout.readline())["typed"]


def tell(command):
    pc.stdin.write(command + "\n")
    pc.stdin.flush()
    answer = json.loads(pc.stdout.readline())
    if "error" in answer or answer.get("state") != "ok":
        print(f"  the computer, asked to {command}:", json.dumps(answer)[:500], flush=True)
    return answer


def both_sides():
    """What each has, for finding out why something didn't arrive."""
    print("  the phone has", json.dumps(rows())[:1500])
    print("  the computer has", json.dumps(tell("show"))[:2500])
    files = f"/data/data/{PKG}/files/sync"
    print("  the phone's notes", shell(f"ls -la {files}; cat {files}/crewbit_3Async.json | sed 's/\"code\":\"[^\"]*\"//'")[:3500])
    print("  the phone reaches the computer:", shell("echo | nc -w 3 10.0.2.2 50055 && echo yes || echo no").strip())
    tap(find(text="Settings"))
    time.sleep(3)
    screenshot("sync-fail")


def there():
    return [r.get("task") for a in tell("show").get("apps", []) for t in a["rows"].values() for r in t]


pc, code = open_computer()
install(sys.argv[1])
clean_home()
close_app()  # running, it would write back an earlier check's apps
save({"crewbit:apps": []})
launch()
tap(wait_for("the settings tab", lambda: find(text="Settings"), 60))
box = wait_for("the code box", lambda: find(text="Or type the code shown there"), 30)
screenshot("sync-setup")
tap(box)
time.sleep(1)
write(code)
shell("input keyevent 66")
time.sleep(1)
tap(wait_for("the button", lambda: find(text="Connect"), 10))
# A code that was typed doesn't have the computer's name.
wait_for("it is in step", lambda: "In step with your computer" in shell("uiautomator dump /sdcard/ui.xml; cat /sdcard/ui.xml"), 40)
screenshot("sync-on")

# A task made on the phone, through the box that needs no agent.
close_app()
tap_tile()
time.sleep(2)
write("call the bank tomorrow, water the plants")
tap(wait_for("sort it out", lambda: find(text="Sort it out"), 10))
wait_for("two tasks on the phone", lambda: len(rows()) == 2, 60)
tap(wait_for("done", lambda: find(text="Done"), 10))
launch()
wait_for("they reach the computer", lambda: sorted(filter(None, there())) == ["Call the bank", "Water the plants"], 60)

# And back, with the app closed when it was changed there.
close_app()
tell("tick Water the plants")
tell("add Buy oat milk")
launch()


def arrived():
    now = rows()
    return any(r["task"] == "Buy oat milk" for r in now) and any(r["task"] == "Water the plants" and r.get("doneAt") for r in now)


for _ in range(30):
    if arrived():
        break
    time.sleep(2)
else:
    both_sides()
    fail("the computer's changes didn't reach the phone")
print("OK: the computer's changes reach the phone", flush=True)
tap(wait_for("the settings again", lambda: find(text="Settings"), 30))
time.sleep(3)
screenshot("sync-done")
pc.kill()
print("PASS: the phone and the computer stay in step")
