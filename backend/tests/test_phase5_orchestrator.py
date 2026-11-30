"""Tests for the 5 Core Innovation Engines, NeuroResearch Orchestrator, CSV Export & Validation Centre."""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, create_engine
from sqlmodel.pool import StaticPool

from app.database.session import get_session
from app.main import app
from app.models.entities import AnalysisRun, Experiment, OrganoidSample
from app.services.orchestrator import orchestrate_experiment


def test_five_engines_orchestrator_and_exports() -> None:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    with Session(engine) as session:
        exp = Experiment(name="Orchestrator Study", study_code="ORCH-01", is_synthetic=True)
        session.add(exp)
        session.commit()
        session.refresh(exp)

        # Control d07 & d14 (batch_1), Treated d07 & d14 (batch_2) where firing drops 60% early while morphology is stable
        samples_spec = [
            ("CTRL-1-d07", "Control", 0.0, "d07", 1, "batch_1", 20, 4.0),
            ("CTRL-1-d14", "Control", 0.0, "d14", 1, "batch_1", 21, 4.2),
            ("TRT-1-d07", "DrugX", 5.0, "d07", 1, "batch_2", 20, 4.0),
            ("TRT-1-d14", "DrugX", 5.0, "d14", 1, "batch_2", 20, 1.4),
            ("TRT-NOM-d14", "DrugX", 5.0, "d14", 2, "batch_2", 20, None),  # Missing MEA -> NextBestExperiment
        ]
        for code, trt, conc, tp, rep, batch, obj_cnt, mfr in samples_spec:
            s = OrganoidSample(
                experiment_id=exp.id,
                sample_code=code,
                treatment=trt,
                concentration=conc,
                timepoint=tp,
                biological_replicate=rep,
                batch_id=batch,
            )
            session.add(s)
            session.commit()
            session.refresh(s)
            session.add(
                AnalysisRun(
                    sample_id=s.id,
                    modality="microscopy",
                    file_name=f"{code}.tif",
                    file_path=f"/tmp/{code}.tif",
                    sha256="abc123",
                    model_version="cellpose:test",
                    metrics_json={
                        "object_count": obj_cnt,
                        "mean_area_px": 450.0,
                        "mean_perimeter_px": 80.0,
                        "blur_laplacian_var": 55.0,
                        "mean_brightness": 110.0,
                    },
                )
            )
            if mfr is not None:
                session.add(
                    AnalysisRun(
                        sample_id=s.id,
                        modality="mea",
                        file_name=f"{code}.csv",
                        file_path=f"/tmp/{code}.csv",
                        sha256="def456",
                        model_version="scipy:test",
                        metrics_json={"mean_firing_rate_hz": mfr, "total_spikes": 120, "synchrony_index": 0.4},
                    )
                )
        session.commit()

        orch = orchestrate_experiment(session, exp.id)
        assert orch["neuromismatch"]["disagreement_count"] >= 1
        assert orch["neuromismatch"]["alerts"][0]["type"] == "FUNCTIONAL_SHIFT_WITHOUT_STRUCTURAL"
        assert any(i["code"] == "MULTI_BATCH_EXPERIMENT" for i in orch["driftguard"]["issues"])
        assert any(ins["early_electrical_shift"] for ins in orch["neurotimeline"]["timeline_insights"])
        assert any(r["category"] == "MISSING_MODALITY" for r in orch["next_best_experiment"]["recommendations"])
        assert orch["evidence_trace"]["total_linked_runs"] == 9

    def _override_session():
        with Session(engine) as s:
            yield s

    app.dependency_overrides[get_session] = _override_session
    try:
        client = TestClient(app)
        assert client.get(f"/api/experiments/{exp.id}/orchestrate").status_code == 200
        csv_resp = client.get(f"/api/experiments/{exp.id}/export/csv")
        assert csv_resp.status_code == 200
        assert "experiment_code,sample_code" in csv_resp.text
        val_resp = client.get("/api/validation/benchmark")
        assert val_resp.status_code == 200
        assert val_resp.json()["mean_dice"] > 0.5
    finally:
        app.dependency_overrides.clear()
