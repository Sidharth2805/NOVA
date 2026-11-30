"""Phase 2 end-to-end tests for Microscopy and MEA analysis pipelines."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from app.services.image_analysis import analyze_microscopy_image
from app.services.mea_analysis import analyze_mea_recording

REPO_ROOT = Path(__file__).resolve().parents[2]
DATASETS_DIR = REPO_ROOT / "datasets"
MANIFEST = json.loads((DATASETS_DIR / "manifest.json").read_text(encoding="utf-8"))


def test_fluorescence_cellpose_calibrated(tmp_path: Path) -> None:
    rec = MANIFEST["real_cell_fluorescence"][1]
    res = analyze_microscopy_image(
        DATASETS_DIR / rec["image_path"],
        tmp_path,
        mode="cellpose",
    )
    assert res["metrics"]["object_count"] >= 15
    assert res["pixel_size_um"] == 0.29
    assert res["metrics"]["total_area_um2"] is not None
    assert not res["warnings"]
    for p in res["artifacts"].values():
        assert Path(p).exists()


def test_zenodo_organoid_brightfield_and_ground_truth(tmp_path: Path) -> None:
    rec = MANIFEST["real_organoid_microscopy"][0]
    res = analyze_microscopy_image(
        DATASETS_DIR / rec["image_path"],
        tmp_path,
        mode="organoid_brightfield",
    )
    assert res["metrics"]["object_count"] >= 1
    assert res["pixel_size_um"] is None
    assert any("calibration" in w.lower() for w in res["warnings"])
    gt_mask = np.load(DATASETS_DIR / rec["mask_path"])
    gt_area = float(np.sum(gt_mask > 0))
    # Brightfield Otsu should be within reasonable range of ground-truth organoid area
    assert res["metrics"]["total_area_px"] > gt_area * 0.3


def test_synthetic_missing_calibration_qc(tmp_path: Path) -> None:
    rec = next(
        r
        for r in MANIFEST["synthetic_matched_benchmark"]
        if r["treatment"] == "NeuroMod-X" and r["concentration"] == 10.0 and r["biological_replicate"] == 1 and r["timepoint"] == "d21"
    )
    res = analyze_microscopy_image(DATASETS_DIR / rec["image_path"], tmp_path, mode="cellpose")
    assert res["pixel_size_um"] is None
    assert res["metrics"]["total_area_um2"] is None
    assert any("calibration" in w.lower() for w in res["warnings"])


def test_public_mea_h5_ingestion(tmp_path: Path) -> None:
    rec = MANIFEST["real_mea_electrophysiology"][0]
    res = analyze_mea_recording(DATASETS_DIR / rec["file_path"], tmp_path)
    assert res["n_channels"] > 0
    assert res["duration_s"] > 0
    assert Path(res["artifacts"]["mea_plot_png"]).exists()


def test_synthetic_mea_normal_and_noisy_channel_qc(tmp_path: Path) -> None:
    ctrl = next(
        r
        for r in MANIFEST["synthetic_matched_benchmark"]
        if r["treatment"] == "Control" and r["biological_replicate"] == 1 and r["timepoint"] == "d14"
    )
    res_ctrl = analyze_mea_recording(DATASETS_DIR / ctrl["mea_path"], tmp_path)
    assert res_ctrl["sampling_rate_hz"] == 10000.0
    assert len(res_ctrl["valid_channels"]) == 4
    assert res_ctrl["metrics"]["total_spikes"] > 10
    assert res_ctrl["metrics"]["mean_firing_rate_hz"] > 0.5

    noisy = next(
        r
        for r in MANIFEST["synthetic_matched_benchmark"]
        if r["treatment"] == "NeuroMod-X" and r["concentration"] == 1.0 and r["biological_replicate"] == 2 and r["timepoint"] == "d14"
    )
    res_noisy = analyze_mea_recording(DATASETS_DIR / noisy["mea_path"], tmp_path)
    assert "ch3_uV" in res_noisy["noisy_channels"]
    assert any("noisy" in w.lower() for w in res_noisy["warnings"])
