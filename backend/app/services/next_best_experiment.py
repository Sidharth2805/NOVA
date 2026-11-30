"""Module 4: NextBestExperiment - Intelligent Research Recommendations."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from app.models.entities import AnalysisRun, OrganoidSample


def recommend_next_experiments(
    samples: list[OrganoidSample],
    runs: list[AnalysisRun],
    driftguard: dict[str, Any],
    neuromismatch: dict[str, Any],
) -> dict[str, Any]:
    """Generate prioritized, evidence-backed recommendations for missing or uncertain data."""
    recs: list[dict[str, str]] = []
    runs_by_sample: dict[int, set[str]] = defaultdict(set)
    for r in runs:
        runs_by_sample[r.sample_id].add(r.modality)

    missing_mea = [s.sample_code for s in samples if "microscopy" in runs_by_sample[s.id] and "mea" not in runs_by_sample[s.id]]
    missing_img = [s.sample_code for s in samples if "mea" in runs_by_sample[s.id] and "microscopy" not in runs_by_sample[s.id]]

    if missing_mea:
        recs.append(
            {
                "priority": "HIGH",
                "category": "MISSING_MODALITY",
                "action": f"Upload MEA recordings for {len(missing_mea)} sample(s): {', '.join(missing_mea[:4])}.",
                "reason": "Samples have microscopy data without paired MEA recordings, blocking structural-functional NeuroMismatch analysis.",
            }
        )
    if missing_img:
        recs.append(
            {
                "priority": "HIGH",
                "category": "MISSING_MODALITY",
                "action": f"Upload microscopy images for {len(missing_img)} sample(s): {', '.join(missing_img[:4])}.",
                "reason": "MEA recordings lack paired morphology images to verify whether firing changes are accompanied by structural remodeling.",
            }
        )

    codes = {i["code"] for i in driftguard.get("issues", [])}
    if "MISSING_CONTROL_GROUP" in codes:
        recs.append(
            {
                "priority": "HIGH",
                "category": "EXPERIMENTAL_DESIGN",
                "action": "Register at least n=3 Vehicle/Control biological replicates.",
                "reason": "Treatment effects and Welch's t-test statistics cannot be anchored without a Control group.",
            }
        )
    if "LOW_BIOLOGICAL_REPLICATES" in codes:
        recs.append(
            {
                "priority": "MEDIUM",
                "category": "STATISTICAL_POWER",
                "action": "Increase biological replicates to n >= 3 per treatment/timepoint group.",
                "reason": "Groups with n < 3 lack sufficient statistical power for reliable p-values and uncertainty bounds.",
            }
        )
    if any("calibration" in i.get("message", "").lower() for i in driftguard.get("issues", [])):
        recs.append(
            {
                "priority": "MEDIUM",
                "category": "CALIBRATION",
                "action": "Supply physical pixel size (um/px) for uncalibrated microscopy images.",
                "reason": "Area is currently restricted to pixels; physical um^2 units are required for cross-lab comparison.",
            }
        )
    if neuromismatch.get("disagreement_count", 0) > 0:
        recs.append(
            {
                "priority": "MEDIUM",
                "category": "MECHANISTIC_FOLLOWUP",
                "action": "Add an intermediate timepoint or washout recovery recording for divergent groups.",
                "reason": "NeuroMismatch detected structural-functional divergence; longitudinal follow-up clarifies whether electrical shifts precede structural changes.",
            }
        )

    return {
        "recommendation_count": len(recs),
        "recommendations": recs,
    }
