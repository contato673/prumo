"""Abre a janela real do Prumo e faz o caminho de uma pessoa, inclusive nos seletores de arquivo.
Uso: app_smoke.py VIDEO PASTA_DE_SAIDA"""
import ctypes
import json
import os
import sys
import threading
import time
from ctypes import wintypes

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "app"))
import server  # noqa: E402

video, outdir = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
server.AUTOSAVE = os.path.join(outdir, "autosave_teste.prumo")   # não toca no projeto da pessoa
u = ctypes.windll.user32
PROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
u.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]


def windows(parent=None):
    r = []
    cb = PROC(lambda h, _: r.append(h) or True)
    u.EnumChildWindows(parent, cb, 0) if parent else u.EnumWindows(cb, 0)
    return r


def cls(h):
    b = ctypes.create_unicode_buffer(256)
    u.GetClassNameW(h, b, 256)
    return b.value


def answer_dialog(path):
    """Digita o caminho no seletor de arquivos do Windows aberto por este processo e confirma."""
    def go():
        for _ in range(100):
            time.sleep(.15)
            for h in windows():
                pid = wintypes.DWORD()
                u.GetWindowThreadProcessId(h, ctypes.byref(pid))
                if pid.value != os.getpid() or cls(h) != "#32770" or not u.IsWindowVisible(h):
                    continue
                edits = [c for c in windows(h) if cls(c) == "Edit" and u.IsWindowVisible(c)]
                if not edits:
                    continue
                time.sleep(.4)
                b = ctypes.create_unicode_buffer(path)
                u.SendMessageW(edits[0], 0x00B1, 0, -1)                       # seleciona tudo
                u.SendMessageW(edits[0], 0x00C2, 0, ctypes.addressof(b))     # e digita por cima
                time.sleep(.2)
                u.PostMessageW(h, 0x0111, 1, 0)
                return
        print("AVISO: seletor de arquivos não apareceu para", path)
    threading.Thread(target=go, daemon=True).start()


def shot(title, path):
    """Fotografa só a janela do Prumo."""
    import numpy as np
    import cv2
    h = u.FindWindowW(None, title)
    r = wintypes.RECT()
    u.GetClientRect(h, ctypes.byref(r))
    g = ctypes.windll.gdi32
    for f in (u.GetDC, g.CreateCompatibleDC, g.CreateCompatibleBitmap, g.SelectObject):
        f.restype = ctypes.c_void_p
    dc = u.GetDC(h)
    m = g.CreateCompatibleDC(ctypes.c_void_p(dc))
    bm = g.CreateCompatibleBitmap(ctypes.c_void_p(dc), r.right, r.bottom)
    g.SelectObject(ctypes.c_void_p(m), ctypes.c_void_p(bm))
    u.PrintWindow(h, ctypes.c_void_p(m), 3)
    hdr = (ctypes.c_uint32 * 10)(40, r.right, ctypes.c_uint32(-r.bottom).value, 1 | 32 << 16, 0, 0, 0, 0, 0, 0)
    buf = np.zeros((r.bottom, r.right, 4), np.uint8)
    g.GetDIBits(ctypes.c_void_p(m), ctypes.c_void_p(bm), 0, r.bottom, ctypes.c_void_p(buf.ctypes.data), hdr, 0)
    cv2.imwrite(path, buf[:, :, :3])


def drive(w):
    ok = True

    def js(code, timeout=60):
        done, box = threading.Event(), []
        w.evaluate_js("(async()=>{try{return JSON.stringify(await (async()=>{" + code + "})()??null)}catch(e){return JSON.stringify({ERRO:e.stack})}})()",
                      lambda r: (box.append(r), done.set()))
        if not done.wait(timeout):
            return {"ERRO": "demorou demais"}
        return json.loads(box[0])

    def check(name, good, info=""):
        nonlocal ok
        ok &= bool(good)
        print(("OK    " if good else "FALHA ") + name, info, flush=True)
    try:
        time.sleep(3)
        answer_dialog(video)
        r = js("document.getElementById('first').click(); for(let i=0;i<60&&!prumo.model.project.clips.length;i++) await new Promise(r=>setTimeout(r,250)); return prumo.model.project.clips")
        check("escolher vídeo pelo seletor do Windows", isinstance(r, list) and len(r) == 1)
        js("await prumo.player.seek(14); prumo.split(); prumo.select({clip:prumo.model.project.clips[0].id}); prumo.remove(); await prumo.player.seek(4); prumo.split(); prumo.remove(); await prumo.player.seek(0)")
        r = js("prumo.trackCamera('fast'); for(let i=0;i<400;i++){await new Promise(r=>setTimeout(r,250)); if(prumo.stage.track||document.querySelector('.toast.bad')) break} return prumo.stage.track?.stats || document.getElementById('toasts').innerText", 110)
        check("rastrear 4 s", isinstance(r, dict) and r.get("solved") == r.get("frames"), r)
        answer_dialog(os.path.join(server.ROOT, "exemplos", "pavilhao.glb"))
        r = js("await prumo.importModel(); prumo.cancelPick(); const o=prumo.model.project.objects[0]; o.props.pos=[2,0,1]; prumo.changed(); await prumo.stage.prepare(); return [o.name, !prumo.stage.live.get(o.id).failed]")
        check("escolher GLB pelo seletor do Windows", isinstance(r, list) and r[1], r)
        r = js("""let n=0,a0=0,a1=0; const f=prumo.stage.setFrame.bind(prumo.stage); prumo.stage.setFrame=(...a)=>{if(prumo.player.playing){n++;a1=performance.now();a0=a0||a1} return f(...a)};
            await prumo.player.seek(0); const t0=performance.now(); await prumo.player.play();
            prumo.stage.setFrame=f; return {quadros:n, segundos:+((a1-a0)/1000).toFixed(2), demora_para_comecar:+((a0-t0)/1000).toFixed(2), esperado:Math.round(prumo.model.duration*prumo.model.project.fps)}""")
        check("reproduzir em tempo real com o modelo", r.get("quadros", 0) >= .9 * r.get("esperado", 1e9) and 3.7 < r["segundos"] < 4.3, r)
        js("await prumo.player.seek(2); document.querySelectorAll('.toast').forEach(t=>t.remove()); prumo.select({object:prumo.model.project.objects[0].id}); await new Promise(r=>setTimeout(r,600))")
        shot("Prumo", os.path.join(outdir, "janela.png"))
        p = os.path.join(outdir, "smoke.prumo")
        if os.path.exists(p):
            os.remove(p)
        answer_dialog(p)
        js("await prumo.save()")
        check("salvar pelo seletor do Windows", os.path.exists(p), os.path.exists(p) and f"{os.path.getsize(p) // 1024} kB")
        m = os.path.join(outdir, "smoke.mp4")
        if os.path.exists(m):
            os.remove(m)
        answer_dialog(m)
        r = js("const t=performance.now(); const r=await prumo.exportFile(); return {...r, levou:+((performance.now()-t)/1000).toFixed(1)}", 90)
        check("exportar pelo seletor do Windows", os.path.exists(m) and r.get("width") == 1920, r)
        answer_dialog(p)
        r = js("prumo.model.load({media:[],clips:[],objects:[]}); prumo.refresh(); await prumo.openProject(); await prumo.stage.prepare(); return [prumo.model.project.clips.length, prumo.model.project.objects.length, !!prumo.stage.model.trackOf(prumo.model.project.media[0].id)]")
        check("abrir o projeto salvo", r == [1, 1, True], r)
        # Cancelar a exportação não pode deixar arquivo para trás.
        c = os.path.join(outdir, "cancelado.mp4")
        r = js(f"const p=prumo.exportFile({{path:{json.dumps(c)}}}); for(let i=0;i<200&&!document.getElementById('busy').open;i++) await new Promise(r=>setTimeout(r,20)); document.querySelector('#busy button').click(); await p; return [prumo.stage.exporting, document.getElementById('busy').open]")
        check("cancelar exportação", r == [False, False] and not os.path.exists(c) and not os.path.exists(c + ".part"), r)
        r = js("return [...document.querySelectorAll('.toast.bad')].map(t=>t.innerText)")
        check("nenhum aviso de erro na tela", r == [], r)
    except Exception as e:   # noqa: BLE001
        check("roteiro", False, repr(e))
    print("TUDO CERTO" if ok else "HOUVE FALHAS", flush=True)
    w.destroy()


import webview  # noqa: E402
st, _, url = server.start()
st.window = webview.create_window("Prumo", url, width=1440, height=880, background_color="#1b1c1a")
webview.start(drive, st.window, gui="edgechromium", private_mode=True)
st.shutdown()
