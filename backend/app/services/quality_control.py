"""Quality-control engine for experiment-level and group-level suitability checks."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from app.models.entities import AnalysisRun, Experiment, OrganoidSample


def evaluate_experiment_qc(
    experiment: Experiment,
    samples: list[OrganoidSample],
    runs: list[AnalysisRun],
) -> dict[str, Any]:
    """Assess whether data and metadata are suitable for drug-response comparison."""
    issues: list[dict[str, Any]] = []
    runs_by_sample: dict[int, list[AnalysisRun]] = defaultdict(list)
    for r in runs:
        runs_by_sample[r.sample_id].append(r)

    if not samples:
        return {
            "experiment_id": experiment.id,
            "suitability_status": "limited",
            "summary": "No samples registered in this experiment.",
            "issues": [{"severity": "error", "code": "NO_SAMPLES", "message": "No samples found."}],
            "group_replicate_counts": {},
        }

    # 1. Group biological replicate counts
    group_reps: dict[str, set[int]] = defaultdict(set)
    treatments_seen: set[str] = set()
    pixel_sizes_seen: set[float] = set()
    sampling_rates_seen: set[float] = set()

    for s in samples:
        treatments_seen.add(s.treatment.lower())
        key = f"{s.treatment} ({s.concentration} {s.concentration_unit}) @ {s.timepoint}"
        group_reps[key].add(s.biological_replicate)

        s_runs = runs_by_sample.get(s.id, [])
        if not s_runs:
            issues.append(
                {
                    "severity": "warning",
                    "code": "MISSING_ANALYSIS",
                    "sample_code": s.sample_code,
                    "message": f"Sample {s.sample_code} has no completed microscopy or MEA runs.",
                }
            )
        for r in s_runs:
            if r.review_status == "flagged":
                issues.append(
                    {
                        "severity": "error",
                        "code": "FLAGGED_RUN",
                        "sample_code": s.sample_code,
                        "run_id": r.id,
                        "message": f"{r.modality.upper()} run {r.id} ({r.file_name}) was flagged for poor quality.",
                    }
                )
            for w in r.warnings_json:
                sev = "error" if "No valid MEA channels" in w or "No segmented objects" in w else "warning"
                issues.append(
                    {
                        "severity": sev,
                        "code": f"{r.modality.upper()}_PIPELINE_WARNING",
                        "sample_code": s.sample_code,
                        "run_id": r.id,
                        "message": f"[{s.sample_code}] {w}",
                    }
                )
            if r.modality == "microscopy" and r.metadata_json.get("pixel_size_um") is not None:
                pixel_sizes_seen.add(float(r.metadata_json["pixel_size_um"]))
            if r.modality == "mea" and r.metadata_json.get("sampling_rate_hz") is not None:
                sampling_rates_seen.add(float(r.metadata_json["sampling_rate_hz"]))

    # 2. Check control group presence
    if not any("control" in t or "vehicle" in t or "dmso" in t for t in treatments_seen):
        issues.append(
            {
                "severity": "error",
                "code": "MISSING_CONTROL_GROUP",
                "message": "No Control/Vehicle group found; treatment comparisons cannot be anchored.",
            }
        )

    # 3. Check biological replicates per group (minimum n >= 3 recommended)
    rep_counts = {k: len(v) for k, v in sorted(group_reps.items())}
    for grp, cnt in rep_counts.items():
        if cnt < 3:
            issues.append(
                {
                    "severity": "warning",
                    "code": "LOW_BIOLOGICAL_REPLICATES",
                    "message": f"Group '{grp}' has only n={cnt} biological replicate(s) (recommended n >= 3).",
                }
            )

    # 4. Check acquisition consistency
    if len(pixel_sizes_seen) > 1:
        issues.append(
            {
                "severity": "warning",
                "code": "INCONSISTENT_IMAGE_CALIBRATION",
                "message": f"Multiple microscopy pixel calibrations detected: {sorted(pixel_sizes_seen)} um/px.",
            }
        )
    if len(sampling_rates_seen) > 1:
        issues.append(
            {
                "severity": "warning",
                "code": "INCONSISTENT_MEA_SAMPLING_RATE",
                "message": f"Multiple MEA sampling rates detected: {sorted(sampling_rates_seen)} Hz.",
            }
        )

    has_error = any(i["severity"] == "error" for i in issues)
    has_warning = any(i["severity"] == "warning" for i in issues)
    if has_error:
        status = "limited"
        summary = "Comparison is limited due to critical data or metadata issues; review errors before interpreting."
    elif has_warning:
        status = "suitable_with_warnings"
        summary = "Comparison can proceed, but quality warnings were detected and should be noted."
    else:
        status = "suitable"
        summary = "All quality-control checks passed."

    return {
        "experiment_id": experiment.id,
        "suitability_status": status,
        "summary": summary,
        "issue_count": len(issues),
        "issues": issues,
        "group_replicate_counts": rep_counts,
    }
