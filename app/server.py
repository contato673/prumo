"""Servidor local do Prumo: entrega a interface, os arquivos de mídia e as tarefas.

Só aceita conexões deste computador (127.0.0.1) e exige uma chave sorteada a cada abertura.
"""
import json
import mimetypes
import os
import secrets
import subprocess
import sys
import tempfile
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

# No programa montado (.exe), web e exemplos ficam na pasta interna do PyInstaller.
ROOT = getattr(sys, "_MEIPASS", None) or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
HOME = os.path.join(os.path.expanduser("~"), ".prumo")
AUTOSAVE = os.path.join(HOME, "autosave.prumo")

VIDEO_EXT = (".mp4", ".mov", ".m4v", ".webm", ".mkv")
MODEL_EXT = (".glb", ".gltf")
SIBLING_EXT = (".bin", ".png", ".jpg", ".jpeg", ".webp")
FILTERS = {
    "video": ("Vídeos", VIDEO_EXT),
    "model": ("Modelos 3D", MODEL_EXT),
    "project": ("Projeto do Prumo", (".prumo",)),
}
TYPES = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html",
         ".svg": "image/svg+xml", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json",
         ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska"}
NO_WINDOW = 0x08000000 if os.name == "nt" else 0


class ApiError(Exception):
    pass


class State:
    def __init__(self):
        self.token = secrets.token_urlsafe(24)
        self.media = {}      # id -> caminho
        self.jobs = {}
        self.exports = {}
        self.lock = threading.Lock()
        self.window = None   # janela do pywebview; None nos testes

    # ------------------------------------------------------------ arquivos
    def register(self, path):
        path = os.path.abspath(path)
        if not path.lower().endswith(VIDEO_EXT + MODEL_EXT):
            raise ApiError("Este tipo de arquivo não é aceito.")
        if not os.path.isfile(path):
            raise ApiError("Arquivo não encontrado: " + path)
        with self.lock:
            for k, v in self.media.items():
                if v == path:
                    return {"id": k, "path": path, "name": os.path.basename(path)}
            k = uuid.uuid4().hex[:12]
            self.media[k] = path
        return {"id": k, "path": path, "name": os.path.basename(path)}

    def dialog(self, kind, save_name=None):
        if self.window is None:
            raise ApiError("Seletor de arquivos indisponível neste modo.")
        import webview
        if kind == "export":
            ft = ("Vídeo MP4 (*.mp4)",)
        else:
            label, ext = FILTERS[kind]
            ft = (f"{label} ({';'.join('*' + e for e in ext)})",)
        if save_name is not None:
            r = self.window.create_file_dialog(webview.FileDialog.SAVE, save_filename=save_name, file_types=ft)
        else:
            r = self.window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=kind == "video", file_types=ft)
        if not r:
            return []
        return [r] if isinstance(r, str) else list(r)

    # ------------------------------------------------------------ rastreamento
    def track(self, media, start, end, quality):
        path = self.media[media]
        job = uuid.uuid4().hex[:12]
        out = os.path.join(tempfile.gettempdir(), f"prumo_track_{job}.json")
        exe = sys.executable
        if getattr(sys, "frozen", False):
            cmd = [os.path.join(os.path.dirname(exe), "rastreador" + os.path.splitext(exe)[1])]
        else:
            if exe.lower().endswith("pythonw.exe"):
                exe = exe[:-5] + ".exe"
            cmd = [exe, os.path.join(ROOT, "app", "tracker.py")]
        p = subprocess.Popen(
            [*cmd, path, out, "--start", str(float(start)),
             "--end", str(float(end)), "--quality", "fast" if quality == "fast" else "normal"],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
            env={**os.environ, "PYTHONIOENCODING": "utf-8"}, creationflags=NO_WINDOW)
        j = {"proc": p, "stage": "points", "progress": 0, "out": out, "state": "running", "message": ""}
        self.jobs[job] = j
        err = []

        def read_err():
            for line in p.stderr:
                err.append(line)
                del err[:-40]

        def read_out():
            for line in p.stdout:
                try:
                    m = json.loads(line)
                except ValueError:
                    continue
                if m["stage"] == "error":
                    j["message"] = m["message"]
                else:
                    j.update(stage=m["stage"], progress=m["progress"])
            p.wait()
            te.join(2)
            if j["state"] == "cancelled":
                pass
            elif p.returncode == 0 and os.path.exists(out):
                j["state"] = "done"
            else:
                if not j["message"]:
                    j["message"] = "O rastreamento parou por um erro interno."
                    log("tracker: " + "".join(err))
                j["state"] = "error"
        te = threading.Thread(target=read_err, daemon=True)
        te.start()
        threading.Thread(target=read_out, daemon=True).start()
        return job

    def track_status(self, job):
        j = self.jobs[job]
        r = {k: j[k] for k in ("stage", "progress", "state", "message")}
        if j["state"] == "done":
            with open(j["out"], encoding="utf-8") as fh:
                r["result"] = json.load(fh)
            os.remove(j["out"])
            del self.jobs[job]
        return r

    def track_cancel(self, job):
        j = self.jobs.get(job)
        if j and j["state"] == "running":
            j["state"] = "cancelled"
            j["proc"].kill()

    # ------------------------------------------------------------ exportação
    def export_begin(self, body):
        path = body.get("path")
        if not path:
            r = self.dialog("export", body.get("name") or "video.mp4")
            if not r:
                return {"cancelled": True}
            path = r[0]
        if not path.lower().endswith(".mp4"):
            path += ".mp4"
        if any(os.path.normcase(path) == os.path.normcase(m) for m in self.media.values()):
            raise ApiError("Escolha outro nome: este arquivo é um vídeo usado no projeto.")
        k = uuid.uuid4().hex[:12]
        self.exports[k] = {"path": path, "fh": open(path + ".part", "wb")}
        return {"id": k, "path": path}

    def export_end(self, k, ok):
        e = self.exports.pop(k)
        e["fh"].close()
        if ok:
            os.replace(e["path"] + ".part", e["path"])
            self.last_export = e["path"]
        else:
            os.remove(e["path"] + ".part")
        return {"path": e["path"]}

    def shutdown(self):
        for k in list(self.jobs):
            self.track_cancel(k)
        for k in list(self.exports):
            self.export_end(k, False)


def log(msg):
    os.makedirs(HOME, exist_ok=True)
    with open(os.path.join(HOME, "prumo.log"), "a", encoding="utf-8") as fh:
        fh.write(msg.rstrip() + "\n")


def write_json(path, text):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path + ".part", "w", encoding="utf-8") as fh:
        fh.write(text)
    os.replace(path + ".part", path)


def load_project(st, path):
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    missing, ids = [], {}
    for m in data.get("media", []):
        p = m.get("path", "")
        if not os.path.isfile(p):   # o projeto pode ter mudado de pasta junto com os arquivos
            p = os.path.join(os.path.dirname(path), os.path.basename(p))
        try:
            ids[m["id"]] = st.register(p)
        except ApiError:
            missing.append(m["name"])
    return {"path": path, "data": data, "ids": ids, "missing": missing}


def make_handler(st, port_ref):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def _send(self, code, body=b"", ctype="application/json", headers=()):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            for k, v in headers:
                self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _json(self, obj, code=200):
            self._send(code, json.dumps(obj).encode())

        def _auth(self, q):
            if self.headers.get("Host") != f"127.0.0.1:{port_ref[0]}":
                return False
            if secrets.compare_digest(q.get("k", [""])[0], st.token):
                return True
            for c in (self.headers.get("Cookie") or "").split(";"):
                n, _, v = c.strip().partition("=")
                if n == f"prumo{port_ref[0]}" and secrets.compare_digest(v, st.token):
                    return True
            return False

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            u = urlparse(self.path)
            q = parse_qs(u.query)
            if not self._auth(q):
                return self._send(403, b"acesso negado", "text/plain")
            try:
                if u.path == "/":
                    with open(os.path.join(WEB, "index.html"), "rb") as fh:
                        return self._send(200, fh.read(), "text/html; charset=utf-8", [
                            ("Set-Cookie", f"prumo{port_ref[0]}={st.token}; HttpOnly; SameSite=Strict; Path=/")])
                if u.path.startswith("/media/"):
                    return self._media(unquote(u.path[7:]))
                if u.path.startswith("/api/track/"):
                    return self._json(st.track_status(u.path[11:]))
                if u.path == "/api/autosave":
                    return self._json(load_project(st, AUTOSAVE) if os.path.exists(AUTOSAVE) else {})
                base = ROOT if u.path.startswith("/exemplos/") else WEB
                p = os.path.normpath(os.path.join(base, unquote(u.path).lstrip("/")))
                if not p.startswith(base + os.sep) or not os.path.isfile(p):
                    return self._send(404, b"nao encontrado", "text/plain")
                self._file(p)
            except KeyError:
                self._json({"error": "Item não encontrado."}, 404)
            except (ConnectionError, TimeoutError):
                pass
            except Exception as e:   # noqa: BLE001 - vira mensagem para a tela
                log(f"GET {u.path}: {e!r}")
                self._json({"error": str(e)}, 500)

        def _media(self, rest):
            k, _, rel = rest.partition("/")
            p = st.media[k]
            if rel and rel != os.path.basename(p):    # texturas e .bin ao lado de um .gltf
                folder = os.path.dirname(p)
                s = os.path.normpath(os.path.join(folder, rel))
                if not p.lower().endswith(".gltf") or not s.startswith(folder + os.sep) \
                        or not s.lower().endswith(SIBLING_EXT):
                    raise KeyError(rel)
                p = s
            self._file(p)

        def _file(self, p):
            size = os.path.getsize(p)
            ext = os.path.splitext(p)[1].lower()
            ctype = TYPES.get(ext) or mimetypes.guess_type(p)[0] or "application/octet-stream"
            a, b, code = 0, size - 1, 200
            rng = self.headers.get("Range")
            if rng and rng.startswith("bytes=") and "," not in rng:
                s, _, e = rng[6:].partition("-")
                if s:
                    a, b = int(s), min(int(e), size - 1) if e else size - 1
                else:
                    a = max(0, size - int(e))
                if a > b:
                    return self._send(416, b"", headers=[("Content-Range", f"bytes */{size}")])
                code = 206
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(b - a + 1))
            self.send_header("Cache-Control", "no-store")
            if code == 206:
                self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
            self.end_headers()
            if self.command == "HEAD":
                return
            left = b - a + 1
            with open(p, "rb") as fh:
                fh.seek(a)
                while left > 0:
                    d = fh.read(min(1 << 20, left))
                    if not d:
                        break
                    self.wfile.write(d)
                    left -= len(d)

        def do_POST(self):
            u = urlparse(self.path)
            q = parse_qs(u.query)
            n = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(n)
            if not self._auth(q):
                return self._send(403, b"acesso negado", "text/plain")
            try:
                if u.path == "/api/export/write":
                    fh = st.exports[q["id"][0]]["fh"]
                    fh.seek(int(q["pos"][0]))
                    fh.write(raw)
                    return self._json({})
                self._json(self._api(u.path, json.loads(raw or b"{}")))
            except KeyError:
                self._json({"error": "Item não encontrado."}, 404)
            except ApiError as e:
                self._json({"error": str(e)}, 400)
            except (ConnectionError, TimeoutError):
                pass
            except Exception as e:   # noqa: BLE001
                log(f"POST {u.path}: {e!r}")
                self._json({"error": str(e)}, 500)

        def _api(self, path, b):
            if path == "/api/pick":
                return {"items": [st.register(p) for p in st.dialog(b["kind"])]}
            if path == "/api/register":
                return st.register(b["path"])
            if path == "/api/example":
                return st.register(os.path.join(ROOT, "exemplos", "pavilhao.glb"))
            if path == "/api/track":
                return {"job": st.track(b["media"], b.get("start", 0), b.get("end", 0), b.get("quality"))}
            if path == "/api/track/cancel":
                st.track_cancel(b["job"])
                return {}
            if path == "/api/project/save":
                p = b.get("path")
                if not p:
                    r = st.dialog("project", b.get("name") or "projeto.prumo")
                    if not r:
                        return {"cancelled": True}
                    p = r[0]
                if not p.lower().endswith(".prumo"):
                    p += ".prumo"
                write_json(p, b["data"])
                return {"path": p}
            if path == "/api/project/open":
                p = b.get("path")
                if not p:
                    r = st.dialog("project")
                    if not r:
                        return {"cancelled": True}
                    p = r[0]
                return load_project(st, p)
            if path == "/api/autosave":
                write_json(AUTOSAVE, b["data"])
                return {}
            if path == "/api/export/begin":
                return st.export_begin(b)
            if path == "/api/export/end":
                return st.export_end(b["id"], bool(b.get("ok")))
            if path == "/api/reveal":
                p = getattr(st, "last_export", None)
                if p and os.name == "nt":
                    subprocess.Popen(f'explorer /select,"{p}"')
                return {}
            if path == "/api/log":
                log("tela: " + str(b.get("message"))[:2000])
                return {}
            raise KeyError(path)
    return H


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        # O navegador fecha conexões de vídeo no meio o tempo todo; isso é normal.
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            log(f"servidor: {sys.exc_info()[1]!r}")


def start(port=0):
    st = State()
    ref = [0]
    srv = Server(("127.0.0.1", port), make_handler(st, ref))
    ref[0] = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return st, srv, f"http://127.0.0.1:{ref[0]}/?k={st.token}"
