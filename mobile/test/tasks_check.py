"""The ready-made task tracker: added with one tap, put on the home screen, and used there
with Crewbit closed: entries on a form with all fields, filters, and a change to the widget
itself by asking for it. No AI model is involved."""
import re
import sys
import time
import xml.etree.ElementTree as ET

from phone import *

AGENT = {
    "id": "a", "name": "Tester", "emoji": "T", "color": "#3b82f6", "tagline": "", "systemPrompt": "Be brief.",
    "provider": "fake", "model": "fake", "effort": "low", "webSearch": False,
}


def tracker():
    return next((a for a in saved("crewbit:apps") or [] if a["name"] == "Task tracker"), None)


def tasks():
    return ((saved(f"crewbit:app:{tracker()['id']}") or {}).get("rows") or {}).get("tasks") or []


def press(name):
    tap(wait_for(f"“{name}” in the widget", lambda: find(text=name), 20))


def add(task, priority, minutes):
    press("Add to tasks")
    form_open("Add to tasks")
    screenshot("form-new")
    fill("Task", task)
    fill("Time", minutes)
    # Out of the way of the rest.
    shell("input keyevent KEYCODE_BACK")
    time.sleep(1)
    tap(reach(priority))
    time.sleep(1)
    screenshot("form")
    still_home()
    tap(reach("Save"))
    wait_for(f"{task} in the list", lambda: find(text=task) and not find(text="Cancel"), 20)


def edges():
    """Where the widget is: left, top, right, bottom."""
    shell("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml")
    for n in ET.fromstring(shell("cat /sdcard/ui.xml")).iter("node"):
        if "AppWidgetHostView" in n.get("class") and any(x.get("text") == "Task tracker" for x in n.iter("node")):
            return tuple(map(int, re.findall(r"\d+", n.get("bounds"))))
    return None


def pull(x, y, to_x, to_y):
    """A finger's drag, step by step."""
    steps = [f"input motionevent DOWN {x} {y}", "sleep 0.3"]
    steps += [f"input motionevent MOVE {x + (to_x - x) * i // 12} {y + (to_y - y) * i // 12}" for i in range(1, 13)]
    shell("; ".join([*steps, "sleep 0.5", f"input motionevent UP {to_x} {to_y}"]))
    time.sleep(2)


def bigger():
    """Held for a moment, a widget gets handles to pull it bigger: its text grows with it."""
    apart = lambda: abs(find(text="Dentist")[1] - find(text="Water plants")[1])
    before = apart()
    left, top, right, bottom = wait_for("the widget's place", edges, 20)
    # The first time, the home screen shows a tip that takes the touch.
    for _ in range(3):
        # On an empty part, so that nothing is tapped.
        shell(f"input swipe {(left + right) // 2} {bottom - 150} {(left + right) // 2} {bottom - 150} 1500")
        time.sleep(1)
        pull(right, (top + bottom) // 2, 1425, (top + bottom) // 2)
        shell("input keyevent KEYCODE_BACK")
        time.sleep(3)
        if edges()[2] > right:
            break
    screenshot("bigger")
    print("  the widget was", (left, top, right, bottom), "and is", edges(), "with lines", before, "then", apart(), "apart", flush=True)
    assert apart() > before * 1.2, "the text didn't grow"
    press("Dentist")
    form_open("Change Dentist")


install(sys.argv[1])
clean_home()
close_app()
save({
    "crewbit:apps": [],
    "crewbit:v1": {
        "agents": [AGENT], "crews": [{"id": "c", "name": "Test crew", "agentIds": ["a"], "mode": "relay", "rounds": 1}],
        "providers": [{"id": "fake", "name": "Fake", "kind": "openai-compatible", "baseUrl": "http://10.0.2.2:9/v1", "apiKey": "x", "onDevice": True, "supportsTools": False}],
        "conversations": [], "activeId": None, "runMode": "direct", "routines": [],
    },
})
launch()
tap(wait_for("the apps button", lambda: find(text="Your apps"), 60))
wait_for("the ready-made apps", lambda: find(text="Task tracker") or find(text="✅ Task tracker"), 30)
screenshot("ready")
tap(find(text="Task tracker") or find(text="✅ Task tracker"))
wait_for("the tracker, open", lambda: find(text="Add to home screen"), 30)
time.sleep(2)
screenshot("app")
pin()
shell("input keyevent KEYCODE_HOME")
wait_for("the widget", lambda: find(text="Add to tasks"), 30)

close_app()
add("Dentist", "High", "20")
add("Water plants", "Low", "5")
screenshot("list")
still_home()

press("Filter tasks")
form_open("Filter tasks")
tap(reach("High"))
time.sleep(1)
screenshot("filter")
tap(find(text="Show"))
wait_for("only what fits", lambda: find(text="Dentist") and not find(text="Water plants") and not find(text="Cancel"), 20)
screenshot("filtered")
press("Clear")
wait_for("all of them again", lambda: find(text="Dentist") and find(text="Water plants"), 20)
still_home()

# Several things changed at once, with a day picked and one taken away.
press("Water plants")
form_open("Change Water plants")
screenshot("change")
tap(reach("Tomorrow"))
time.sleep(1)
tap(reach("Medium"))
time.sleep(1)
tap(reach("Save"))
wait_for("the list again", lambda: find(text="Water plants") and not find(text="Cancel"), 20)
still_home()

# The widget itself is changed from its own box.
tap(find(text="Talk to your agent"))
wait_for("the box", lambda: find(text="With Tester"), 60)
time.sleep(3)
for no in ("Not now", "Don’t allow", "Don't allow"):
    if find(text=no):
        tap(find(text=no))
        time.sleep(2)
tap(wait_for("the box to type in", lambda: find(**{"class": "android.widget.EditText"}), 30))
time.sleep(1)
for i, word in enumerate("add a field for the shop".split(" ")):
    shell("input text " + ("%s" if i else "") + word)
    time.sleep(0.4)
tap(wait_for("Send", lambda: find(text="Send"), 20))
wait_for("the change", lambda: find(text="I changed Task tracker: added shop. Your entries are still there."), 30)
screenshot("changed")
assert [f["name"] for f in tracker()["tables"][0]["fields"]] == ["task", "due", "reminder", "repeat", "priority", "completed", "time", "notes", "shop"]
assert sorted((r["task"], r["priority"], r["time"]) for r in tasks()) == [("Dentist", "High", 20), ("Water plants", "Medium", 5)], tasks()
days = {r["task"]: r["due"] for r in tasks()}
assert days["Water plants"] > days["Dentist"], days
tap(wait_for("Done", lambda: find(text="Done"), 10))
wait_for("the widget", lambda: find(text="Dentist"), 30)
press("Dentist")
form_open("Change Dentist")
reach("Shop")
screenshot("new-field")
still_home()
shell("input keyevent KEYCODE_BACK")
wait_for("the widget again", lambda: not find(text="Cancel") and find(text="Dentist"), 20)
bigger()
shell("input keyevent KEYCODE_BACK")
wait_for("the widget once more", lambda: not find(text="Cancel") and find(text="Dentist"), 20)

# Reminded with Crewbit closed, and ticked off on the reminder: as it repeats, it comes back.
shell("settings put global auto_time 0; date $(date +%m%d)1757")
press("Dentist")
form_open("Change Dentist")
tap(reach("6:00 PM"))
time.sleep(1)
tap(reach("Weekly"))
time.sleep(1)
screenshot("reminder-form")
tap(reach("Save"))
wait_for("the widget with the time", lambda: not find(text="Cancel") and find(text="Dentist"), 20)
screenshot("reminder-set")
close_app()
rung = lambda: [b for b in notifications().split("NotificationRecord(")[1:] if "channel=reminders" in b and "Dentist" in b]
assert not rung(), "reminded too early"
wait_for("the reminder", rung, 240)
shell("cmd statusbar expand-notifications")
time.sleep(3)
screenshot("reminder")
if not find(text="Done"):
    tap(find(text="Dentist"))
    fail("no Done button on the reminder")
tap(find(text="Done"))
time.sleep(3)
shell("cmd statusbar collapse")
time.sleep(2)
screenshot("repeated")
assert not rung(), "the reminder is still there"
still_home()
launch()
wait_for("it is stored, and back next week", lambda: sorted((r["repeat"], r["completed"]) for r in tasks() if r["task"] == "Dentist") == [("Weekly", False), ("Weekly", True)], 60)
first, second = sorted(r["due"] for r in tasks() if r["task"] == "Dentist")
print("  due", first, "then", second)
print("PASS")
