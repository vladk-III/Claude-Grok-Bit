"""Phones with room for a whole model answer at the same time as this computer.

python3 several_at_once.py thingkin-helper model.gguf [more options for the main computer]

The replies are forced to be a fixed text, so a word that's missing or there twice shows.
"""
import shutil, sys, threading, time

from stand_ins import *

TEXT = " ".join(f"{n} green bottles stood on the wall," for n in range(1, 11))
phones = {"p1": phone(50191), "p2": phone(50192)}
main = main_computer("--threads", 1)  # so three replies on one computer don't get in each other's way
wait("the main computer answers", lambda: call("/api/status")[0] == 200)
token = status()["token"]
wait("both phones join", lambda: hello(token, 50191, "Pixel", "p1") == b"ok\n" and hello(token, 50192, "iPad", "p2") == b"ok\n")
wait("both are there", lambda: [x["online"] for x in status()["helpers"]] == [True, True])
call("/api/load", {"model": "smol.gguf"})
wait("this computer holds the model alone", lambda: status()["engine"]["state"] == "ready" and layers()[1:] == [0, 0])
check(status()["engine"]["atOnce"] == 3, "three replies fit at once", str(status()["engine"]))


def several(n, during=lambda i, text: None):
    """Asks for n replies at once: (first word, last word, text, error) of each."""
    out = [None] * n

    def one(i):
        times = []

        def on(text):
            if text:
                times.append(time.time())
                during(i, text)

        text, _, error = ask(f"Go on, {i}.", on, grammar=f'root ::= "{TEXT}"', max_tokens=900)
        out[i] = (times[0] if times else 0, times[-1] if times else 0, text, error)

    threads = [threading.Thread(target=one, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return out


def whole(replies):
    return all(r[2] == TEXT for r in replies)


check(whole(several(1)), "one alone")
three = several(3)
check(whole(three), "three at once, each whole", str([(len(TEXT), len(r[2]), r[2][-90:], r[3]) for r in three]))
three = several(3)
check(max(r[0] for r in three) < min(r[1] for r in three), "all three write at the same time", str([r[:2] for r in three]))
copies = status()["engine"]["copies"]
check(len(copies) == 2 and all(c["ready"] and not c["busy"] for c in copies), "each phone has a copy of its own", str(copies))
check(whole(several(5)), "five take turns on three devices")

# A phone leaves in the middle: its reply goes on elsewhere, at the same word.
gone = threading.Event()


def leave(i, text):
    if len(text) > 100 and not gone.is_set() and any(c["busy"] for c in status()["engine"]["copies"]):
        gone.set()
        for p in phones.values():
            p.kill()


left = several(3, during=leave)
check(gone.is_set() and whole(left), "both phones leave, and every reply is still whole", str([(r[2][-80:], r[3]) for r in left]))
check(ask("What is the capital of France?")[2] is None, "this computer goes on alone")
check(call("/api/unload", {})[0] == 200, "everything can be unloaded")

for p in started:
    p.kill()
shutil.rmtree(tmp, ignore_errors=True)
print("PASS")
