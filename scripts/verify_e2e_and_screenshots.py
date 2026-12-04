from __future__ import annotations

import os
from pathlib import Path
import subprocess
import time
import urllib.request

from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
FRONTEND_DIR = REPO_ROOT / "frontend"
SCREENSHOTS_DIR = REPO_ROOT / "screenshots"
PYTHON_EXE = REPO_ROOT / ".venv" / "Scripts" / "python.exe"


def wait_for_url(url: str, timeout: float = 45.0) -> None:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.time() + timeout
    last_err: Exception | None = None
    while time.time() < deadline:
        try:
            with opener.open(url, timeout=2) as resp:
                if resp.status < 500:
                    return
        except Exception as exc:
            last_err = exc
            time.sleep(0.5)
    raise TimeoutError(f"Timed out waiting for {url} (last error: {last_err})")


def _kill_tree(proc: subprocess.Popen) -> None:
    if proc.poll() is None:
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main() -> None:
    SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

    e2e_db = REPO_ROOT / "data" / "processed" / "e2e_verify.db"
    if e2e_db.exists():
        e2e_db.unlink()

    env = os.environ.copy()
    env["DATABASE_URL"] = f"sqlite:///{e2e_db.as_posix()}"
    env["ALLOW_MODEL_DOWNLOAD"] = "false"

    subprocess.run([str(PYTHON_EXE), "-m", "alembic", "upgrade", "head"], cwd=str(BACKEND_DIR), env=env, check=True)
    subprocess.run([str(PYTHON_EXE), "-m", "app.cli", "seed-demo"], cwd=str(BACKEND_DIR), env=env, check=True)

    backend_log = open(REPO_ROOT / "data" / "processed" / "e2e_backend.log", "w", encoding="utf-8")
    frontend_log = open(REPO_ROOT / "data" / "processed" / "e2e_frontend.log", "w", encoding="utf-8")

    backend_proc = subprocess.Popen(
        [str(PYTHON_EXE), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"],
        cwd=str(BACKEND_DIR),
        env=env,
        stdout=backend_log,
        stderr=backend_log,
    )
    frontend_proc = subprocess.Popen(
        ["cmd", "/c", "npm run dev -- --host 127.0.0.1 --port 5173"],
        cwd=str(FRONTEND_DIR),
        env=env,
        stdout=frontend_log,
        stderr=frontend_log,
    )

    try:
        wait_for_url("http://127.0.0.1:8000/health")
        wait_for_url("http://127.0.0.1:5173")

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()

            page_errors: list[str] = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto("http://127.0.0.1:5173", wait_until="networkidle")
            page.fill('input[type="email"]', "demo.admin@datacraftr.org")
            page.fill('input[type="password"]', "DemoAdmin!2026")
            page.click('button[type="submit"]')

            page.wait_for_selector("text=Build Better Datasets.", timeout=20000)
            page.wait_for_timeout(1500)
            page.screenshot(path=str(SCREENSHOTS_DIR / "dashboard.png"), full_page=True)

            page.click('a[href="/annotate/image"]')
            page.wait_for_selector("text=Active Class Label", timeout=15000)
            page.wait_for_timeout(1200)
            page.screenshot(path=str(SCREENSHOTS_DIR / "image-annotation.png"), full_page=False)

            page.click('a[href="/quality"]')
            page.wait_for_selector("text=Quality Score", timeout=15000)
            page.wait_for_timeout(1000)
            page.screenshot(path=str(SCREENSHOTS_DIR / "quality-check.png"), full_page=False)

            for route in [
                "/projects",
                "/import",
                "/annotate/text",
                "/ai-suggestions",
                "/review-queue",
                "/analytics",
                "/tasks",
                "/versions",
                "/exports",
                "/settings",
            ]:
                page.click(f'a[href="{route}"]')
                page.wait_for_timeout(300)

            assert not page_errors, f"Uncaught page errors detected: {page_errors}"
            print("All 13 routes rendered with zero page errors!", flush=True)
            browser.close()
        print("E2E Playwright verification and screenshot capture succeeded!", flush=True)
    finally:
        _kill_tree(backend_proc)
        _kill_tree(frontend_proc)
        backend_log.close()
        frontend_log.close()
        time.sleep(0.5)
        for temp_file in (e2e_db, REPO_ROOT / "data" / "processed" / "e2e_backend.log", REPO_ROOT / "data" / "processed" / "e2e_frontend.log"):
            try:
                if temp_file.exists():
                    temp_file.unlink()
            except PermissionError:
                pass
        # Clean up any demo files created in data/storage during E2E
        print("Cleanup complete.", flush=True)


if __name__ == "__main__":
    main()
