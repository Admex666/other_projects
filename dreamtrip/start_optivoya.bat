@echo off
setlocal enabledelayedexpansion
title Optivoya Travel Intelligence Platform

REM Find first available port starting at 8000 (bind check respects active listeners)
set "FIND_PORT_PY=import socket; free = 8000; exec('for p in range(8000, 8100):\n s=socket.socket()\n try:\n  s.bind((\"127.0.0.1\",p)); s.close(); free=p; break\n except OSError:\n  s.close()'); print(free)"

for /f "delims=" %%p in ('python -c "!FIND_PORT_PY!"') do set "PORT=%%p"
if "!PORT!"=="" set "PORT=8000"

echo ===================================================
echo   Starting Optivoya (DreamTrip) Server...
echo   URL:     http://localhost:!PORT!
echo   Planner: http://localhost:!PORT!/planner
echo   Mockup:  http://localhost:!PORT!/planner-mockup
echo ===================================================
echo.

python -m uvicorn app.main:app --reload --port !PORT!

if %ERRORLEVEL% neq 0 (
    echo.
    echo Server stopped with error code %ERRORLEVEL%.
    pause
)
