# DATACRAFTR Quickstart Guide

## 1. Automated Windows Setup

```bat
setup.bat
run.bat
```

Then open **http://127.0.0.1:5173** in your browser.
API Swagger docs are available at **http://127.0.0.1:8000/docs**.

## 2. Manual Setup

```powershell
# 1. Create and activate virtual environment
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# 2. Install backend dependencies
pip install -r backend\requirements.txt

# 3. Copy environment template
copy .env.example .env

# 4. Run database migrations
cd backend
alembic upgrade head
cd ..

# 5. Install frontend packages
cd frontend
npm install
cd ..
```

## 3. Running Servers Manually

Terminal 1 (Backend):
```powershell
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Terminal 2 (Frontend):
```powershell
cd frontend
npm run dev
```

## 4. Optional Demo Dataset Seed

A fresh installation starts completely empty (`0` projects, `0` samples) so real user data is never mixed with demo records.
If you want to explore with pre-built sample images and CSV text datasets:

```powershell
cd backend
..\.venv\Scripts\python.exe -m app.cli seed-demo
```

Demo login created by `seed-demo`:
- Email: `demo.admin@datacraftr.org`
- Password: `DemoAdmin!2026`

## 5. PostgreSQL Configuration (Optional Production DB)

Update `.env`:
```env
DATABASE_URL=postgresql+psycopg://datacraftr:your_password@localhost:5432/datacraftr
```
Then run `alembic upgrade head` from `backend/`.
