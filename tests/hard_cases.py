"""Vídeos que não dá para rastrear precisam gerar um aviso claro, não um resultado falso.
Uso: hard_cases.py VIDEO PASTA_TEMPORARIA"""
import json
import os
import subprocess
import sys

import cv2
import numpy as np

video, tmp = sys.argv[1:3]
tracker = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "tracker.py")
cap = cv2.VideoCapture(video)
cap.set(cv2.CAP_PROP_POS_MSEC, 16000)
img = cap.read()[1]


def write(name, frames):
    p = os.path.join(tmp, name)
    w = cv2.VideoWriter(p, cv2.VideoWriter_fourcc(*"mp4v"), 25, (960, 540))
    for f in frames:
        w.write(f)
    w.release()
    return p


def pan(k, n=75):
    """Câmera que só gira: mesma foto vista por uma câmera com outra direção."""
    a = np.radians((k / n - .5) * 24)
    K = np.array([[1140, 0, 960], [0, 1140, 540], [0, 0, 1.]])
    R = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    H = np.diag([1, 1, 1.]) @ K @ R @ np.linalg.inv(K)
    big = cv2.warpPerspective(img, H, (1920, 1080))
    return big[270:810, 480:1440]


cases = {
    "camera parada": write("parada.mp4", [cv2.resize(img, (960, 540))] * 50),
    "camera so gira": write("gira.mp4", [pan(k) for k in range(75)]),
    "parede lisa": write("lisa.mp4", [np.full((540, 960, 3), 128, np.uint8)] * 50),
    "curto demais": write("curto.mp4", [cv2.resize(img, (960, 540))] * 5),
}
procs = {n: subprocess.Popen([sys.executable, tracker, p, p + ".json"], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             text=True, encoding="utf-8", env={**os.environ, "PYTHONIOENCODING": "utf-8"}) for n, p in cases.items()}
for n, p in procs.items():
    out, err = p.communicate(timeout=100)
    last = json.loads(out.strip().splitlines()[-1]) if out.strip() else {}
    print(("OK    " if last.get("stage") == "error" else "FALHA ") + n, "->", last.get("message") or last, "" if last else err[-600:])
