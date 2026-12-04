@echo off
setlocal
echo ============================================================
echo   Running DATACRAFTR Test Suite
echo ============================================================

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Virtual environment .venv not found. Run setup.bat first.
    exit /b 1
)

echo [1/3] Running Backend Ruff Lint and Pytest Suite...
pushd backend
..\.venv\Scripts\python.exe -m ruff check app tests
if %errorlevel% neq 0 (
    popd
    echo [FAIL] Ruff lint failed.
    exit /b 1
)
..\.venv\Scripts\python.exe -m pytest -v
if %errorlevel% neq 0 (
    popd
    echo [FAIL] Backend pytest suite failed.
    exit /b 1
)
popd

echo [2/3] Building Frontend TypeScript + Vite Bundle...
pushd frontend
call npm run build
if %errorlevel% neq 0 (
    popd
    echo [FAIL] Frontend build failed.
    exit /b 1
)

echo [3/3] Running Frontend Vitest Suite...
call npm test
if %errorlevel% neq 0 (
    popd
    echo [FAIL] Frontend tests failed.
    exit /b 1
)
popd

echo.
echo [PASS] All backend and frontend checks passed!
endlocal
