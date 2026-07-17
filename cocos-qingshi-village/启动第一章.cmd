@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'py' -ArgumentList '-3','-m','http.server','4173','--directory','%~dp0build\web-desktop' -WindowStyle Hidden"
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:4173/"

