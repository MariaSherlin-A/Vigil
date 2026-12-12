"""Vigil G5b: synthetic camera frames of a part on a conveyor. SIMULATION, no real camera.

The same generator is written in C (target/camera.c) with the same integer arithmetic and the
same xorshift32 random numbers, so frames made on QNX come from the distribution the model was
trained on. Any change here must be made there too; tools/cnn/train.py checks a few C-format
golden frames against this file.

A frame is 32x32 grey pixels (uint8). The label is the joint angle (millidegrees) that points
the arm at the part's centre: x from 2.0 px to 29.0 px maps to 0..90 degrees.
"""
import numpy as np

W = H = 32
CX10_MIN, CX10_MAX = 20, 290        # part centre x, tenths of a pixel


def cdiv(a, b):
    """Integer division as C does it (truncates toward zero)."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def mdeg_of(cx10):
    return (cx10 - CX10_MIN) * 90000 // (CX10_MAX - CX10_MIN)


def cx10_of(mdeg):
    return CX10_MIN + mdeg * (CX10_MAX - CX10_MIN) // 90000


class Rng:
    """xorshift32; the C side uses the identical function."""
    def __init__(self, seed):
        self.s = (seed & 0xFFFFFFFF) or 0x9E3779B9

    def next(self):
        x = self.s
        x ^= (x << 13) & 0xFFFFFFFF
        x ^= x >> 17
        x ^= (x << 5) & 0xFFFFFFFF
        self.s = x
        return x

    def rand(self, lo, hi):          # inclusive
        return lo + self.next() % (hi - lo + 1)


def frame(rng, cx10):
    """One frame with the part centred at cx10 (tenths of a pixel). Returns uint8 [32, 32]."""
    light = rng.rand(0, 30) - 15     # lighting gradient across the image
    phase = rng.rand(0, 7)           # belt stripes
    r = rng.rand(2, 4)               # part half-size, px
    cy10 = rng.rand(120, 190)        # part centre y, tenths of a pixel
    bright = rng.rand(140, 220)
    disc = rng.rand(0, 1)
    speck = rng.rand(0, 1)
    sx, sy = rng.rand(0, 30), rng.rand(0, 30)
    img = np.zeros((H, W), dtype=np.uint8)
    rr = (r * 10) * (r * 10)
    for y in range(H):
        for x in range(W):
            v = 30 + cdiv(light * x, 31)
            if 8 <= y <= 23:
                v += 40
                if (x + phase) % 8 < 2:
                    v += 8
            dx = x * 10 + 5 - cx10
            dy = y * 10 + 5 - cy10
            inside = (dx * dx + dy * dy <= rr) if disc else (abs(dx) <= r * 10 and abs(dy) <= r * 10)
            if inside:
                v = bright
            if speck and sx <= x <= sx + 1 and sy <= y <= sy + 1:
                v -= 25
            v += rng.rand(0, 12) - 6
            img[y, x] = 0 if v < 0 else (255 if v > 255 else v)
    return img


def dataset(n, seed):
    """n random frames: images [n, 32, 32] uint8, labels [n] millidegrees."""
    rng = Rng(seed)
    xs = np.zeros((n, H, W), dtype=np.uint8)
    ys = np.zeros(n, dtype=np.int64)
    for i in range(n):
        cx10 = rng.rand(CX10_MIN, CX10_MAX)
        xs[i] = frame(rng, cx10)
        ys[i] = mdeg_of(cx10)
    return xs, ys
