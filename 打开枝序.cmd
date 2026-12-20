@echo off
if exist "%~dp0.venv\Scripts\pythonw.exe" (
  start "" "%~dp0.venv\Scripts\pythonw.exe" "%~dp0launch.pyw"
) else (
  start "" pythonw "%~dp0launch.pyw"
)
