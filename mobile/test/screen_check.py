"""A screenshot shared to Thingkin while it is closed: its text is read on the phone, an agent
says what matters, and the task is on the list with Undo. An online agent gets the text only
after a yes; one on the user's own network (here a stand-in on this computer) right away."""
import json
import sys
import tempfile
import threading
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from PIL import ImageDraw, ImageFont

from phone import *

requests = []


class FakeAI(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        requests.append(json.dumps(body["messages"]))
        print("  service asked:", requests[-1][-300:], flush=True)
        text = "ADD 1 | task: Send the signed lease to Sam | day: tomorrow | time: 3pm\nADD 2 | title: Dinner at Luigi's | day: Friday | start: 7pm\n"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for choice in ({"delta": {"content": text}, "finish_reason": None}, {"delta": {}, "finish_reason": "stop"}):
            self.wfile.write(f"data: {json.dumps({'choices': [{'index': 0, **choice}]})}\n\n".encode())
        self.wfile.write(b"data: [DONE]\n\n")


threading.Thread(target=ThreadingHTTPServer(("0.0.0.0", 8098), FakeAI).serve_forever, daemon=True).start()

with zipfile.ZipFile(sys.argv[1]) as z:
    manifest = z.read("AndroidManifest.xml")
for name in ("TransportBackendDiscovery",):
    assert name.encode("utf-16-le") not in manifest and name.encode() not in manifest, "the text reader could report to Google"

assert "android.permission.WRITE_CALENDAR".encode("utf-16-le") in manifest or b"android.permission.WRITE_CALENDAR" in manifest, "events can't be added to the calendar"


def tasks():
    app = next((a for a in saved("crewbit:apps") or [] if a["name"] == "Task tracker"), None)
    rows = ((saved(f"crewbit:app:{app['id']}") or {}).get("rows") or {}).get("tasks") if app else None
    return [(r["task"], r["due"], r.get("reminder")) for r in rows or []]


install(sys.argv[1])
clean_home()
close_app()


def agent_at(url):
    save({
        "crewbit:apps": [],
        "crewbit:v1": {
            "agents": [{"id": "a", "name": "Tester", "emoji": "T", "color": "#3b82f6", "tagline": "", "systemPrompt": "Be brief.", "provider": "fake", "model": "fake", "effort": "low", "webSearch": False}],
            "crews": [], "providers": [{"id": "fake", "name": "Fake", "kind": "openai-compatible", "baseUrl": url, "apiKey": "x", "supportsTools": False}],
            "conversations": [], "activeId": None, "runMode": "direct", "routines": [],
        },
    })


picture = Image.new("RGB", (1080, 1600), "white")
draw = ImageDraw.Draw(picture)
for i, line in enumerate(["Sam", "Can you send me the signed", "lease tomorrow by 3pm?", "And dinner on Friday at 7pm", "at Luigi's?"]):
    draw.text((60, 200 + i * 130), line, fill="black", font=ImageFont.load_default(size=64))
file = tempfile.mktemp(suffix=".png")
picture.save(file)
adb("push", file, "/sdcard/Pictures/shot.png")
shell("content call --uri content://media/ --method scan_file --arg /storage/emulated/0/Pictures/shot.png")
found = wait_for("the picture in the gallery", lambda: re.search(r"_id=(\d+)", shell("content query --uri content://media/external/images/media --projection _id --where \"_display_name='shot.png'\"")), 30)
print(shell("cmd package query-activities --brief -a android.intent.action.SEND -t image/png | grep -i crewbit").strip())
uri = f"content://media/external/images/media/{found.group(1)}"


def share(uri=uri, kind="image/png"):
    # Not as root, as adb runs here: Android lets root hand nothing over to an app.
    print(shell(f"su shell am start -a android.intent.action.SEND -t {kind} -d {uri} --grant-read-uri-permission -n {PKG}/expo.modules.homewidgets.ScreenActivity").strip())


agent_at("https://ai.example.com/v1")
share()
wait_for("the question which agent may read it", lambda: find(text="Tester"), 60)
screenshot("screen-ask")
tap(find(text="None of them"))
wait_for("the lines with a day, to tap", lambda: find(text="lease tomorrow by 3pm?"), 30)
assert not tasks(), "something was added without a tap"
screenshot("screen-without")
tap(find(text="Done"))
time.sleep(2)

close_app()
agent_at("http://10.0.2.2:8098/v1")
share()
wait_for("what was added", lambda: find(text="Send the signed lease to Sam"), 60)
screenshot("screen-added")
assert "signed" in requests[0] and "Luigi" in requests[0], "the text in the picture wasn't read"
tomorrow = shell(f"date -d @{int(shell('date +%s')) + 86400} +%Y-%m-%d").strip()
assert tasks() == [("Send the signed lease to Sam", tomorrow, "15:00")], tasks()
assert find(text="Add to calendar"), "the appointment isn't offered"
tap(wait_for("Undo", lambda: find(text="Undo"), 10))
wait_for("the task is gone again", lambda: tasks() == [], 20)
tap(find(text="Done"))
time.sleep(2)
close_app()

# The same as a scanned letter: two pages in a PDF. All of it is kept, and what matters is added.
second = Image.new("RGB", (1080, 1600), "white")
ImageDraw.Draw(second).text((60, 200), "Pets are allowed", fill="black", font=ImageFont.load_default(size=64))
file = tempfile.mktemp(suffix=".pdf")
picture.save(file, save_all=True, append_images=[second])
adb("push", file, "/sdcard/Download/letter.pdf")
shell("content call --uri content://media/ --method scan_file --arg /storage/emulated/0/Download/letter.pdf")
found = wait_for("the letter in the downloads", lambda: re.search(r"_id=(\d+)", shell("content query --uri content://media/external/file --projection _id --where \"_display_name='letter.pdf'\"")), 30)
requests.clear()
share(f"content://media/external/file/{found.group(1)}", "application/pdf")
wait_for("what was added from the letter", lambda: find(text="Send the signed lease to Sam"), 90)
screenshot("pdf-added")
assert "Pets are allowed" in requests[0] and "Luigi" in requests[0], "not every page was read"
assert tasks() == [("Send the signed lease to Sam", tomorrow, "15:00")], tasks()
notes = next(a for a in saved("crewbit:apps") if a["name"] == "Notes")
assert "Pets are allowed" in saved(f"crewbit:app:{notes['id']}")["rows"][notes["tables"][0]["name"]][0]["note"], "the letter isn't in the notes"
print("PASS")
