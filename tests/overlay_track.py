"""Confere um rastreamento: desenha a grade do chão e um cubo sobre quadros do vídeo
e mede o tremor da câmera. Uso: overlay_track.py VIDEO TRACK.json SAIDA.jpg"""
import json
import sys

import cv2
import numpy as np


def cam_matrix(c):
    p, (x, y, z, w) = np.array(c[:3]), c[3:]
    R = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                  [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                  [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    return R, p


def project(tr, c, X):
    R, p = cam_matrix(c)
    v = (np.atleast_2d(X) - p) @ R
    z = -v[:, 2]
    x, y = v[:, 0] / z, -v[:, 1] / z
    d = 1 + tr["k1"] * (x * x + y * y)
    f = tr["focal"] * tr["width"]
    return np.stack([f * x * d + tr["width"] / 2, f * y * d + tr["height"] / 2], 1), z


def main(video, track, out):
    tr = json.load(open(track, encoding="utf-8"))
    ok = [i for i, c in enumerate(tr["cams"]) if c]
    pick = [ok[int(k)] for k in np.linspace(0, len(ok) - 1, 6)]
    cap = cv2.VideoCapture(video)
    tiles = []
    for i in pick:
        cap.set(cv2.CAP_PROP_POS_MSEC, tr["times"][i] * 1000)
        good, im = cap.read()
        segs = [((g, 0, -5), (g, 0, 5)) for g in range(-5, 6)] + [((-5, 0, g), (5, 0, g)) for g in range(-5, 6)]
        for a, b in segs:
            L = np.linspace(a, b, 20)
            q, z = project(tr, tr["cams"][i], L)
            for k in range(19):
                if z[k] > .1 and z[k + 1] > .1:
                    cv2.line(im, tuple(int(v) for v in q[k]), tuple(int(v) for v in q[k+1]), (90, 220, 255), 2)
        box = np.array([[x, y, z] for x in (0, 1) for y in (0, 1) for z in (0, 1)], float)
        q, _ = project(tr, tr["cams"][i], box)
        for a in range(8):
            for b in range(a + 1, 8):
                if bin(a ^ b).count("1") == 1:
                    cv2.line(im, tuple(int(v) for v in q[a]), tuple(int(v) for v in q[b]), (60, 60, 255), 4)
        q, z = project(tr, tr["cams"][i], np.array(tr["points"])[:, :3])
        for (x, y), d in zip(q, z):
            if d > 0 and 0 <= x < tr["width"] and 0 <= y < tr["height"]:
                cv2.circle(im, (int(x), int(y)), 3, (255, 200, 0), -1)
        tiles.append(cv2.resize(im, (800, int(800 * tr["height"] / tr["width"]))))
    cv2.imwrite(out, np.vstack([np.hstack(tiles[k:k + 2]) for k in (0, 2, 4)]))
    # Tremor: quanto pontos fixos do chão se afastam de um movimento suave, em pixels.
    X = np.array([[x, 0, z] for x in (-2, 0, 2) for z in (-2, 0, 2)], float)
    Q = np.array([project(tr, tr["cams"][i], X)[0] for i in ok])
    j = np.linalg.norm(Q[1:-1] - (Q[:-2] + Q[2:]) / 2, axis=2)
    print("k1", round(tr["k1"], 4), "focal", round(tr["focal"], 3), "chao", tr["ground"], tr["stats"])
    print("tremor px mediana %.3f p95 %.3f max %.3f" % (np.median(j), np.percentile(j, 95), j.max()))


if __name__ == "__main__":
    main(*sys.argv[1:])
