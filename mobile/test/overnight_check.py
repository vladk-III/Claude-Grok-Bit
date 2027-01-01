"""Checks in an Android emulator that a phone cluster works overnight, screens locked.

Usage: overnight_check.py helper app.apk model.gguf path/to/cluster-check
       overnight_check.py main   app.apk model.gguf path/to/thingkin-helper

helper: the emulator is the locked phone that helps. It's set up step by step,
  put in deep sleep with the app closed, and has to run a model for this
  computer. It must come back after Android ends it or the phone restarts, pause
  when unplugged and idle, and carry on when it's charging again.
main: the emulator is the locked phone with the routine, and this computer runs
  Thingkin Helper. The app is closed; the report has to be made with the helper,
  which only starts sharing after the routine has started, and which leaves in
  the middle of a reply.
"""
import json
import os
import subprocess
import sys
import time

from phone import *

role, apk, model, tool = sys.argv[1:]
FILES = f"/data/data/{PKG}/files"
SERVICE_LOCK = "Thingkin:ClusterWorker"


def swipe_to(text, tries=12):
    height = int(shell("wm size").split("x")[-1])
    for _ in range(tries):
        at = find(text=text)
        if at and at[1] < height * 0.85:  # not behind the tab bar
            return at
        shell("input swipe 500 1800 500 700 200")
        time.sleep(1)
    fail(f"{text!r} isn't on screen")


def press(text):
    tap(wait_for(f"{text!r} is on screen", lambda: find(text=text), 20))
    time.sleep(1.5)


def worker_pid():
    return shell(f"pidof {PKG}:cluster").strip()


def worker_state():
    try:
        return json.loads(shell(f"cat {FILES}/cluster_worker_status.json")).get("state") if worker_pid() else "ended"
    except ValueError:
        return "?"


def runs_model():
    """Runs the model with every layer on the phone; its answer proves it computes correctly."""
    start = time.time()
    try:
        out = subprocess.run([tool, model, "127.0.0.1:50052"], capture_output=True, text=True, timeout=120)
    except subprocess.TimeoutExpired:
        print("  no answer in 120s", flush=True)
        return False
    reply = [line for line in out.stdout.splitlines() if line.startswith("REPLY")]
    print(f"  {reply or (out.returncode, (out.stdout + out.stderr)[-600:])} in {time.time() - start:.0f}s", flush=True)
    return out.returncode == 0 and "Paris" in out.stdout


def logged(text):
    """The last line in the phone's log with this text, or ""."""
    lines = [x for x in adb("logcat", "-d").splitlines() if text in x]
    return lines[-1].strip() if lines else ""


def lock_held():
    return SERVICE_LOCK in shell("dumpsys power | grep -A30 'Wake Locks:'")


def check_helper():
    install(apk)
    shell(f"dumpsys deviceidle whitelist +{PKG}")
    adb("forward", "tcp:50052", "tcp:50052")

    print("== Setting it up, step by step")
    press("Settings")
    press("Local AI")
    tap(swipe_to("Let this phone help another one"))
    time.sleep(1.5)
    press("Overnight, and whenever it's charging")
    screenshot("when")
    press("Next: Join →")
    press("Share on this Wi-Fi without a code")
    press("Next: Ready →")
    wait_for("the phone is ready to help", lambda: worker_state() == "running", 60)
    screenshot("ready")
    press("Done")

    print("== Locked and in deep sleep, app closed")
    shell("input keyevent KEYCODE_HOME")
    close_app()
    sleep_phone(unplug=False)
    time.sleep(60)
    if not runs_model():
        fail("the locked phone didn't run the model")
    print("OK: the locked phone runs the model")

    print("== Android ends the helper")
    old = worker_pid()
    shell(f"kill -9 {old}")
    wait_for("Android starts it again", lambda: worker_pid() not in ("", old) and worker_state() == "running", 90)
    wait_for("it runs the model again", runs_model, 130)

    print("== Unplugged")
    shell("dumpsys battery unplug")
    wait_for("it pauses when idle", lambda: worker_state() == "paused", 7 * 60)
    time.sleep(2)
    if lock_held():
        fail("a paused phone still keeps itself awake")
    if runs_model():
        fail("a paused phone still shares itself")
    shell("dumpsys battery reset; dumpsys battery set ac 1")
    wait_for("it carries on when charging", lambda: worker_state() == "running", 30)
    if not lock_held():
        fail("it doesn't keep itself awake after the pause")
    wait_for("it runs the model after the pause", runs_model, 130)

    print("== The phone restarts")
    shell(f"am force-stop {PKG}")
    if worker_pid():
        fail("the helper should have ended")
    shell(f"am broadcast --include-stopped-packages -a android.intent.action.BOOT_COMPLETED -n {PKG}/com.write4me.llama_flutter_android.ClusterWorkerReceiver")
    wait_for("it helps again after a restart", lambda: worker_state() == "running", 60)
    wait_for("it runs the model after a restart", runs_model, 130)

    print("== Stopping it")
    wake_phone()
    launch()
    press("Settings")
    press("Local AI")
    tap(swipe_to("Stop helping"))
    wait_for("it stops", lambda: not worker_pid(), 20)
    shell(f"am broadcast -a android.intent.action.BOOT_COMPLETED -n {PKG}/com.write4me.llama_flutter_android.ClusterWorkerReceiver")
    time.sleep(5)
    if worker_pid():
        fail("a stopped helper came back")


def check_main():
    install(apk)
    shell(f"dumpsys deviceidle whitelist +{PKG}; am force-stop {PKG}")
    name = os.path.basename(model)
    owner = shell(f"stat -c %u:%g {FILES}").strip()
    adb("push", model, f"/data/local/tmp/{name}")
    shell(f"mkdir -p {FILES}/models && mv /data/local/tmp/{name} {FILES}/models/ && chown -R {owner} {FILES}/models && restorecon -R {FILES}/models")

    # Due in 8 minutes; five of those are its head start.
    now = int(shell("date +%s"))
    hour, minute = map(int, shell("date +%H:%M").strip().split(":"))
    due = now - now % 60 + 8 * 60
    agent = {
        "id": "a", "name": "Tester", "emoji": "T", "color": "#3b82f6", "tagline": "", "systemPrompt": "Answer in one short sentence.",
        "provider": "local", "model": name, "effort": "low", "webSearch": False,
    }
    save({
        "crewbit:v1": {
            "agents": [agent],
            "crews": [{"id": "c", "name": "Test crew", "agentIds": ["a"], "mode": "relay", "rounds": 1}],
            "providers": [{"id": "local", "name": "On this device", "kind": "local", "baseUrl": "", "apiKey": ""}],
            "conversations": [], "activeId": None, "runMode": "direct",
            "routines": [{
                "id": "r", "name": "Night report", "topics": ["the capital of France"], "crewId": "c",
                "minutes": (hour * 60 + minute + 8) % 1440, "days": [0, 1, 2, 3, 4, 5, 6], "enabled": True, "updatedAt": now * 1000,
            }],
        },
        "crewbit:routine-runs": {"r": {"dueAt": 1, "startedAt": 1, "finishedAt": 2, "attempts": 1, "durationMs": 1000}},
        "crewbit:gguf-models": [{"file": name, "repo": "test", "sizeBytes": os.path.getsize(model)}],
        # One copy for both: by itself, the phone would use its own copy and leave the helper idle.
        "crewbit:cluster": {"enabled": True, "sharing": "together", "workers": [{"name": "Test PC", "host": "10.0.2.2", "port": 50052, "ramMb": 16000, "id": "pc"}]},
    })
    launch()
    wait_for("the routine is planned", next_start, 60)
    shell("input keyevent KEYCODE_HOME")
    time.sleep(3)
    close_app()
    sleep_phone()

    print("== The routine starts by itself, the helper a little later")
    wait_for("Android starts the routine", service_running, due - int(shell("date +%s")))
    time.sleep(5)
    adb("logcat", "-c")
    helper = subprocess.Popen([tool, "--host", "0.0.0.0", "--no-advertise", "--no-cache"], stdout=subprocess.DEVNULL)

    def cpu():
        with open(f"/proc/{helper.pid}/stat") as f:
            fields = f.read().rsplit(")", 1)[1].split()
        return (int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK")

    time.sleep(1)
    idle = cpu()
    try:
        wait_for("the helper works on a reply", lambda: cpu() - idle > 0.5 and logged("Starting generation loop"), 5 * 60)
        work = cpu() - idle
        helper.kill()
        helper.wait()
        print("OK: the helper left")
        inbox = wait_for("the report is saved", lambda: saved("crewbit:inbox"), 8 * 60)
        print("  report:", json.dumps(inbox)[-700:])
        print("  after the helper left:", logged("Carrying on after") or "no reply was cut off, so none had to be carried on")
        print(f"  the helper worked {work:.1f}s of processor time")
        if "didn't answer" in json.dumps(inbox) or "Lost the connection" in json.dumps(inbox) or "helper left" in json.dumps(inbox):
            fail("the report has an error instead of an answer")
        wait_for("the report is announced", lambda: announced("Night report is ready"), max(60, due - int(shell("date +%s")) + 45))
        wait_for("the background service ends with the work", lambda: not service_running(), 20)
    finally:
        helper.kill()
    wake_phone()
    launch()
    wait_for("the report is in the chats", lambda: saved("crewbit:inbox") == [], 60)
    screenshot("report")


check_helper() if role == "helper" else check_main()
print("PASS")
