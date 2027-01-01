"""What the tests of the main computer share: starting it and stand-in phones, and talking to it."""
import atexit, json, os, re, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request

exe, model = map(os.path.abspath, sys.argv[1:3])
if os.name == "nt" and not exe.endswith(".exe"):
    exe += ".exe"
tmp = tempfile.mkdtemp()
models = os.path.join(tmp, "data", "models")
os.makedirs(models)
shutil.copy(model, os.path.join(models, "smol.gguf"))
API, HELLO, SYNC = 50154, 50053, 50155
SITE = "https://vladk-iii.github.io"
started = []
atexit.register(lambda: [p.kill() for p in started])


def check(ok, what, detail=""):
    print(("PASS: " if ok else "FAIL: ") + what, "" if ok else detail, flush=True)
    if not ok:
        for p in started:
            p.kill()
        sys.exit(1)


def run(*args):
    p = subprocess.Popen([exe, *map(str, args)], stdout=open(os.path.join(tmp, "out.log"), "a"), stderr=subprocess.STDOUT)
    started.append(p)
    return p


def phone(port):
    return run("--no-main", "--no-advertise", "--no-cache", "--cpu", "--threads", 1, "--host", "127.0.0.1", "--port", port)


def main_computer(*more):
    return run("--no-advertise", "--port", 50190, "--main-port", API, "--sync-port", SYNC, "--models", models, *sys.argv[3:], *more)


def call(path, body=None, headers=None, timeout=120):
    h = {"Origin": SITE, **({"Content-Type": "application/json"} if body is not None else {}), **(headers or {})}
    req = urllib.request.Request(f"http://127.0.0.1:{API}{path}", json.dumps(body).encode() if body is not None else None, h)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read()), r.headers
    except urllib.error.HTTPError as e:
        raw = e.read()
        return e.code, json.loads(raw) if raw else {}, e.headers


def status():
    return call("/api/status")[1]


def wait(what, fn, seconds=60):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if fn():
                return check(True, what)
        except OSError:
            pass
        time.sleep(0.3)
    try:
        detail = json.dumps(status())[:1500]
    except OSError as e:
        detail = str(e)
    check(False, what, detail)


def hello(token, port, name, ident):
    """What a phone sends every few seconds after scanning the code. The iPad has a version from before the new name."""
    s = socket.create_connection(("127.0.0.1", HELLO), 3)
    s.sendall((json.dumps({"name": ("Crewbit " if name == "iPad" else "Thingkin ") + name, "port": port, "ramMb": 2000.0, "id": ident, "token": token}) + "\n").encode())
    s.settimeout(5)
    try:
        return s.recv(10)
    except OSError:
        return b""


def ask(question, on_text=lambda text: None, **extra):
    """A streamed reply, the way Thingkin asks for one: (text, usage, error)."""
    body = {"model": "smol.gguf", "stream": True, "temperature": 0, "max_tokens": 40, "messages": [{"role": "user", "content": question}], **extra}
    req = urllib.request.Request(f"http://127.0.0.1:{API}/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json", "Origin": SITE})
    text, thoughts, usage, error = "", "", None, None
    with urllib.request.urlopen(req, timeout=120) as r:
        for line in r:
            line = line.decode().strip()
            if not line.startswith("data: ") or line == "data: [DONE]":
                continue
            j = json.loads(line[6:])
            error = j["error"]["message"] if "error" in j else error
            usage = j.get("usage") or usage
            for c in j.get("choices", []):
                text += c["delta"].get("content", "")
                thoughts += c["delta"].get("reasoning_content", "")
                on_text(thoughts + text)
    return text, usage, error


def layers():
    return [x["layers"] for x in status()["engine"]["split"]]
