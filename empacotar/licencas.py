"""Junta as licenças das peças usadas em dist/Prumo/licencas, para irem com o instalador."""
import os
import shutil
import sys
from importlib.metadata import distributions

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "dist", "Prumo", "licencas")
FORA = {"pip", "setuptools", "wheel", "pyinstaller", "pyinstaller-hooks-contrib", "playwright"}

os.makedirs(OUT, exist_ok=True)
for d in distributions():
    name = d.metadata["Name"]
    if name.lower() in FORA:
        continue
    for f in d.files or []:
        s = str(f).replace("\\", "/")
        if ".dist-info/" in s and any(w in os.path.basename(s).upper() for w in ("LICEN", "COPYING", "NOTICE")):
            shutil.copy(f.locate(), os.path.join(OUT, f"{name}-{d.version}-{os.path.basename(s)}.txt".replace(".txt.txt", ".txt")))
for f in ("three.LICENSE.txt", "mediabunny.LICENSE.txt"):
    shutil.copy(os.path.join(ROOT, "web", "vendor", f), OUT)
py = os.path.join(sys.base_prefix, "LICENSE.txt")
if os.path.exists(py):
    shutil.copy(py, os.path.join(OUT, "Python-LICENSE.txt"))
shutil.copy(os.path.join(ROOT, "LICENSE"), os.path.join(OUT, "Prumo-LICENSE.txt"))
shutil.copy(os.path.join(ROOT, "LICENCAS.md"), OUT)
print(len(os.listdir(OUT)), "arquivos de licença")
