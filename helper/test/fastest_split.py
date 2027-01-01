"""Two equal phones, one behind slow Wi-Fi, and a model this computer can't hold alone.

python3 fastest_split.py thingkin-helper model.gguf [more options for the main computer]
"""
import queue, random, socket, time

from stand_ins import *


class Link:
    """A connection to a stand-in phone that takes `delay` seconds each way, up to a third more as on
    real Wi-Fi, and counts what's sent."""

    def __init__(self, port, to, delay):
        self.sent, self.to, self.delay = 0, to, delay
        self.server = socket.create_server(("127.0.0.1", port))
        threading.Thread(target=self.accept, daemon=True).start()

    def accept(self):
        while True:
            a = self.server.accept()[0]
            b = socket.create_connection(("127.0.0.1", self.to))
            for s in (a, b):
                s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            self.pump(a, b, True)
            self.pump(b, a, False)

    def pump(self, a, b, up):
        waiting = queue.Queue()

        def read():
            data = b"-"
            while data:
                try:
                    data = a.recv(1 << 18)
                except OSError:
                    data = b""
                self.sent += len(data) if up else 0
                waiting.put((time.perf_counter() + self.delay * random.uniform(1, 1.3), data))

        def write():
            while True:
                due, data = waiting.get()
                time.sleep(max(0, due - time.perf_counter()))
                try:
                    b.sendall(data) if data else b.shutdown(socket.SHUT_WR)
                except OSError:
                    return
                if not data:
                    return

        threading.Thread(target=read, daemon=True).start()
        threading.Thread(target=write, daemon=True).start()


phone(50191), phone(50192)
near, far = Link(50194, 50191, 0), Link(50195, 50192, 0.03)
main_computer("--memory", 520)
wait("the main computer answers", lambda: call("/api/status")[0] == 200)
token = status()["token"]
# The far one is first in the list, so memory alone would pick it.
wait("both phones join", lambda: hello(token, 50195, "Far", "p1") == b"ok\n" and hello(token, 50194, "Near", "p2") == b"ok\n")
wait("both are there", lambda: [x["online"] for x in status()["helpers"]] == [True, True])
call("/api/load", {"model": "smol.gguf"})
wait("the model is loaded", lambda: status()["engine"]["state"] == "ready")
with open(os.path.join(tmp, "out.log"), errors="replace") as f:
    print("".join(x for x in f if "ms wait" in x), end="")
parts = {x["name"]: x for x in status()["engine"]["split"]}
check(parts["Near"]["layers"] > 0 and parts["Far"]["layers"] == 0, "the phone behind slow Wi-Fi is left out", str(parts))
check(parts["Far"]["waitMs"] > 50 > parts["Near"]["waitMs"], "and its delay was measured", str(parts))

before = near.sent
text, usage, error = ask("Which of these is a fruit? " + "The apple is red and the car is blue. " * 60, max_tokens=1)
each = (near.sent - before) / max(1, usage["prompt_tokens"])
# This model passes on 576 numbers per word, 2304 bytes. What else is sent, mostly which words may
# look at which, comes to about 2650. Sending both halves would make it 7265.
check(not error and 2304 < each < 6000, "a layer's result is sent once, not in two halves", f"{each:.0f} bytes per word {error}")
print("PASS")
