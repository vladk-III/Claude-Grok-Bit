"""Stands in for the main phone's pairing server: waits for one helper to
announce itself with the right token, prints what it sent, and exits 0.
SIGUSR1 says that the app has been opened: it then has five minutes."""
import json, signal, socket, sys, time

token = sys.argv[1]
server = socket.create_server(("0.0.0.0", 50053))
deadline = time.time() + 1200  # a slow simulator can take many minutes to open the app


def opened(*_):
    global deadline
    deadline = time.time() + 300


signal.signal(signal.SIGUSR1, opened)
while time.time() < deadline:
    server.settimeout(5)
    try:
        conn, addr = server.accept()
    except socket.timeout:
        continue
    with conn:
        conn.settimeout(3)
        try:
            hello = json.loads(conn.makefile().readline())
        except (ValueError, OSError):
            continue
        if hello.get("token") != token:
            print("Refused: wrong token", addr)
            continue
        conn.sendall(b"ok\n")
        print("Helper announced itself:", addr[0], hello)
        assert hello["port"] == 50052 and hello["ramMb"] > 0 and hello["id"] and hello["name"], hello
        sys.exit(0)
print("No helper announced itself")
sys.exit(1)
