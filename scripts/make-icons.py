#!/usr/bin/env python3
"""يولّد أيقونات التطبيق (PWA) من غير أي مكتبة خارجية — zlib بس من المكتبة القياسية.

بيستخدم نفس شكل favicon.svg: مربع أخضر مائل للتركواز وفيه علامة + بيضاء.
بيتشغّل من scripts/deploy.sh قبل البناء، فالملفات بتتولد دايمًا قبل النشر
ومافيش داعي نخزّن ملفات ثنائية في الريبو.
"""
import os
import struct
import zlib

TEAL = (15, 118, 110, 255)
WHITE = (255, 255, 255, 255)
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')


def rounded_mask(size, radius):
    """قناع حواف دائرية (تغطية تقريبية كفاية للأيقونة)."""
    inside = bytearray(size * size)
    r = max(1, radius)
    for y in range(size):
        for x in range(size):
            cx = min(x, size - 1 - x)
            cy = min(y, size - 1 - y)
            if cx >= r or cy >= r:
                inside[y * size + x] = 1
            else:
                dx = r - cx
                dy = r - cy
                inside[y * size + x] = 1 if dx * dx + dy * dy <= r * r else 0
    return inside


def render(size, maskable=False):
    """بيكوّن صفوف RGBA: مربع بلون النظام + علامة + بيضاء في النص."""
    rows = []
    radius = 0 if maskable else int(size * 0.22)
    mask = None if maskable else rounded_mask(size, radius)
    bar = int(size * 8 / 64)     # سماكة العلامة
    arm = int(size * 22 / 64)    # طول العلامة
    c = size // 2
    half_bar = bar // 2
    half_arm = arm // 2
    for y in range(size):
        row = bytearray()
        for x in range(size):
            if mask is not None and not mask[y * size + x]:
                row += bytes((0, 0, 0, 0))
                continue
            in_v = abs(x - c) <= half_bar and abs(y - c) <= half_arm
            in_h = abs(y - c) <= half_bar and abs(x - c) <= half_arm
            row += bytes(WHITE if (in_v or in_h) else TEAL)
        rows.append(bytes(row))
    return rows


def write_png(path, size, rows):
    raw = b''.join(b'\x00' + r for r in rows)  # filter type 0 لكل صف

    def chunk(tag, data):
        return (struct.pack('>I', len(data)) + tag + data
                + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF))

    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)  # RGBA
    png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr)
           + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(png)


def main():
    targets = [
        ('icon-192.png', 192, False),
        ('icon-512.png', 512, False),
        ('icon-maskable-512.png', 512, True),
        ('apple-touch-icon.png', 180, False),
    ]
    for name, size, maskable in targets:
        path = os.path.join(OUT_DIR, name)
        write_png(path, size, render(size, maskable))
        print('أيقونة:', name, size, 'px')
    print('تم توليد أيقونات التطبيق')


if __name__ == '__main__':
    main()
