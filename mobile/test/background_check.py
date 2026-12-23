"""Checks in an Android emulator that agents work with the phone locked and asleep.

Usage: background_check.py path/to/app.apk

1. A chat: sends a message, locks the phone, forces deep sleep, and expects the
   whole slow reply to arrive, be saved and be announced.
2. A routine: closes the app, keeps the phone asleep, and expects Android to
   start it, and one report to be announced at the set time.
3. The next day's report is planned, also after the phone restarts.

A stand-in AI service on this computer answers the app.
"""
import base64
import io
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from PIL import Image

PKG = "com.crewbit.app"
DB = f"/data/data/{PKG}/databases/RKStorage"
CHAT_SECONDS = 75
requests = []  # (time, last user message)


class FakeAI(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        content = body["messages"][-1]["content"]
        question = content if isinstance(content, str) else json.dumps(content)
        requests.append((time.time(), question))
        print(f"  service asked: {question[:80]!r}", flush=True)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        if "slowly" in question:
            parts, wait = [f"part{i} " for i in range(CHAT_SECONDS // 5)] + ["ENDOFREPLY"], 5
        elif "key points" in question:
            parts, wait = ["- COMBINED summary"], 2
        else:
            parts, wait = ["- Finding about ", question[:30]], 2
        try:
            for p in parts:
                time.sleep(wait)
                self.event({"choices": [{"index": 0, "delta": {"content": p}, "finish_reason": None}]})
            self.event({"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})
            self.wfile.write(b"data: [DONE]\n\n")
        except OSError as e:
            print("  the app hung up:", e, flush=True)

    def event(self, data):
        self.wfile.write(f"data: {json.dumps(data)}\n\n".encode())
        self.wfile.flush()


def adb(*args, binary=False):
    out = subprocess.run(["adb", *args], capture_output=True, timeout=120)
    return out.stdout if binary else (out.stdout + out.stderr).decode(errors="replace")


def shell(cmd):
    return adb("shell", cmd)


def screenshot(name):
    img = Image.open(io.BytesIO(adb("exec-out", "screencap", "-p", binary=True))).convert("RGB")
    out = io.BytesIO()
    img.resize((360, img.height * 360 // img.width)).save(out, "JPEG", quality=50)
    print(f"SHOT {name} {base64.b64encode(out.getvalue()).decode()}")


def fail(problem):
    print("FAIL:", problem)
    print(shell("dumpsys activity services " + PKG)[-2500:])
    print(shell("dumpsys alarm | grep -A6 -i " + PKG)[-2500:])
    print(shell("logcat -d -t 400 | grep -iE 'crewbit|ReactNativeJS|AndroidRuntime|HeadlessJs|ForegroundService'")[-5000:])
    screenshot("fail")
    sys.exit(1)


def wait_for(what, check, seconds):
    end = time.time() + seconds
    while time.time() < end:
        value = check()
        if value:
            print(f"OK: {what}", flush=True)
            return value
        time.sleep(2)
    fail(f"{what}: not within {seconds}s")


def pull_db():
    folder = tempfile.mkdtemp()
    for suffix in ("", "-wal", "-journal"):
        adb("pull", DB + suffix, f"{folder}/RKStorage{suffix}")
    return f"{folder}/RKStorage"


def saved(key):
    try:
        with sqlite3.connect(pull_db()) as db:
            row = db.execute("select value from catalystLocalStorage where key=?", (key,)).fetchone()
            return json.loads(row[0]) if row else None
    except sqlite3.Error:
        return None  # caught mid-write; asked again


def save(values):
    path = pull_db()
    db = sqlite3.connect(path)
    db.execute("pragma journal_mode=delete")
    for key, value in values.items():
        db.execute("insert or replace into catalystLocalStorage values (?, ?)", (key, json.dumps(value)))
    db.commit()
    db.close()
    owner = shell(f"stat -c %u:%g {DB}").strip()
    shell(f"rm -f {DB}-wal {DB}-shm {DB}-journal")
    adb("push", path, DB)
    shell(f"chown {owner} {DB}; chmod 660 {DB}; restorecon {DB}")


def launch():
    shell(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1")


def find(**want):
    """Centre of the first thing on screen whose attributes match, or None."""
    shell("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml")
    try:
        root = ET.fromstring(shell("cat /sdcard/ui.xml"))
    except ET.ParseError:
        return None
    for n in root.iter("node"):
        if all(n.get(k) == v for k, v in want.items()):
            left, top, right, bottom = map(int, re.findall(r"\d+", n.get("bounds")))
            return (left + right) // 2, (top + bottom) // 2
    return None


def tap(at):
    shell(f"input tap {at[0]} {at[1]}")


def notifications():
    return shell("dumpsys notification --noredact")


def announced(text):
    """The ready notification with this text (the "working" one is on another channel)."""
    return any("agents-ready" in block and text in block for block in notifications().split("NotificationRecord(")[1:])


def next_start():
    """Date the routine's pending alarm goes off, or None."""
    found = re.search(r"tag=\*walarm\*:expo\.modules\.backgroundagents\.RUN\s+type=\S+ origWhen=(\S+)", shell("dumpsys alarm"))
    return found and found.group(1)


def service_running():
    return "AgentService" in shell(f"dumpsys activity services {PKG}")


def sleep_phone():
    shell("input keyevent KEYCODE_SLEEP; dumpsys battery unplug")
    time.sleep(1)
    print("  phone:", shell("dumpsys deviceidle force-idle").strip(), "| screen:", shell("dumpsys power | grep mWakefulness=").strip(), flush=True)


def wake_phone():
    shell("dumpsys deviceidle unforce; dumpsys battery reset; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard")
    time.sleep(1)


threading.Thread(target=ThreadingHTTPServer(("0.0.0.0", 8099), FakeAI).serve_forever, daemon=True).start()
adb("root")
time.sleep(3)
adb("wait-for-device")
print(adb("install", "-r", sys.argv[1]).strip())
shell(f"pm grant {PKG} android.permission.POST_NOTIFICATIONS")
launch()
wait_for("the app opens", lambda: find(**{"class": "android.widget.EditText"}), 90)
time.sleep(3)
shell(f"am force-stop {PKG}")

# A routine whose report is due in 9 minutes; five of those are its head start.
now = int(shell("date +%s"))
hour, minute = map(int, shell("date +%H:%M").strip().split(":"))
due_minutes = (hour * 60 + minute + 9) % 1440
due = now - now % 60 + 9 * 60
tomorrow = shell(f"date -d @{due + 86400 - 300} +%Y-%m-%d").strip()
agent = {
    "id": "a", "name": "Tester", "emoji": "T", "color": "#3b82f6", "tagline": "", "systemPrompt": "Be brief.",
    "provider": "fake", "model": "fake", "effort": "low", "webSearch": False,
}
save({
    "crewbit:v1": {
        "agents": [agent],
        "crews": [{"id": "c", "name": "Test crew", "agentIds": ["a"], "mode": "relay", "rounds": 1}],
        "providers": [{"id": "fake", "name": "Fake", "kind": "openai-compatible", "baseUrl": "http://10.0.2.2:8099/v1", "apiKey": "x"}],
        "conversations": [], "activeId": None, "runMode": "direct",
        "routines": [{
            "id": "r", "name": "Test report", "topics": ["topic one", "topic two"], "crewId": "c",
            "minutes": due_minutes, "days": [0, 1, 2, 3, 4, 5, 6], "enabled": True, "updatedAt": now * 1000,
        }],
    },
    "crewbit:routine-runs": {"r": {"dueAt": 1, "startedAt": 1, "finishedAt": 2, "attempts": 1, "durationMs": 1000}},
})
launch()

print("== A chat with the phone locked")
box = wait_for("the message box", lambda: find(**{"class": "android.widget.EditText"}), 60)
if requests:
    fail("the routine started before its time")
tap(box)
time.sleep(2)
shell("input text answer%sslowly")
time.sleep(1)
tap(wait_for("the Send button", lambda: find(text="Send"), 20))
wait_for("the question reaches the AI service", lambda: requests, 30)
sleep_phone()
if not service_running():
    fail("the background service isn't running")
wait_for("the answer is announced while locked", lambda: announced("ENDOFREPLY") or announced("part0"), CHAT_SECONDS + 60)
wait_for("the whole answer is saved while locked", lambda: "ENDOFREPLY" in json.dumps(saved("crewbit:v1")), 20)
wait_for("the background service ends with the work", lambda: not service_running(), 20)

print("== A routine with the app closed")
wake_phone()
shell("input keyevent KEYCODE_HOME")
time.sleep(3)
for _ in range(5):
    shell(f"am kill {PKG}")
    time.sleep(2)
    if not shell(f"pidof {PKG}").strip():
        break
    # Still counted as recently used: end the process itself. Unlike a force stop, alarms stay.
    shell(f"kill -9 $(pidof {PKG})")
if shell(f"pidof {PKG}").strip():
    fail("couldn't close the app")
asked = len(requests)
sleep_phone()
left = due - int(shell("date +%s"))
print(f"  report due in {left}s")
if left < 310:
    fail("setup took too long to test the alarm")
wait_for("Android starts the routine by itself", lambda: len(requests) > asked, left)
print(f"  started {due - int(shell('date +%s'))}s before its time")
wait_for("both topics are looked up and combined", lambda: len(requests) >= asked + 3, 90)
wait_for("the report is saved", lambda: saved("crewbit:inbox"), 30)
wait_for("the background service ends with the work", lambda: not service_running(), 20)
if announced("Test report is ready"):
    fail("the report was announced before its time")
wait_for("the report is announced at its time", lambda: announced("Test report is ready"), due - int(shell("date +%s")) + 45)
late = int(shell("date +%s")) - due
print(f"  announced {late}s after its time")
if late < 0:
    fail("the report was announced before its time")
if len(requests) != asked + 3:
    fail(f"expected 3 requests for one report, got {len(requests) - asked}")

print("== Opening the app again")
wake_phone()
launch()
wait_for("the report is in the chats", lambda: "COMBINED summary" in json.dumps(saved("crewbit:v1")), 60)
wait_for("the inbox is empty", lambda: saved("crewbit:inbox") == [], 20)
tap(wait_for("the Routines tab", lambda: find(text="Routines"), 20))
time.sleep(2)
screenshot("routines")
tap(wait_for("the Open report button", lambda: find(text="Open report"), 20))
time.sleep(2)
screenshot("report")
if len(requests) != asked + 3:
    fail("the routine ran twice")

print("== The next report")
wait_for("the next report is planned for tomorrow", lambda: next_start() == tomorrow, 20)
# A restart clears all alarms, like a force stop does; then Android sends this message.
shell(f"am force-stop {PKG}")
if next_start():
    fail("the alarm should be gone after a force stop")
shell(f"am broadcast --include-stopped-packages -a android.intent.action.BOOT_COMPLETED -n {PKG}/expo.modules.backgroundagents.RoutineReceiver")
wait_for("the next report is planned again after a restart", lambda: next_start() == tomorrow, 20)
if len(requests) != asked + 3:
    fail("the restart ran the routine again")
print("PASS")
