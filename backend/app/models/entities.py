"""SQLModel models for experiments, samples, and traceable analysis runs."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import JSON, Column, LargeBinary
from sqlmodel import Field, SQLModel


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Experiment(SQLModel, table=True):
    __tablename__ = "experiments"

    id: Optional[int] = Field(default=None, primary_key=True)
    name: str = Field(index=True)
    study_code: str = Field(index=True, unique=True)
    description: str = Field(default="")
    cell_line: str = Field(default="iPSC-derived cortical organoid")
    is_synthetic: bool = Field(default=False)
    created_at: datetime = Field(default_factory=_utcnow)


class OrganoidSample(SQLModel, table=True):
    __tablename__ = "organoid_samples"

    id: Optional[int] = Field(default=None, primary_key=True)
    experiment_id: int = Field(foreign_key="experiments.id", index=True)
    sample_code: str = Field(index=True)
    treatment: str = Field(index=True)  # e.g. "Control", "NeuroMod-X"
    concentration: float = Field(default=0.0)
    concentration_unit: str = Field(default="uM")
    exposure_duration_h: float = Field(default=24.0)
    timepoint: str = Field(default="d14", index=True)
    biological_replicate: int = Field(default=1)
    batch_id: str = Field(default="batch_1", index=True)
    observation_date: Optional[str] = Field(default=None)
    created_at: datetime = Field(default_factory=_utcnow)


class AnalysisRun(SQLModel, table=True):
    __tablename__ = "analysis_runs"

    id: Optional[int] = Field(default=None, primary_key=True)
    sample_id: int = Field(foreign_key="organoid_samples.id", index=True)
    modality: str = Field(index=True)  # "microscopy" | "mea"
    file_name: str
    file_path: str
    sha256: str = Field(index=True)
    model_version: str
    parameters_json: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    metrics_json: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    artifacts_json: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    warnings_json: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    metadata_json: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    review_status: str = Field(default="approved")  # "approved" | "flagged" | "pending"
    processing_time_s: float = Field(default=0.0)
    created_at: datetime = Field(default_factory=_utcnow)


class ArtifactBlob(SQLModel, table=True):
    """Persistent storage of generated PNG artifacts in PostgreSQL/SQLite."""

    __tablename__ = "artifact_blobs"

    filename: str = Field(primary_key=True)
    content_type: str = Field(default="image/png")
    data: bytes = Field(sa_column=Column(LargeBinary, nullable=False))
    created_at: datetime = Field(default_factory=_utcnow)
