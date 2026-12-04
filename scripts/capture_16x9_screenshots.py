from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
FRONTEND_DIR = REPO_ROOT / "frontend"
RAW_SCREENSHOTS_DIR = REPO_ROOT / "screenshots"
DOCS_SCREENSHOTS_DIR = REPO_ROOT / "docs" / "screenshots"
PYTHON_EXE = REPO_ROOT / ".venv" / "Scripts" / "python.exe"

sys.path.insert(0, str(BACKEND_DIR))


def is_url_up(url: str) -> bool:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(url, timeout=1.5) as resp:
            return resp.status < 500
    except Exception:
        return False


def wait_for_url(url: str, timeout: float = 45.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if is_url_up(url):
            return
        time.sleep(0.5)
    raise TimeoutError(f"Timed out waiting for {url}")


def _kill_tree(proc: subprocess.Popen | None) -> None:
    if proc is not None and proc.poll() is None:
        subprocess.run(
            ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


def main() -> None:
    RAW_SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)
    DOCS_SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

    # Fetch user 1 and mint a temporary session token without altering DB password
    from app.core.security import create_access_token
    from app.database.models import User
    from app.database.session import SessionLocal
    from app.schemas.auth import UserOut

    with SessionLocal() as db:
        user = db.query(User).order_by(User.id.asc()).first()
        if user is None:
            raise RuntimeError("No user in database. Register or seed first.")
        token = create_access_token(str(user.id), {"role": user.global_role})
        user_json = UserOut.model_validate(user).model_dump_json()

    backend_port = 8011
    frontend_port = 5174
    backend_log = open(REPO_ROOT / "data" / "processed" / "shot_backend.log", "w", encoding="utf-8")
    frontend_log = open(REPO_ROOT / "data" / "processed" / "shot_frontend.log", "w", encoding="utf-8")

    env = os.environ.copy()
    env["VITE_PROXY_TARGET"] = f"http://127.0.0.1:{backend_port}"

    backend_proc = subprocess.Popen(
        [str(PYTHON_EXE), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(backend_port)],
        cwd=str(BACKEND_DIR),
        env=env,
        stdout=backend_log,
        stderr=backend_log,
    )
    wait_for_url(f"http://127.0.0.1:{backend_port}/health")

    frontend_proc = subprocess.Popen(
        ["cmd", "/c", f"npm run dev -- --host 127.0.0.1 --port {frontend_port}"],
        cwd=str(FRONTEND_DIR),
        env=env,
        stdout=frontend_log,
        stderr=frontend_log,
    )
    wait_for_url(f"http://127.0.0.1:{frontend_port}")

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            # Crisp 16:9 high resolution (1600x900 @ 2x DPR = 3200x1800)
            context = browser.new_context(
                viewport={"width": 1600, "height": 900},
                device_scale_factor=2,
            )
            page = context.new_page()
            page.goto(f"http://127.0.0.1:{frontend_port}", wait_until="domcontentloaded")
            page.evaluate(
                """([tok, usr]) => {
                    localStorage.setItem('datacraftr_token', tok);
                    localStorage.setItem('datacraftr_user', usr);
                }""",
                [token, user_json],
            )
            page.goto(f"http://127.0.0.1:{frontend_port}/", wait_until="networkidle")
            page.wait_for_selector("text=Build Better Datasets.", timeout=20000)
            page.wait_for_timeout(1500)

            routes = [
                ("/", "01_dashboard.png", "Build Better Datasets."),
                ("/projects", "02_projects.png", "Defined Classes"),
                ("/import", "03_import_dataset.png", "Project Dataset Files"),
                ("/annotate/image", "04_image_annotation.png", "Active Class Label"),
                ("/annotate/text", "05_text_annotation.png", "Highlighted Entities View"),
                ("/ai-suggestions", "06_ai_suggestions.png", "Suggestions Queue"),
                ("/review-queue", "07_review_queue.png", "Review Queue"),
                ("/quality", "08_dataset_quality.png", "Quality Score"),
                ("/analytics", "09_analytics.png", "Annotation Activity Over Time"),
                ("/tasks", "10_team_tasks.png", "Project Members"),
                ("/versions", "11_dataset_versions.png", "Version History"),
                ("/exports", "12_export_centre.png", "Export History"),
                ("/settings", "13_settings.png", "Keyboard Shortcut Reference"),
            ]

            for route, fname, marker in routes:
                page.click(f'a[href="{route}"]')
                page.wait_for_selector(f"text={marker}", timeout=15000)
                if route == "/ai-suggestions":
                    # Wait for projects dropdown & select Street & Objects to showcase live FasterRCNN detections
                    page.wait_for_selector("text=local tfidf classifier", timeout=15000)
                    page.select_option("select >> nth=0", label="Street & Objects")
                    page.wait_for_selector("text=Confidence:", timeout=15000)
                page.wait_for_timeout(1200)
                out_path = RAW_SCREENSHOTS_DIR / fname
                page.screenshot(path=str(out_path), full_page=False)
                print(f"Captured {out_path.name} ({out_path.stat().st_size} bytes)", flush=True)

            browser.close()

        # Copy 6 main feature screenshots into docs/screenshots/ for README
        featured = [
            ("01_dashboard.png", "01-dashboard.png"),
            ("04_image_annotation.png", "02-image-annotation.png"),
            ("05_text_annotation.png", "03-text-annotation.png"),
            ("06_ai_suggestions.png", "04-ai-suggestions.png"),
            ("08_dataset_quality.png", "05-dataset-quality.png"),
            ("12_export_centre.png", "06-export-centre.png"),
        ]
        for src_name, dst_name in featured:
            shutil.copy2(RAW_SCREENSHOTS_DIR / src_name, DOCS_SCREENSHOTS_DIR / dst_name)
        print("Copied 6 main feature screenshots to docs/screenshots/.", flush=True)
    finally:
        _kill_tree(backend_proc)
        _kill_tree(frontend_proc)
        if backend_log:
            backend_log.close()
        if frontend_log:
            frontend_log.close()
        for f in ("shot_backend.log", "shot_frontend.log"):
            p = REPO_ROOT / "data" / "processed" / f
            if p.exists():
                try:
                    p.unlink()
                except PermissionError:
                    pass


if __name__ == "__main__":
    main()
