"""Module 1: NeuroMismatch - Structural-Functional Disagreement Detection."""

from __future__ import annotations

from typing import Any

from app.models.entities import AnalysisRun, OrganoidSample
from app.services.comparison import compare_groups


def detect_neuromismatch(
    samples: list[OrganoidSample],
    runs: list[AnalysisRun],
) -> dict[str, Any]:
    """Detect disagreements between microscopy morphology and MEA electrical activity."""
    cmp_data = compare_groups(samples, runs)
    groups = cmp_data["groups"]
    alerts: list[dict[str, Any]] = []

    for g in groups:
        vs = g.get("vs_control") or {}
        if not vs:
            continue
        struct_pct = vs.get("object_count_pct_change")
        func_pct = vs.get("mean_firing_rate_hz_p_value")
        mfr_pct = vs.get("mean_firing_rate_pct_change")

        if struct_pct is None or mfr_pct is None:
            continue

        label = f"{g['treatment']} ({g['concentration']} {g['concentration_unit']})"
        abs_s = abs(struct_pct)
        abs_f = abs(mfr_pct)

        if abs_f >= 25.0 and abs_s < 12.0:
            alerts.append(
                {
                    "group": label,
                    "type": "FUNCTIONAL_SHIFT_WITHOUT_STRUCTURAL",
                    "severity": "high",
                    "structural_pct_change": struct_pct,
                    "functional_pct_change": mfr_pct,
                    "responsible_metrics": ["mean_firing_rate_hz", "object_count"],
                    "mfr_p_value": func_pct,
                    "explanation": (
                        f"Electrical firing changed by {mfr_pct:+.1f}% while morphology remained stable "
                        f"({struct_pct:+.1f}%). Investigate functional synaptic/ion-channel modulation."
                    ),
                }
            )
        elif abs_s >= 20.0 and abs_f < 12.0:
            alerts.append(
                {
                    "group": label,
                    "type": "STRUCTURAL_SHIFT_WITHOUT_FUNCTIONAL",
                    "severity": "medium",
                    "structural_pct_change": struct_pct,
                    "functional_pct_change": mfr_pct,
                    "responsible_metrics": ["object_count", "mean_firing_rate_hz"],
                    "mfr_p_value": func_pct,
                    "explanation": (
                        f"Morphology changed by {struct_pct:+.1f}% while MEA firing remained stable "
                        f"({mfr_pct:+.1f}%). Surviving network may be compensating electrically."
                    ),
                }
            )
        elif (struct_pct > 15.0 and mfr_pct < -15.0) or (struct_pct < -15.0 and mfr_pct > 15.0):
            alerts.append(
                {
                    "group": label,
                    "type": "OPPOSITE_DIRECTION_DIVERGENCE",
                    "severity": "high",
                    "structural_pct_change": struct_pct,
                    "functional_pct_change": mfr_pct,
                    "responsible_metrics": ["object_count", "mean_firing_rate_hz"],
                    "mfr_p_value": func_pct,
                    "explanation": (
                        f"Structural ({struct_pct:+.1f}%) and functional ({mfr_pct:+.1f}%) metrics "
                        "diverged in opposite directions; review both modalities before interpreting."
                    ),
                }
            )

    return {
        "disagreement_count": len(alerts),
        "status": "disagreement_detected" if alerts else "concordant_or_insufficient",
        "alerts": alerts,
    }
