"""What Google Play looks at first, read from the finished bundle: python3 check_bundle.py app.aab manifest.xml"""
import os
import re
import struct
import sys
import zipfile

bundle, manifest = sys.argv[1], open(sys.argv[2], encoding="utf-8").read()
ALLOWED = {
    "INTERNET", "ACCESS_NETWORK_STATE", "ACCESS_WIFI_STATE", "CHANGE_WIFI_STATE", "CHANGE_WIFI_MULTICAST_STATE", "CHANGE_NETWORK_STATE", "NEARBY_WIFI_DEVICES",
    "ACCESS_FINE_LOCATION",  # up to Android 12 only: Wi-Fi Direct needed it there
    "CAMERA", "RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS", "READ_CALENDAR", "WRITE_CALENDAR", "POST_NOTIFICATIONS", "SCHEDULE_EXACT_ALARM", "RECEIVE_BOOT_COMPLETED",
    "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_SPECIAL_USE", "WAKE_LOCK", "VIBRATE", "USE_BIOMETRIC", "USE_FINGERPRINT",
}
problems = []


def attribute(name):
    found = re.search(rf'android:{name}="([^"]*)"', manifest)
    return found.group(1) if found else ""


asked = {}
for tag in re.findall(r"<uses-permission[^>]*>", manifest):
    name = re.search(r'android:name="([^"]+)"', tag).group(1)
    limit = re.search(r'maxSdkVersion="(\d+)"', tag)
    asked[name.removeprefix("android.permission.")] = limit.group(1) if limit else ""
own = {n for n in asked if n.endswith("DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION")}
extra = set(asked) - own - ALLOWED
if extra:
    problems.append(f"asks for more than planned: {', '.join(sorted(extra))}")
if asked.get("ACCESS_FINE_LOCATION") == "":
    problems.append("asks for the location on new Android versions")
if int(attribute("targetSdkVersion") or 0) < 36:
    problems.append("doesn't target Android 16")
if attribute("debuggable") == "true":
    problems.append("can be debugged")
for service in ("NotificationListener", "AccessibilityService"):
    if service in manifest:
        problems.append(f"has a {service}")

libraries = 0
with zipfile.ZipFile(bundle) as z:
    for name in z.namelist():
        if not name.endswith(".so"):
            continue
        libraries += 1
        data = z.read(name)
        assert data[:5] == b"\x7fELF\x02", f"{name} isn't 64-bit"
        start, size, count = struct.unpack_from("<Q", data, 32)[0], *struct.unpack_from("<HH", data, 54)
        aligned = [struct.unpack_from("<Q", data, start + i * size + 48)[0] for i in range(count) if struct.unpack_from("<I", data, start + i * size)[0] == 1]
        if min(aligned) < 16384:
            problems.append(f"{name} isn't ready for 16 KB pages")

package = re.search(r'package="([^"]+)"', manifest).group(1)
print(f"### {attribute('versionName')} ({attribute('versionCode')}) of `{package}`")
print(f"- Targets Android API {attribute('targetSdkVersion')}, runs from {attribute('minSdkVersion')}; {libraries} native libraries checked; {os.path.getsize(bundle) / 1e6:.0f} MB")
print(f"- Permissions: {', '.join(sorted(n + (f' (up to {v})' if v else '') for n, v in asked.items() if n not in own))}")
missing = [text for value, text in (
    (os.environ.get("SIGNED") == "true", "your upload key (signed with a test key now, which Google refuses)"),
    (os.environ.get("CREWBIT_PACKAGE"), "the app's final ID (CREWBIT_PACKAGE)"),
    (os.environ.get("EXPO_PUBLIC_REPORT_URL"), "where reports about answers go (REPORT_URL)"),
    (os.environ.get("EXPO_PUBLIC_PRIVACY_URL"), "the address of the privacy policy (PRIVACY_URL)"),
) if not value]
print(f"- **Not ready to upload.** Still missing: {'; '.join(missing)}" if missing else "- **Ready to upload.**")
for p in problems:
    print(f"- PROBLEM: {p}")
sys.exit(bool(problems))
