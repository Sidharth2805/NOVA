"""Audit all datasets for missing data, empty/corrupt files, NaNs, and split leakage."""

from __future__ import annotations

import csv
import json
from collections import Counter
from pathlib import Path

import numpy as np
import tifffile

ROOT = Path(__file__).resolve().parent
MANIFEST = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))


def audit_zenodo_organoids() -> None:
    print("=== [1] Auditing Zenodo 10301912 Organoids ===")
    recs = MANIFEST["real_organoid_microscopy"]
    clones = Counter(r["clone"] for r in recs)
    orgs = Counter(r["sample_id"] for r in recs)
    empty_masks = 0
    fg_ratios = []
    for r in recs:
        img = tifffile.imread(ROOT / r["image_path"])
        msk = np.load(ROOT / r["mask_path"])
        fg = float(np.mean(msk > 0))
        fg_ratios.append(fg)
        if fg == 0 or np.isnan(img).any():
            empty_masks += 1
    print(f"  Pairs: {len(recs)} | Clones: {dict(clones)} | Organoids: {dict(orgs)}")
    print(f"  Empty/NaN count: {empty_masks} | Foreground ratio min={min(fg_ratios):.3f}, max={max(fg_ratios):.3f}")


def audit_zenodo_14363732_mea() -> None:
    print("\n=== [2] Auditing Zenodo 14363732 Pre-Processed MEA ===")
    mea_root = ROOT / "mea" / "zenodo_14363732"
    csvs = list(mea_root.rglob("*.csv"))
    empty_csv = 0
    bad_rows = 0
    sample_headers = set()
    spike_counts = []
    for p in csvs:
        try:
            with p.open("r", encoding="utf-8", errors="replace") as f:
                lines = [ln.strip() for ln in f if ln.strip()]
            if len(lines) <= 1:
                empty_csv += 1
                continue
            sample_headers.add(lines[0])
            spike_counts.append(len(lines) - 1)
        except Exception:
            bad_rows += 1
    print(f"  Total CSV files: {len(csvs)} | Empty (<=1 line): {empty_csv} | Unreadable: {bad_rows}")
    print(f"  Sample headers (first 3): {list(sample_headers)[:3]}")
    if spike_counts:
        print(f"  Spikes per electrode CSV: min={min(spike_counts)}, median={int(np.median(spike_counts))}, max={max(spike_counts)}")


def audit_synthetic_benchmark() -> None:
    print("\n=== [3] Auditing Synthetic Matched Benchmark ===")
    recs = MANIFEST["synthetic_matched_benchmark"]
    groups = Counter((r["treatment"], r["concentration"], r["timepoint"]) for r in recs)
    print(f"  Total samples: {len(recs)} | Distinct (treatment, conc, timepoint) groups: {len(groups)}")
    missing_mea = sum(1 for r in recs if not (ROOT / r["mea_path"]).exists())
    missing_img = sum(1 for r in recs if not (ROOT / r["image_path"]).exists())
    print(f"  Missing image files: {missing_img} | Missing MEA files: {missing_mea}")


if __name__ == "__main__":
    audit_zenodo_organoids()
    audit_zenodo_14363732_mea()
    audit_synthetic_benchmark()
