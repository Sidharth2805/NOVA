"""Phase 4 tests for evidence-grounded Gemini AI assistant and ReportLab PDF export."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, create_engine
from sqlmodel.pool import StaticPool

from app.database.session import get_session
from app.main import app

REPO_ROOT = Path(__file__).resolve().parents[2]
DATASETS_DIR = REPO_ROOT / "datasets"
MANIFEST = json.loads((DATASETS_DIR / "manifest.json").read_text(encoding="utf-8"))


def _make_test_client() -> TestClient:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    def _override_session():
        with Session(engine) as s:
            yield s

    app.dependency_overrides[get_session] = _override_session
    return TestClient(app)


def test_ai_tool_calling_and_pdf_report() -> None:
    client = _make_test_client()
    try:
        exp_id = client.post(
            "/api/experiments",
            json={"name": "AI & PDF Study", "study_code": "P4-TEST-001", "is_synthetic": True},
        ).json()["id"]

        ctrl = next(r for r in MANIFEST["synthetic_matched_benchmark"] if r["treatment"] == "Control" and r["timepoint"] == "d14")
        trt = next(r for r in MANIFEST["synthetic_matched_benchmark"] if r["treatment"] == "NeuroMod-X" and r["concentration"] == 10.0 and r["timepoint"] == "d14")

        for rec in (ctrl, trt):
            sid = client.post(
                f"/api/experiments/{exp_id}/samples",
                json={
                    "sample_code": rec["sample_id"],
                    "treatment": rec["treatment"],
                    "concentration": rec["concentration"],
                    "concentration_unit": rec["concentration_unit"],
                    "timepoint": rec["timepoint"],
                    "biological_replicate": rec["biological_replicate"],
                },
            ).json()["id"]
            with (DATASETS_DIR / rec["mea_path"]).open("rb") as f:
                client.post(f"/api/samples/{sid}/analyze/mea", files={"file": ("mea.csv", f, "text/csv")})

        # 1. Test live Gemini tool-calling
        ask_resp = client.post(
            f"/api/experiments/{exp_id}/ask",
            json={"question": "Compare NeuroMod-X 10 uM with Control and list any quality limitations."},
        )
        assert ask_resp.status_code == 200
        ask_data = ask_resp.json()
        assert len(ask_data["tool_calls_used"]) >= 1
        ans = ask_data["answer"]
        assert "Measured Observation" in ans
        assert "Limitation" in ans

        # 2. Test PDF generation
        pdf_resp = client.get(f"/api/experiments/{exp_id}/report")
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers["content-type"] == "application/pdf"
        assert pdf_resp.content.startswith(b"%PDF-1.")
        assert len(pdf_resp.content) > 2000
    finally:
        app.dependency_overrides.clear()
