#!/usr/bin/env python3
"""Draw a top-down preview of a 3D model (.stl) or a height raster (.tif) as a PNG on stdout.

Used by tutorial.cjs for the "data before" cards. Needs numpy and Pillow; when they are
missing the card shows only the file's facts.
"""
import io
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw

SIZE = 900


def stl(path):
    data = open(path, 'rb').read()
    if data[:5] == b'solid' and b'facet' in data[:400]:
        verts = [list(map(float, l.split()[1:4])) for l in data.decode('latin1').splitlines() if l.strip().startswith('vertex')]
        tris = np.array(verts, dtype=np.float32).reshape(-1, 3, 3)
    else:
        n = struct.unpack('<I', data[80:84])[0]
        rec = np.frombuffer(data[84:84 + n * 50], dtype=np.dtype([('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')]))
        tris = rec['v'].astype(np.float32)
    # Which axis is up: the one with the smallest spread.
    flat = tris.reshape(-1, 3)
    up = int(np.argmin(flat.max(0) - flat.min(0)))
    ax = [i for i in range(3) if i != up]
    lo, hi = flat.min(0), flat.max(0)
    span = max(hi[ax[0]] - lo[ax[0]], hi[ax[1]] - lo[ax[1]])
    w = int(SIZE * (hi[ax[0]] - lo[ax[0]]) / span)
    h = int(SIZE * (hi[ax[1]] - lo[ax[1]]) / span)
    normals = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    normals /= np.linalg.norm(normals, axis=1, keepdims=True) + 1e-9
    light = np.zeros(3)
    light[ax[0]], light[ax[1]], light[up] = -0.4, 0.5, 0.75
    shade = np.clip(np.abs(normals @ (light / np.linalg.norm(light))), 0.15, 1)
    zmid = tris[:, :, up].mean(1)
    zn = (zmid - lo[up]) / max(hi[up] - lo[up], 1e-6)
    img = Image.new('RGB', (w, h), (11, 17, 32))
    draw = ImageDraw.Draw(img)
    for i in np.argsort(zmid):
        t = tris[i]
        pts = [((p[ax[0]] - lo[ax[0]]) / span * SIZE, h - (p[ax[1]] - lo[ax[1]]) / span * SIZE) for p in t]
        s = shade[i]
        base = np.array([90, 120, 170]) * (1 - zn[i]) + np.array([235, 225, 205]) * zn[i]
        draw.polygon(pts, fill=tuple(int(c * s) for c in base))
    return img


def tif(path):
    a = np.array(Image.open(path), dtype=np.float32)
    a[~np.isfinite(a)] = np.nanmin(a[np.isfinite(a)])
    gy, gx = np.gradient(a)
    hill = np.clip(0.6 + (-gx + gy) * 0.15, 0, 1)
    n = (a - a.min()) / max(a.max() - a.min(), 1e-6)
    low, high = np.array([30, 70, 60]), np.array([240, 220, 170])
    rgb = (low * (1 - n[..., None]) + high * n[..., None]) * hill[..., None]
    img = Image.fromarray(rgb.clip(0, 255).astype(np.uint8))
    scale = SIZE / max(img.size)
    return img.resize((int(img.width * scale), int(img.height * scale)), Image.BILINEAR)


if __name__ == '__main__':
    p = sys.argv[1]
    img = stl(p) if p.lower().endswith('.stl') else tif(p)
    buf = io.BytesIO()
    img.save(buf, 'PNG')
    sys.stdout.buffer.write(buf.getvalue())
