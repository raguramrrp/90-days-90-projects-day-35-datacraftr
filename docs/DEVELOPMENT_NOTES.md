# Development Notes — DATACRAFTR

## Key Architectural Decisions

- **Normalized Coordinates (`[0, 1]`):** Image bounding boxes, polygons, masks, and points are stored in `[0, 1]` relative image space. This keeps annotations resolution-independent across responsive viewports, zoom (`0.25x`–`4x`), and pan transforms, and converts cleanly to pixel COCO/VOC or normalized YOLO exports.
- **Database Portability:** Models use portable SQLAlchemy types (`JSON`, `DateTime(timezone=True)`, `Text`) and Alembic `render_as_batch=True` so both SQLite (instant Windows setup) and PostgreSQL (`postgresql+psycopg://...`) share identical schema migrations.
- **Honest Local AI Execution:** `ALLOW_MODEL_DOWNLOAD=false` prevents surprise multi-hundred-MB downloads during offline testing. When weights are absent, the backend reports `model_unavailable` instead of faking predictions or confidence scores. Meanwhile, `sklearn-tfidf-logreg` trains locally on >=4 project samples across >=2 classes with calibrated probabilities.
- **Transparent Quality Score Formula:**
  `Quality Score = clamp(0, 100, 100 - ((8 * open_high + 3.5 * open_medium + 1 * open_low) / max(total_files, 5)) * 12.5)`
  Returns `null` when a project has 0 files.
