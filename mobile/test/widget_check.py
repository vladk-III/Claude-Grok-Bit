"""Puts an app built by the agents on the home screen and uses it there while Crewbit is
closed: ticks, adds, changes and deletes entries without leaving the home screen. Then
checks that the app stores all of it, once, and that "today" starts again."""
import sys
import time

from phone import PKG, clean_home, close_app, fill, find, form_open, install, launch, pin, save, saved, screenshot, shell, still_home, tap, wait_for

NOW = int(time.time() * 1000)
APP = {
    "id": "app_widget",
    "name": "Shopping",
    "icon": "🛒",
    "currency": "$",
    "tables": [{"name": "items", "fields": [{"name": "item", "type": "text"}, {"name": "price", "type": "money"}, {"name": "bought", "type": "yesno"}]}],
    "widgets": [{"kind": "total", "table": "items", "how": "sum", "field": "price", "when": "today"}, {"kind": "list", "table": "items"}],
    "createdAt": 1,
    "updatedAt": 1,
}
ROWS = [{"id": f"row_{name}", "at": NOW, "item": name, "price": price, "bought": False} for name, price in (("Bread", 3), ("Apples", 4.5))]


def items():
    rows = ((saved("crewbit:app:app_widget") or {}).get("rows") or {}).get("items") or []
    return sorted((r["item"], r["price"], r["bought"]) for r in rows)


def press(name, then, **want):
    """Taps something in the widget, and waits for what it should show."""
    tap(wait_for(f"“{name}” in the widget", lambda: find(text=name), 20))
    if then:
        wait_for(f"“{then}” after it", lambda: find(text=then, **want), 20)


def show_widget():
    """Home, and on to the page of the home screen that has the widget."""
    shell("input keyevent KEYCODE_HOME")
    time.sleep(2)
    if not find(text="Shopping"):
        shell("input swipe 900 1000 100 1000 200")
        time.sleep(1)


install(sys.argv[1])
clean_home()
close_app()
save({"crewbit:apps": [APP], "crewbit:app:app_widget": {"rows": {"items": ROWS}, "kept": {}}})
launch()
tap(wait_for("the apps button", lambda: find(text="Your apps"), 60))
wait_for("the apps", lambda: find(text="Find anything you've kept"), 30)
for _ in range(8):  # below the day, which is long when there are events
    if find(text="Open Shopping"):
        break
    shell("input swipe 500 1700 500 1100 500")
    time.sleep(1)
tap(wait_for("the app in the list", lambda: find(text="Open Shopping"), 10))
pin()
shell("input keyevent KEYCODE_HOME")
wait_for("the widget with today's total", lambda: find(text="Shopping") and find(text="$7.50"), 30)
time.sleep(1)
screenshot("widget")

close_app()
press("Tick Bread", "Untick Bread")
still_home()
screenshot("ticked")

# Adding: a form over the home screen, with the phone's keyboard.
press("Add to items", None)
form_open("Add to items")
tap(find(text="Save"))
wait_for("nothing to save yet", lambda: find(text="Fill in something first."), 10)
fill("Item", "Milk")
fill("Price ($)", "2.4")
screenshot("type")
still_home()
tap(find(text="Save"))
wait_for("the new entry in the list", lambda: find(text="Milk") and find(text="$9.90"), 20)
still_home()
screenshot("added")

# Changing one, and deleting another.
press("Apples", None)
form_open("Change Apples")
screenshot("entry")
fill("Price ($)", "6")
tap(find(text="Save"))
wait_for("the new price", lambda: find(text="$6.00") and not find(text="Cancel"), 20)
press("Bread", None)
form_open("Change Bread")
tap(find(text="Delete"))
tap(wait_for("it asks first", lambda: find(text="Really delete?"), 10))
wait_for("the list without it", lambda: find(text="Apples") and not find(text="Bread"), 20)
# Nothing happens where there's nothing to press.
tap(find(text="Price today") or find(text="Shopping"))
time.sleep(2)
screenshot("changed")
still_home()
assert items() == [("Apples", 4.5, False), ("Bread", 3, False)], "the app was running after all"

press("Shopping", None)
wait_for("the app, from its name", lambda: find(text="Add to home screen"), 60)
wait_for("all of it in the app's storage", lambda: items() == [("Apples", 6, False), ("Milk", 2.4, False)], 30)
screenshot("widget-app")

# The next day, nobody has opened the app.
close_app()
show_widget()
wait_for("the same after the app stored it", lambda: find(text="Milk") and find(text="$8.40"), 20)
assert not find(text="Bread")
shell(f"settings put global auto_time 0; date @{int(time.time()) + 86400}")
wait_for("today's total starting again", lambda: find(text="$0.00"), 60)
screenshot("next-day")

# Opened from a widget, closed by Android, then opened from its icon: no form this time.
shell(f"am force-stop {PKG}")
shell(f"am start -W -a android.intent.action.VIEW -d 'crewbit://app/app_widget?add=1' {PKG}")
wait_for("the form from a fresh start", lambda: find(text="Add to items"), 60)
shell("input keyevent KEYCODE_HOME")
close_app()
launch()
wait_for("the start screen", lambda: find(text="Your apps"), 60)
time.sleep(3)
assert not find(text="Add to items"), "the old widget tap opened the form again"

# With a chart, where the widget has room for it.
close_app()
save({"crewbit:apps": [{**APP, "widgets": [APP["widgets"][0], {"kind": "chart", "table": "items", "how": "sum", "field": "price", "by": "day"}, APP["widgets"][1]], "updatedAt": 2}]})
launch()
wait_for("the start screen", lambda: find(text="Your apps"), 60)
time.sleep(5)
show_widget()
time.sleep(3)
screenshot("chart")
wait_for("the chart's days", lambda: find(text=time.strftime("%a", time.localtime(time.time() + 86400))) or find(text=time.strftime("%a")), 20)
print("PASS")
