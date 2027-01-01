"""Phones that leave, freeze and come back while this computer answers with them.

python3 leaving_phones.py thingkin-helper model.gguf [more options for the main computer]

The replies are forced to be a fixed text, so a reply that carries on at the wrong
word (one missing, one twice) can't pass.
"""
import os, shutil, signal, time

from stand_ins import *

TEXT = " ".join(f"{n} green bottles stood on the wall," for n in range(1, 13))
FIXED = {"grammar": f'root ::= "{TEXT}"', "max_tokens": 500}


def when(part, do):
    """Calls `do` once, as soon as that much of the text is there."""
    done = []

    def look(text):
        if not done and len(text) > len(TEXT) * part:
            done.append(1)
            do()

    return look


def whole(what, *steps, **extra):
    start = time.time()
    text, _, error = ask("Go on.", lambda t: [s(t) for s in steps], **{**FIXED, **extra})
    check(text == TEXT, f"{what} ({time.time() - start:.0f}s)", f"{error}\n  got: {text!r}")


def end(p):
    p.kill()
    p.wait()


def ready(n):
    return status()["engine"]["state"] == "ready" and sum(x > 0 for x in layers()) == n


phones = {"p1": phone(50191), "p2": phone(50192)}
main = main_computer()
wait("the main computer answers", lambda: call("/api/status")[0] == 200)
token = status()["token"]
wait("both phones join", lambda: hello(token, 50191, "Pixel", "p1") == b"ok\n" and hello(token, 50192, "iPad", "p2") == b"ok\n")
wait("both are there", lambda: [x["online"] for x in status()["helpers"]] == [True, True])
call("/api/share", {"share": True})
call("/api/load", {"model": "smol.gguf"})
wait("three devices hold the model", lambda: ready(3))

whole("a reply with everyone there")
whole("a phone leaves mid-reply, and the reply goes on at the same word", when(0.4, lambda: end(phones["p2"])))
check(ready(2) and "iPad left" in status()["engine"]["notice"], "it says who left", str(status()["engine"]))
whole("the other one leaves while the model thinks, and only the answer is shown as one", when(0.1, lambda: end(phones["p1"])),
      grammar=f'root ::= "<think>Bottles on a wall. I will count them all.</think>{TEXT}"')
check(ready(1), "this computer does it alone", str(layers()))

# Back at another port, like a phone the router gave another address: found by its hello.
phones["p1"] = phone(50193)
time.sleep(1.5)
hello(token, 50193, "Pixel", "p1")
time.sleep(20)
whole("the next reply after one is back")
check(ready(2), "a phone that's back takes part again by itself", str(status()["engine"]))

if hasattr(signal, "SIGSTOP"):
    frozen = phones["p1"]
    whole("a phone that freezes mid-reply is noticed", when(0.4, lambda: frozen.send_signal(signal.SIGSTOP)))
    check(ready(1), "and left out", str(status()["engine"]))
    whole("it doesn't slow down the next reply")
    end(frozen)
else:
    end(phones["p1"])

# A model that doesn't fit here without its phone: wait for that one.
end(main)
main = main_computer("--memory", 90)
phones["p2"] = phone(50192)
wait("a computer with little memory starts", lambda: call("/api/status")[0] == 200 and len(status()["helpers"]) == 2)
call("/api/load", {"model": "smol.gguf"})
wait("the phone holds what doesn't fit here", lambda: status()["engine"]["state"] == "ready" and layers()[0] == 0)


def restart():
    end(phones["p2"])

    def back():
        time.sleep(6)
        phones["p2"] = phone(50192)

    threading.Thread(target=back).start()


whole("it waits for the phone it needs, then goes on at the same word", when(0.4, restart))

for p in started:
    p.kill()
shutil.rmtree(tmp, ignore_errors=True)
print("PASS")
