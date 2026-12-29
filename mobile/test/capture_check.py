"""What's on the user's mind, from anywhere on the phone: the box opens over another app from
the quick-settings tile's intent and Crewbit's shortcut, sorts what is typed without any AI
model, and the app finds it again, times the work and counts it in the week."""
import sys
import time

from phone import *


def rows(name):
    app = next((a for a in saved("crewbit:apps") or [] if a["name"] == name), None)
    return ((saved(f"crewbit:app:{app['id']}") or {}).get("rows") or {}).get(app["tables"][0]["name"], []) if app else []


def write(text):
    shell("input text '" + text.replace(" ", "%s") + "'")
    time.sleep(1)


install(sys.argv[1])
clean_home()
save({"crewbit:apps": []})
launch()
wait_for("Crewbit", lambda: find(text="Your apps"), 60)
assert "Brain dump" in shell("dumpsys shortcut"), "no shortcut on Crewbit's icon"
close_app()

# The real tile: added, then tapped with Crewbit closed.
tile = f"{PKG}/expo.modules.homewidgets.DumpTile"
shell(f"cmd statusbar add-tile {tile}")
time.sleep(3)
shell(f"cmd statusbar click-tile {tile}")
box = wait_for("the box", lambda: find(text="What's on your mind?"), 60)
time.sleep(2)
write("call mom tomorrow, dentist friday 3pm, pay the rent, water the plants")
screenshot("dump")
tap(wait_for("the button", lambda: find(text="Sort it out"), 10))
wait_for("what was added", lambda: find(text="Undo"), 60)
time.sleep(2)
screenshot("dump-sorted")
wait_for("the tasks are stored", lambda: sorted(r["task"] for r in rows("Task tracker")) == ["Call mom", "Pay the rent", "Water the plants"], 20)
assert find(text="Add to calendar"), "the appointment isn't offered for the calendar"

# Something that is no task is kept as a note.
tap(wait_for("another go", lambda: find(text="Something else"), 10))
time.sleep(2)
tap(wait_for("the empty box", lambda: find(**{"class": "android.widget.EditText"}), 10))
write("tomatoes might like the sunny corner")
tap(find(text="Sort it out"))
wait_for("the note", lambda: [r["note"] for r in rows("Notes")] == ["tomatoes might like the sunny corner"], 60)
tap(find(text="Done"))
time.sleep(2)
assert not find(text="What's on your mind?"), "the box stayed open"

launch()
tap(wait_for("the apps button", lambda: find(text="Your apps"), 60))
tap(wait_for("the search box", lambda: find(text="Find anything you've kept"), 30))
time.sleep(1)
write("tomat")
wait_for("the note is found", lambda: find(text="Note: Tomatoes might like the sunny corner"), 20)
screenshot("find")
shell("input keyevent 4")
time.sleep(1)
if not find(text="What now?"):
    launch()
    time.sleep(2)
tap(wait_for("what now", lambda: find(text="What now?"), 20))
wait_for("a suggestion", lambda: find(text="Another one"), 20)
time.sleep(1)
screenshot("what-now")
tap(find(text="Start"))
wait_for("the clock", lambda: find(text="Just started"), 20)
time.sleep(100)
wait_for("it counts", lambda: find(text="1 min") or find(text="2 min"), 40)
screenshot("focus")
tap(find(text="Done"))
wait_for("the task is done", lambda: any(r.get("completed") and r.get("doneAt") for r in rows("Task tracker")), 20)
wait_for("the time is kept", lambda: rows("Focus log") and rows("Focus log")[0]["minutes"] >= 1, 20)
time.sleep(1)
tap(wait_for("my week", lambda: find(text="My week"), 20))
wait_for("the week", lambda: find(text="1 task done in 7 days"), 20)
time.sleep(1)
screenshot("week")
print("PASS")
