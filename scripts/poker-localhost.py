"""Reserve the local HTTP socket, then hand it to the unprivileged dev server."""
import os
import socket
import shutil
import sys

if os.geteuid() == 0:
    sys.exit("Run Poker Offline as your regular user without sudo.")
node = shutil.which("node")
if not node:
    sys.exit("Node.js is required.")

listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
try:
    listener.bind(("127.0.0.1", 80))
except PermissionError:
    if sys.platform != "darwin":
        raise
    # Darwin reserves low ports on specific addresses. Constrain the socket
    # to lo0 before binding, and verify both endpoints again in Node.
    IP_BOUND_IF = 25  # Darwin <netinet/in.h>
    loopback = socket.if_nametoindex("lo0")
    listener.setsockopt(socket.IPPROTO_IP, IP_BOUND_IF, loopback)
    listener.bind(("", 80))
    if listener.getsockopt(socket.IPPROTO_IP, IP_BOUND_IF) != loopback:
        raise RuntimeError("Could not restrict the listener to lo0")

listener.listen()
listener.set_inheritable(True)
os.execl(node, "node", "scripts/poker-localhost.mjs", str(listener.fileno()))
