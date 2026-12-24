"""Puts an app built by the agents on the home screen, ticks an entry there while
Crewbit is closed, and checks that the app stores it and that "today" starts again."""
import sys
import time

from phone import PKG, close_app, fail, find, install, launch, save, saved, screenshot, shell, tap, wait_for

NOW = int(time.time() * 1000)
APP = {
    "id": "app_widget",
    "name": "Shopping",
    "icon": "🛒",
    "tables": [{"name": "items", "fields": [{"name": "item", "type": "text"}, {"name": "price", "type": "money"}, {"name": "bought", "type": "yesno"}]}],
    "widgets": [{"kind": "total", "table": "items", "how": "sum", "field": "price", "when": "today"}, {"kind": "list", "table": "items"}],
    "createdAt": 1,
    "updatedAt": 1,
}
ROWS = [{"id": f"row_{name}", "at": NOW, "item": name, "price": price, "bought": False} for name, price in (("Bread", 3), ("Apples", 4.5))]


def bought(name):
    rows = ((saved("crewbit:app:app_widget") or {}).get("rows") or {}).get("items") or []
    return any(r["item"] == name and r["bought"] for r in rows)


def pin():
    tap(wait_for("the widget button", lambda: find(text="Add to home screen"), 40))
    time.sleep(4)
    wait_for("the home screen asks", lambda: find(text="Cancel"), 20)
    screenshot("pin")
    button = find(text="Add to home screen") or find(text="Add automatically") or find(text="Add")
    if not button:
        fail("no button to place the widget")
    tap(button)
    time.sleep(3)


def show_widget():
    """Home, and on to the page of the home screen that has the widget."""
    shell("input keyevent KEYCODE_HOME")
    time.sleep(2)
    if not find(text="🛒 Shopping"):
        shell("input swipe 900 1000 100 1000 200")
        time.sleep(1)


install(sys.argv[1])
close_app()
save({"crewbit:apps": [APP], "crewbit:app:app_widget": {"rows": {"items": ROWS}, "kept": {}}})
launch()
tap(wait_for("the apps button", lambda: find(text="Your apps"), 60))
tap(wait_for("the app in the list", lambda: find(text="Open Shopping"), 30))
pin()
shell("input keyevent KEYCODE_HOME")
wait_for("the widget with today's total", lambda: find(text="🛒 Shopping") and find(text="7.50"), 30)
time.sleep(1)
screenshot("widget")

close_app()
tap(wait_for("a box to tick", lambda: find(text="Tick Bread"), 20))
wait_for("the tick, with the app closed", lambda: find(text="Untick Bread"), 20)
screenshot("ticked")
tap(find(text="Add to Shopping"))
wait_for("the form, straight from the widget", lambda: find(text="Add to items"), 60)
screenshot("widget-add")
wait_for("the tick in the app's storage", lambda: bought("Bread"), 20)
assert not bought("Apples"), "ticked the wrong entry"

# The next day, nobody has opened the app.
close_app()
show_widget()
wait_for("the tick after the app stored it", lambda: find(text="Untick Bread"), 20)
shell(f"settings put global auto_time 0; date @{int(time.time()) + 86400}")
wait_for("today's total starting again", lambda: find(text="0.00"), 60)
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
print("PASS")
