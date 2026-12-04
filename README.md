# DATACRAFTR — AI-Assisted Dataset Annotation & Quality Management Platform

**Annotate • Validate • Train**

DATACRAFTR is a full-stack machine learning data-engineering platform for importing raw Vision and NLP datasets, creating precise annotations, running local AI pre-annotation, enforcing human review gates, inspecting dataset quality, managing immutable dataset versions, and exporting validated training bundles.

---

## 1. Problem Statement & Motivation

Machine learning models fail more often due to noisy labels, duplicate samples, train/val leakage, and unreviewed annotations than due to model architecture. Small ML teams and student researchers often lack an integrated, self-hosted platform that unifies interactive image & text annotation, local AI assistance, quality auditing, human review, and reproducible exports without paid cloud API lock-in.

## 2. Objectives & Intended Users

- **ML Engineers & Data Scientists:** Curate, inspect, version, and export validated COCO JSON, YOLO, Pascal VOC, JSON, JSONL, and CSV datasets.
- **Annotation Teams & Reviewers:** Collaborate via role-based tasks (`Administrator`, `Project Manager`, `Annotator`, `Reviewer`) with explicit review queues and audit trails.
- **Researchers & Portfolio Builders:** Run local PyTorch, Hugging Face, and scikit-learn models on CPU or GPU without external API costs.

## 3. Key Features

- **13 Functional Workspace Pages:** Dashboard, Projects, Import Dataset, Image Annotation, Text Annotation, AI Suggestions, Review Queue, Dataset Quality, Analytics, Team Tasks, Dataset Versions, Export Centre, and Settings.
- **Interactive Image Annotation Canvas:** Normalized `[0, 1]` coordinate transforms across zoom (`0.25x`–`4x`), pan, and fit-to-screen; Bounding Box (`B`), Polygon (`P`), Segmentation Mask (`M`), Keypoint (`K`), Select/Move/Resize handles (`V`), Whole-Image Classification (`C`), visibility toggles, label colors, custom attributes, and undo/redo (`Ctrl+Z`/`Ctrl+Y`).
- **Text Annotation Workspace:** Exact character-offset Named Entity Recognition (NER) span highlighting, custom span labeling, document sentiment tagging, and text classification.
- **Local AI Pre-Annotation:** PyTorch `FasterRCNN_MobileNet_V3_Large_320_FPN`, Hugging Face `transformers` NER/Sentiment, and a zero-download `scikit-learn` TF-IDF + Logistic Regression classifier. Never promotes AI suggestions directly as approved human annotations and reports unavailable models honestly.
- **Automated Dataset Quality Engine:** Checks for exact SHA-256 duplicates, perceptual 64-bit `dHash` near-duplicates, invalid bounding boxes, overlapping boxes (`IoU >= 0.80`), invalid entity spans, missing labels, empty annotations, inconsistent label names, and class imbalance with a transparent score formula.
- **Review Queue & RBAC:** Backend-enforced permissions for `Administrator`, `Project Manager`, `Annotator`, and `Reviewer`, with approve/reject/correction workflows, comments, bulk review, and review history.
- **Dataset Versioning & Export Centre:** Immutable snapshots, version diff comparison, safe restoration, and structurally validated COCO JSON, YOLO, Pascal VOC, JSON, JSONL, and CSV export packages.

---

## 4. Platform Screenshots

### 4.1 Real-Time Analytics Dashboard
Tracks projects, annotated/reviewed samples, quality score gauge, class distribution donut, progress curve, recent projects, and pending annotation tasks directly from database records.
![DATACRAFTR Dashboard](docs/screenshots/01-dashboard.png)

### 4.2 Interactive Image Annotation Workspace
Normalized bounding box, polygon, mask, and keypoint tools with corner resize handles, thumbnail strip, class shortcuts, custom attributes, and zoom/pan transforms.
![Image Annotation Workspace](docs/screenshots/02-image-annotation.png)

### 4.3 Text Annotation & NER Span Highlighting
Supports character-offset-locked NER span highlighting, document classification, and sentiment annotation on real-world corpora such as BBC News articles.
![Text Annotation Workspace](docs/screenshots/03-text-annotation.png)

### 4.4 Local AI Suggestions Queue
Runs local PyTorch FasterRCNN object detection and scikit-learn TF-IDF / Hugging Face NLP models with genuine confidence scores and human Accept/Reject gates.
![AI Suggestions](docs/screenshots/04-ai-suggestions.png)

### 4.5 Automated Dataset Quality Inspector
Detects duplicates, near-duplicates, invalid boxes/spans, overlapping annotations, missing labels, and class imbalance with resolve/dismiss actions and a documented score formula.
![Dataset Quality](docs/screenshots/05-dataset-quality.png)

### 4.6 Validated Export Centre
Generates and validates COCO JSON, YOLO, Pascal VOC, JSON, JSONL, and CSV bundles filtered by split, class, review status, or historical dataset version.
![Export Centre](docs/screenshots/06-export-centre.png)

---

## 5. Step-by-Step Usage Instructions

### Step 1: Install & Launch on Windows
```bat
git clone https://github.com/raguramrrp/90-days-90-projects-day-35-datacraftr.git
cd 90-days-90-projects-day-35-datacraftr
setup.bat
run.bat
```
Open **http://127.0.0.1:5173** (API Swagger docs: **http://127.0.0.1:8000/docs**).

### Step 2: Create Your Administrator Account
1. On the **Create Account** tab, register your first user (for example, `admin@datacraftr.org` with an 8+ character password).
2. The very first registered user on a clean database is automatically granted **`Administrator`** privileges.
3. *(Optional)* Sign out and create additional `Annotator` or `Reviewer` accounts to test multi-user permissions.

### Step 3: Create Vision & NLP Projects
1. Click **Create New Project** on the Dashboard (or go to **Projects**).
2. Create an `Object Detection` project (e.g., `Street & Objects` with labels `person`, `car`, `bicycle`, `dog`, `traffic light`) or a `Text Classification` project (e.g., `BBC News Corpus` with labels `tech`, `business`, `sport`, `entertainment`, `politics`).

### Step 4: Import Datasets (Images, ZIP, CSV, JSON, JSONL, TXT)
1. Open **Import Dataset** and select your target project.
2. Drag-and-drop images (`JPG`, `PNG`, `WEBP`, `TIFF`), `.zip` archives, or structured text files (`CSV`, `JSON`, `JSONL`, `TXT`).
3. For CSV/JSON/JSONL text imports, confirm the **Column Mapping** preview (`Text Column`, optional `Label` and `Split`) and click **Import**. Corrupted files are rejected explicitly, and SHA-256 duplicates are skipped automatically.

### Step 5: Annotate & Run Local AI Pre-Annotation
1. **Image Annotation:** Press `B` (Bounding Box), `P` (Polygon), `M` (Mask), `K` (Point), or `V` (Select/Move/Resize), pick a class (`1`–`9`), draw on the canvas, and save (`Ctrl+S`).
2. **Text Annotation:** Select `NER` or `Span` mode, highlight text directly with your cursor to lock character offsets, or switch to `Classification` / `Sentiment` for document tags.
3. **AI Suggestions:** Open **AI Suggestions**, pick a mode (`Image Object Detection` or `Local TF-IDF Text Classifier`), click **Run AI Pre-Annotation**, and **Accept** or **Reject** proposals (accepted items enter `pending` human review).

### Step 6: Inspect Quality, Review, Version & Export
1. Open **Dataset Quality** and click **Run Quality Check** to audit duplicates, invalid coordinates/spans, overlaps, missing labels, and class imbalance.
2. Open **Review Queue** to **Approve**, **Reject**, or request **Correction** with reviewer comments (including bulk review).
3. Open **Dataset Versions** to capture an immutable snapshot (`v1.0`), compare diffs between versions, or safely restore prior annotation states.
4. Open **Export Centre**, choose `COCO JSON`, `YOLO`, `Pascal VOC`, `JSON`, `JSONL`, or `CSV`, filter by splits/classes/reviewed-only, click **Generate Export Package**, and **Download** the validated archive.

*(Optional)* To populate synthetic demo datasets into a clean database, run from `backend\`:
```powershell
..\.venv\Scripts\python.exe -m app.cli seed-demo
```

---

## 6. Architecture & Data Flow

```
   [ Upload Datasets (JPG / PNG / WEBP / TIFF / TXT / CSV / JSON / JSONL / ZIP) ]
                                        │
                                        ▼
               [ Validation, Column Mapping & Duplicate Check ]
               ├── Pillow Image Verification & 64-bit Perceptual dHash
               ├── SHA-256 Deduplication & Zip-Slip / Size Guard
               └── LocalStorageBackend (data/storage/) Abstraction
                                        │
                                        ▼
                 [ Interactive Image & Text Annotation Workspaces ]
                 ├── Image SVG Canvas (BBox, Polygon, Mask, Point, Resize/Move)
                 └── Text Span Engine (Exact Character-Offset NER, Sentiment, Class)
                                        │
                                        ▼
                       [ Local AI Pre-Annotation Engine ]
                       ├── PyTorch FasterRCNN (Object Detection)
                       ├── Hugging Face Transformers (NER & Sentiment)
                       └── scikit-learn TF-IDF + LogisticRegression (Offline)
                                        │
                                        ▼
                   [ Human Review Queue & Dataset Quality Engine ]
                   ├── RBAC Review Gate (Approve / Reject / Correction)
                   └── Duplicate, BBox, Overlap, Span & Imbalance Checks
                                        │
                                        ▼
              [ Dataset Versioning (v1.0+) & Validated Export Centre ]
              ├── Immutable Manifest Snapshots, Diffs & Safe Restore
              └── COCO JSON, YOLO, Pascal VOC, JSON, JSONL & CSV Bundles
                                        │
                                        ▼
        [ FastAPI + SQLAlchemy 2.0 + Alembic <-> SQLite / PostgreSQL ]
                                        │
                                        ▼
           [ React 18 + TypeScript + Vite Dark Glass Workspace UI ]
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the Mermaid diagram and 16-table relational schema.

## 7. Technology Stack

- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS 3, Lucide React, Recharts, TanStack React Query, Zustand
- **Backend:** Python, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, PyJWT, bcrypt, psycopg
- **AI & Data:** PyTorch, TorchVision, Hugging Face Transformers, spaCy, OpenCV, Pillow, scikit-learn, NumPy, Pandas
- **Testing:** Pytest, Vitest, React Testing Library, Playwright

## 8. Project Directory Structure

```
90-days-90-projects-day-35-datacraftr/
├── README.md
├── QUICKSTART.md
├── DEMO_SCRIPT.md
├── LICENSE
├── .env.example
├── .gitignore
├── setup.bat
├── run.bat
├── test.bat
├── backend/
│   ├── alembic.ini
│   ├── alembic/
│   ├── pyproject.toml
│   ├── requirements.txt
│   ├── app/
│   └── tests/
├── frontend/
│   ├── package.json
│   └── src/
├── docs/
│   ├── screenshots/                # Platform feature screenshots
│   ├── ARCHITECTURE.md
│   ├── DEVELOPMENT_NOTES.md
│   ├── PROJECT_OVERVIEW.md
│   ├── TESTING.md
│   ├── TROUBLESHOOTING.md
│   └── USER_GUIDE.md
├── data/
│   └── README.md
└── scripts/
    ├── capture_16x9_screenshots.py
    └── verify_e2e_and_screenshots.py
```

## 9. Prerequisites & Environment Variables

- Windows 10/11, Python 3.11+ (verified on Python 3.14.7), Node.js 20+ (verified on v24.19.0).
- Optional: PostgreSQL 15+ (update `DATABASE_URL` in `.env`).
- Set `ALLOW_MODEL_DOWNLOAD=true` in `.env` to download PyTorch FasterRCNN (~74 MB) or Hugging Face NER/Sentiment weights on demand; keep `false` for offline-only mode (TF-IDF trains locally with zero downloads).

## 10. Testing Instructions & Actual Status

Run all backend and frontend checks on Windows:
```bat
test.bat
```
- **Backend Ruff Lint:** `PASS`
- **Backend Pytest Integration Suite (`backend/tests/test_datacraftr.py`):** `2 passed`
- **Frontend Production Build (`tsc -b && vite build`):** `PASS`
- **Frontend Vitest Suite (`App.test.tsx`):** `2 passed`
- **Playwright High-Res Screenshot & Route Verification:** `PASS` (13 routes verified & captured at 16:9 `3200x1800`)

## 11. Security, Privacy & Limitations

- Passwords hashed with `bcrypt`; JWT Bearer authentication and backend RBAC checks on every route.
- ZIP uploads block Zip Slip path traversal (`..`) and enforce a 250 MB uncompressed cap.
- Local SQLite is configured out of the box; switch `DATABASE_URL` to PostgreSQL for multi-worker concurrent production deployments.
- Raw full-set screenshots in `/screenshots/` and local runtime files (`data/storage/`, `*.db`, `.env`) are excluded via `.gitignore`.

## 12. License & Attribution

MIT License — see [LICENSE](LICENSE).

Sample UI screenshots feature public benchmark excerpts from [COCO / Ultralytics COCO128](https://cocodataset.org/) (CC BY 4.0) and the [BBC News Dataset](https://huggingface.co/datasets/SetFit/bbc-news) (for non-commercial research/portfolio demonstration).
