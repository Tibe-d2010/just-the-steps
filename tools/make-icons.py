#!/usr/bin/env python3
"""Draw the Just the Steps icons locally. Needs only the Python 3 standard library.

The icon is a dark rounded square with three short lines (the steps) and a
teal dot for each line. Shapes are drawn at 4x size and scaled down, so edges
stay smooth at 16, 48 and 128 pixels.
"""
import pathlib
import struct
import zlib

SS = 4  # supersample factor
INK = (17, 24, 39)        # #111827
LINE = (243, 244, 246)    # #f3f4f6
DOT = (45, 212, 191)      # #2dd4bf

# Rows: center y, bar start x, bar end x
ROWS = [(0.30, 0.38, 0.80), (0.50, 0.38, 0.70), (0.70, 0.38, 0.60)]
BAR_HALF = 0.045
DOT_R = 0.062
DOT_X = 0.24


def in_rounded_rect(x, y, left, top, right, bottom, r):
    if x < left or x > right or y < top or y > bottom:
        return False
    cx = min(max(x, left + r), right - r)
    cy = min(max(y, top + r), bottom - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def sample(x, y):
    if not in_rounded_rect(x, y, 0.0, 0.0, 1.0, 1.0, 0.22):
        return None
    for row_y, x0, x1 in ROWS:
        if in_rounded_rect(x, y, x0, row_y - BAR_HALF, x1, row_y + BAR_HALF, BAR_HALF):
            return LINE
    for row_y, _, _ in ROWS:
        if (x - DOT_X) ** 2 + (y - row_y) ** 2 <= DOT_R * DOT_R:
            return DOT
    return INK


def render(size):
    rows = []
    for py in range(size):
        row = []
        for px in range(size):
            r = g = b = a = 0.0
            for sy in range(SS):
                for sx in range(SS):
                    x = (px + (sx + 0.5) / SS) / size
                    y = (py + (sy + 0.5) / SS) / size
                    c = sample(x, y)
                    if c is not None:
                        r += c[0]
                        g += c[1]
                        b += c[2]
                        a += 1.0
            n = SS * SS
            if a == 0:
                row.append((0, 0, 0, 0))
            else:
                row.append((round(r / a), round(g / a), round(b / a), round(255 * a / n)))
        rows.append(row)
    return rows


def write_png(path, size, rows):
    raw = b''.join(b'\x00' + bytes(c for px in row for c in px) for row in rows)

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)

    png = (b'\x89PNG\r\n\x1a\n'
           + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
           + chunk(b'IDAT', zlib.compress(raw, 9))
           + chunk(b'IEND', b''))
    path.write_bytes(png)


def main():
    out = pathlib.Path(__file__).resolve().parent.parent / 'icons'
    out.mkdir(exist_ok=True)
    for size in (16, 48, 128):
        write_png(out / ('icon%d.png' % size), size, render(size))
        print('wrote icons/icon%d.png' % size)


if __name__ == '__main__':
    main()
