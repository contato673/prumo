"""Testa o programa instalado, do jeito que a pessoa recebe: abre a janela, rastreia, põe objeto e efeitos e exporta.
Uso: exe_smoke.py PRUMO.EXE VIDEO PASTA_DE_SAIDA      (precisa de playwright; não baixa navegador, usa a janela do Prumo)
     exe_smoke.py --cdp ENDERECO VIDEO PASTA_DE_SAIDA  (usa uma janela já aberta com depuração remota)"""
import json
import os
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

PORT = 9333
cdp = sys.argv[2] if sys.argv[1] == "--cdp" else None
exe = None if cdp else os.path.abspath(sys.argv[1])
video, out = (os.path.abspath(a) for a in sys.argv[-2:])
os.makedirs(out, exist_ok=True)
ok = True


def check(name, good, info=""):
    global ok
    ok &= bool(good)
    print(("OK    " if good else "FALHA ") + name, info, flush=True)


proc = None
if exe:
    env = {**os.environ, "PRUMO_DEPURAR": str(PORT)}
    proc = subprocess.Popen([exe], env=env)

try:
    with sync_playwright() as pw:
        page = last = None
        for _ in range(60):
            try:
                br = pw.chromium.connect_over_cdp(cdp or f"http://127.0.0.1:{PORT}")
                page = next((p for c in br.contexts for p in c.pages if "127.0.0.1" in p.url), None)
                if page:
                    break
            except Exception as e:   # noqa: BLE001 - a janela ainda está abrindo
                last = e
            time.sleep(1)
        if exe:
            q = "Get-CimInstance Win32_Process -Filter \"name='msedgewebview2.exe'\" | Where-Object CommandLine -notmatch '--type=' | ForEach-Object CommandLine"
            print("navegador:", subprocess.run(["powershell", "-NoProfile", "-Command", q], capture_output=True, text=True).stdout.strip()[:1500], flush=True)
        if exe and not page:
            subprocess.run(["powershell", "-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; "
                            "$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; "
                            f"[Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('{os.path.join(out, 'tela.png')}')"])
        check("abrir a janela", page, last or "")
        if not page:
            raise SystemExit
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.wait_for_function("window.prumo", timeout=30000)
        page.set_default_timeout(240000)
        page.evaluate("""() => { prumo.autosave = () => {}; window.espera = (f, s) => new Promise((ok, no) => { const t0 = Date.now();
            const v = () => { const r = f(); r ? ok(r) : Date.now() - t0 > s*1000 ? no(new Error('demorou demais')) : setTimeout(v, 200); }; v(); }); }""")
        maq = page.evaluate("""async () => { const g = document.createElement('canvas').getContext('webgl2'), e = g && g.getExtension('WEBGL_debug_renderer_info');
            return {navegador: navigator.userAgent.split(' ').pop(), placa: g && g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER),
              aac: (await AudioEncoder.isConfigSupported({codec:'mp4a.40.2', sampleRate:48000, numberOfChannels:2, bitrate:128000})).supported } }""")
        print(json.dumps(maq), flush=True)

        r = page.evaluate("""async (v) => { const { api } = await import('/js/api.js'); await prumo.addVideo(await api('register', { path: v }));
            await prumo.player.seek(5.04); prumo.split(); prumo.select({ clip: prumo.model.project.clips[0].id }); prumo.remove();
            await prumo.player.seek(0); return [prumo.model.project.clips.length, prumo.model.duration, prumo.model.project.media[0].width] }""", video)
        check("abrir o vídeo e cortar", r[0] == 1 and 3 < r[1] < 5, r)

        r = page.evaluate("""async () => { prumo.trackCamera('fast'); await espera(() => prumo.stage.track || document.querySelector('.toast.bad'), 180);
            return prumo.stage.track?.stats || document.getElementById('toasts').innerText }""")
        check("rastrear a câmera", isinstance(r, dict) and r["solved"] == r["frames"] and r["error_px"] < 1.5, r)

        r = page.evaluate("""async () => { const { api } = await import('/js/api.js'), P = prumo.model.project; await prumo.addModel(await api('example'), 'Pavilhão'); prumo.cancelPick();
            P.objects[0].props.pos = [3, 0, 6]; const o = prumo.addEffect('fogo'); prumo.cancelPick(); o.props.pos = [0, 0, 6]; prumo.addEffect('neve'); prumo.cancelPick();
            prumo.select({ clip: P.clips[0].id }); prumo.remaster(); prumo.addFx('cinema'); prumo.changed(); await prumo.stage.prepare(); await prumo.player.seek(2); await prumo.player.busy; prumo.stage.draw();
            return [P.objects.length, [...prumo.stage.live.values()].every(n => !n.failed), P.clips[0].fx.length, !!P.clips[0].remaster] }""")
        check("objeto, fogo, neve, remaster e cor", r == [3, True, 1, True], r)
        page.wait_for_timeout(500)
        page.screenshot(path=os.path.join(out, "janela.png"))

        r = page.evaluate("""async () => { let n = 0; const s = prumo.stage, f = s.setFrame.bind(s); s.setFrame = (...a) => { n++; return f(...a) };
            await prumo.player.seek(0); const t = performance.now(); prumo.player.play(); await new Promise(r => setTimeout(r, 3000)); prumo.player.pause(); s.setFrame = f;
            return { quadros_por_segundo: +(n * 1000 / (performance.now() - t)).toFixed(1) } }""")
        print("      reprodução (sem placa de vídeo nesta máquina):", r, flush=True)

        mp4 = os.path.join(out, "exportado.mp4")
        r = page.evaluate("""async ([p, som]) => { prumo.outHeight = 720; if (!som) for (const c of prumo.model.project.clips) c.vol = 0; const t = performance.now(), r = await prumo.exportFile({ path: p });
            return { ...r, levou: +((performance.now() - t) / 1000).toFixed(1), avisos: [...document.querySelectorAll('.toast')].map(x => x.innerText) } }""", [mp4, maq["aac"]])
        data = open(mp4, "rb").read() if os.path.exists(mp4) else b""
        check("exportar MP4", len(data) > 100000 and b"avc1" in data and r.get("height") == 720, r)
        if maq["aac"]:
            check("som no MP4", b"mp4a" in data)
        else:
            print("AVISO som não testado: esta máquina não tem o gravador AAC do Windows", flush=True)

        prj = os.path.join(out, "teste.prumo")
        r = page.evaluate("""async (p) => { const { api } = await import('/js/api.js'); prumo.path = p; await prumo.save(); const a = prumo.model.serialize();
            const d = await api('project/open', { path: p }); await prumo.loadProject(d, d.path); return a === prumo.model.serialize() }""", prj)
        check("salvar e abrir o projeto", r)
        check("nenhum erro na tela", not errors, errors[:5])
except SystemExit:
    pass
except Exception as e:   # noqa: BLE001
    check("roteiro", False, repr(e))
finally:
    if proc:
        check("programa continua aberto até o fim", proc.poll() is None)
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
print("TUDO CERTO" if ok else "HOUVE FALHAS", flush=True)
sys.exit(0 if ok else 1)
