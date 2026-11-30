"""Database engine and session management (Supabase PostgreSQL + SQLite fallback for tests)."""

from __future__ import annotations

import os
from collections.abc import Generator
from pathlib import Path

from dotenv import load_dotenv
from sqlmodel import Session, SQLModel, create_engine

_BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(_BACKEND_DIR / ".env")


def _normalize_db_url(raw_url: str) -> str:
    if raw_url.startswith("postgresql://"):
        return raw_url.replace("postgresql://", "postgresql+psycopg://", 1)
    if raw_url.startswith("postgres://"):
        return raw_url.replace("postgres://", "postgresql+psycopg://", 1)
    return raw_url


DATABASE_URL = _normalize_db_url(
    os.environ.get("DATABASE_URL", f"sqlite:///{_BACKEND_DIR / 'local_dev.db'}")
)

_connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(
    DATABASE_URL,
    echo=False,
    pool_pre_ping=True,
    connect_args=_connect_args,
)


def init_db() -> None:
    from sqlalchemy import text
    from app.models import entities  # noqa: F401

    SQLModel.metadata.create_all(engine)
    # Safe additive column migration for existing Supabase / SQLite tables
    with engine.begin() as conn:
        for col, col_type in (("batch_id", "VARCHAR DEFAULT 'batch_1'"), ("observation_date", "VARCHAR")):
            try:
                if DATABASE_URL.startswith("sqlite"):
                    cols = [r[1] for r in conn.execute(text("PRAGMA table_info(organoid_samples)")).fetchall()]
                    if col not in cols:
                        conn.execute(text(f"ALTER TABLE organoid_samples ADD COLUMN {col} {col_type}"))
                else:
                    conn.execute(text(f"ALTER TABLE organoid_samples ADD COLUMN IF NOT EXISTS {col} {col_type}"))
            except Exception:
                pass


def get_session() -> Generator[Session, None, None]:
    with Session(engine) as session:
        yield session
