"""Rastreador de câmera do Prumo. Roda como processo separado:

    python tracker.py VIDEO SAIDA.json [--start s] [--end s] [--quality fast|normal]

OpenCV segue pontos quadro a quadro; o COLMAP descobre câmera e pontos 3D nos
quadros-chave; depois cada quadro do vídeo recebe sua própria posição de câmera.
O progresso sai em linhas JSON no stdout.
"""
import argparse
import json
import os
import shutil
import sys
import tempfile

import cv2
import numpy as np

PRESETS = {
    "fast": dict(width=960, points=900, max_kf=70),
    "normal": dict(width=1280, points=1500, max_kf=130),
}


class TrackError(Exception):
    """Erro com mensagem pronta para o usuário."""


def report(stage, frac, **extra):
    print(json.dumps({"stage": stage, "progress": round(float(frac), 4), **extra}), flush=True)


# ---------------------------------------------------------------- pontos 2D

def _detect(gray, existing, want, cell_px):
    """Novos cantos, espalhados pela imagem e longe dos que já existem."""
    mask = np.full(gray.shape, 255, np.uint8)
    for x, y in existing.astype(int):
        cv2.circle(mask, (int(x), int(y)), cell_px, 0, -1)
    pts = cv2.goodFeaturesToTrack(gray, int(want), 0.004, cell_px, mask=mask, blockSize=5)
    return np.empty((0, 2), np.float32) if pts is None else pts.reshape(-1, 2)


def track_points(video, start, end, preset, kf_dir):
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise TrackError("Não consegui abrir este vídeo.")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total = max(1, int(cap.get(cv2.CAP_PROP_FRAME_COUNT)))
    end = end if end and end > 0 else total / fps
    if start > 1:
        cap.set(cv2.CAP_PROP_POS_MSEC, max(0, start - 0.5) * 1000)

    lk = dict(winSize=(21, 21), maxLevel=4,
              criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))
    times, ids, xys, segments, keyframes = [], [], [], [0], []
    prev = None
    pts = np.empty((0, 2), np.float32)
    pid = np.empty(0, np.int64)
    next_id = 0
    size = full = None
    kf_ref = None

    while True:
        t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000.0
        if not cap.grab():
            break
        # Em alguns formatos o instante só fica certo depois do grab().
        t = max(t, cap.get(cv2.CAP_PROP_POS_MSEC) / 1000.0) if not times else cap.get(cv2.CAP_PROP_POS_MSEC) / 1000.0
        if t < start - 1e-4:
            continue
        if t > end + 1e-4:
            break
        ok, frame = cap.retrieve()
        if not ok:
            break
        if full is None:
            full = (frame.shape[1], frame.shape[0])
            s = min(1.0, preset["width"] / max(full))
            size = (int(round(full[0] * s)), int(round(full[1] * s)))
            cell = max(6, int(np.sqrt(size[0] * size[1] / preset["points"]) * 0.55))
        small = cv2.resize(frame, size, interpolation=cv2.INTER_AREA) if size != full else frame
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        f = len(times)

        if prev is not None and len(pts):
            before = len(pts)
            nxt, st, _ = cv2.calcOpticalFlowPyrLK(prev, gray, pts, None, **lk)
            back, st2, _ = cv2.calcOpticalFlowPyrLK(gray, prev, nxt, None, **lk)
            err = np.linalg.norm(back - pts, axis=1)
            m = 4
            good = ((st.ravel() == 1) & (st2.ravel() == 1) & (err < 0.6)
                    & (nxt[:, 0] > m) & (nxt[:, 1] > m)
                    & (nxt[:, 0] < size[0] - m) & (nxt[:, 1] < size[1] - m))
            pts, pid = nxt[good], pid[good]
            if before > 150 and len(pts) < 0.2 * before:   # corte de cena
                segments.append(f)
                pts, pid, kf_ref = pts[:0], pid[:0], None

        if len(pts) < 0.8 * preset["points"]:
            new = _detect(gray, pts, preset["points"] - len(pts), cell)
            pts = np.vstack([pts, new]).astype(np.float32)
            pid = np.concatenate([pid, np.arange(next_id, next_id + len(new))])
            next_id += len(new)

        times.append(t)
        ids.append(pid.copy())
        xys.append(pts.copy())

        # Quadro-chave quando a imagem andou o bastante.
        is_kf = kf_ref is None
        if not is_kf:
            _, a, b = np.intersect1d(kf_ref[0], pid, assume_unique=True, return_indices=True)
            moved = np.median(np.linalg.norm(kf_ref[1][a] - pts[b], axis=1)) if len(a) > 10 else 1e9
            is_kf = moved > 0.022 * size[0] or len(a) < 0.55 * len(kf_ref[0])
        if is_kf:
            kf_ref = (pid.copy(), pts.copy())
            keyframes.append(f)
            cv2.imwrite(os.path.join(kf_dir, f"k{f:06d}.jpg"), small, [cv2.IMWRITE_JPEG_QUALITY, 88])
        prev = gray
        if f % 10 == 0:
            report("points", min(1, (t - start) / max(1e-6, end - start)))
    cap.release()
    if len(times) < 10:
        raise TrackError("O trecho é curto demais para rastrear. Use pelo menos meio segundo.")
    segments.append(len(times))
    return dict(times=times, ids=ids, xys=xys, segments=segments, keyframes=keyframes,
                size=size, full=full, fps=fps)


# ---------------------------------------------------------------- solução 3D

def _thin(kfs, limit):
    if len(kfs) <= limit:
        return kfs
    return [kfs[i] for i in np.unique(np.linspace(0, len(kfs) - 1, limit).round().astype(int))]


def solve(tr, kfs, kf_dir, work):
    import pycolmap
    pycolmap.logging.minloglevel = 2
    db_path = os.path.join(work, "t.db")
    names = [f"k{f:06d}.jpg" for f in kfs]
    ropt = pycolmap.ImageReaderOptions()
    ropt.camera_model = "SIMPLE_RADIAL"
    pycolmap.Database.open(db_path).close()
    pycolmap.import_images(db_path, kf_dir, pycolmap.CameraMode.SINGLE, names, ropt)

    db = pycolmap.Database.open(db_path)
    img_id = {im.name: im.image_id for im in db.read_all_images()}
    iid = [img_id[n] for n in names]
    for f, i in zip(kfs, iid):
        db.write_keypoints(i, (tr["xys"][f] + 0.5).astype(np.float32))
    pairs = []
    for a in range(len(kfs)):
        for step in (1, 2, 3, 4, 5, 6, 8, 11, 15, 20, 28):
            b = a + step
            if b >= len(kfs):
                break
            _, ia, ib = np.intersect1d(tr["ids"][kfs[a]], tr["ids"][kfs[b]],
                                       assume_unique=True, return_indices=True)
            if len(ia) < 30:
                continue
            db.write_matches(iid[a], iid[b], np.stack([ia, ib], 1).astype(np.uint32))
            pairs.append(f"{names[a]} {names[b]}")
    db.close()
    if not pairs:
        raise TrackError("Poucos pontos firmes no vídeo. Tente um trecho mais nítido e com mais detalhes.")
    pairs_path = os.path.join(work, "pairs.txt")
    with open(pairs_path, "w") as fh:
        fh.write("\n".join(pairs))
    pycolmap.verify_matches(db_path, pairs_path)

    best = None
    for attempt, tri in enumerate((8.0, 2.5)):
        opt = pycolmap.IncrementalPipelineOptions()
        opt.multiple_models = False
        opt.random_seed = 1
        opt.min_model_size = min(8, len(kfs))
        opt.extract_colors = True
        opt.ba_global_frames_ratio = 1.3      # menos ajustes globais: mais rápido
        opt.ba_global_points_ratio = 1.3
        opt.ba_global_max_num_iterations = 30
        opt.mapper.init_min_tri_angle = tri
        opt.mapper.filter_max_reproj_error = 2.5
        opt.mapper.init_min_num_inliers = 60
        out = os.path.join(work, f"m{attempt}")
        os.makedirs(out, exist_ok=True)
        n = [2]

        def tick():
            n[0] += 1
            report("solve", min(0.98, n[0] / len(kfs)))
        recs = pycolmap.incremental_mapping(db_path, kf_dir, out, opt, next_image_callback=tick)
        for r in recs.values():
            if best is None or r.num_reg_images() > best.num_reg_images():
                best = r
        if best is not None and best.num_reg_images() >= 0.6 * len(kfs):
            break
    if best is None or best.num_reg_images() < 3:
        raise TrackError("Não consegui descobrir o movimento da câmera. Isso acontece quando a câmera "
                         "só gira no lugar, treme muito ou filma superfícies lisas.")
    ba = pycolmap.BundleAdjustmentOptions()
    ba.print_summary = False
    pycolmap.bundle_adjustment(best, ba)
    return best


def pose_all_frames(tr, rec, lo, hi):
    """Posição da câmera em todos os quadros, a partir dos pontos 3D já resolvidos."""
    import pycolmap
    cam = next(iter(rec.cameras.values()))
    p3d = {}
    for im in rec.images.values():
        if not im.has_pose:
            continue
        f = int(im.name[1:7])
        tid = tr["ids"][f]
        for k, p in enumerate(im.points2D):
            if p.has_point3D():
                p3d.setdefault(int(tid[k]), []).append(p.point3D_id)
    keys = np.array(sorted(p3d), np.int64)
    # Uma trilha pode ter virado mais de um ponto; fica o mais observado.
    vals = np.array([rec.points3D[max(set(v), key=v.count)].xyz for v in (p3d[k] for k in keys)])
    est = pycolmap.AbsolutePoseEstimationOptions()
    est.ransac.max_error = 2.5
    est.ransac.random_seed = 1
    poses, errs = [None] * len(tr["times"]), []
    for f in range(lo, hi):
        tid = tr["ids"][f]
        pos = np.searchsorted(keys, tid)
        ok = (pos < len(keys)) & (keys[np.minimum(pos, len(keys) - 1)] == tid)
        if ok.sum() < 15:
            continue
        x2 = tr["xys"][f][ok].astype(np.float64) + 0.5
        x3 = vals[pos[ok]]
        r = pycolmap.estimate_and_refine_absolute_pose(x2, x3, cam, est)
        if r is None or r["num_inliers"] < 12:
            continue
        cfw = r["cam_from_world"]
        poses[f] = (cfw.rotation.matrix(), np.array(cfw.translation))
        proj = cam.img_from_cam((x3 @ poses[f][0].T + poses[f][1]))
        e = np.linalg.norm(proj - x2, axis=1)[np.asarray(r["inlier_mask"], bool)]
        errs.append(float(np.median(e)))
        if f % 25 == 0:
            report("frames", (f - lo) / max(1, hi - lo))
    return poses, errs, cam


# ---------------------------------------------------------------- chão e escala

def ground_frame(pts, centers, ups):
    """Acha o chão (plano) e devolve rotação, origem e escala do mundo."""
    up = ups.mean(0)
    up /= np.linalg.norm(up)
    med = np.median(pts, 0)
    dist = np.linalg.norm(pts - med, axis=1)
    core = pts[dist < np.percentile(dist, 80)]
    cam_d = np.median(np.linalg.norm(centers[:, None] - med, axis=2))
    tol = 0.012 * cam_d
    rng = np.random.default_rng(1)
    best, bn, bp = -1, up, med
    for _ in range(1500):
        a, b, c = core[rng.choice(len(core), 3, replace=False)]
        n = np.cross(b - a, c - a)
        ln = np.linalg.norm(n)
        if ln < 1e-12:
            continue
        n /= ln
        if n @ up < 0:
            n = -n
        if n @ up < 0.8:
            continue
        d = (core - a) @ n
        # O chão tem muita coisa em cima e quase nada embaixo, e a câmera acima dele.
        score = (np.abs(d) < tol).sum() - 0.7 * (d < -2 * tol).sum()
        if np.mean((centers - a) @ n > 0) < 0.9:
            score -= len(core)
        if score > best:
            best, bn, bp = score, n, a
    found = best > 0.12 * len(core)
    if found:
        inl = core[np.abs((core - bp) @ bn) < tol]
        c = inl.mean(0)
        n = np.linalg.svd(inl - c, full_matrices=False)[2][2]
        bn, bp = (n if n @ up > 0 else -n), c
    origin = med - ((med - bp) @ bn) * bn
    fwd = origin - centers[0]
    z = -(fwd - (fwd @ bn) * bn)
    z = z / np.linalg.norm(z) if np.linalg.norm(z) > 1e-9 else np.cross(bn, [1.0, 0, 0])
    x = np.cross(bn, z)
    x /= np.linalg.norm(x)
    z = np.cross(x, bn)
    R = np.stack([x, bn, z])                       # mundo novo <- mundo COLMAP
    return R, origin, 10.0 / max(1e-9, cam_d), bool(found)


def run(video, start, end, quality):
    preset = PRESETS[quality]
    work = tempfile.mkdtemp(prefix="prumo_")
    try:
        kf_dir = os.path.join(work, "k")
        os.makedirs(kf_dir)
        tr = track_points(video, start, end, preset, kf_dir)
        seg = tr["segments"]
        lo, hi = max(zip(seg[:-1], seg[1:]), key=lambda s: s[1] - s[0])
        kfs = _thin([k for k in tr["keyframes"] if lo <= k < hi], preset["max_kf"])
        if len(kfs) < 4:
            raise TrackError("A câmera quase não se move neste trecho. O rastreamento precisa que ela se "
                             "desloque, e não só que gire ou dê zoom.")
        report("solve", 0)
        rec = solve(tr, kfs, kf_dir, work)
        poses, errs, cam = pose_all_frames(tr, rec, lo, hi)
        good = [p for p in poses if p is not None]
        if len(good) < 10:
            raise TrackError("O resultado ficou instável demais para usar. Tente outro trecho.")

        P = [p for p in rec.points3D.values() if p.track.length() >= 4]
        pts = np.array([p.xyz for p in P])
        cols = np.array([p.color for p in P])
        centers = np.array([-R.T @ t for R, t in good])
        ups = np.array([-R[1] for R, _ in good])
        Rw, o, s, found = ground_frame(pts, centers, ups)

        cams = []
        flip = np.diag([1.0, -1.0, -1.0])           # OpenCV -> three.js
        for p in poses:
            if p is None:
                cams.append(None)
                continue
            R, t = p
            c = Rw @ ((-R.T @ t) - o) * s
            m = Rw @ R.T @ flip
            q = _quat(m)
            if cams and cams[-1] is not None and np.dot(q, cams[-1][3:]) < 0:
                q = -q
            cams.append([round(float(v), 6) for v in (*c, *q)])
        world = (pts - o) @ Rw.T * s
        frame_of = {i: int(im.name[1:7]) for i, im in rec.images.items()}
        def seen(p):                                # primeiro e último instante em que o ponto aparece
            f = [frame_of[e.image_id] for e in p.track.elements]
            return [round(tr["times"][min(f)], 3), round(tr["times"][max(f)], 3)]
        order = np.argsort([-p.track.length() for p in P])[:3000]
        f_px, _, _, k1 = cam.params
        return {
            "version": 1,
            "width": tr["full"][0], "height": tr["full"][1], "fps": tr["fps"],
            "focal": float(f_px / tr["size"][0]),   # em larguras de imagem
            "k1": float(k1),
            "times": [round(t, 5) for t in tr["times"]],
            "cams": cams,
            "points": [[*[round(float(v), 4) for v in world[i]], *[int(v) for v in cols[i]], *seen(P[i])] for i in order],
            "ground": found,
            "cuts": [tr["times"][c] for c in seg[1:-1]],
            "stats": {
                "frames": len(poses), "solved": len(good),
                "error_px": round(float(np.median(errs)) * tr["full"][0] / tr["size"][0], 3),
                "points": len(P), "keyframes": len(kfs), "registered": rec.num_reg_images(),
            },
        }
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _quat(m):
    """Matriz -> quaternion (x, y, z, w)."""
    w = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    x = np.sqrt(max(0, 1 + m[0, 0] - m[1, 1] - m[2, 2])) / 2
    y = np.sqrt(max(0, 1 - m[0, 0] + m[1, 1] - m[2, 2])) / 2
    z = np.sqrt(max(0, 1 - m[0, 0] - m[1, 1] + m[2, 2])) / 2
    q = np.array([np.copysign(x, m[2, 1] - m[1, 2]), np.copysign(y, m[0, 2] - m[2, 0]),
                  np.copysign(z, m[1, 0] - m[0, 1]), w])
    return q / np.linalg.norm(q)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("out")
    ap.add_argument("--start", type=float, default=0)
    ap.add_argument("--end", type=float, default=0)
    ap.add_argument("--quality", choices=PRESETS, default="normal")
    a = ap.parse_args()
    try:
        res = run(a.video, a.start, a.end, a.quality)
        with open(a.out + ".part", "w", encoding="utf-8") as fh:
            json.dump(res, fh, separators=(",", ":"))
        os.replace(a.out + ".part", a.out)
        report("done", 1, stats=res["stats"])
    except TrackError as e:
        report("error", 0, message=str(e))
        sys.exit(2)


if __name__ == "__main__":
    main()
