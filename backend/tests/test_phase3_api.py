"""Phase 3 tests for FastAPI endpoints, QC engine, and multimodal comparison engine."""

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


def test_end_to_end_experiment_qc_and_compare() -> None:
    client = _make_test_client()
    try:
        assert client.get("/api/health").json() == {"status": "ok"}

        # 1. Create experiment
        exp_resp = client.post(
            "/api/experiments",
            json={
                "name": "Phase3 Test Study",
                "study_code": "P3-TEST-001",
                "description": "Multimodal test",
                "is_synthetic": True,
            },
        )
        assert exp_resp.status_code == 201
        exp_id = exp_resp.json()["id"]

        # 2. Pick 2 Control + 2 NeuroMod-X 10uM samples at d14 from synthetic benchmark
        ctrl_recs = [
            r
            for r in MANIFEST["synthetic_matched_benchmark"]
            if r["treatment"] == "Control" and r["timepoint"] == "d14"
        ][:2]
        trt_recs = [
            r
            for r in MANIFEST["synthetic_matched_benchmark"]
            if r["treatment"] == "NeuroMod-X" and r["concentration"] == 10.0 and r["timepoint"] == "d14"
        ][:2]

        run_ids: list[int] = []
        for rec in ctrl_recs + trt_recs:
            s_resp = client.post(
                f"/api/experiments/{exp_id}/samples",
                json={
                    "sample_code": rec["sample_id"],
                    "treatment": rec["treatment"],
                    "concentration": rec["concentration"],
                    "concentration_unit": rec["concentration_unit"],
                    "timepoint": rec["timepoint"],
                    "biological_replicate": rec["biological_replicate"],
                },
            )
            assert s_resp.status_code == 201
            sid = s_resp.json()["id"]

            # Upload MEA CSV (fast) and fluorescence TIFF (with mode='organoid_brightfield' for fast API test)
            mea_path = DATASETS_DIR / rec["mea_path"]
            with mea_path.open("rb") as f:
                m_resp = client.post(
                    f"/api/samples/{sid}/analyze/mea",
                    files={"file": (mea_path.name, f, "text/csv")},
                )
            assert m_resp.status_code == 201
            run_ids.append(m_resp.json()["id"])

            img_path = DATASETS_DIR / rec["image_path"]
            with img_path.open("rb") as f:
                i_resp = client.post(
                    f"/api/samples/{sid}/analyze/microscopy",
                    files={"file": (img_path.name, f, "image/tiff")},
                    data={"mode": "organoid_brightfield"},
                )
            assert i_resp.status_code == 201

        # 3. QC check (n=2 replicates -> suitable_with_warnings)
        qc_resp = client.get(f"/api/experiments/{exp_id}/quality")
        assert qc_resp.status_code == 200
        qc = qc_resp.json()
        assert qc["suitability_status"] == "suitable_with_warnings"
        assert any(i["code"] == "LOW_BIOLOGICAL_REPLICATES" for i in qc["issues"])

        # 4. Comparison & Timecourse
        cmp_resp = client.get(f"/api/experiments/{exp_id}/compare")
        assert cmp_resp.status_code == 200
        groups = cmp_resp.json()["groups"]
        assert len(groups) == 2
        trt_grp = next(g for g in groups if g["treatment"] == "NeuroMod-X")
        assert trt_grp["vs_control"]["mean_firing_rate_pct_change"] < 0

        tc_resp = client.get(f"/api/experiments/{exp_id}/timecourse")
        assert tc_resp.status_code == 200
        assert len(tc_resp.json()["series"]) == 2

        # 5. Flag a run and verify QC switches to 'limited'
        flag_resp = client.patch(f"/api/runs/{run_ids[0]}/review", json={"review_status": "flagged"})
        assert flag_resp.status_code == 200
        qc_after = client.get(f"/api/experiments/{exp_id}/quality").json()
        assert qc_after["suitability_status"] == "limited"
        assert any(i["code"] == "FLAGGED_RUN" for i in qc_after["issues"])

        # 6. Delete a run and verify deletion
        del_run_resp = client.delete(f"/api/runs/{run_ids[0]}")
        assert del_run_resp.status_code == 200
        assert del_run_resp.json()["deleted"] is True

        # 7. Delete the entire experiment and verify 404 on subsequent get
        del_exp_resp = client.delete(f"/api/experiments/{exp_id}")
        assert del_exp_resp.status_code == 200
        assert del_exp_resp.json()["deleted"] is True
        assert client.get(f"/api/experiments/{exp_id}").status_code == 404
    finally:
        app.dependency_overrides.clear()
