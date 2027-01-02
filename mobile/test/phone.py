"""What the emulator checks share: driving the phone and reading the app's data."""
import base64
import io
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET

from PIL import Image

PKG = os.environ.get("CREWBIT_PACKAGE") or "com.crewbit.app"
DB = f"/data/data/{PKG}/databases/RKStorage"


def adb(*args, binary=False):
    out = subprocess.run(["adb", *args], capture_output=True, timeout=120)
    return out.stdout if binary else (out.stdout + out.stderr).decode(errors="replace")


def shell(cmd):
    return adb("shell", cmd)


def screenshot(name):
    img = Image.open(io.BytesIO(adb("exec-out", "screencap", "-p", binary=True))).convert("RGB")
    out = io.BytesIO()
    img.resize((360, img.height * 360 // img.width)).save(out, "JPEG", quality=50)
    print(f"SHOT {name} {base64.b64encode(out.getvalue()).decode()}")


def fail(problem):
    print("FAIL:", problem)
    print("now", shell("date; uptime; pidof " + PKG + "; dumpsys package " + PKG + " | grep -E 'stopped=|lastUpdate'; dumpsys deviceidle get deep").strip())
    alarms = shell("dumpsys alarm")
    print("alarms:", len(alarms), "characters,", alarms.count(PKG), "times Thingkin")
    print(shell("dumpsys activity services " + PKG)[-2500:])
    print(shell("dumpsys alarm | grep -A6 -i " + PKG)[-2500:])
    print(shell("logcat -d -t 5000 | grep -iE 'crewbit|ReactNativeJS|AndroidRuntime|HeadlessJs|ForegroundService|Cluster|llama'")[-5000:])
    screenshot("fail")
    sys.exit(1)


def wait_for(what, check, seconds):
    end = time.time() + seconds
    while time.time() < end:
        value = check()
        if value:
            print(f"OK: {what}", flush=True)
            return value
        time.sleep(2)
    fail(f"{what}: not within {seconds}s")


def write(text):
    """Word by word, about as fast as people type. In one burst, a text box can lose letters."""
    for i, word in enumerate(text.split(" ")):
        shell("input text '" + ("%s" if i else "") + word + "'")
        time.sleep(0.4)
    time.sleep(1)


def pull_db():
    folder = tempfile.mkdtemp()
    for suffix in ("", "-wal", "-journal"):
        adb("pull", DB + suffix, f"{folder}/RKStorage{suffix}")
    return f"{folder}/RKStorage"


def saved(key, raw=False):
    try:
        with sqlite3.connect(pull_db()) as db:
            row = db.execute("select value from catalystLocalStorage where key=?", (key,)).fetchone()
            return (row[0] if raw else json.loads(row[0])) if row else None
    except sqlite3.Error:
        return None  # caught mid-write; asked again


def save(values, raw=False):
    path = pull_db()
    db = sqlite3.connect(path)
    db.execute("pragma journal_mode=delete")
    for key, value in values.items():
        db.execute("insert or replace into catalystLocalStorage values (?, ?)", (key, value if raw else json.dumps(value)))
    db.commit()
    db.close()
    owner = shell(f"stat -c %u:%g {DB}").strip()
    shell(f"rm -f {DB}-wal {DB}-shm {DB}-journal")
    adb("push", path, DB)
    shell(f"chown {owner} {DB}; chmod 660 {DB}; restorecon {DB}")


def launch():
    shell(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1")


def find(**want):
    """Centre of the first thing on screen whose attributes match, or None. An icon's name counts as its text."""
    shell("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml")
    try:
        root = ET.fromstring(shell("cat /sdcard/ui.xml"))
    except ET.ParseError:
        return None
    for n in root.iter("node"):
        if all(v in (n.get(k), n.get("content-desc") if k == "text" else None) for k, v in want.items()):
            left, top, right, bottom = map(int, re.findall(r"\d+", n.get("bounds")))
            return (left + right) // 2, (top + bottom) // 2
    return None


def scroll_to(*texts, tries=12, up=False):
    """Scrolls until one of the texts can be tapped: not under the tabs, nor at the very top."""
    for _ in range(tries):
        at = next(filter(None, (find(text=x) for x in texts)), None)
        if at and 350 < at[1] < 2770:
            return at
        shell("input swipe 500 900 500 1700 400" if up else "input swipe 500 1700 500 900 400")
        time.sleep(1)
    fail(f"“{texts[0]}” is nowhere to tap")


def tap(at):
    shell(f"input tap {at[0]} {at[1]}")


def tap_tile():
    """The quick-settings tile, with Thingkin closed. Tapped again like a person would; says how often it took."""
    tile = f"{PKG}/expo.modules.homewidgets.DumpTile"
    shell("logcat -c")
    shell(f"cmd statusbar add-tile {tile}")
    time.sleep(3)
    for n in (1, 2, 3):
        if n == 3:
            shell(f"cmd statusbar remove-tile {tile}")
            time.sleep(2)
            shell(f"cmd statusbar add-tile {tile}")
            time.sleep(3)
        shell(f"cmd statusbar click-tile {tile}")
        for _ in range(8):
            if find(text="What's on your mind?"):
                print(f"OK: the box, at tap {n} on the tile", flush=True)
                return
            time.sleep(1)
        print(f"  tap {n} on the tile did nothing:", shell("logcat -d | grep -iE 'tile|BackgroundActivity|Background activity|DumpTile' | tail -25"), flush=True)
    fail("the tile doesn't open the box")


def notifications():
    return shell("dumpsys notification --noredact")


def announced(text):
    """The ready notification with this text (the "working" one is on another channel)."""
    return any("agents-ready" in block and text in block for block in notifications().split("NotificationRecord(")[1:])


def next_start():
    """Date the routine's pending alarm goes off, or None."""
    found = re.search(r"tag=\*walarm\*:expo\.modules\.backgroundagents\.RUN\s+type=\S+ origWhen=(\S+)", shell("dumpsys alarm"))
    return found and found.group(1)


def service_running():
    return "AgentService" in shell(f"dumpsys activity services {PKG}")


def sleep_phone(unplug=True):
    shell("input keyevent KEYCODE_SLEEP" + ("; dumpsys battery unplug" if unplug else ""))
    time.sleep(1)
    print("  phone:", shell("dumpsys deviceidle force-idle").strip(), "| screen:", shell("dumpsys power | grep mWakefulness=").strip(), flush=True)


def wake_phone():
    shell("dumpsys deviceidle unforce; dumpsys battery reset; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard")
    time.sleep(1)


def close_app():
    """Ends the app's main process without a force stop, which would also clear its alarms."""
    for _ in range(5):
        shell(f"am kill {PKG}")
        time.sleep(2)
        if not shell(f"pidof {PKG}").strip():
            return
        # Still counted as recently used: end the process itself.
        shell(f"kill -9 $(pidof {PKG})")
    if shell(f"pidof {PKG}").strip():
        fail("couldn't close the app")


def whole_app():
    """The whole app is open; what it asks first is answered on the way."""
    everything = find(text="Show me everything")
    if everything:
        tap(everything)
    return find(text="Kin House")


def message_box():
    """The box on the Work tab. The app opens in the house."""
    tap(wait_for("the Work tab", lambda: find(text="Work"), 60))
    return wait_for("the message box", lambda: find(**{"class": "android.widget.EditText"}), 60)


def install(apk):
    """Installs the app and opens it once, so its files exist."""
    adb("root")
    time.sleep(3)
    adb("wait-for-device")
    # A slow emulator says that "System UI isn't responding", over the app.
    shell("settings put global hide_error_dialogs 1")
    print(adb("install", "-r", apk).strip())
    shell(f"pm grant {PKG} android.permission.POST_NOTIFICATIONS")
    launch()
    wait_for("the app opens", whole_app, 90)
    time.sleep(3)


def still_home():
    """Nothing done in a widget may open the app."""
    top = shell("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'")
    assert "MainActivity" not in top, f"the app was opened: {top}"


def clean_home():
    """An empty home screen: a widget left by an earlier check would be in the way."""
    home = shell("cmd package resolve-activity --brief -c android.intent.category.HOME -a android.intent.action.MAIN").strip().splitlines()[-1].split("/")[0]
    print(f"  clearing the home screen ({home}):", shell(f"pm clear {home}").strip(), flush=True)
    shell("input keyevent KEYCODE_HOME")
    time.sleep(5)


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


def reach(name, **more):
    """Something on the form over the home screen, also when it's further down or the keyboard is over it."""
    for _ in range(5):
        at = find(text=name, **more)
        if at:
            return at
        # From above where a keyboard starts.
        shell("input swipe 1300 1450 1300 900 400")
        time.sleep(1)
    return wait_for(f"“{name}” on the form", lambda: find(text=name, **more), 10)


def fill(box, text):
    """Types into a box of the form, found by its name."""
    tap(reach(box, **{"class": "android.widget.EditText"}))
    time.sleep(1)
    shell("input keycombination 113 29; input keyevent 67")
    shell("input text " + text.replace(" ", "%s"))
    time.sleep(1)


def form_open(title):
    wait_for(f"the form “{title}”", lambda: find(text=title) and find(text="Cancel"), 30)
    time.sleep(1)
