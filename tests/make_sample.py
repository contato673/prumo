"""Gera exemplos/pavilhao.glb: um pequeno pavilhão, feito só com caixas e prismas."""
import json
import os
import struct

import numpy as np

parts = {}   # material -> (vértices, normais)


def quad(mat, a, b, c, d):
    a, b, c, d = map(np.array, (a, b, c, d))
    n = np.cross(b - a, c - a).astype(float)
    n /= np.linalg.norm(n)
    v, m = parts.setdefault(mat, ([], []))
    v += [a, b, c, a, c, d]
    m += [n] * 6


def box(mat, x0, y0, z0, x1, y1, z1):
    quad(mat, (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1))
    quad(mat, (x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0))
    quad(mat, (x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1))
    quad(mat, (x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0))
    quad(mat, (x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0))
    quad(mat, (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1))


box("base", -3.2, 0, -2.2, 3.2, .25, 2.2)
box("base", -2.9, .25, -1.9, 2.9, .4, 1.9)
for x in (-2.5, -.85, .85, 2.5):
    for z in (-1.5, 1.5):
        box("pilar", x - .13, .4, z - .13, x + .13, 3, z + .13)
box("viga", -2.9, 3, -1.9, 2.9, 3.25, 1.9)
A, B, C, D = (-3.3, 3.25, 2.3), (3.3, 3.25, 2.3), (3.3, 3.25, -2.3), (-3.3, 3.25, -2.3)
R1, R2 = (-1.4, 4.5, 0), (1.4, 4.5, 0)
quad("telha", A, B, R2, R1)
quad("telha", C, D, R1, R2)
for a, b, r in ((B, C, R2), (D, A, R1)):
    v, m = parts["telha"]
    n = np.cross(np.subtract(b, a), np.subtract(r, a)).astype(float)
    v += [np.array(a), np.array(b), np.array(r)]
    m += [n / np.linalg.norm(n)] * 3
quad("telha", D, C, B, A)
box("banco", -1.6, .4, -.3, 1.6, .85, .3)

COLORS = {"base": (.55, .53, .49, .9), "pilar": (.80, .22, .08, .55), "viga": (.86, .83, .76, .7),
          "telha": (.10, .16, .17, .6), "banco": (.45, .25, .12, .7)}
blob, views, accs, prims, mats = b"", [], [], [], []
for mat, (v, n) in parts.items():
    pr = {"attributes": {}, "material": len(mats)}
    for key, arr in (("POSITION", v), ("NORMAL", n)):
        arr = np.array(arr, np.float32)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": arr.nbytes, "target": 34962})
        acc = {"bufferView": len(views) - 1, "componentType": 5126, "count": len(arr), "type": "VEC3"}
        if key == "POSITION":
            acc |= {"min": arr.min(0).tolist(), "max": arr.max(0).tolist()}
        pr["attributes"][key] = len(accs)
        accs.append(acc)
        blob += arr.tobytes()
    prims.append(pr)
    r, g, b, rough = COLORS[mat]
    mats.append({"name": mat, "pbrMetallicRoughness": {"baseColorFactor": [r, g, b, 1],
                                                       "metallicFactor": 0, "roughnessFactor": rough}})
doc = {"asset": {"version": "2.0", "generator": "Prumo"}, "scene": 0, "scenes": [{"nodes": [0]}],
       "nodes": [{"mesh": 0, "name": "Pavilhao"}], "meshes": [{"primitives": prims}], "materials": mats,
       "accessors": accs, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
js = json.dumps(doc).encode()
js += b" " * (-len(js) % 4)
out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "exemplos", "pavilhao.glb")
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, "wb") as fh:
    fh.write(struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(blob)))
    fh.write(struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + blob)
print(out, os.path.getsize(out))
