@echo off
title Optivoya Travel Intelligence Platform
echo ===================================================
echo   Starting Optivoya (DreamTrip) Server...
echo   URL: http://localhost:8000
echo   Planner: http://localhost:8000/planner
echo ===================================================
echo.

python -m uvicorn app.main:app --reload --port 8000

if %ERRORLEVEL% neq 0 (
    echo.
    echo Server stopped with error code %ERRORLEVEL%.
    pause
)
