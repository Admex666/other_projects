@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\streamlit.exe" (
    echo [ERROR] Virtual environment not found at ".venv\Scripts\streamlit.exe".
    echo Please create it and install dependencies:
    echo   python -m venv .venv
    echo   .venv\Scripts\pip install -e ".[dev]"
    pause
    exit /b 1
)

".venv\Scripts\streamlit.exe" run "app\streamlit_app.py" %*
if errorlevel 1 (
    echo.
    echo [ERROR] Streamlit exited with an error.
    pause
    exit /b %errorlevel%
)
