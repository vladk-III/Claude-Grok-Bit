"""Taps the message box in an Android emulator and checks the keyboard stays open.

Usage: keyboard_check.py path/to/app.apk
Prints small screenshots into the log as base64 JPEGs.
"""
import base64
import io
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

from PIL import Image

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


def keyboard_top():
    """Top edge in pixels of the keyboard on screen, or None when it isn't showing."""
    for line in shell("dumpsys window | grep type=ime").splitlines():
        m = re.search(r"frame=\[\d+,(\d+)\]", line)
        if m and int(m.group(1)) > 0 and "visible=true" in line:
            return int(m.group(1))
    return None


def keyboard_state():
    """(open, raw): open is None when the system's answer has no keyboard window to read."""
    raw = shell("dumpsys window | grep type=ime").strip()
    states = re.findall(r"type=ime.*?visible=(true|false)", raw)
    if not states:
        return None, raw
    return any(
        "visible=true" in line and (m := re.search(r"frame=\[\d+,(\d+)\]", line)) and int(m.group(1)) > 0
        for line in raw.splitlines()
    ), raw


def screenshot(name):
    img = Image.open(io.BytesIO(adb("exec-out", "screencap", "-p", binary=True))).convert("RGB")
    out = io.BytesIO()
    img.resize((360, img.height * 360 // img.width)).save(out, "JPEG", quality=50)
    print(f"SHOT {name} {base64.b64encode(out.getvalue()).decode()}")


def finish(problem=None):
    screenshot("end")
    if problem:
        print("FAIL:", problem)
        sys.exit(1)
    print("PASS")


def find(label):
    """Middle of the thing on screen with this text or description, or None."""
    shell("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml")
    try:
        root = ET.fromstring(shell("cat /sdcard/ui.xml"))
    except ET.ParseError:
        return None
    for n in root.iter("node"):
        if label in (n.get("content-desc"), n.get("text")):
            left, top, right, bottom = [int(v) for v in re.findall(r"\d+", n.get("bounds"))]
            return (left + right) // 2, (top + bottom) // 2
    return None


def press(label):
    at = find(label)
    if not at:
        finish(f"there is no button {label!r}")
    shell(f"input tap {at[0]} {at[1]}")
    time.sleep(3)


print(adb("install", "-r", sys.argv[1]).strip())
shell("settings put secure show_ime_with_hard_keyboard 1")
shell(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1")

box = None
for _ in range(30):
    # Asked at the first start.
    everything = find("Show me everything")
    if everything:
        shell(f"input tap {everything[0]} {everything[1]}")
    work = find("Work")
    if work:
        shell(f"input tap {work[0]} {work[1]}")
        time.sleep(1)
    box = message_box()
    if box:
        break
    time.sleep(2)
if not box:
    finish("the message box never appeared")

for attempt in (1, 2, 3):
    # Twice in a chat, then in the box on the board.
    if attempt == 1:
        press("New chat")
    if attempt == 3:
        shell("input keyevent KEYCODE_BACK")
        time.sleep(1)
        press("Back")
    left, top, right, bottom = message_box()[1]
    print(f"Tap {attempt}: box at {left},{top}-{right},{bottom}")
    shell(f"input tap {(left + right) // 2} {(top + bottom) // 2}")
    start, seen = time.time(), []
    while time.time() - start < 15:
        is_open, raw = keyboard_state()
        now = round(time.time() - start, 1)
        if is_open is None:
            # No reading is not the same as closed; say so rather than guess.
            print(f"No keyboard reading at {now}s: {raw!r}")
        else:
            if not is_open and any(o for _, o in seen):
                print(f"Closed at {now}s: {raw!r}")
            seen.append((now, is_open))
        time.sleep(0.2)
    changes = [s for i, s in enumerate(seen) if i == 0 or s[1] != seen[i - 1][1]]
    print("Keyboard open over time (seconds, open):", changes)
    print(shell("dumpsys input_method | grep mInputShown").strip(), shell("dumpsys window | grep type=ime").strip())
    screenshot(f"tap{attempt}")
    if not any(o for _, o in seen):
        finish("the keyboard never opened")
    opened = [o for _, o in seen]
    if not all(opened[opened.index(True):]):
        finish("the keyboard opened and then closed by itself")
    shell(f"input text hello{attempt}")
    time.sleep(1)
    text, (_, _, _, bottom) = message_box()
    ime = keyboard_top()
    print(f"Typed text: {text!r}; box ends at {bottom}, keyboard starts at {ime}")
    if f"hello{attempt}" not in text:
        finish("typed text didn't reach the message box")
    if not ime:
        finish("the keyboard closed while typing")
    if bottom > ime:
        finish("the keyboard covers the message box")
    if attempt == 1:
        shell("input keyevent KEYCODE_BACK")  # close it, then open it again
        time.sleep(2)


# The buttons inside the box: pictures and speaking.
shell("input keyevent KEYCODE_BACK")
time.sleep(1)
press("New chat")
left, top, right, bottom = message_box()[1]
shell(f"input tap {(left + right) // 2} {(top + bottom) // 2}")
time.sleep(3)
press("Add a picture")
screenshot("add")
is_open, _ = keyboard_state()
print("Keyboard still open after +:", is_open)
if not find("Take a photo"):
    finish("+ doesn't offer to take a photo")
press("Choose a picture")
screenshot("gallery")
shell("input keyevent KEYCODE_BACK")
time.sleep(2)
if not message_box():
    finish("the app didn't come back from the gallery")
if find("Speak your message"):
    press("Speak your message")
    screenshot("voice")
    asked = [w for w in ("Use it online", "Get the language", "Stop listening", "While using the app") if find(w)]
    print("After tapping the microphone:", asked)
    if not asked:
        finish("the microphone button does nothing")
else:
    print("This emulator has no speech recognition, so there is no microphone button.")
if not shell(f"pidof {PKG}").strip():
    finish("the app crashed")
finish()
