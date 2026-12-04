# Testing Documentation — DATACRAFTR

## Automated Test Suites

### 1. Backend Integration & Unit Tests (`backend/tests/test_datacraftr.py`)
Covers end-to-end API and database verification against an isolated temporary SQLite database and local storage root:
- User registration, first-user Administrator grant, JWT authentication, and RBAC permission checks (Annotator vs Reviewer vs Administrator, non-member project isolation).
- Fresh installation empty dashboard verification (`0` projects, `null` quality score).
- Project creation, label taxonomy setup, and project membership assignment.
- Dataset importing: PNG images, ZIP extraction, corrupted image rejection, unsupported `.exe` rejection, SHA-256 duplicate detection, and CSV column mapping (`text`, `label`, `split`).
- Image annotation CRUD (bounding boxes + custom attributes) and Text annotation CRUD (character-offset-locked NER spans).
- Quality inspection engine (invalid bounding box detection, transparent score computation, re-check recovery to `100.0`).
- Review workflow (approval, rejection, reviewer comment, RBAC restriction).
- Team task assignment and threaded comments.
- Dataset version snapshots, duplicate-version-tag protection, version diff comparison, and safe annotation restoration.
- Local TF-IDF + LogisticRegression AI suggestion generation, calibrated confidence scoring, and suggestion acceptance into pending human review.
- Export generation and structural validation across `coco_json`, `yolo`, `pascal_voc`, `json`, `jsonl`, and `csv`.

### 2. Frontend Build & Component Tests (`frontend/src/test/App.test.tsx`)
- TypeScript strict compilation (`tsc -b`) and Vite production bundling (`vite build`).
- Vitest + React Testing Library tests verifying the sign-in screen and authenticated rendering of all 13 navigation routes.

### 3. Live E2E Playwright Verification (`scripts/verify_e2e_and_screenshots.py`)
- Boots the FastAPI backend + Vite dev server, seeds an isolated E2E database, logs in via Chromium, navigates all 13 workspace routes, and captures genuine screenshots (`dashboard.png`, `image-annotation.png`, `quality-check.png`).

## Execution Command
```bat
test.bat
```
