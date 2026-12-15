#!/usr/bin/env python3 -I
"""Saves a screenshot of a map page from headless Firefox, once the map has drawn (see cli/map-bench.sh for the cookie).

  cli/map-shot.py out.png http://127.0.0.1:3000 "/map?city=name-2eba2d74a9cf2862da39" [wait seconds]
"""
import base64, hashlib, json, os, socket, subprocess, sys, tempfile, time
from urllib.parse import urlparse

out, base, path = sys.argv[1:4]
wait = float(sys.argv[4]) if len(sys.argv) > 4 else 6
master = "/home/victor/My-Obsidian-Vault/Reverence-book/Book 1 - The Tragedy of Gabriel/Manuscript Atlas/manuscript.json"
cookie = os.environ.get("MANUSCRIPT_COOKIE") or "atlas-manuscript=local-file:" + hashlib.sha256(master.encode()).hexdigest()
name, value = cookie.split("=", 1)
port = 2828 + os.getpid() % 1000
profile = tempfile.mkdtemp()
open(profile + "/user.js", "w").write(f'user_pref("marionette.port", {port});\nuser_pref("browser.shell.checkDefaultBrowser", false);\n')
proc = subprocess.Popen(["/usr/bin/firefox", "--headless", "--no-remote", "--marionette", "--profile", profile, "--window-size", "1600,1000"],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    sock = None
    for _ in range(60):
        try:
            sock = socket.create_connection(("127.0.0.1", port)); break
        except OSError:
            time.sleep(0.5)
    assert sock, "Firefox did not open marionette"
    buffer = b""
    def read():
        global buffer
        while b":" not in buffer: buffer += sock.recv(65536)
        size, rest = buffer.split(b":", 1)
        while len(rest) < int(size): rest += sock.recv(1 << 20)
        buffer = rest[int(size):]
        return json.loads(rest[:int(size)])
    ids = iter(range(1, 1000))
    def call(command, params=None):
        mine = next(ids)
        body = json.dumps([0, mine, command, params or {}]).encode()
        sock.sendall(str(len(body)).encode() + b":" + body)
        while True:
            message = read()
            if message[0] == 1 and message[1] == mine: break
        if message[2]: raise RuntimeError(message[2])
        return message[3]
    read()  # the hello
    call("WebDriver:NewSession", {"capabilities": {}})
    call("WebDriver:SetWindowRect", {"width": 1600, "height": 1000})
    call("WebDriver:Navigate", {"url": base + "/robots.txt"})
    call("WebDriver:AddCookie", {"cookie": {"name": name, "value": value, "path": "/", "domain": urlparse(base).hostname}})
    call("WebDriver:Navigate", {"url": base + path})
    time.sleep(wait)
    shot = call("WebDriver:TakeScreenshot", {"full": False})
    open(out, "wb").write(base64.b64decode(shot["value"]))
finally:
    proc.kill()
    subprocess.run(["rm", "-rf", profile])
