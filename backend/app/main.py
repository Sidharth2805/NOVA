"""FastAPI application entrypoint."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlmodel import Session

from app.api.routes import ARTIFACTS_DIR, router
from app.database.session import get_session, init_db
from app.models.entities import ArtifactBlob

_PROJECT_ROOT = Path(__file__).resolve().parents[2]
_FRONTEND_DIST = _PROJECT_ROOT / "frontend" / "dist"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    init_db()
    yield


app = FastAPI(
    title="NOVA - Brain Organoid Drug Screening & Intelligence Platform",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_origin_regex=r"https://.*\.onrender\.com",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
app.include_router(router)


@app.get("/artifacts/{filename:path}", include_in_schema=False)
def serve_artifact(filename: str, session: Session = Depends(get_session)):
    safe_name = Path(filename).name
    if not safe_name or safe_name != filename:
        raise HTTPException(status_code=404, detail="Artifact not found")
    disk_path = ARTIFACTS_DIR / safe_name
    if disk_path.is_file():
        return FileResponse(disk_path, media_type="image/png")
    blob = session.get(ArtifactBlob, safe_name)
    if blob and blob.data:
        ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
        disk_path.write_bytes(blob.data)
        return Response(content=blob.data, media_type=blob.content_type)
    raise HTTPException(status_code=404, detail="Artifact not found")


@app.get("/health", include_in_schema=False)
def health():
    return {"status": "ok"}

# Serve built React frontend in production (e.g., Render single-service deployment)
if _FRONTEND_DIST.is_dir():
    assets_dir = _FRONTEND_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str):
        if full_path.startswith(("api/", "artifacts/")):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (_FRONTEND_DIST / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(_FRONTEND_DIST.resolve()):
            return FileResponse(candidate)
        index_file = _FRONTEND_DIST / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)
        raise HTTPException(status_code=404, detail="Frontend build not found")
