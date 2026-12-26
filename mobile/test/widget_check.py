"""Puts an app built by the agents on the home screen and uses it there while Crewbit is
closed: ticks, adds, changes and deletes entries without leaving the home screen. Then
checks that the app stores all of it, once, and that "today" starts again."""
import sys
import time

from phone import PKG, close_app, fail, find, install, launch, save, saved, screenshot, shell, tap, wait_for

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


def still_home():
    """Nothing done in a widget may open the app."""
    top = shell("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'")
    assert "MainActivity" not in top, f"the app was opened: {top}"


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
    if not find(text="Shopping"):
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
wait_for("the widget with today's total", lambda: find(text="Shopping") and find(text="$7.50"), 30)
time.sleep(1)
screenshot("widget")

close_app()
press("Tick Bread", "Untick Bread")
still_home()
screenshot("ticked")

# Adding: the text with the phone's keyboard, over the home screen; the rest in the widget.
press("Add to items", "Type…")
tap(find(text="Type…"))
wait_for("a box to type in", lambda: find(**{"class": "android.widget.EditText"}), 20)
time.sleep(1)
shell("input text Milk")
time.sleep(1)
still_home()
screenshot("type")
tap(wait_for("OK", lambda: find(text="OK"), 10))
wait_for("the price is asked next", lambda: find(text="Price"), 20)
for key in "2.4":
    tap(wait_for(f"the key {key}", lambda: find(text=key), 10))
    time.sleep(1)
wait_for("the price typed", lambda: find(text="2.4") or find(text="Price: 2.4"), 20)
screenshot("keys")
press("Save", "$9.90" if find(text="$7.50") else None)
wait_for("the new entry in the list", lambda: find(text="Milk"), 20)
still_home()
screenshot("added")

# Changing one, and deleting another.
press("Apples", "Delete")
screenshot("entry")
press("Price", "Save")
tap(wait_for("the key 6", lambda: find(text="6"), 10))
time.sleep(1)
press("Save", "$6.00")
press("Back", "Untick Bread")
press("Bread", "Delete")
press("Delete", "Keep")
press("Delete", "Tick Apples")
assert not find(text="Bread"), "Bread is still there"
# Nothing happens where there's nothing to press.
tap(find(text="Price today") or find(text="Shopping"))
time.sleep(2)
screenshot("changed")
still_home()
assert items() == [("Apples", 4.5, False), ("Bread", 3, False)], "the app was running after all"

press("Shopping", None)
wait_for("the app, from its name", lambda: find(text="Your apps") or find(text="Back"), 60)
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
print("PASS")
