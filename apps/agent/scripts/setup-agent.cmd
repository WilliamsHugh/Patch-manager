@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-agent.ps1"
if errorlevel 1 (
  echo Agent setup did not complete.
  pause
  exit /b 1
)
