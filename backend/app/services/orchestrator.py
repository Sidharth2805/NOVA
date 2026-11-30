"""NeuroResearch Orchestrator & Module 5: EvidenceTrace Provenance Bundle."""

from __future__ import annotations

from typing import Any

from sqlmodel import Session, select

from app.models.entities import AnalysisRun, Experiment, OrganoidSample
from app.services.comparison import compare_groups
from app.services.driftguard import run_driftguard
from app.services.neuromismatch import detect_neuromismatch
from app.services.neurotimeline import analyze_neurotimeline
from app.services.next_best_experiment import recommend_next_experiments


def orchestrate_experiment(session: Session, experiment_id: int) -> dict[str, Any]:
    """Coordinate all 5 innovation engines and build an EvidenceTrace provenance record."""
    exp = session.get(Experiment, experiment_id)
    if not exp:
        raise ValueError(f"Experiment {experiment_id} not found")
    samples = list(
        session.exec(select(OrganoidSample).where(OrganoidSample.experiment_id == experiment_id)).all()
    )
    s_ids = [s.id for s in samples if s.id is not None]
    runs = (
        list(session.exec(select(AnalysisRun).where(AnalysisRun.sample_id.in_(s_ids))).all())
        if s_ids
        else []
    )

    driftguard = run_driftguard(exp, samples, runs)
    comparison = compare_groups(samples, runs)
    neuromismatch = detect_neuromismatch(samples, runs)
    neurotimeline = analyze_neurotimeline(samples, runs)
    recommendations = recommend_next_experiments(samples, runs, driftguard, neuromismatch)

    # Module 5: EvidenceTrace — link every run, source file, mask/plot, and SHA-256
    evidence_links = [
        {
            "run_id": r.id,
            "sample_id": r.sample_id,
            "modality": r.modality,
            "file_name": r.file_name,
            "sha256": r.sha256,
            "model_version": r.model_version,
            "review_status": r.review_status,
            "metrics": r.metrics_json,
            "artifacts": r.artifacts_json,
            "warnings": r.warnings_json,
        }
        for r in runs
    ]

    return {
        "experiment_id": experiment_id,
        "orchestrator": "NeuroResearch_Orchestrator_v1",
        "driftguard": driftguard,
        "comparison": comparison,
        "neuromismatch": neuromismatch,
        "neurotimeline": neurotimeline,
        "next_best_experiment": recommendations,
        "evidence_trace": {
            "total_linked_runs": len(evidence_links),
            "records": evidence_links,
        },
    }
