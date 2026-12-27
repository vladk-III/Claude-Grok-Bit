"""The ready-made task tracker: added with one tap, put on the home screen, and used there
with Crewbit closed: an entry with all its fields, filters, and a change to the widget
itself by asking for it. No AI model is involved."""
import sys
import time

from phone import *

AGENT = {
    "id": "a", "name": "Tester", "emoji": "T", "color": "#3b82f6", "tagline": "", "systemPrompt": "Be brief.",
    "provider": "fake", "model": "fake", "effort": "low", "webSearch": False,
}


def tracker():
    return next((a for a in saved("crewbit:apps") or [] if a["name"] == "Task tracker"), None)


def tasks():
    return ((saved(f"crewbit:app:{tracker()['id']}") or {}).get("rows") or {}).get("tasks") or []


def press(*names):
    """Taps one after the other in the widget, paging down to what isn't in view."""
    for name in names:
        for _ in range(6):
            time.sleep(1)
            at = find(text=name)
            if at:
                break
            down = find(text="Further down the list")
            if down:
                tap(down)
        tap(at or wait_for(f"“{name}” in the widget", lambda: find(text=name), 15))


def type_in(field, text):
    press(field)
    press("Type…")
    wait_for("a box to type in", lambda: find(**{"class": "android.widget.EditText"}), 20)
    time.sleep(1)
    shell("input text " + text.replace(" ", "%s"))
    time.sleep(1)
    still_home()
    tap(wait_for("OK", lambda: find(text="OK"), 10))


def add(task, priority, minutes):
    press("Add to tasks")
    wait_for("the form", lambda: find(text="Priority") and find(text="Task"), 20)
    type_in("Task", task)
    press("Priority", priority, "Time", *minutes)
    screenshot("time")
    press("OK")
    wait_for("the form again", lambda: find(text="Save"), 20)
    screenshot("form")
    press("Save")
    wait_for(f"{task} in the list", lambda: find(text=task), 20)


install(sys.argv[1])
clean_home()
close_app()
save({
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
wait_for("the filter", lambda: find(text="Any"), 20)
screenshot("filter")
press("Priority", "High", "Show")
wait_for("only what fits", lambda: find(text="Dentist") and not find(text="Water plants"), 20)
screenshot("filtered")
press("Clear")
wait_for("all of them again", lambda: find(text="Dentist") and find(text="Water plants"), 20)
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
assert [f["name"] for f in tracker()["tables"][0]["fields"]] == ["task", "due", "priority", "completed", "time", "notes", "shop"]
assert sorted((r["task"], r["priority"], r["time"]) for r in tasks()) == [("Dentist", "High", 20), ("Water plants", "Low", 5)], tasks()
tap(wait_for("Done", lambda: find(text="Done"), 10))
wait_for("the widget", lambda: find(text="Dentist"), 30)
press("Dentist", "Shop")
wait_for("the new field in the widget", lambda: find(text="Type…"), 20)
screenshot("new-field")
still_home()
print("PASS")
