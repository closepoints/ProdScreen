#!/usr/bin/env python3
"""Writes a cursor theme whose cursors are fully transparent, so the kiosk never shows a mouse pointer.

cage (the kiosk compositor) draws the pointer itself, at the screen's centre, before the browser has
set its own (the page hides it with CSS, but only once the pointer has moved over it). Pointing cage
at this theme (XCURSOR_THEME) hides the pointer from the first frame, with or without a mouse.

Usage: make-blank-cursor.py <icons dir>   (writes <icons dir>/closepoints-blank)
"""
import os
import struct
import sys

IMAGE_TYPE = 0xFFFD0002
SIZES = (24, 32, 48, 64)
NAMES = (
    "default", "left_ptr", "arrow", "top_left_arrow", "pointer", "hand1", "hand2", "text", "xterm",
    "ibeam", "wait", "watch", "progress", "left_ptr_watch", "crosshair", "cross", "move", "grab",
    "grabbing", "fleur", "not-allowed", "help", "context-menu", "cell", "all-scroll", "col-resize",
    "row-resize", "e-resize", "w-resize", "n-resize", "s-resize", "ne-resize", "nw-resize",
    "se-resize", "sw-resize", "ew-resize", "ns-resize", "nesw-resize", "nwse-resize",
    "sb_h_double_arrow", "sb_v_double_arrow", "top_side", "bottom_side", "left_side", "right_side",
    "top_left_corner", "top_right_corner", "bottom_left_corner", "bottom_right_corner",
)


def xcursor_file():
    """An Xcursor file with one transparent 1x1 image per nominal size."""
    header_size, toc_entry, chunk_header = 16, 12, 36
    pixels = struct.pack("<I", 0)  # ARGB 0: fully transparent
    chunk_size = chunk_header + len(pixels)
    out = struct.pack("<4sIII", b"Xcur", header_size, 0x10000, len(SIZES))
    position = header_size + toc_entry * len(SIZES)
    for size in SIZES:
        out += struct.pack("<III", IMAGE_TYPE, size, position)
        position += chunk_size
    for size in SIZES:
        # header, type, nominal size, version, width, height, x hot, y hot, delay
        out += struct.pack("<IIIIIIIII", chunk_header, IMAGE_TYPE, size, 1, 1, 1, 0, 0, 0) + pixels
    return out


def main():
    theme = os.path.join(sys.argv[1] if len(sys.argv) > 1 else "/usr/share/icons", "closepoints-blank")
    cursors = os.path.join(theme, "cursors")
    os.makedirs(cursors, exist_ok=True)
    with open(os.path.join(theme, "index.theme"), "w") as f:
        f.write("[Icon Theme]\nName=ClosePoints blank cursor\nComment=No visible mouse pointer\n")
    data = xcursor_file()
    for name in NAMES:
        with open(os.path.join(cursors, name), "wb") as f:
            f.write(data)


if __name__ == "__main__":
    main()
