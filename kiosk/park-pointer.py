#!/usr/bin/env python3
"""Parks the mouse pointer in the bottom-right corner of the kiosk screen.

cage draws the pointer in the middle of the screen until the pointer moves; only then does the
browser get it and hide it (the page sets cursor: none). This creates a short-lived virtual mouse
(/dev/uinput, needs root), moves it far right and down - cage stops it at the corner - and removes it.
With the transparent cursor theme this hides the pointer; without it the pointer at least sits in
the corner. Pure Python, no packages needed.

Usage: park-pointer.py [seconds to wait first]
"""
import fcntl
import os
import struct
import sys
import time

UI_SET_EVBIT = 0x40045564
UI_SET_KEYBIT = 0x40045565
UI_SET_RELBIT = 0x40045566
UI_DEV_CREATE = 0x5501
UI_DEV_DESTROY = 0x5502
EV_SYN, EV_KEY, EV_REL = 0x00, 0x01, 0x02
REL_X, REL_Y = 0x00, 0x01
BTN_LEFT, BTN_RIGHT = 0x110, 0x111
BUS_VIRTUAL = 0x06


def event(fd, etype, code, value):
    now = time.time()
    sec = int(now)
    usec = int((now - sec) * 1_000_000)
    os.write(fd, struct.pack("llHHi", sec, usec, etype, code, value))


def main():
    if len(sys.argv) > 1:
        time.sleep(float(sys.argv[1]))
    fd = os.open("/dev/uinput", os.O_WRONLY | os.O_NONBLOCK)
    try:
        fcntl.ioctl(fd, UI_SET_EVBIT, EV_KEY)
        fcntl.ioctl(fd, UI_SET_EVBIT, EV_REL)
        fcntl.ioctl(fd, UI_SET_KEYBIT, BTN_LEFT)
        fcntl.ioctl(fd, UI_SET_KEYBIT, BTN_RIGHT)
        fcntl.ioctl(fd, UI_SET_RELBIT, REL_X)
        fcntl.ioctl(fd, UI_SET_RELBIT, REL_Y)
        # struct uinput_user_dev: name, input_id, ff_effects_max, absmax/absmin/absfuzz/absflat
        device = struct.pack("80sHHHHi" + "i" * 256, b"closepoints-pointer-park", BUS_VIRTUAL, 0x1209, 0x0001, 1, 0, *([0] * 256))
        os.write(fd, device)
        fcntl.ioctl(fd, UI_DEV_CREATE)
        time.sleep(1.5)  # let the compositor pick the new device up
        for _ in range(40):  # far beyond any screen size; the compositor stops it at the corner
            event(fd, EV_REL, REL_X, 200)
            event(fd, EV_REL, REL_Y, 200)
            event(fd, EV_SYN, 0, 0)
            time.sleep(0.01)
        time.sleep(0.5)
        fcntl.ioctl(fd, UI_DEV_DESTROY)
    finally:
        os.close(fd)


if __name__ == "__main__":
    try:
        main()
    except OSError as error:
        print("park-pointer: %s" % error, file=sys.stderr)
