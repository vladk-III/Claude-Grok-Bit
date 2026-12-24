"""Checks in an Android emulator that agents find the user's own messages.

Usage: connect_check.py path/to/app.apk

A stand-in AI service on this computer answers for an agent without tools of its
own, so the app looks things up. Each question must reach it with the right text:
1. A text message, found by the contact's name.
2. A chat app's notification, seen by the listener.
3. Email: the encrypted connection to a real mail server works (it turns away the made-up account).
"""
import json
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from phone import *

requests = []


class FakeAI(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        requests.append(self.rfile.read(int(self.headers["Content-Length"])).decode())
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        self.wfile.write(b'data: {"choices":[{"index":0,"delta":{"content":"DONE"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')


threading.Thread(target=ThreadingHTTPServer(("0.0.0.0", 8099), FakeAI).serve_forever, daemon=True).start()
install(sys.argv[1])
shell(f"am force-stop {PKG}")
for permission in ("READ_SMS", "READ_CONTACTS"):
    print(shell(f"pm grant {PKG} android.permission.{permission}"))

print("== A contact")
shell("content insert --uri content://com.android.contacts/raw_contacts --bind account_type:n: --bind account_name:n:")
contact = re.findall(r"_id=(\d+)", shell("content query --uri content://com.android.contacts/raw_contacts --projection _id"))[-1]
data = f"content insert --uri content://com.android.contacts/data --bind raw_contact_id:i:{contact}"
shell(f"{data} --bind mimetype:s:vnd.android.cursor.item/name --bind data1:s:Mum")
shell(f"{data} --bind mimetype:s:vnd.android.cursor.item/phone_v2 --bind data1:s:'(555) 010-7788'")

print("== Connecting chat apps from Settings")
agent = {
    "id": "a", "name": "Tester", "emoji": "T", "color": "#3b82f6", "tagline": "", "systemPrompt": "Be brief.",
    "provider": "fake", "model": "fake", "effort": "low", "webSearch": True, "connectors": ["texts", "messages", "gmail"],
}
save({
    "crewbit:v1": {
        "agents": [agent],
        "crews": [{"id": "c", "name": "Test crew", "agentIds": ["a"], "mode": "relay", "rounds": 1}],
        "providers": [{"id": "fake", "name": "Fake", "kind": "openai-compatible", "baseUrl": "http://10.0.2.2:8099/v1", "apiKey": "x", "supportsTools": False}],
        "conversations": [], "activeId": None, "runMode": "direct", "routines": [],
    },
    "crewbit:mail-account": {"address": "nobody@example.com", "password": "wrong", "imapHost": "imap.gmail.com", "smtpHost": ""},
})


def scroll_to(text):
    for _ in range(30):
        at = find(text=text)
        if at and at[1] < 2500:  # lower down, a tap could land on the tabs
            return at
        shell("input swipe 500 1900 500 900 500")
        time.sleep(1)
    fail(f"{text!r} isn't on this screen")


launch()
tap(wait_for("the Settings tab", lambda: find(text="Settings"), 90))
time.sleep(2)
tap(scroll_to("Connect chat apps"))
wait_for("the phone's own setting opens", lambda: "com.android.settings" in shell("dumpsys activity activities | grep -i resumed"), 20)
screenshot("phone-setting")
shell(f"cmd notification allow_listener {PKG}/expo.modules.chatmessages.ChatListener")
wait_for("Android starts the chat listener", lambda: "ChatListener" in shell(f"dumpsys activity services {PKG}"), 30)

print("== A text and a chat message arrive")
adb("emu", "sms", "send", "+15550107788", "Dinner is at six on Friday")
wait_for("the text arrives", lambda: "Dinner is at six" in shell("content query --uri content://sms --projection address:body"), 30)
# Not as root: Android drops notifications from there.
print(shell("su shell cmd notification post -S messaging --conversation 'Ski trip' --message 'Alex Reed:The cabin is booked' --message 'Alex Reed:Your code is 123456' ski ski"))
time.sleep(3)
problems = []


def ask(question, expected, seconds=60):
    """Asks in a fresh start of the app and waits for the expected text in what the AI gets."""
    shell(f"am force-stop {PKG}")
    before = len(requests)
    launch()
    box = wait_for("the message box", lambda: find(**{"class": "android.widget.EditText"}), 60)
    time.sleep(2)
    tap(box)
    time.sleep(2)
    shell("input text '" + question.replace(" ", "%s") + "'")
    time.sleep(1)
    tap(wait_for("the Send button", lambda: find(text="Send"), 20))
    wait_for("the agent gets an answer to work with", lambda: len(requests) > before, seconds)
    time.sleep(2)
    got = requests[before]
    if expected not in got:
        print(got[:4000])
        problems.append(f"{question!r}: {expected!r} isn't in what the AI got")
    print(f"{'OK' if expected in got else 'NOT OK'}: {question!r} looks for {expected!r}", flush=True)
    return got


# Seen by the listener before the app is closed and opened again: the phone's own Messages app, and another chat.
KEPT = f"cat /data/data/{PKG}/no_backup/chat-messages.db*"
for what, words in (("the Messages app's notification", "Dinner is at six"), ("the group chat", "cabin is booked")):
    for _ in range(15):
        if words in shell(KEPT):
            print(f"OK: {what} is kept", flush=True)
            break
        time.sleep(2)
    else:
        problems.append(f"{what} wasn't kept")
        print(notifications()[:6000])

ask("Did Mom text me about dinner", "Mum: Dinner is at six on Friday")
got = ask("What did Alex say", "The cabin is booked")
if "123456" in got:
    problems.append("a one-time code was kept")
ask("Any new emails", "accept the password")

print("== What Settings shows")
shell(f"am force-stop {PKG}")  # the keyboard covers the tabs
launch()
tap(wait_for("the Settings tab", lambda: find(text="Settings"), 60))
time.sleep(2)
for i in range(5):
    shell("input swipe 500 1800 500 500 300")
    time.sleep(1.5)
    screenshot(f"settings{i}")
if problems:
    fail("; ".join(problems))
print("ALL OK")
