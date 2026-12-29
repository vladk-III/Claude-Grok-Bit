"""Tasks from texts that really arrive on the emulated phone, also with Crewbit closed, and
birthdays from its contacts. No AI model here, so what is found waits for the user's yes."""
import datetime
import sys
import time

from phone import *

RAW = "content://com.android.contacts/raw_contacts"
DATA = "content://com.android.contacts/data"


def tasks():
    app = next((a for a in saved("crewbit:apps") or [] if a["name"] == "Task tracker"), None)
    rows = ((saved(f"crewbit:app:{app['id']}") or {}).get("rows") or {}).get("tasks") if app else None
    return sorted((r["task"], r.get("due")) for r in rows or [])


def people():
    app = next((a for a in saved("crewbit:apps") or [] if a["name"] == "People"), None)
    rows = ((saved(f"crewbit:app:{app['id']}") or {}).get("rows") or {}).get("people") if app else None
    return sorted((r["name"], r.get("birthday")) for r in rows or [])


def found():
    return [(f["title"], f["state"]) for f in (saved("crewbit:incoming") or {}).get("found", [])]


def text(number, words):
    print("  text:", adb("emu", "sms", "send", number, words).strip())


def contact(name, day):
    shell(f"content insert --uri {RAW} --bind account_type:n: --bind account_name:n:")
    raw = re.findall(r"_id=(\d+)", shell(f"content query --uri {RAW} --projection _id"))[-1]
    for kind, more in (("name", f"--bind data1:s:{name}"), ("contact_event", f"--bind data1:s:{day} --bind data2:i:3")):
        print("  contact:", shell(f"content insert --uri {DATA} --bind raw_contact_id:i:{raw} --bind mimetype:s:vnd.android.cursor.item/{kind} {more}").strip() or "ok")


install(sys.argv[1])
clean_home()
close_app()
save({"crewbit:apps": []})
for permission in ("READ_SMS", "READ_CONTACTS", "POST_NOTIFICATIONS"):
    shell(f"pm grant {PKG} android.permission.{permission}")
shell("settings put global auto_time 0")
today = datetime.date.fromisoformat(shell("date +%F").strip())
shell(f"date {today:%m%d}0915{today:%Y}.00")
tomorrow = str(today + datetime.timedelta(days=1))
contact("Sarah", f"1990-{today:%m-%d}")
contact("Tom", f"--{today + datetime.timedelta(days=5):%m-%d}")
text("5550101", "Hey! Can you pick up the cake tomorrow?")
text("5550101", "Your verification code is 448213")
time.sleep(5)

launch()
tap(wait_for("the settings tab", lambda: find(text="Settings"), 60))
for _ in range(6):
    if find(text="Tasks from your messages", **{"class": "android.widget.Switch"}):
        break
    shell("input swipe 700 2000 700 1000 400")
    time.sleep(1)
tap(find(text="Tasks from your messages", **{"class": "android.widget.Switch"}) or fail("no switch for it"))
wait_for("the request is found, the code isn't", lambda: found() == [("Pick up the cake", "waiting")], 60)
screenshot("messages-settings")
assert not tasks(), "it was added without asking"
tap(wait_for("the apps button", lambda: find(text="Chat"), 10))
tap(wait_for("the apps", lambda: find(text="Your apps"), 20))
wait_for("it waits in Today", lambda: find(text="From your messages"), 30)
screenshot("messages-today")
tap(find(text="Add") or fail("no button to add it"))
wait_for("on the list, with its day", lambda: tasks() == [("Pick up the cake", tomorrow)], 20)

# With Crewbit closed: another text, and the time it looks.
close_app()
text("5550102", "Please call the bank by Friday")
time.sleep(3)
print("  next look:", next_start())
shell(f"date {today:%m%d}1059{today:%Y}.45")
wait_for("a notification with Crewbit closed", lambda: "in your messages" in notifications() and "Call the bank" in notifications(), 120)
screenshot("messages-closed")

# Birthdays: from the contacts, and in Today.
launch()
tap(wait_for("the apps again", lambda: find(text="Your apps"), 60))
for _ in range(8):
    if find(text="🎂 People") or find(text="People"):
        break
    shell("input swipe 700 2200 700 900 400")
    time.sleep(1)
tap(find(text="🎂 People") or find(text="People") or fail("no ready-made list of people"))
tap(wait_for("the button for the contacts", lambda: find(text="Add birthdays from my contacts"), 30))
wait_for("both birthdays", lambda: people() == [("Sarah", f"1990-{today:%m-%d}"), ("Tom", f"1904-{today + datetime.timedelta(days=5):%m-%d}")], 30)
time.sleep(2)
screenshot("people")
tap(find(text="All apps") or fail("no way back"))
time.sleep(2)
for _ in range(5):
    if find(text="Sarah’s birthday"):
        break
    shell("input swipe 700 1000 700 2000 400")
    time.sleep(1)
wait_for("the birthday in Today", lambda: find(text="Sarah’s birthday") and find(text="Tom’s birthday"), 20)
screenshot("birthdays-today")
shell("settings put global auto_time 1")
print("PASS: tasks from texts, and birthdays from the contacts")
