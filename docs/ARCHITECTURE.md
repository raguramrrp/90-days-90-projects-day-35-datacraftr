# Architecture — DATACRAFTR

## System Diagram

```mermaid
flowchart LR
    UI["React + TypeScript + Tailwind UI<br/>(13 Workspace Pages)"] -->|JWT Bearer / REST| API["FastAPI Backend<br/>(/api/v1)"]
    API --> AUTH["RBAC & JWT Security<br/>(Administrator, PM, Annotator, Reviewer)"]
    API --> IMP["Importer Service<br/>(Pillow, dHash, ZIP, CSV/JSON/JSONL)"]
    API --> AI["AI Suggestion Engine<br/>(TorchVision, Transformers, scikit-learn TF-IDF)"]
    API --> QUAL["Quality Inspection Engine<br/>(Duplicates, BBox, Spans, Balance)"]
    API --> VER["Version & Export Engines<br/>(COCO, YOLO, Pascal VOC, JSON/CSV)"]
    IMP --> STG["StorageBackend<br/>(LocalStorageBackend -> data/storage)"]
    VER --> STG
    API --> DB[("SQLAlchemy 2.0 + Alembic<br/>(SQLite / PostgreSQL)")]
```

## Database Schema (16 Relational Tables)

1. `users` — User accounts, bcrypt hashes, global roles, UI preferences.
2. `projects` — Dataset projects, task modality type, archive status, settings.
3. `project_members` — Per-project RBAC role assignments (`Administrator`, `Project Manager`, `Annotator`, `Reviewer`).
4. `datasets` — Import batches, modality, column mapping configuration.
5. `dataset_files` — File metadata, SHA-256 hash, perceptual dHash, dimensions, text content, split, annotation status.
6. `labels` — Project taxonomy classes, colors, keyboard shortcuts.
7. `image_annotations` — Normalized `bbox`, `polygon`, `point`, `classification`, `mask` geometries & confidence.
8. `text_annotations` — Exact character offsets (`start_offset`, `end_offset`), `selected_text`, `sentiment_value`.
9. `annotation_attributes` — Custom `key=value` attributes linked to image or text annotations.
10. `ai_suggestions` — Pending/accepted/rejected AI proposals with model name & genuine confidence.
11. `review_records` — Immutable audit log of `approved`, `rejected`, and `needs_correction` decisions.
12. `quality_issues` — Detected dataset issues (`severity`, `explanation`, `suggested_correction`, `status`).
13. `annotation_tasks` — Collaborative tasks, priorities, due dates, assignees, and threaded comments.
14. `dataset_versions` — Immutable snapshots (`manifest_json`, `stats_json`, `version_number`).
15. `export_jobs` — Export archive metadata and structural validation status.
16. `activity_logs` — Workspace event log for dashboard notifications and auditing.
