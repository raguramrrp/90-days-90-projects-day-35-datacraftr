@echo off
setlocal
echo ============================================================
echo   Starting DATACRAFTR (Backend + Frontend)
echo ============================================================

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Virtual environment .venv not found. Run setup.bat first.
    exit /b 1
)

if not exist "frontend\node_modules" (
    echo [ERROR] Frontend node_modules not found. Run setup.bat first.
    exit /b 1
)

echo Launching FastAPI backend on http://127.0.0.1:8000 ...
start "DATACRAFTR Backend" cmd /k "cd /d "%~dp0backend" && "%~dp0.venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"

echo Launching React + Vite frontend on http://127.0.0.1:5173 ...
start "DATACRAFTR Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"

echo.
echo DATACRAFTR URLs:
echo   Web UI:   http://127.0.0.1:5173
echo   API Docs: http://127.0.0.1:8000/docs
echo.
echo Close the spawned backend/frontend terminal windows to stop the servers.
endlocal
