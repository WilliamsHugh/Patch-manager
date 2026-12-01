@echo off
setlocal
pushd "%~dp0" || exit /b 1
"%~dp0node.exe" --use-system-ca --env-file=.env app\index.js
set "agentExitCode=%errorlevel%"
popd
if not "%agentExitCode%"=="0" pause
exit /b %agentExitCode%
