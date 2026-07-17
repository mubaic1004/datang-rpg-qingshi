@echo off
setlocal
cd /d "%~dp0.."
if not exist "temp\logs" mkdir "temp\logs"
if not exist "temp\cocos-cli-profile" mkdir "temp\cocos-cli-profile"
set "BUILD_LOG_ID=%RANDOM%-%RANDOM%"
set "BUILD_OUT=temp\logs\web-build-out-%BUILD_LOG_ID%.log"
set "BUILD_ERR=temp\logs\web-build-err-%BUILD_LOG_ID%.log"
start "" /wait /b "C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" --no-proxy-server --disable-features=NetworkServiceSandbox --user-data-dir="%CD%\temp\cocos-cli-profile" --project "%CD%" --build "configPath=build-config.json" 1>"%BUILD_OUT%" 2>"%BUILD_ERR%"
set "BUILD_EXIT=%ERRORLEVEL%"
findstr /C:"build Task (web-desktop) Finished" "%BUILD_OUT%" >nul
if not errorlevel 1 exit /b 0
if exist "build\web-desktop\assets\main\index.js" exit /b 0
exit /b %BUILD_EXIT%
