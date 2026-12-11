#!/usr/bin/env python3
"""ClosePoints Production Screens - device agent.

Runs on the Raspberry Pi as a systemd service. It
  * serves the screen web app to the local kiosk browser (http://127.0.0.1:8787/),
  * registers the device with the hub and shows a pairing code until a Business Central
    user claims it,
  * fetches the screen data and the remote commands (identify, reload, restart, unpair),
  * switches the TV on and off over HDMI-CEC when the screen schedule says so.

Only the Python standard library is used, so nothing needs to be installed with pip.
The hub contract is documented in README.md. Without a hub (or with "demoMode": true)
the screen app runs its built-in demo.
"""

import json
import logging
import os
import platform
import shutil
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"
VERSION_FILE = ROOT / "VERSION"
CONFIG_PATH = Path(os.environ.get("CPS_CONFIG", "/etc/closepoints-screen/config.json"))
STATE_DIR = Path(os.environ.get("CPS_STATE_DIR", "/var/lib/closepoints-screen"))
DEVICE_FILE = STATE_DIR / "device.json"
PAYLOAD_FILE = STATE_DIR / "last-payload.json"
LISTEN = ("127.0.0.1", int(os.environ.get("CPS_PORT", "8787")))

DEFAULT_CONFIG = {
    "hubBaseUrl": "https://closepoints.com/api/screens/v1",
    "demoMode": False,
    # Seconds between payload requests. Business Central sends a change the moment it happens,
    # so a short interval brings it to the screen within a few seconds. The request carries the
    # ETag of the last payload; a hub that supports it answers 304 Not Modified, without data.
    "payloadPollSeconds": 3,
    "commandPollSeconds": 10,
    "cec": True,
}

log = logging.getLogger("closepoints-screen")


def read_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return default


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle)
    os.replace(tmp, path)


def local_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("192.0.2.1", 80))
            return sock.getsockname()[0]
    except OSError:
        return ""


def hardware_info():
    model = ""
    serial = ""
    try:
        model = Path("/proc/device-tree/model").read_text(errors="ignore").strip("\x00\n ")
    except OSError:
        pass
    try:
        for line in Path("/proc/cpuinfo").read_text(errors="ignore").splitlines():
            if line.lower().startswith("serial"):
                serial = line.split(":", 1)[1].strip()
    except OSError:
        pass
    return {"model": model or platform.machine(), "serial": serial, "hostname": socket.gethostname()}


class Agent:
    """Holds the device state the screen app reads from /api/state."""

    def __init__(self):
        self.lock = threading.Lock()
        self.config = {**DEFAULT_CONFIG, **read_json(CONFIG_PATH, {})}
        self.device = read_json(DEVICE_FILE, {})
        self.version = VERSION_FILE.read_text().strip() if VERSION_FILE.exists() else "dev"
        last = read_json(PAYLOAD_FILE, {})
        self.state = {
            "version": self.version,
            "mode": "demo" if self.config.get("demoMode") else "starting",
            "deviceId": self.device.get("deviceId", ""),
            "accessCode": "",
            "codeExpiresAt": 0,
            "hubReachable": False,
            "lastError": "",
            "payload": last.get("payload"),
            "payloadReceivedAt": last.get("receivedAt", 0),
            "identifyUntil": 0,
            "reloadToken": 0,
            "ip": local_ip(),
            "hostname": socket.gethostname(),
        }
        self.screen_on = None

    # ---- shared state -----------------------------------------------------
    def snapshot(self):
        with self.lock:
            snap = dict(self.state)
        snap["now"] = time.time()
        return snap

    def update(self, **values):
        with self.lock:
            self.state.update(values)

    # ---- hub calls ----------------------------------------------------------
    def hub(self, method, path, body=None, token=None, timeout=15, headers=None, answer_headers=None):
        """Calls the hub. Returns (status, json). Fills answer_headers (a dict), when given, with the reply's headers."""
        url = self.config["hubBaseUrl"].rstrip("/") + path
        data = json.dumps(body).encode("utf-8") if body is not None else None
        request = urllib.request.Request(url, data=data, method=method)
        request.add_header("Accept", "application/json")
        request.add_header("User-Agent", "closepoints-screen/" + self.version)
        if data is not None:
            request.add_header("Content-Type", "application/json")
        if token:
            request.add_header("Authorization", "Bearer " + token)
        for name, value in (headers or {}).items():
            request.add_header(name, value)
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                raw = response.read()
                if answer_headers is not None:
                    answer_headers.update({k.lower(): v for k, v in response.headers.items()})
                return response.status, (json.loads(raw) if raw else None)
        except urllib.error.HTTPError as error:
            return error.code, None

    def register(self):
        """Gets a device id and token from the hub, and a fresh access code to show."""
        body = {**hardware_info(), "version": self.version, "deviceId": self.device.get("deviceId")}
        # Send the current token too, so a hub can require it before it re-registers a known device
        status, answer = self.hub("POST", "/devices/register", body, token=self.device.get("deviceToken"))
        if status in (401, 403) and self.device.get("deviceId"):
            # The hub no longer accepts this device: start over as a new device with a new code
            log.info("hub refused re-registration (%s): registering as a new device", status)
            self.device = {}
            body["deviceId"] = None
            status, answer = self.hub("POST", "/devices/register", body)
        if status != 200 or not answer:
            raise RuntimeError("register answered %s" % status)
        self.device = {"deviceId": answer["deviceId"], "deviceToken": answer["deviceToken"]}
        write_json(DEVICE_FILE, self.device)
        os.chmod(DEVICE_FILE, 0o600)
        self.update(
            deviceId=answer["deviceId"],
            accessCode=answer.get("accessCode", ""),
            codeExpiresAt=answer.get("expiresAt", 0),
            mode="pairing" if answer.get("accessCode") else "paired",
        )
        log.info("registered as %s, mode %s", answer["deviceId"], self.state["mode"])

    def forget_device(self):
        self.device = {}
        try:
            DEVICE_FILE.unlink()
        except OSError:
            pass
        try:
            PAYLOAD_FILE.unlink()
        except OSError:
            pass
        self.update(deviceId="", accessCode="", payload=None, payloadReceivedAt=0, mode="starting")

    # ---- loops --------------------------------------------------------------
    def payload_loop(self):
        etag = None
        while True:
            pause = max(1, int(self.config.get("payloadPollSeconds", 3)))
            if self.config.get("demoMode"):
                self.update(mode="demo")
                time.sleep(30)
                continue
            try:
                if not self.device.get("deviceToken"):
                    self.register()
                snap = self.snapshot()
                if snap["mode"] == "pairing" and snap["codeExpiresAt"] and time.time() > snap["codeExpiresAt"]:
                    self.register()  # code expired: show a new one
                answer_headers = {}
                status, payload = self.hub("GET", "/devices/%s/payload" % self.device["deviceId"],
                                           token=self.device["deviceToken"],
                                           headers={"If-None-Match": etag} if etag else None,
                                           answer_headers=answer_headers)
                if status == 200 and payload:
                    etag = answer_headers.get("etag")
                    if payload != snap.get("payload") or snap["mode"] != "paired":
                        # Written only when it changed, to spare the SD card
                        received = time.time()
                        write_json(PAYLOAD_FILE, {"payload": payload, "receivedAt": received})
                        self.update(payload=payload, payloadReceivedAt=received)
                    self.update(mode="paired", accessCode="", hubReachable=True, lastError="")
                    self.apply_screen_power(payload)
                elif status == 304:
                    self.update(hubReachable=True, lastError="")
                elif status == 204:
                    # Registered but not paired yet, or paired and no data published yet
                    self.update(hubReachable=True, lastError="")
                elif status in (401, 403, 404):
                    etag = None
                    log.info("hub does not know this device any more (%s): registering again", status)
                    self.forget_device()
                    self.register()
                else:
                    self.update(hubReachable=False, lastError="payload answered %s" % status)
            except Exception as error:  # network down, hub missing, DNS ...
                self.update(hubReachable=False, lastError=str(error)[:200])
                if not self.device.get("deviceToken") and not self.snapshot().get("payload"):
                    # No hub yet: keep the screen useful by showing the demo until it answers
                    self.update(mode="noHub")
                log.warning("hub: %s", error)
                pause = max(pause, 15)  # don't hammer a hub that is down
            time.sleep(pause)

    def command_loop(self):
        while True:
            time.sleep(max(3, int(self.config.get("commandPollSeconds", 10))))
            if self.config.get("demoMode") or not self.device.get("deviceToken"):
                continue
            try:
                status, commands = self.hub("GET", "/devices/%s/commands" % self.device["deviceId"],
                                            token=self.device["deviceToken"])
                if status != 200 or not commands:
                    continue
                for command in commands:
                    self.run_command(command)
                    if command.get("id"):
                        self.hub("POST", "/devices/%s/commands/%s/ack" % (self.device["deviceId"], command["id"]),
                                 body={}, token=self.device["deviceToken"])
            except Exception as error:
                log.warning("commands: %s", error)

    def run_command(self, command):
        name = (command.get("command") or "").lower()
        log.info("command %s", name)
        if name == "identify":
            self.update(identifyUntil=time.time() + 10)
        elif name == "reload":
            with self.lock:
                self.state["reloadToken"] += 1
        elif name == "restart":
            subprocess.Popen(["sudo", "-n", "/usr/bin/systemctl", "reboot"])
        elif name == "unpair":
            self.forget_device()
        elif name == "screen-on":
            self.set_tv(True)
        elif name == "screen-off":
            self.set_tv(False)

    # ---- TV power ----------------------------------------------------------
    def apply_screen_power(self, payload):
        wanted = bool((payload.get("screen") or {}).get("screenOn", True))
        if wanted != self.screen_on:
            self.set_tv(wanted)

    def set_tv(self, on):
        self.screen_on = on
        if not self.config.get("cec") or not shutil.which("cec-ctl"):
            return
        try:
            subprocess.run(["cec-ctl", "-d", "/dev/cec0", "--playback", "-S"], timeout=10,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            args = ["--to", "0", "--image-view-on"] if on else ["--to", "0", "--standby"]
            subprocess.run(["cec-ctl", "-d", "/dev/cec0"] + args, timeout=10,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError) as error:
            log.warning("cec: %s", error)


AGENT = None


class Handler(SimpleHTTPRequestHandler):
    """Serves the app and the local API. Listens on 127.0.0.1 only."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP_DIR), **kwargs)

    def log_message(self, fmt, *args):  # keep the journal quiet
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, data, status=HTTPStatus.OK):
        raw = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path.startswith("/api/state"):
            self.send_json(AGENT.snapshot())
            return
        super().do_GET()


def main():
    global AGENT
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    AGENT = Agent()
    log.info("ClosePoints screen agent %s, hub %s, demo %s",
             AGENT.version, AGENT.config["hubBaseUrl"], AGENT.config.get("demoMode"))
    threading.Thread(target=AGENT.payload_loop, daemon=True).start()
    threading.Thread(target=AGENT.command_loop, daemon=True).start()
    server = ThreadingHTTPServer(LISTEN, Handler)
    server.serve_forever()


if __name__ == "__main__":
    main()
