"""Opens an app an agent built, on an Android emulator, adds an entry and checks it is stored.

Usage: app_check.py path/to/app.apk
"""
import sys
import time

from phone import close_app, find, install, launch, saved, save, screenshot, shell, tap, wait_for

FIELDS = [{"name": "what", "type": "text"}, {"name": "amount", "type": "money"}, {"name": "date", "type": "date"}]
APP = {
    "id": "app_check",
    "name": "Spending",
    "icon": "💸",
    "tables": [{"name": "expenses", "fields": FIELDS}],
    "widgets": [{"kind": "total", "table": "expenses", "how": "count", "when": "all"}, {"kind": "list", "table": "expenses"}],
    "createdAt": 1,
    "updatedAt": 1,
}


def entries():
    return ((saved("crewbit:app:app_check") or {}).get("rows") or {}).get("expenses") or []


def open_app():
    tap(wait_for("the apps button", lambda: find(text="Your apps"), 60))
    tap(wait_for("the app in the list", lambda: find(text="Open Spending"), 30))
    return wait_for("the app's page", lambda: find(text="Add"), 40)


install(sys.argv[1])
close_app()
save({"crewbit:apps": [APP]})
launch()
tap(open_app())
wait_for("the form", lambda: find(text="Add to expenses"), 20)
time.sleep(2)
shell("input text Lunch")
time.sleep(1)
screenshot("typing")
shell("input keyevent KEYCODE_ENTER")
row = wait_for("the entry in the phone's storage", entries, 30)[0]
print(row)
assert row["what"] == "Lunch" and row["date"], "the entry isn't what was typed"

# A fresh start shows it again.
close_app()
launch()
open_app()
wait_for("the entry after a restart", lambda: find(text="Lunch") or find(text="Lunch Today"), 30)
screenshot("app")
print("PASS")
