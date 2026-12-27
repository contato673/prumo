@echo off
rem Abre o Prumo.
if not exist "%USERPROFILE%\.prumo\venv\Scripts\pythonw.exe" (
  echo O Prumo ainda nao esta instalado neste computador.
  echo De dois cliques em "Instalar Prumo.cmd" primeiro.
  pause
  exit /b 1
)
start "" "%USERPROFILE%\.prumo\venv\Scripts\pythonw.exe" "%~dp0app\main.py"
