@echo off
setlocal
title Instalar o Prumo
set "VENV=%USERPROFILE%\.prumo\venv"
set "PY="

if not exist "%~dp0requirements.txt" goto naoextraiu
if not exist "%VENV%\Scripts\python.exe" goto escolher
"%VENV%\Scripts\python.exe" -c "import numpy, cv2, pycolmap, webview, clr_loader" >nul 2>nul
if not errorlevel 1 goto pronto

:escolher

for %%V in (3.12 3.13 3.14) do if not defined PY call :procura %%V
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set "PY="%LOCALAPPDATA%\Programs\Python\Python312\python.exe""

echo.
echo  O Prumo precisa baixar estas pecas:
echo.
if not defined PY echo   - Python 3.12        python.org, pelo winget    cerca de 26 MB
echo   - OpenCV             pypi.org                   48 MB
echo   - COLMAP (pycolmap)  pypi.org                   24 MB
echo   - NumPy              pypi.org                   13 MB
echo   - pywebview e apoio  pypi.org                   cerca de 2 MB
echo.
echo  As pecas do pypi.org ficam em %USERPROFILE%\.prumo
echo.
choice /c SN /m " Posso baixar e instalar"
if errorlevel 2 goto cancelado

if defined PY goto ambiente
where winget >nul 2>nul
if errorlevel 1 goto sempython
winget install --id Python.Python.3.12 --exact --source winget --scope user
if not exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" goto sempython
set "PY="%LOCALAPPDATA%\Programs\Python\Python312\python.exe""

:ambiente
echo.
echo  Preparando...
%PY% -m venv "%VENV%"
if errorlevel 1 goto falhou
"%VENV%\Scripts\python.exe" -m pip install --disable-pip-version-check -r "%~dp0requirements.txt"
if errorlevel 1 goto falhou

echo.
echo  Conferindo...
"%VENV%\Scripts\python.exe" -c "import numpy, cv2, pycolmap, webview, clr_loader"
if errorlevel 1 goto quebrado

:pronto
echo.
echo  Pronto! O Prumo esta instalado. Abra com o arquivo "Abrir Prumo.cmd".
echo.
pause
exit /b 0

:procura
py -%1 -c "import sys; sys.exit(0 if sys.maxsize > 2**32 else 1)" >nul 2>nul
if not errorlevel 1 set "PY=py -%1"
exit /b 0

:naoextraiu
echo.
echo  Extraia a pasta Prumo inteira do ZIP antes de instalar.
goto fim

:cancelado
echo.
echo  Nada foi instalado.
goto fim

:sempython
echo.
echo  Nao consegui instalar o Python sozinho.
echo  Baixe o Python 3.12 de 64 bits em python.org, instale e rode este arquivo de novo.
goto fim

:falhou
echo.
echo  A instalacao parou no meio. Confira a internet e rode este arquivo de novo.
goto fim

:quebrado
echo.
echo  Alguma peca nao abriu. Tire uma foto desta tela para o Claude ver.
goto fim

:fim
echo.
pause
exit /b 1
