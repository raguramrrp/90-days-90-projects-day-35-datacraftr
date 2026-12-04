# Troubleshooting — DATACRAFTR

### 1. `Email is invalid` on `.local` addresses
`email-validator` rejects reserved TLDs like `.local`. Use a standard domain format such as `user@datacraftr.org` or `admin@example.com`.

### 2. AI Suggestions reports `model_unavailable`
By default `.env` sets `ALLOW_MODEL_DOWNLOAD=false`. Either:
- Set `ALLOW_MODEL_DOWNLOAD=true` in `.env` and restart the backend so PyTorch/Hugging Face can cache weights once, OR
- Annotate at least 4 text samples across 2+ classes to use the offline `sklearn-tfidf-logreg` classifier.

### 3. Port `8000` or `5173` already in use
Stop any background uvicorn/vite node process or change the port in `run.bat` and `frontend/vite.config.ts`.

### 4. Alembic migration errors on existing SQLite file
Delete `data/processed/datacraftr.db` (if safe/empty) and re-run `alembic upgrade head` from `backend/`.
