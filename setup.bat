@echo off
setlocal enabledelayedexpansion
echo ============================================================
echo   DATACRAFTR - AI-Assisted Dataset Annotation Platform Setup
echo ============================================================

set PYTHON_CMD=python
where py >nul 2>&1
if %errorlevel% equ 0 (
    py -3.14 --version >nul 2>&1
    if %errorlevel% equ 0 set PYTHON_CMD=py -3.14
)

%PYTHON_CMD% --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python 3.11+ is not installed or not on PATH.
    exit /b 1
)

where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js 20+ is not installed or not on PATH.
    exit /b 1
)

%PYTHON_CMD% --version
node --version

if not exist ".venv" (
    echo [1/5] Creating Python virtual environment .venv...
    %PYTHON_CMD% -m venv .venv
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to create .venv.
        exit /b 1
    )
) else (
    echo [1/5] Reusing existing .venv.
)

echo [2/5] Installing backend Python dependencies...
.\.venv\Scripts\python.exe -m pip install --upgrade pip >nul
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if %errorlevel% neq 0 (
    echo [ERROR] Backend dependency installation failed.
    exit /b 1
)

echo [3/5] Installing frontend Node dependencies...
pushd frontend
call npm install
if %errorlevel% neq 0 (
    popd
    echo [ERROR] Frontend npm install failed.
    exit /b 1
)
popd

if not exist ".env" (
    if exist ".env.example" (
        echo [4/5] Creating .env from .env.example...
        copy .env.example .env >nul
    )
) else (
    echo [4/5] Existing .env preserved.
)

if not exist "data\storage" mkdir data\storage
if not exist "data\processed" mkdir data\processed
if not exist "data\sample" mkdir data\sample

echo [5/5] Applying Alembic database migrations...
pushd backend
..\.venv\Scripts\python.exe -m alembic upgrade head
if %errorlevel% neq 0 (
    popd
    echo [ERROR] Database migration failed. Check DATABASE_URL in .env.
    exit /b 1
)
popd

echo.
echo [SUCCESS] DATACRAFTR setup complete!
echo   - Start the app: run.bat
echo   - Optional demo data: .venv\Scripts\python.exe -m app.cli seed-demo (from backend\)
endlocal
