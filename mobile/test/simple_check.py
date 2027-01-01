"""The simple version, as someone new would use it: one tap, a real download that survives
losing the internet, and then a question that gets an answer from the phone itself."""
import sys

from phone import *


def online(on):
    word = "enable" if on else "disable"
    shell(f"svc wifi {word}; svc data {word}")


adb("root")
time.sleep(3)
adb("wait-for-device")
shell("settings put global hide_error_dialogs 1")
print(adb("install", "-r", sys.argv[1]).strip())
shell(f"pm grant {PKG} android.permission.POST_NOTIFICATIONS")
print(shell("head -1 /proc/meminfo; df -h /data | tail -1"))
launch()
tap(wait_for("the first question", lambda: find(text="Keep it simple"), 90))
button = wait_for("the one button", lambda: find(text="Set it up"), 60)
time.sleep(4)
screenshot("start")
tap(find(text="Set it up"))
# Watched on the phone itself: a fast connection is done before the screen can be read.
MODELS = f"/data/data/{PKG}/files/models"
print(shell(f"for i in $(seq 600); do s=$(du -k {MODELS} 2>/dev/null | cut -f1); [ ${{s:-0}} -gt 40000 ] && break; sleep 0.1; done; svc wifi disable; svc data disable; echo cut off at $s KB"))
wait_for("it says so without internet", lambda: find(text="The internet is gone"), 120)
screenshot("lost")
size = lambda: int(shell(f"du -k {MODELS}").split()[0])
kept = size()
print(f"kept {kept // 1024} MB")
assert kept > 40000, "what had arrived is gone"
online(True)
wait_for("it goes on by itself", lambda: size() > kept, 120)
online(True)
wait_for("all set", lambda: find(text="All set!"), 900)
screenshot("done")
tap(find(text="Meet them"))
wait_for("the helpers", lambda: find(text="Who can help?"), 30)
time.sleep(2)
screenshot("home")
tap(find(text="Scribble") or find(text="Scribble. I write and fix texts"))
wait_for("something to tap", lambda: find(text="Write a kind message to cancel dinner"), 20)
time.sleep(1)
screenshot("empty")
tap(find(text="Write a kind message to cancel dinner"))


def answer():
    chats = (saved("crewbit:v1") or {}).get("conversations") or []
    last = chats[0]["messages"][-1] if chats and chats[0]["messages"] else {}
    return last.get("role") == "agent" and (last.get("text") or last.get("error")) and not service_running() and last


said = wait_for("an answer", answer, 400)
print("the answer:", said.get("text"), said.get("error"))
assert said.get("text") and not said.get("error"), "no answer"
time.sleep(2)
screenshot("answer")
shell("input keyevent 4")
wait_for("back among the helpers", lambda: find(text="Who can help?"), 20)
screenshot("earlier")

# It is all still there the next time, without setting up again.
close_app()
launch()
wait_for("no setup the second time", lambda: find(text="Who can help?"), 60)
crashes = shell("logcat -d -b crash")
assert PKG not in crashes, crashes[-3000:]
print("PASS")
