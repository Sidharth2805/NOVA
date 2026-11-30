"""Deep-dive Phase 1 verification script for datasets, checksums, formats, and Cellpose CPU sanity."""

from __future__ import annotations

import csv
import gc
import hashlib
import json
from pathlib import Path

import h5py
import numpy as np
import tifffile

ROOT = Path(__file__).resolve().parent
MANIFEST_PATH = ROOT / "manifest.json"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    assert MANIFEST_PATH.exists(), "manifest.json missing!"
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    errors: list[str] = []

    # 1. Verify Zenodo organoid images + masks
    org_recs = manifest["real_organoid_microscopy"]
    print(f"[1] Checking {len(org_recs)} Zenodo organoid image+mask pairs...")
    for r in org_recs:
        img_p = ROOT / r["image_path"]
        msk_p = ROOT / r["mask_path"]
        if not img_p.exists() or not msk_p.exists():
            errors.append(f"Missing file: {img_p} or {msk_p}")
            continue
        if sha256_file(img_p) != r["sha256"]:
            errors.append(f"SHA-256 mismatch: {img_p}")
        img = tifffile.imread(img_p)
        msk = np.load(msk_p)
        if img.shape[:2] != msk.shape[:2]:
            errors.append(f"Shape mismatch {img_p.name}: img={img.shape} vs mask={msk.shape}")
        if np.max(msk) == 0:
            errors.append(f"Empty ground-truth mask: {msk_p.name}")
    print(f"    -> Sample img shape={img.shape}, dtype={img.dtype}, mask unique={np.unique(msk)[:5]}")

    # 2. Verify 2-channel fluorescence TIFFs
    cell_recs = manifest["real_cell_fluorescence"]
    print(f"[2] Checking {len(cell_recs)} 2-channel cellular fluorescence TIFFs...")
    for r in cell_recs:
        img_p = ROOT / r["image_path"]
        img = tifffile.imread(img_p)
        if img.shape != (2, 256, 256):
            errors.append(f"Unexpected fluorescence shape {img_p.name}: {img.shape}")
        if np.isnan(img).any():
            errors.append(f"NaNs in {img_p.name}")
        with tifffile.TiffFile(img_p) as tf:
            tags = tf.pages[0].tags
            if "XResolution" not in tags:
                errors.append(f"Missing XResolution calibration tag in {img_p.name}")
    print(f"    -> Fluorescence shape={img.shape}, dtype={img.dtype}, min={img.min()}, max={img.max()}")

    # 3. Verify public MEA HDF5
    mea_recs = manifest["real_mea_electrophysiology"]
    print(f"[3] Checking {len(mea_recs)} public MEA HDF5 file(s)...")
    for r in mea_recs:
        h5_p = ROOT / r["file_path"]
        with h5py.File(h5_p, "r") as f:
            for k in f.keys():
                obj = f[k]
                if isinstance(obj, h5py.Dataset):
                    arr = obj[:100]
                    print(f"    -> Key '{k}': shape={obj.shape}, dtype={obj.dtype}, sample_std={np.std(arr):.4f}")
                    if np.isnan(arr).any() or np.isinf(arr).any():
                        errors.append(f"NaN/Inf in {h5_p.name}:{k}")

    # 4. Verify synthetic matched benchmark + intentional QC edge cases
    syn_recs = manifest["synthetic_matched_benchmark"]
    print(f"[4] Checking {len(syn_recs)} synthetic matched multimodal samples...")
    missing_cal_found = False
    noisy_ch_found = False
    low_rep_found = False

    for r in syn_recs:
        img_p = ROOT / r["image_path"]
        mea_p = ROOT / r["mea_path"]
        img = tifffile.imread(img_p)
        if img.shape != (2, 256, 256):
            errors.append(f"Unexpected synth img shape {img_p.name}: {img.shape}")
        if r["pixel_size_um"] is None:
            missing_cal_found = True
        if "LowRep_QC" in r["treatment"]:
            low_rep_found = True

        with mea_p.open("r") as f:
            reader = csv.reader(f)
            header = next(reader)
            if header != ["time_s", "ch0_uV", "ch1_uV", "ch2_uV", "ch3_uV"]:
                errors.append(f"Bad MEA CSV header in {mea_p.name}: {header}")
            rows = list(reader)
            if len(rows) != 50000:
                errors.append(f"Expected 50000 rows in {mea_p.name}, got {len(rows)}")
            arr = np.asarray(rows, dtype=np.float32)
            if np.isnan(arr).any() or np.isinf(arr).any():
                errors.append(f"NaN/Inf in {mea_p.name}")
            ch_stds = np.std(arr[:, 1:], axis=0)
            if ch_stds[3] > 50.0:
                noisy_ch_found = True

    if not (missing_cal_found and noisy_ch_found and low_rep_found):
        errors.append(
            f"Missing QC edge case(s): cal={missing_cal_found}, noisy={noisy_ch_found}, low_rep={low_rep_found}"
        )
    print(
        f"    -> QC edge cases verified: missing_calibration={missing_cal_found}, "
        f"noisy_channel={noisy_ch_found}, low_replicate={low_rep_found}"
    )

    # 5. Cellpose CPU dry-run on 1 fluorescence image
    print("[5] Running Cellpose CPU dry-run on cells3d_z30_2ch.tif...")
    from cellpose import models

    test_img = tifffile.imread(ROOT / cell_recs[1]["image_path"])  # (2, 256, 256)
    model = models.CellposeModel(gpu=False)
    masks, flows, styles = model.eval(test_img, channel_axis=0)
    n_cells = int(masks.max())
    print(f"    -> Cellpose CPU inference succeeded! Detected {n_cells} cells, mask shape={masks.shape}")
    del model, masks, flows, styles
    gc.collect()

    if errors:
        print("\nERRORS FOUND:")
        for e in errors:
            print("  -", e)
        raise SystemExit(1)
    print("\nPHASE 1 DEEP-DIVE VERIFICATION: 100% PASSED (0 errors).")


if __name__ == "__main__":
    main()
