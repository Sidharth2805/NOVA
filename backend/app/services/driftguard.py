"""Module 2: Organoid DriftGuard - Experimental Reliability, Outliers, Blur & Batch Assessment."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

import numpy as np

from app.models.entities import AnalysisRun, Experiment, OrganoidSample
from app.services.quality_control import evaluate_experiment_qc


def run_driftguard(
    experiment: Experiment,
    samples: list[OrganoidSample],
    runs: list[AnalysisRun],
) -> dict[str, Any]:
    """Combine base QC checks with blur, illumination, outlier, baseline, and batch diagnostics."""
    base_qc = evaluate_experiment_qc(experiment, samples, runs)
    drift_alerts: list[dict[str, Any]] = []
    sample_by_id = {s.id: s for s in samples}

    # 1. Image blur & illumination checks
    for r in runs:
        if r.modality != "microscopy":
            continue
        m = r.metrics_json
        blur = m.get("blur_laplacian_var")
        bright = m.get("mean_brightness")
        if blur is not None and float(blur) < 20.0:
            drift_alerts.append(
                {
                    "severity": "warning",
                    "code": "BLURRY_IMAGE",
                    "run_id": r.id,
                    "message": f"Run {r.id} ({r.file_name}) has low sharpness (Laplacian var={blur} < 20).",
                }
            )
        if bright is not None and (float(bright) < 20.0 or float(bright) > 235.0):
            drift_alerts.append(
                {
                    "severity": "warning",
                    "code": "POOR_ILLUMINATION",
                    "run_id": r.id,
                    "message": f"Run {r.id} ({r.file_name}) has extreme brightness ({bright}/255).",
                }
            )

    # 2. Statistical outlier detection (|z| > 2.2) across samples
    for metric, modality in (("object_count", "microscopy"), ("mean_firing_rate_hz", "mea")):
        pts: list[tuple[int, str, float]] = []
        for r in runs:
            if r.modality == modality and r.metrics_json.get(metric) is not None:
                pts.append((r.id or 0, r.file_name, float(r.metrics_json[metric])))
        if len(pts) >= 4:
            vals = np.array([p[2] for p in pts], dtype=np.float64)
            std = float(np.std(vals))
            if std > 1e-6:
                mean = float(np.mean(vals))
                for rid, fname, v in pts:
                    z = abs(v - mean) / std
                    if z > 2.2:
                        drift_alerts.append(
                            {
                                "severity": "warning",
                                "code": "STATISTICAL_OUTLIER",
                                "run_id": rid,
                                "message": f"{fname}: {metric}={v:.3f} is a statistical outlier (|z|={z:.2f}).",
                            }
                        )

    # 3. Batch variation check
    batches = {s.batch_id for s in samples}
    if len(batches) > 1:
        drift_alerts.append(
            {
                "severity": "warning",
                "code": "MULTI_BATCH_EXPERIMENT",
                "message": f"Multiple batches detected ({sorted(batches)}); verify batch balance across groups.",
            }
        )

    # 4. Baseline morphological difference at earliest timepoint
    timepoints = sorted({s.timepoint for s in samples})
    if timepoints:
        earliest = timepoints[0]
        grp_areas: dict[str, list[float]] = defaultdict(list)
        for r in runs:
            if r.modality != "microscopy" or r.metrics_json.get("mean_area_px") is None:
                continue
            s = sample_by_id.get(r.sample_id)
            if s and s.timepoint == earliest:
                grp_areas[s.treatment].append(float(r.metrics_json["mean_area_px"]))
        if len(grp_areas) >= 2:
            means = [float(np.mean(v)) for v in grp_areas.values() if v]
            if means and min(means) > 0 and (max(means) - min(means)) / min(means) > 0.30:
                drift_alerts.append(
                    {
                        "severity": "warning",
                        "code": "BASELINE_GROUP_IMBALANCE",
                        "message": f"At earliest timepoint ({earliest}), baseline morphology differs by >30% across groups.",
                    }
                )

    all_issues = base_qc["issues"] + drift_alerts
    return {
        **base_qc,
        "issue_count": len(all_issues),
        "issues": all_issues,
        "drift_alert_count": len(drift_alerts),
    }
