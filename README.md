# Brain Organoid Drug Screening & Intelligence Platform

A software-first, multimodal brain-organoid analysis platform linking microscopy morphology, MEA electrophysiology, quality-aware comparisons, evidence-grounded Gemini AI explanations, and traceable ReportLab PDF reports.

## Architecture
- **Backend**: Python 3.13 + FastAPI + SQLModel + Supabase PostgreSQL (`backend/`)
- **Scientific Pipelines**: Cellpose 4.2.1.1 (CPU), OpenCV, scikit-image, SciPy, h5py, Matplotlib
- **AI Assistant**: Google Gemini (`gemini-2.5-flash`) with deterministic tool-calling (`v1beta`)
- **PDF Reporting**: ReportLab (`GET /api/experiments/{id}/report`)
- **Frontend**: React + Vite + TypeScript + Tailwind CSS + TanStack Query + Recharts (`frontend/`)

## Running Locally
### 1. Backend
```powershell
cd backend
$env:PYTHONPATH = (Get-Location).Path
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 2. Frontend
```powershell
cd frontend
npm run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173` in your browser.
