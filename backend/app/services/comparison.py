"""Comparison engine for control-treatment, dose-response, and longitudinal timecourses."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

import numpy as np
from scipy import stats

from app.models.entities import AnalysisRun, OrganoidSample


def _summarize(values: list[float]) -> dict[str, Any]:
    if not values:
        return {"n": 0, "mean": None, "std": None, "sem": None, "values": []}
    arr = np.asarray(values, dtype=np.float64)
    n = len(arr)
    std = float(np.std(arr, ddof=1)) if n > 1 else 0.0
    sem = float(std / np.sqrt(n)) if n > 1 else 0.0
    return {
        "n": n,
        "mean": round(float(np.mean(arr)), 4),
        "std": round(std, 4),
        "sem": round(sem, 4),
        "values": [round(float(v), 4) for v in arr],
    }


def _welch_p_value(ctrl_vals: list[float], trt_vals: list[float]) -> float | None:
    if len(ctrl_vals) < 2 or len(trt_vals) < 2:
        return None
    if np.std(ctrl_vals) == 0 and np.std(trt_vals) == 0:
        return None
    _, p = stats.ttest_ind(ctrl_vals, trt_vals, equal_var=False)
    return round(float(p), 6) if not np.isnan(p) else None


def compare_groups(
    samples: list[OrganoidSample],
    runs: list[AnalysisRun],
    timepoint: str | None = None,
) -> dict[str, Any]:
    """Compare control vs. treatments/doses linking structural (microscopy) and functional (MEA) metrics."""
    filtered_samples = [s for s in samples if timepoint is None or s.timepoint == timepoint]
    runs_by_sample: dict[int, list[AnalysisRun]] = defaultdict(list)
    for r in runs:
        if r.review_status != "flagged":
            runs_by_sample[r.sample_id].append(r)

    # Group by (treatment, concentration, unit) -> replicate_id -> metric lists
    grouped: dict[tuple[str, float, str], dict[int, dict[str, list[float]]]] = defaultdict(
        lambda: defaultdict(lambda: defaultdict(list))
    )

    for s in filtered_samples:
        gkey = (s.treatment, float(s.concentration), s.concentration_unit)
        for r in runs_by_sample.get(s.id, []):
            m = r.metrics_json
            if r.modality == "microscopy":
                if m.get("object_count") is not None:
                    grouped[gkey][s.biological_replicate]["object_count"].append(float(m["object_count"]))
                if m.get("mean_area_px") is not None:
                    grouped[gkey][s.biological_replicate]["mean_area_px"].append(float(m["mean_area_px"]))
            elif r.modality == "mea":
                if m.get("mean_firing_rate_hz") is not None:
                    grouped[gkey][s.biological_replicate]["mean_firing_rate_hz"].append(
                        float(m["mean_firing_rate_hz"])
                    )
                if m.get("synchrony_index") is not None:
                    grouped[gkey][s.biological_replicate]["synchrony_index"].append(float(m["synchrony_index"]))

    # Average technical runs within each biological replicate first
    group_summaries: list[dict[str, Any]] = []
    control_entry: dict[str, Any] | None = None

    for (treatment, conc, unit), rep_map in sorted(grouped.items(), key=lambda x: (x[0][0] != "Control", x[0][1])):
        rep_metrics: dict[str, list[float]] = defaultdict(list)
        for rep_id in sorted(rep_map):
            for metric_name, vals in rep_map[rep_id].items():
                rep_metrics[metric_name].append(float(np.mean(vals)))

        entry = {
            "treatment": treatment,
            "concentration": conc,
            "concentration_unit": unit,
            "n_biological_replicates": len(rep_map),
            "structural": {
                "object_count": _summarize(rep_metrics["object_count"]),
                "mean_area_px": _summarize(rep_metrics["mean_area_px"]),
            },
            "functional": {
                "mean_firing_rate_hz": _summarize(rep_metrics["mean_firing_rate_hz"]),
                "synchrony_index": _summarize(rep_metrics["synchrony_index"]),
            },
            "vs_control": {},
        }
        if treatment.lower() in {"control", "vehicle", "dmso"} and control_entry is None:
            control_entry = entry
        group_summaries.append(entry)

    # Compute statistical comparisons vs. Control using Welch's t-test
    if control_entry is not None:
        ctrl_obj = control_entry["structural"]["object_count"]["values"]
        ctrl_area = control_entry["structural"]["mean_area_px"]["values"]
        ctrl_mfr = control_entry["functional"]["mean_firing_rate_hz"]["values"]
        for entry in group_summaries:
            if entry is control_entry:
                continue
            trt_obj = entry["structural"]["object_count"]["values"]
            trt_area = entry["structural"]["mean_area_px"]["values"]
            trt_mfr = entry["functional"]["mean_firing_rate_hz"]["values"]
            entry["vs_control"] = {
                "statistical_method": "Welch_t_test (two-sided, biological replicates)",
                "object_count_p_value": _welch_p_value(ctrl_obj, trt_obj),
                "mean_area_px_p_value": _welch_p_value(ctrl_area, trt_area),
                "mean_firing_rate_hz_p_value": _welch_p_value(ctrl_mfr, trt_mfr),
                "object_count_pct_change": _pct_change(
                    control_entry["structural"]["object_count"]["mean"],
                    entry["structural"]["object_count"]["mean"],
                ),
                "mean_firing_rate_pct_change": _pct_change(
                    control_entry["functional"]["mean_firing_rate_hz"]["mean"],
                    entry["functional"]["mean_firing_rate_hz"]["mean"],
                ),
            }

    return {
        "timepoint_filter": timepoint,
        "groups": group_summaries,
    }


def _pct_change(baseline: float | None, current: float | None) -> float | None:
    if baseline is None or current is None or baseline == 0:
        return None
    return round(((current - baseline) / baseline) * 100.0, 2)


def build_timecourse(samples: list[OrganoidSample], runs: list[AnalysisRun]) -> dict[str, Any]:
    """Build longitudinal structural + functional trajectories grouped by treatment & timepoint."""
    runs_by_sample: dict[int, list[AnalysisRun]] = defaultdict(list)
    for r in runs:
        if r.review_status != "flagged":
            runs_by_sample[r.sample_id].append(r)

    # (treatment, conc, unit, timepoint) -> metric -> list of replicate values
    bucket: dict[tuple[str, float, str, str], dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    for s in samples:
        key = (s.treatment, float(s.concentration), s.concentration_unit, s.timepoint)
        for r in runs_by_sample.get(s.id, []):
            m = r.metrics_json
            if r.modality == "microscopy" and m.get("object_count") is not None:
                bucket[key]["object_count"].append(float(m["object_count"]))
            if r.modality == "microscopy" and m.get("mean_area_px") is not None:
                bucket[key]["mean_area_px"].append(float(m["mean_area_px"]))
            if r.modality == "mea" and m.get("mean_firing_rate_hz") is not None:
                bucket[key]["mean_firing_rate_hz"].append(float(m["mean_firing_rate_hz"]))

    series_map: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for (treatment, conc, unit, tp), metrics in sorted(bucket.items(), key=lambda x: (x[0][0], x[0][1], x[0][3])):
        label = f"{treatment} ({conc} {unit})"
        series_map[label].append(
            {
                "timepoint": tp,
                "object_count": _summarize(metrics["object_count"]),
                "mean_area_px": _summarize(metrics["mean_area_px"]),
                "mean_firing_rate_hz": _summarize(metrics["mean_firing_rate_hz"]),
            }
        )

    return {"series": [{"group": k, "points": v} for k, v in series_map.items()]}
