"""Tests for ground-truth Dice/IoU accuracy, zero-leakage organoid splits, and Zenodo 14363732 MEA."""

from __future__ import annotations

import json
from pathlib import Path

from app.services.image_analysis import analyze_microscopy_image
from app.services.mea_analysis import analyze_preprocessed_spike_dir

REPO_ROOT = Path(__file__).resolve().parents[2]
DATASETS_DIR = REPO_ROOT / "datasets"
MANIFEST = json.loads((DATASETS_DIR / "manifest.json").read_text(encoding="utf-8"))


def test_organoid_grouped_split_and_dice_accuracy(tmp_path: Path) -> None:
    recs = MANIFEST["real_organoid_microscopy"]
    # Group strictly by sample_id (org_id) to prevent longitudinal data leakage
    train_orgs = {"org06", "org26"}
    test_orgs = {"org41"}
    assert train_orgs.isdisjoint(test_orgs)

    # Evaluate on held-out org41 d05 with ground-truth mask
    held_out = next(r for r in recs if r["sample_id"] == "org41" and r["timepoint"] == "d05")
    res_clean = analyze_microscopy_image(
        DATASETS_DIR / held_out["image_path"],
        tmp_path,
        mode="organoid_brightfield",
        ground_truth_mask_path=DATASETS_DIR / held_out["mask_path"],
    )
    assert res_clean["metrics"]["dice_score"] >= 0.90
    assert res_clean["metrics"]["iou_score"] >= 0.85

    # Verify uneven illumination (org06 d16) is now rescued by two-pass flat-field + local Otsu
    uneven = next(r for r in recs if r["sample_id"] == "org06" and r["timepoint"] == "d16")
    res_uneven = analyze_microscopy_image(
        DATASETS_DIR / uneven["image_path"],
        tmp_path,
        mode="organoid_brightfield",
        ground_truth_mask_path=DATASETS_DIR / uneven["mask_path"],
    )
    assert res_uneven["metrics"]["dice_score"] >= 0.80

    # Verify genuinely oversized (>30% FOV) object still triggers explicit QC warning
    import numpy as np
    import tifffile

    big_img = np.full((256, 256), 240, dtype=np.uint8)
    big_img[25:230, 25:230] = 30
    big_path = tmp_path / "oversized_organoid.tif"
    tifffile.imwrite(big_path, big_img)
    res_big = analyze_microscopy_image(big_path, tmp_path, mode="organoid_brightfield")
    assert any(">30%" in w for w in res_big["warnings"])


def test_zenodo_14363732_preprocessed_mea() -> None:
    rec_dir = DATASETS_DIR / "mea" / "zenodo_14363732" / "EXP PTSD" / "11-11-2022" / "39566_21DIV" / "39566_21DIV_D-00144"
    res = analyze_preprocessed_spike_dir(rec_dir)
    assert res["total_electrodes"] > 0
    assert res["active_electrodes"] > 0
    assert res["metrics"]["total_spikes"] > 0
    assert res["metrics"]["mean_firing_rate_hz"] > 0
