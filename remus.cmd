@echo off
rem Doble clic para arrancar Remus en Windows (llama a remus.ps1).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0remus.ps1" %*
if errorlevel 1 pause
