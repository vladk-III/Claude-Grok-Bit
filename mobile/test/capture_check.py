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
# A question about the user's own numbers, answered in the same box.
clear = "input keycombination 113 29; input keyevent 67"
shell(clear)
write("how many tasks do I have open")
wait_for("the answer", lambda: not find(text="-") and "tasks open" in shell("cat /sdcard/ui.xml").replace("tasks do I have open", ""), 20)
screenshot("ask")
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

# A spreadsheet from the phone's downloads becomes an app.
shell("printf 'Date,Shop,Amount\\n12/27/2026,Rewe,$12.50\\n12/28/2026,Aldi,$3\\n' > /sdcard/Download/household_costs.csv")
shell("am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/household_costs.csv")
for _ in range(12):
    if find(text="Make one from a spreadsheet"):
        break
    shell("input swipe 500 1700 500 900 400")
    time.sleep(1)
tap(find(text="Make one from a spreadsheet"))
time.sleep(4)
screenshot("pick-file")
if not find(text="household_costs.csv"):
    tap(wait_for("the picker's menu", lambda: find(text="Show roots"), 20))
    time.sleep(2)
    tap(wait_for("the downloads", lambda: find(text="Downloads"), 10))
tap(wait_for("the file", lambda: find(text="household_costs.csv"), 20))
wait_for("its rows are stored", lambda: [(r["date"], r["shop"], r["amount"]) for r in rows("Household costs")] == [("2026-12-27", "Rewe", 12.5), ("2026-12-28", "Aldi", 3)], 30)
time.sleep(3)
screenshot("from-sheet")
print("PASS")
