# Monta a pasta dist/Prumo com dois programas: Prumo.exe (janela) e rastreador.exe (processo separado).
# Uso, na raiz do projeto: pyinstaller empacotar/prumo.spec
import os
from PyInstaller.utils.hooks import collect_all

ROOT = os.path.dirname(SPECPATH)
ICON = os.path.join(SPECPATH, "prumo.ico")
WIN = os.name == "nt"
utf8 = [("X utf8", None, "OPTION")]

a = Analysis([os.path.join(ROOT, "app", "main.py")], pathex=[os.path.join(ROOT, "app")],
             datas=[(os.path.join(ROOT, "web"), "web"), (os.path.join(ROOT, "exemplos"), "exemplos")],
             hiddenimports=["clr"] if WIN else [], excludes=["numpy", "cv2", "pycolmap", "tkinter"])
d, b, h = collect_all("pycolmap")
t = Analysis([os.path.join(ROOT, "app", "tracker.py")], datas=d, binaries=b, hiddenimports=h, excludes=["tkinter"])

janela = EXE(PYZ(a.pure), a.scripts, utf8, exclude_binaries=True, name="Prumo", console=False, icon=ICON, upx=False)
rastreador = EXE(PYZ(t.pure), t.scripts, utf8, exclude_binaries=True, name="rastreador", console=True, icon=ICON, upx=False)
COLLECT(janela, a.binaries, a.datas, rastreador, t.binaries, t.datas, name="Prumo", upx=False)
