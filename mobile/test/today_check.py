"""The day over all lists, with the phone's calendar: in the app, and on the home screen with
Crewbit closed. A task typed in one go, one ticked in the widget, and an event from the
calendar that is there without the app running. No AI model is involved."""
import datetime
import sys
import time

from phone import *

CALENDARS = "content://com.android.calendar/calendars"
SYNC = "?caller_is_syncadapter=true\\&account_name=test\\&account_type=LOCAL"


def tasks():
    app = next((a for a in saved("crewbit:apps") or [] if a["name"] == "Task tracker"), None)
    rows = ((saved(f"crewbit:app:{app['id']}") or {}).get("rows") or {}).get("tasks") if app else None
    return sorted((r["task"], r["due"], bool(r.get("completed") or r.get("done"))) for r in rows or [])


def calendar():
    """A calendar of its own; returns its id."""
    print(shell(f"content insert --uri {CALENDARS}{SYNC} --bind account_name:s:test --bind account_type:s:LOCAL --bind name:s:test --bind calendar_displayName:s:Test "
                "--bind calendar_access_level:i:700 --bind ownerAccount:s:test --bind visible:i:1 --bind sync_events:i:1").strip())
    found = re.search(r"_id=(\d+)", shell(f"content query --uri {CALENDARS} --projection _id"))
    return found.group(1) if found else fail("no calendar on the emulator")


def event(cal, title, start, end, all_day=False):
    # Nothing with a space: it goes through the phone's shell.
    print(shell(f"content insert --uri content://com.android.calendar/events --bind calendar_id:i:{cal} --bind title:s:{title} --bind dtstart:l:{start} --bind dtend:l:{end} "
                f"--bind allDay:i:{int(all_day)} --bind eventTimezone:s:{'UTC' if all_day else 'America/New_York'}").strip())


install(sys.argv[1])
clean_home()
close_app()
save({"crewbit:apps": []})
# West of Greenwich, where an all-day event read wrongly shows a day early.
shell("settings put global auto_time 0; settings put global auto_time_zone 0; service call alarm 3 s16 America/New_York")
today = datetime.date.fromisoformat(shell("date +%F").strip())
shell(f"date {today:%m%d}1000{today:%Y}.00")
noon = int(shell("date +%s").strip()) * 1000 + 2 * 3600_000
print("  phone:", shell("date").strip())
midnight = int(datetime.datetime(today.year, today.month, today.day, tzinfo=datetime.timezone.utc).timestamp() * 1000)
cal = calendar()
event(cal, "Lunch", noon, noon + 3600_000)
event(cal, "Holiday", midnight, midnight + 86_400_000, True)

launch()
tap(wait_for("the apps button", lambda: find(text="Your apps"), 60))
wait_for("the day, empty", lambda: find(text="Nothing due today."), 30)
assert not find(text="Lunch"), "the calendar shows without having been allowed"
tap(wait_for("the offer to show the calendar", lambda: find(text="Show my calendar here"), 10))
tap(wait_for("Android asks", lambda: find(text="Allow"), 20))
wait_for("the event", lambda: find(text="Lunch"), 30)
assert find(text="Holiday"), "the all-day event isn't on its day"
# Asked in the search box: answered from the calendar, without a model.
tap(find(text="Find anything you've kept"))
time.sleep(1)
for question, answer in (("what do i have today", "2 things today"), ("am i free today at 12:30pm", "Not free today")):
    shell("input keycombination 113 29; input keyevent 67")
    shell("input text '" + question.replace(" ", "%s") + "'")
    time.sleep(1)
    wait_for(f"“{answer}”", lambda: not find(text="-") and answer in shell("cat /sdcard/ui.xml"), 20)
screenshot("ask-day")
shell("input keycombination 113 29; input keyevent 67; input keyevent 4")
time.sleep(1)
wait_for("the box for tasks", lambda: find(text="Add a task"), 10)
for said in ("call mom at 11pm", "water plants"):
    tap(find(text="Add a task"))
    time.sleep(1)
    shell("input text '" + said.replace(" ", "%s") + "'; input keyevent 66")
    time.sleep(2)
wait_for("both in the app's storage", lambda: tasks() == [("Call mom", str(today), False), ("Water plants", str(today), False)], 20)
screenshot("today-app")

# A draft around the event, without a model; the times are kept once it is accepted.
def times():
    app = next(a for a in saved("crewbit:apps") if a["name"] == "Task tracker")
    rows = saved(f"crewbit:app:{app['id']}")["rows"]["tasks"]
    return {r["task"]: r.get("reminder") for r in rows}


tap(wait_for("the button to plan the day", lambda: find(text="Plan my day"), 20))
wait_for("a draft", lambda: find(text="Use this plan"), 30)
screenshot("day-draft")
assert not times()["Water plants"], "the draft changed the list before it was accepted"
tap(find(text="Use this plan"))
wait_for("the time in the list", lambda: times()["Water plants"], 20)
print("  planned:", times())
assert not "12:00" <= times()["Water plants"] < "13:00", "planned over lunch"
tap(wait_for("undo", lambda: find(text="Undo"), 20))
wait_for("no time again", lambda: not times()["Water plants"], 20)
tap(find(text="Close the draft"))
time.sleep(1)

tap(wait_for("the widget button", lambda: find(text="Add Today to home screen"), 20))
time.sleep(4)
wait_for("the home screen asks", lambda: find(text="Cancel"), 20)
tap(find(text="Add to home screen") or find(text="Add automatically") or find(text="Add") or fail("no button to place the widget"))
time.sleep(3)
shell("input keyevent KEYCODE_HOME")
wait_for("the widget with the day", lambda: find(text="Tick Water plants") or find(text="Tick Call mom"), 30)
screenshot("today-widget")
close_app()
ticked = "Call mom" if find(text="Tick Call mom") else "Water plants"
tap(find(text=f"Tick {ticked}"))
wait_for("it is ticked off", lambda: not find(text=f"Tick {ticked}"), 20)
still_home()
screenshot("today-ticked")

# Events added now, with Crewbit closed: in the widget at once, and one that begins in five
# minutes is announced although its ten minutes are partly gone.
assert not shell(f"pidof {PKG}").strip() or not find(text="Dentist")
for title, ahead in (("Dentist", 6 * 3600), ("Standup", 300)):
    begin = int(shell("date +%s").strip()) + ahead
    before = time.time()
    event(cal, title, begin * 1000, (begin + 1800) * 1000)
    wait_for(f"{title} in the widget", lambda: find(text=title), 45)
    print(f"  {title}: shown {time.time() - before:.0f}s after it was added", flush=True)
wait_for("the event is announced", lambda: "Standup" in shell("dumpsys notification --noredact"), 20)
screenshot("calendar-change")
print("  waiting for changes:", "CalendarJob" in shell("dumpsys jobscheduler " + PKG))

launch()
wait_for("it is ticked off in its list too", lambda: (ticked, str(today), True) in tasks(), 60)

# In the evening, with Crewbit closed: what is left, and one tap moves it to tomorrow.
close_app()
shell(f"date {today:%m%d}1959{today:%Y}.40")
wait_for("the evening notification", lambda: "left today" in shell("dumpsys notification --noredact"), 90)
shell("cmd statusbar expand-notifications")
time.sleep(3)
screenshot("evening")
# Folded up when there is another one, and sometimes both in one group. (The clock was moved
# on, and Android counts real time until it takes the one about the event away.)
for _ in range(3):
    if find(text="Move to tomorrow"):
        break
    arrow = find(text="Expand")
    if arrow:
        tap(arrow)
    time.sleep(3)
tap(wait_for("its button", lambda: find(text="Move to tomorrow"), 15))
time.sleep(3)
shell("cmd statusbar collapse")
launch()
tomorrow = str(today + datetime.timedelta(days=1))
wait_for("it is on tomorrow's list", lambda: any(t[1] == tomorrow and not t[2] for t in tasks()), 60)
shell("service call alarm 3 s16 UTC; settings put global auto_time 1")
print("PASS")
