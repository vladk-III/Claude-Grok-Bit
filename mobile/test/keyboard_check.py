"""Taps the message box in an Android emulator and checks the keyboard stays open.

Usage: keyboard_check.py path/to/app.apk
Writes keyboard.png, the screen with the keyboard up (or after it closed).
"""
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = "com.crewbit.app"


def adb(*args, binary=False):
    out = subprocess.run(["adb", *args], capture_output=True, timeout=120).stdout
    return out if binary else out.decode(errors="replace")


def shell(cmd):
    return adb("shell", cmd)


def message_box():
    """Text and bounds (left, top, right, bottom) of the message box, or None."""
    shell("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml")
    try:
        root = ET.fromstring(shell("cat /sdcard/ui.xml"))
    except ET.ParseError:
        return None
    for n in root.iter("node"):
        if n.get("package") == PKG and n.get("class") == "android.widget.EditText":
            return n.get("text"), [int(v) for v in re.findall(r"\d+", n.get("bounds"))]
    return None


def keyboard_open():
    return "mInputShown=true" in shell("dumpsys input_method")


def keyboard_top():
    """Top edge of the keyboard in pixels, from the window insets."""
    m = re.search(r"type=ime[^\n]*?frame=\[\d+,(\d+)\]", shell("dumpsys window"))
    return int(m.group(1)) if m else None


def finish(problem=None):
    with open("keyboard.png", "wb") as f:
        f.write(adb("exec-out", "screencap", "-p", binary=True))
    if problem:
        print("FAIL:", problem)
        sys.exit(1)
    print("PASS")


print(adb("install", "-r", sys.argv[1]).strip())
shell("settings put secure show_ime_with_hard_keyboard 1")
shell(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1")

box = None
for _ in range(30):
    box = message_box()
    if box:
        break
    time.sleep(2)
if not box:
    finish("the message box never appeared")

for attempt in (1, 2):
    left, top, right, bottom = message_box()[1]
    print(f"Tap {attempt}: box at {left},{top}-{right},{bottom}")
    shell(f"input tap {(left + right) // 2} {(top + bottom) // 2}")
    start, seen = time.time(), []
    while time.time() - start < 10:
        seen.append((round(time.time() - start, 1), keyboard_open()))
        time.sleep(0.2)
    changes = [s for i, s in enumerate(seen) if i == 0 or s[1] != seen[i - 1][1]]
    print("Keyboard open over time (seconds, open):", changes)
    if not any(o for _, o in seen):
        finish("the keyboard never opened")
    if not all(o for t, o in seen if t > 4):
        finish("the keyboard opened and then closed by itself")
    shell(f"input text hello{attempt}")
    time.sleep(1)
    text, (_, _, _, bottom) = message_box()
    ime = keyboard_top()
    print(f"Typed text: {text!r}; box ends at {bottom}, keyboard starts at {ime}")
    if f"hello{attempt}" not in text:
        finish("typed text didn't reach the message box")
    if ime and bottom > ime:
        finish("the keyboard covers the message box")
    if attempt == 1:
        shell("input keyevent KEYCODE_BACK")  # close it, then open it again
        time.sleep(2)
finish()
