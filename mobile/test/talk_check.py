"""Talks to an agent from a home-screen widget while Thingkin is closed: a task is added,
what's missing is asked for, a button's task adds more, and the app is never opened.
A stand-in AI service on this computer answers."""
import json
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
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        requests.append(json.dumps(body["messages"]))
        print("  service asked:", requests[-1][-160:], flush=True)
        text = "1. Buy paint\n2. Move the sofa\n3. Paint the wall\n"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        time.sleep(2)
        for choice in ({"delta": {"content": text}, "finish_reason": None}, {"delta": {}, "finish_reason": "stop"}):
            self.wfile.write(f"data: {json.dumps({'choices': [{'index': 0, **choice}]})}\n\n".encode())
        self.wfile.write(b"data: [DONE]\n\n")


threading.Thread(target=ThreadingHTTPServer(("0.0.0.0", 8099), FakeAI).serve_forever, daemon=True).start()

APP = {
    "id": "app_talk", "name": "Chores", "icon": "✅",
    "tables": [{"name": "tasks", "fields": [{"name": "task", "type": "text"}, {"name": "due", "type": "date"}, {"name": "done", "type": "yesno"}]}],
    "widgets": [{"kind": "list", "table": "tasks"}],
    "help": {"buttons": [{"id": "btn_job", "name": "Plan a job", "ask": "Break the job into small steps and add each step.", "first": "What's the job?", "gives": "entries"}]},
    "createdAt": 1, "updatedAt": 1,
}
AGENT = {
    "id": "a", "name": "Tester", "emoji": "T", "color": "#3b82f6", "tagline": "", "systemPrompt": "Be brief.",
    "provider": "fake", "model": "fake", "effort": "low", "webSearch": False,
}


def tasks():
    rows = ((saved("crewbit:app:app_talk") or {}).get("rows") or {}).get("tasks") or []
    return [(r["task"], r["due"]) for r in rows]


def quiet():
    """This phone has nobody to speak to it: say no to the microphone if it's asked for."""
    for no in ("Not now", "Don’t allow", "Don't allow"):
        at = find(text=no)
        if at:
            screenshot("voice")
            tap(at)
            time.sleep(2)


def bursts(where):
    """How often letters get lost when a whole sentence arrives at once, as no person types. Only counted."""
    text, lost = "the quick brown fox jumps", 0
    tap(wait_for(f"the box, {where}", lambda: find(**{"class": "android.widget.EditText"}), 30))
    time.sleep(2)
    for _ in range(6):
        shell("input text " + text.replace(" ", "%s"))
        time.sleep(2)
        lost += not find(text=text)
        shell("input keycombination 113 29; input keyevent 67")
        time.sleep(1)
    print(f"  typed in one burst, {where}: letters lost {lost} of 6 times", flush=True)


def say(text):
    tap(wait_for("the box to type in", lambda: find(**{"class": "android.widget.EditText"}), 30))
    time.sleep(1)
    # Word by word, about as fast as people type; not one letter may be lost.
    for i, word in enumerate(text.split(" ")):
        shell("input text " + ("%s" if i else "") + word.replace("'", "\\'"))
        time.sleep(0.4)
    wait_for(f"“{text}” in the box, whole", lambda: find(text=text), 10)
    screenshot("typed")
    tap(wait_for("Send", lambda: find(text="Send"), 20))


install(sys.argv[1])
clean_home()
close_app()
save({
    "crewbit:apps": [APP],
    "crewbit:app:app_talk": {"rows": {"tasks": []}, "kept": {}},
    "crewbit:v1": {
        "agents": [AGENT], "crews": [{"id": "c", "name": "Test crew", "agentIds": ["a"], "mode": "relay", "rounds": 1}],
        "providers": [{"id": "fake", "name": "Fake", "kind": "openai-compatible", "baseUrl": "http://10.0.2.2:8099/v1", "apiKey": "x", "onDevice": True, "supportsTools": False}],
        "conversations": [], "activeId": None, "runMode": "direct", "routines": [],
    },
})
launch()
tap(wait_for("the Today tab", lambda: find(text="Today"), 60))
tap(wait_for("the app in the list", lambda: find(text="Open Chores"), 30))
tap(wait_for("Edit", lambda: find(text="Edit"), 30))
wait_for("the setup", lambda: find(text="Things in this app"), 20)
screenshot("setup")
tap(find(text="Change the button Plan a job"))
wait_for("the button's own page", lambda: find(text="Save button"), 20)
screenshot("button")
tap(wait_for("Cancel", lambda: find(text="Cancel"), 20))
tap(wait_for("Close", lambda: find(text="Close"), 20))
pin()
shell("input keyevent KEYCODE_HOME")
wait_for("the widget with its microphone", lambda: find(text="Talk to your Thing"), 30)
screenshot("widget")

close_app()
tap(find(text="Talk to your Thing"))
wait_for("the box, with the agent", lambda: find(text="With Tester"), 60)
time.sleep(3)
quiet()
still_home()
bursts("over the home screen")
say("Remind me to call the dentist")
wait_for("a question about what's missing", lambda: find(text="Added Call the dentist. When is it due?"), 20)
screenshot("question")
tap(find(text="Tomorrow"))
wait_for("what was added", lambda: find(text="Added Call the dentist.\nDue: tomorrow") or find(text="Added Call the dentist. Due: tomorrow"), 20)
screenshot("added")
still_home()
tomorrow = shell(f"date -d @{int(shell('date +%s')) + 86400} +%Y-%m-%d").strip()
assert tasks() == [("Call the dentist", tomorrow)], tasks()
assert not requests, "this needed no AI"
tap(wait_for("Done", lambda: find(text="Done"), 10))
wait_for("the task in the widget", lambda: find(text="Call the dentist") and find(text="Talk to your Thing"), 30)
screenshot("after")

tap(wait_for("the button", lambda: find(text="Plan a job"), 20))
wait_for("its question", lambda: find(text="What's the job?"), 60)
say("Paint the room")
wait_for("the steps", lambda: len(tasks()) == 4, 40)
time.sleep(2)
screenshot("task")
assert "Paint the room" in requests[0]
# The way back leaves the box, and nothing else opens.
shell("input keyevent KEYCODE_BACK")
wait_for("the steps in the widget", lambda: find(text="Buy paint"), 30)
still_home()
screenshot("done")

# Closed while the agent works: it finishes all the same.
tap(find(text="Plan a job"))
wait_for("its question again", lambda: find(text="What's the job?"), 40)
tap(find(text="Skip"))
time.sleep(0.5)
shell("input keyevent KEYCODE_BACK")
wait_for("the work ends", lambda: len(requests) == 2, 30)
time.sleep(4)
assert len(tasks()) == 4, "the same steps were added twice"

# Thingkin itself still opens, with everything in it.
launch()
tap(wait_for("the Work tab", lambda: find(text="Work"), 60))
bursts("on the board")
tap(wait_for("a new chat", lambda: find(text="New chat"), 20))
bursts("in a chat")
print("PASS")
