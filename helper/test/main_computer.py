"""Runs this computer as the main device, with stand-in phones holding part of the model.

python3 main_computer.py crewbit-helper model.gguf [more options for the main computer]
"""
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


def main_computer():
    return run("--no-advertise", "--port", 50190, "--main-port", API, "--sync-port", SYNC, "--models", models, *sys.argv[3:])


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
    """What a phone sends every few seconds after scanning the code."""
    s = socket.create_connection(("127.0.0.1", HELLO), 3)
    s.sendall((json.dumps({"name": "Crewbit " + name, "port": port, "ramMb": 2000.0, "id": ident, "token": token}) + "\n").encode())
    s.settimeout(5)
    try:
        return s.recv(10)
    except OSError:
        return b""


def ask(question, **extra):
    """A streamed reply, the way Crewbit asks for one: (text, usage, error)."""
    body = {"model": "smol.gguf", "stream": True, "temperature": 0, "max_tokens": 40, "messages": [{"role": "user", "content": question}], **extra}
    req = urllib.request.Request(f"http://127.0.0.1:{API}/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json", "Origin": SITE})
    text, usage, error = "", None, None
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
    return text, usage, error


def layers():
    return [x["layers"] for x in status()["engine"]["split"]]


one, two = phone(50191), phone(50192)
# Other programs may hold its ports when it starts, briefly.
taken = [socket.create_server(a) for a in (("127.0.0.1", API), ("0.0.0.0", HELLO), ("0.0.0.0", 50190))]
main = main_computer()
time.sleep(3)
check(main.poll() is None, "it waits for ports that are taken")
for s in taken:
    s.close()
wait("the website's address answers", lambda: call("/api/status")[0] == 200)

code, _, h = call("/api/status")
check(h["Access-Control-Allow-Origin"] == SITE, "Crewbit's website may use it")
check(call("/api/status", headers={"Origin": "https://evil.example"})[0] == 403, "other websites may not")
check(call("/api/status", headers={"Host": "evil.example"})[0] == 403, "nor under another name")
check(call("/api/unload", {}, {"Content-Type": "text/plain"})[0] == 415, "nor without the browser's check")
outside = [a for a in status()["addresses"] if a != "127.0.0.1"]
if outside:
    with socket.socket() as s:
        s.settimeout(3)
        check(s.connect_ex((outside[0], API)) != 0, "other devices can't reach it")

# Syncing: the browser makes a box, phones use it on their own port.
box = {"box": "ab" * 16, "door": "12" * 16}


def sync(what, body, port=SYNC, headers=None):
    req = urllib.request.Request(f"http://127.0.0.1:{port}/sync/{what}", json.dumps({**box, **body}).encode(), {"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


wait("it listens for phones that sync", lambda: status()["sync"] == {"port": SYNC, "error": ""} and sync("list", {})[0] == 403)
check(call("/api/sync/open", {"box": "../../x", "door": "12" * 16})[0] == 400 and call("/api/sync/open", box)[0] == 200, "a box can be made, but nowhere else")
check(sync("list", {"door": "34" * 16})[0] == 403 and call("/api/sync/open", {**box, "door": "34" * 16})[0] == 400, "without its door it stays shut")
name, piece = "cd" * 16, "x" * 3_000_000
code, was = sync("put", {"name": name, "base": "", "body": piece})
check(code == 200 and sync("get", {"name": name}) == (200, {"rev": was["rev"], "body": piece}), "a large piece comes back as it was")
check(sync("put", {"name": name, "base": "", "body": "y"})[0] == 409, "nobody overwrites what they haven't seen")
check(sync("put", {"name": "../evil", "base": "", "body": "y"})[0] == 400 and sync("put", {"name": "ef" * 16, "base": "", "body": "y" * 25_000_100})[0] == 413, "odd names and huge pieces are refused")
check(sync("list", {}, headers={"Content-Type": "text/plain"})[0] == 415, "websites can't slip in")
code, now = sync("put", {"name": name, "base": was["rev"], "body": "second"}, port=API)
rev = sync("list", {})[1]
check(rev["parts"] == {name: now["rev"]} and sync("list", {"since": rev["rev"]})[1].get("same") is True, "both doors lead to the same box")

token = status()["token"]
wait("it can lend this computer too", lambda: socket.create_connection(("127.0.0.1", 50190), 3).close() is None, 40)
wait("it listens for phones", lambda: not status()["helloError"] and socket.create_connection(("127.0.0.1", HELLO), 3).close() is None, 10)
check(hello("wrongtoken", 50191, "Pixel", "p1") != b"ok\n" and not status()["helpers"], "a phone without the code is refused")
check(hello(token, 50191, "Pixel", "p1") == b"ok\n", "a phone with the code joins")
check(hello(token, 50192, "iPad", "p2") == b"ok\n", "a second one too")
with socket.create_connection(("127.0.0.1", HELLO), 3) as s:
    s.sendall(b'{"name": 5, "port": "x"}\n[[[[')
wait("both phones show as online", lambda: [x["online"] for x in status()["helpers"]] == [True, True])

check(call("/api/load", {"model": "../../secret.gguf"})[0] == 404, "only its own models can be loaded")
check(call("/api/load", {"model": "smol.gguf"})[0] == 200, "loading starts")
wait("the model is ready", lambda: status()["engine"]["state"] == "ready")
split = layers()
check(len(split) == 3 and min(split) > 0, f"all three hold a part: {split}", json.dumps(status()["engine"]))

text, usage, error = ask("What is the capital of France?")
check("Paris" in text, "it answers: " + text.strip()[:60], str(error))
check(usage["completion_tokens"] > 3, "it counts words", str(usage))
text, _, _ = ask("Is water wet?", grammar='root ::= "yes" | "no"')
check(text in ("yes", "no"), f"a grammar is followed: {text}")
code, body, _ = call("/v1/chat/completions", {"model": "smol.gguf", "temperature": 0, "max_tokens": 20, "messages": [{"role": "user", "content": "What is the capital of France?"}]})
check("Paris" in body["choices"][0]["message"]["content"], "it answers without streaming too", str(body))
check(ask("word " * 9000)[2] and "too long" in ask("word " * 9000)[2], "a chat that's too long is explained")

two.kill()
two.wait()
text, _, error = ask("What is the capital of France?")
check("Paris" in text, "it carries on when a phone leaves", str(error))
check(status()["engine"]["state"] == "ready" and len(layers()) == 2, f"with the ones that are left: {layers()}")

# Leaving in the middle of a reply can't be hidden; the next message works again.
two = phone(50192)
time.sleep(1.5)
call("/api/load", {"model": "smol.gguf"})
wait("a phone that's back is used again", lambda: status()["engine"]["state"] == "ready" and len(layers()) == 3)
threading.Timer(0.6, two.kill).start()
text, _, error = ask("Write a very long story about a dragon.", max_tokens=2000)
check(error is None or "Lost the connection to iPad" in error, "losing it mid-reply is explained", str(error))
text, _, error = ask("What is the capital of France?")
check("Paris" in text, "and the next message works", str(error))

call("/api/share", {"share": False})
call("/api/load", {"model": "smol.gguf"})
wait("a model that fits stays on this computer if asked", lambda: status()["engine"]["state"] == "ready" and layers()[1:] == [0])
check("Paris" in ask("What is the capital of France?")[0], "it answers by itself")

ident = status()["helpers"][0]["endpoint"]
call("/api/helpers/remove", {"endpoint": ident})
hello(token, 50191, "Pixel", "p1")
check(ident not in [x["endpoint"] for x in status()["helpers"]], "a removed phone stays away")
call("/api/pair", {})
hello(token, 50191, "Pixel", "p1")
check(ident in [x["endpoint"] for x in status()["helpers"]], "until the code is shown again")

main.kill()
main.wait()
main = main_computer()
wait("it remembers the phones after a restart", lambda: len(status()["helpers"]) == 2 and status()["token"] == token)
wait("and what was synced", lambda: sync("list", {})[1] == rev and sync("get", {"name": name})[1]["body"] == "second")
call("/api/sync/forget", box)
check(sync("list", {})[0] == 403, "until it's told to forget it")
check("Paris" in ask("What is the capital of France?")[0], "and answers right away")
check(call("/api/models/delete", {"file": "smol.gguf"})[0] == 200 and not status()["models"], "a model can be deleted")
for p in started:
    p.kill()
shutil.rmtree(tmp, ignore_errors=True)
print("PASS")
