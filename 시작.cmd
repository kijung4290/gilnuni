@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\electron call npm install || goto fail
if not exist node_modules\electron\dist\electron.exe node node_modules\electron\install.js || goto fail
if not exist helper\bin\Recorder.exe call npm run helper || goto fail
start "" node_modules\electron\dist\electron.exe .
exit /b
:fail
pause
