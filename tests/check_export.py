"""Confere um MP4 exportado contra o vídeo original.
Uso: check_export.py ORIGINAL PROJETO.prumo EXPORTADO.mp4 FOLHA.jpg

1. Sincronia: cada quadro exportado é o quadro certo do original (inclusive depois do corte)?
2. Encaixe: o objeto aparece onde a câmera rastreada manda?
3. Firmeza: pontos reais perto do pavilhão, que o rastreador não usou (SIFT), são triangulados
   em dois quadros e conferidos num terceiro. O erro é quanto um objeto preso ali escorregaria.
"""
import json
import sys

import cv2
import numpy as np
from overlay_track import cam_matrix, project


def main(orig, proj, mp4, sheet):
    P = json.load(open(proj, encoding="utf-8"))
    vid = next(m for m in P["media"] if m["type"] == "video")
    tr = P["tracks"][vid["track"]]
    obj = next(o for o in P["objects"] if o["name"].startswith("pavilhao"))
    fps = P["fps"]
    src = []
    for c in P["clips"]:
        n = round((c["out"] - c["in"]) * fps)
        src += [c["in"] + k / fps for k in range(n)]

    cap = cv2.VideoCapture(mp4)
    out = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        out.append(f)
    print(f"MP4: {len(out)} quadros (esperado {len(src)}), {out[0].shape[1]}x{out[0].shape[0]}, {cap.get(5):.3f} fps")

    a, b = min(src), max(src)
    cap = cv2.VideoCapture(orig)
    ori, i = {}, 0
    while True:
        t = i / fps
        if t > b + .2:
            break
        ok = cap.grab()
        if not ok:
            break
        if t > a - .2:
            ori[i] = cap.retrieve()[1]
        i += 1

    s = 1.8 / 6.6 * obj["props"]["scale"][0]
    pos = np.array(obj["props"]["pos"])
    base = np.array([(x, 0, z) for x, z in ((-3.2, -2.2), (3.2, -2.2), (3.2, 2.2), (-3.2, 2.2))]) * s + pos
    allv = np.vstack([base, np.array([(x, 3.25, z) for x in (-3.3, 3.3) for z in (-2.3, 2.3)]) * s + pos,
                      np.array([(x, 4.5, 0) for x in (-1.4, 1.4)]) * s + pos])
    cam = lambda t: tr["cams"][int(np.argmin(np.abs(np.array(tr["times"]) - t)))]

    H, W = out[0].shape[:2]
    sync, fit = [], []
    for n in range(2, len(src) - 2, 12):
        i = round(src[n] * fps)
        g = cv2.resize(cv2.cvtColor(out[n], 6), (480, 270), interpolation=3).astype(float)
        d = [np.median(np.abs(g - cv2.resize(cv2.cvtColor(ori[i + k], 6), (480, 270), interpolation=3))) +
             np.mean(np.abs(g - cv2.resize(cv2.cvtColor(ori[i + k], 6), (480, 270), interpolation=3))) for k in (-1, 0, 1)]
        sync.append(int(np.argmin(d)) - 1)
        q, _ = project(tr, cam(src[n]), allv)
        x0, y0 = q.min(0)
        x1, y1 = q.max(0)
        pad = 40
        X0, Y0, X1, Y1 = [int(v) for v in (max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad))]
        diff = np.abs(out[n][Y0:Y1, X0:X1].astype(int) - ori[i][Y0:Y1, X0:X1]).sum(2)
        # Topo do telhado: a sombra não chega lá, então serve para medir o encaixe.
        ys = np.where((diff > 60).sum(1) > 6)[0]
        if len(ys):
            fit.append(abs(ys[0] + Y0 - y0))
    print("sincronia: desvio em quadros", sorted(set(sync)), f"({len(sync)} quadros testados)")
    print("encaixe do telhado: mediana %.1f px, pior %.1f px" % (np.median(fit), max(fit)))

    def ray(t, uv):
        R, c = cam_matrix(cam(t))
        d = (uv - [W / 2, H / 2]) / (tr["focal"] * W)
        u = d.copy()
        for _ in range(8):
            u = d / (1 + tr["k1"] * (u ** 2).sum(1, keepdims=True))
        v = np.c_[u[:, 0], -u[:, 1], -np.ones(len(u))] @ R.T
        return c, v / np.linalg.norm(v, axis=1, keepdims=True)

    # Um ponto real que o rastreador não usou: triangula em A e B, confere em C.
    sift = cv2.SIFT_create(4000, contrastThreshold=0.01)
    for name, (g1, g2) in {"entre os quadros": (30, 15), "1 s adiante": (30, 55)}.items():
        med, p90, moved, n = [], [], [], 0
        for i in range(round(a * fps), round(b * fps) - max(g1, g2), 15):
            ks, F = [i, i + g1, i + g2], []
            for k in ks:
                p, _ = project(tr, cam(k / fps), base)
                m = np.zeros((H, W), np.uint8)
                cv2.circle(m, tuple(int(v) for v in p.mean(0)), int(max(170, 1.6 * np.ptp(p, 0).max())), 255, -1)
                F.append(sift.detectAndCompute(cv2.cvtColor(ori[k], 6), m))
            if any(d is None or len(d) < 10 for _, d in F):
                continue
            mt = []
            for e in (1, 2):
                mt.append({u.queryIdx: u.trainIdx for u, v in (z for z in cv2.BFMatcher().knnMatch(F[0][1], F[e][1], k=2) if len(z) == 2)
                           if u.distance < .7 * v.distance})
            both = [q for q in mt[0] if q in mt[1]]
            if len(both) < 12:
                continue
            A, B, C = (np.array([F[e][0][q if e == 0 else mt[e - 1][q]].pt for q in both]) for e in range(3))
            (ca, ra), (cb, rb) = ray(ks[0] / fps, A), ray(ks[1] / fps, B)
            w = ca - cb
            bb = (ra * rb).sum(1)
            den = 1 - bb ** 2
            sa = (bb * (rb @ w) - ra @ w) / den
            sb = (rb @ w - bb * (ra @ w)) / den
            X = ((ca + sa[:, None] * ra) + (cb + sb[:, None] * rb)) / 2
            ok = np.ones(len(X), bool)
            for k, uv in ((ks[0], A), (ks[1], B)):          # descarta pares errados, sem olhar para C
                q, z = project(tr, cam(k / fps), X)
                ok &= (np.linalg.norm(q - uv, axis=1) < 2.5) & (z > 0)
            if ok.sum() < 10:
                continue
            q, _ = project(tr, cam(ks[2] / fps), X[ok])
            e = np.linalg.norm(q - C[ok], axis=1)
            med.append(np.median(e))
            p90.append(np.percentile(e, 90))
            moved.append(np.median(np.linalg.norm(A[ok] - C[ok], axis=1)))
            n += ok.sum()
        print("firmeza %s: a cena andou %.0f px; erro mediano %.2f px (pior momento %.2f), 90%% dos pontos abaixo de %.2f px; %d pontos em %d momentos"
              % (name, np.median(moved), np.median(med), max(med), np.median(p90), n, len(med)))
    pick = [int(k) for k in np.linspace(2, len(out) - 3, 6)]
    t = [cv2.resize(out[k], (960, 540)) for k in pick]
    cv2.imwrite(sheet, np.vstack([np.hstack(t[k:k + 2]) for k in (0, 2, 4)]))


if __name__ == "__main__":
    main(*sys.argv[1:])
