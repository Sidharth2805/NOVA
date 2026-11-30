"""Module 3: NeuroTimeline - Longitudinal Trend, Change-Point & Early-Shift Detection."""

from __future__ import annotations

from typing import Any

from app.models.entities import AnalysisRun, OrganoidSample
from app.services.comparison import build_timecourse


def _classify_trend(vals: list[float]) -> str:
    if len(vals) < 2:
        return "insufficient_timepoints"
    start, mid, end = vals[0], vals[len(vals) // 2], vals[-1]
    if abs(end - start) / (abs(start) + 1e-6) < 0.08:
        return "persists_stable"
    if len(vals) >= 3 and ((mid > start * 1.1 and end < mid * 0.9) or (mid < start * 0.9 and end > mid * 1.1)):
        return "reverses"
    return "increases" if end > start else "decreases"


def _first_shift_index(vals: list[float], pct_thresh: float = 20.0) -> int | None:
    if len(vals) < 2 or vals[0] == 0:
        return None
    for idx in range(1, len(vals)):
        if abs(vals[idx] - vals[0]) / abs(vals[0]) * 100.0 >= pct_thresh:
            return idx
    return None


def analyze_neurotimeline(
    samples: list[OrganoidSample],
    runs: list[AnalysisRun],
) -> dict[str, Any]:
    """Analyze longitudinal structural and functional trajectories for trends and early shifts."""
    tc = build_timecourse(samples, runs)
    insights: list[dict[str, Any]] = []

    for s in tc["series"]:
        pts = s["points"]
        if len(pts) < 2:
            continue
        tps = [p["timepoint"] for p in pts]
        obj_vals = [p["object_count"]["mean"] for p in pts if p["object_count"]["mean"] is not None]
        mfr_vals = [p["mean_firing_rate_hz"]["mean"] for p in pts if p["mean_firing_rate_hz"]["mean"] is not None]

        mfr_shift = _first_shift_index(mfr_vals)
        obj_shift = _first_shift_index(obj_vals)
        early_electrical = (
            mfr_shift is not None and (obj_shift is None or mfr_shift < obj_shift)
        )

        insights.append(
            {
                "group": s["group"],
                "timepoints": tps,
                "structural_trend": _classify_trend(obj_vals),
                "functional_trend": _classify_trend(mfr_vals),
                "early_electrical_shift": early_electrical,
                "summary": (
                    f"{s['group']}: structural={_classify_trend(obj_vals)}, "
                    f"functional={_classify_trend(mfr_vals)}"
                    + (
                        f" (electrical activity shifted earlier at {tps[mfr_shift]})."
                        if early_electrical and mfr_shift < len(tps)
                        else "."
                    )
                ),
            }
        )

    return {
        "series": tc["series"],
        "timeline_insights": insights,
    }
