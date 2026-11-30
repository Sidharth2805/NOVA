"""Curate, validate, and manifest datasets for the Brain Organoid Platform.

Includes:
1. Real whole-organoid longitudinal brightfield images + ground-truth masks
   from Zenodo Record 10301912 (CC-BY-4.0), fetched selectively via HTTP Range.
2. Real high-detail 2-channel cellular fluorescence TIFFs (membrane + nuclei)
   from scikit-image (`cells3d` reference dataset, BSD-3-Clause).
3. Real public MEA HDF5 recording (`MEA_Sample_North_1000mV_1Hz.h5`, SpKit).
4. Clearly-labeled (`is_synthetic=True`) matched multimodal drug-screening
   benchmark (microscopy + MEA) with intentional QC edge cases for testing.
"""

from __future__ import annotations

import csv
import hashlib
import json
import struct
import time
import zlib
from pathlib import Path
from typing import Any

import h5py
import httpx
import numpy as np
import tifffile
from skimage import data as skdata

ROOT = Path(__file__).resolve().parent
MICRO_ORG_DIR = ROOT / "microscopy" / "organoids_zenodo_10301912"
ANNO_ORG_DIR = ROOT / "annotations" / "organoids_zenodo_10301912"
MICRO_CELL_DIR = ROOT / "microscopy" / "cells_fluorescence"
MEA_DIR = ROOT / "mea"
SYNTH_DIR = ROOT / "synthetic_benchmark"

ZENODO_ZIP_URL = "https://zenodo.org/api/records/10301912/files/data.zip/content"
TARGET_ORGANOIDS = ("org06_wt2D", "org26_TH2-7", "org41_A1A-1", "org50_B2A-2")
TARGET_DAYS = ("d05", "d16", "d19", "d22", "d25")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _range_get(client: httpx.Client, url: str, byte_range: str, retries: int = 4) -> bytes:
    for attempt in range(1, retries + 1):
        try:
            resp = client.get(url, headers={"Range": byte_range}, follow_redirects=True, timeout=60.0)
            resp.raise_for_status()
            return resp.content
        except (httpx.HTTPError, httpx.StreamError):
            if attempt == retries:
                raise
            time.sleep(1.0 * attempt)
    raise RuntimeError("Unreachable")


def fetch_zenodo_subset() -> list[dict[str, Any]]:
    """Selectively extract matching LabB .tif images and .npy masks via HTTP Range."""
    MICRO_ORG_DIR.mkdir(parents=True, exist_ok=True)
    ANNO_ORG_DIR.mkdir(parents=True, exist_ok=True)

    client = httpx.Client()
    try:
        tail = _range_get(client, ZENODO_ZIP_URL, "bytes=-65536")
        eocd = tail.rfind(b"PK\x05\x06")
        if eocd == -1:
            raise RuntimeError("Could not locate ZIP EOCD in Zenodo archive")
        cd_size, cd_offset = struct.unpack("<II", tail[eocd + 12 : eocd + 20])
        cd_bytes = _range_get(client, ZENODO_ZIP_URL, f"bytes={cd_offset}-{cd_offset + cd_size - 1}")

        # Parse Central Directory entries
        entries: dict[str, tuple[int, int, int, int]] = {}
        pos = 0
        while pos < len(cd_bytes):
            if cd_bytes[pos : pos + 4] != b"PK\x01\x02":
                break
            comp_method = struct.unpack("<H", cd_bytes[pos + 10 : pos + 12])[0]
            comp_size, uncomp_size = struct.unpack("<II", cd_bytes[pos + 20 : pos + 28])
            nlen, elen, clen = struct.unpack("<HHH", cd_bytes[pos + 28 : pos + 34])
            local_offset = struct.unpack("<I", cd_bytes[pos + 42 : pos + 46])[0]
            name = cd_bytes[pos + 46 : pos + 46 + nlen].decode("utf-8", "replace")
            entries[name] = (local_offset, comp_method, comp_size, uncomp_size)
            pos += 46 + nlen + elen + clen

        def extract_entry(zip_path: str, out_path: Path) -> None:
            if out_path.exists():
                return
            local_offset, comp_method, comp_size, _ = entries[zip_path]
            fetch_end = local_offset + 30 + 256 + comp_size
            blob = _range_get(client, ZENODO_ZIP_URL, f"bytes={local_offset}-{fetch_end - 1}")
            if blob[:4] != b"PK\x03\x04":
                raise RuntimeError(f"Invalid local ZIP header for {zip_path}")
            lnlen, lelen = struct.unpack("<HH", blob[26:30])
            data_start = 30 + lnlen + lelen
            comp_data = blob[data_start : data_start + comp_size]
            if comp_method == 0:
                raw = comp_data
            elif comp_method == 8:
                raw = zlib.decompress(comp_data, -zlib.MAX_WBITS)
            else:
                raise RuntimeError(f"Unsupported ZIP compression method {comp_method}")
            out_path.write_bytes(raw)

        records: list[dict[str, Any]] = []
        for name in sorted(entries):
            if not name.startswith("data/imgs/") or not name.endswith(".tif"):
                continue
            fname = Path(name).name
            if not any(org in fname for org in TARGET_ORGANOIDS):
                continue
            if not any(f"_{d}_" in fname for d in TARGET_DAYS):
                continue
            stem = Path(fname).stem
            mask_key = f"data/labels/{stem}.npy"
            if mask_key not in entries:
                continue

            img_out = MICRO_ORG_DIR / fname
            mask_out = ANNO_ORG_DIR / f"{stem}.npy"
            extract_entry(name, img_out)
            extract_entry(mask_key, mask_out)

            parts = stem.split("_")
            records.append(
                {
                    "modality": "microscopy_brightfield_organoid",
                    "is_synthetic": False,
                    "source": "Zenodo Record 10301912 (CC-BY-4.0)",
                    "sample_id": parts[0],
                    "clone": parts[1],
                    "timepoint": parts[2],
                    "lab": parts[3],
                    "image_path": str(img_out.relative_to(ROOT)),
                    "mask_path": str(mask_out.relative_to(ROOT)),
                    "pixel_size_um": None,  # Not embedded in source; triggers QC warning if uncalibrated
                    "sha256": sha256_file(img_out),
                }
            )
            if len(records) >= 12:
                break
        return records
    finally:
        client.close()


def create_fluorescence_cell_samples() -> list[dict[str, Any]]:
    """Export 2-channel cellular fluorescence TIFFs (membrane + nuclei) from skimage.cells3d."""
    MICRO_CELL_DIR.mkdir(parents=True, exist_ok=True)
    vol = skdata.cells3d()  # shape: (60, 2, 256, 256), uint16
    records: list[dict[str, Any]] = []
    for z_idx in (26, 30, 34):
        out_path = MICRO_CELL_DIR / f"cells3d_z{z_idx}_2ch.tif"
        if not out_path.exists():
            # Save as (2, 256, 256) ImageJ-compatible TIFF with physical pixel size 0.29 um/px
            tifffile.imwrite(
                out_path,
                vol[z_idx],
                imagej=True,
                resolution=(1.0 / 0.29, 1.0 / 0.29),
                metadata={"axes": "CYX", "unit": "um", "Channel": {"Name": ["Membrane", "Nuclei"]}},
            )
        records.append(
            {
                "modality": "microscopy_fluorescence_2ch",
                "is_synthetic": False,
                "source": "scikit-image cells3d (BSD-3-Clause)",
                "sample_id": f"cells3d_z{z_idx}",
                "channels": ["Membrane", "Nuclei"],
                "image_path": str(out_path.relative_to(ROOT)),
                "pixel_size_um": 0.29,
                "sha256": sha256_file(out_path),
            }
        )
    return records


def inspect_public_mea() -> list[dict[str, Any]]:
    """Inspect downloaded SpKit MEA HDF5 sample."""
    h5_path = MEA_DIR / "MEA_Sample_North_1000mV_1Hz.h5"
    if not h5_path.exists():
        return []
    with h5py.File(h5_path, "r") as f:
        keys = list(f.keys())
        shapes = {k: tuple(f[k].shape) for k in keys if isinstance(f[k], h5py.Dataset)}
    return [
        {
            "modality": "mea_electrophysiology_h5",
            "is_synthetic": False,
            "source": "SpKit MEA Sample (MEA_Sample_North_1000mV_1Hz.h5)",
            "file_path": str(h5_path.relative_to(ROOT)),
            "h5_keys": keys,
            "dataset_shapes": shapes,
            "sha256": sha256_file(h5_path),
        }
    ]


def generate_synthetic_matched_benchmark() -> list[dict[str, Any]]:
    """Generate a clearly-labeled synthetic matched multimodal drug-screening benchmark."""
    img_dir = SYNTH_DIR / "microscopy"
    mea_dir = SYNTH_DIR / "mea"
    img_dir.mkdir(parents=True, exist_ok=True)
    mea_dir.mkdir(parents=True, exist_ok=True)

    rng = np.random.default_rng(42)
    records: list[dict[str, Any]] = []

    conditions = [
        ("Control", 0.0, "uM", 3, 1.0, 1.0),
        ("NeuroMod-X", 0.1, "uM", 3, 0.95, 0.90),
        ("NeuroMod-X", 1.0, "uM", 3, 0.80, 0.55),
        ("NeuroMod-X", 10.0, "uM", 3, 0.55, 0.20),
        ("NeuroMod-X_LowRep_QC", 5.0, "uM", 1, 0.65, 0.35),  # Intentional QC: n=1 replicate
    ]
    timepoints = [("d07", 0.85), ("d14", 1.0), ("d21", 1.15)]

    fs_hz = 10000
    duration_s = 5.0
    n_samples = int(fs_hz * duration_s)
    n_channels = 4

    for drug, conc, unit, n_reps, morph_scale, activity_scale in conditions:
        for rep in range(1, n_reps + 1):
            for tp, tp_factor in timepoints:
                sample_id = f"SYN_{drug.replace('-', '')}_{conc}{unit}_rep{rep}_{tp}"

                # 1. Synthetic 2-channel cellular microscopy TIFF (256x256)
                img_path = img_dir / f"{sample_id}.tif"
                if not img_path.exists():
                    yy, xx = np.mgrid[0:256, 0:256]
                    cyto = np.zeros((256, 256), dtype=np.float32)
                    nuc = np.zeros((256, 256), dtype=np.float32)
                    n_cells = max(6, int(18 * morph_scale * tp_factor))
                    centers = rng.integers(24, 232, size=(n_cells, 2))
                    for cy, cx in centers:
                        r_cell = rng.uniform(11, 16) * (0.8 + 0.2 * morph_scale)
                        r_nuc = r_cell * 0.45
                        dist2 = (yy - cy) ** 2 + (xx - cx) ** 2
                        cyto += np.exp(-dist2 / (2 * (r_cell * 0.6) ** 2)) * 180.0
                        nuc += (dist2 <= r_nuc**2).astype(np.float32) * 220.0
                    cyto = np.clip(cyto + rng.normal(12, 4, (256, 256)), 0, 255).astype(np.uint8)
                    nuc = np.clip(nuc + rng.normal(8, 3, (256, 256)), 0, 255).astype(np.uint8)
                    stack = np.stack([cyto, nuc], axis=0)
                    # Intentional QC edge case: missing pixel calibration on rep 1 of 10uM d21
                    if drug == "NeuroMod-X" and conc == 10.0 and rep == 1 and tp == "d21":
                        tifffile.imwrite(img_path, stack, metadata={"axes": "CYX"})
                        px_um = None
                    else:
                        tifffile.imwrite(
                            img_path,
                            stack,
                            imagej=True,
                            resolution=(1.0 / 0.5, 1.0 / 0.5),
                            metadata={"axes": "CYX", "unit": "um"},
                        )
                        px_um = 0.5

                else:
                    px_um = None if (drug == "NeuroMod-X" and conc == 10.0 and rep == 1 and tp == "d21") else 0.5

                # 2. Synthetic 4-channel MEA CSV (10 kHz, 5s, uV)
                mea_path = mea_dir / f"{sample_id}.csv"
                if not mea_path.exists():
                    t = np.arange(n_samples) / fs_hz
                    signals = rng.normal(0.0, 5.0, size=(n_samples, n_channels))
                    base_rate_hz = 4.0 * activity_scale * tp_factor
                    # Shared network burst times
                    burst_times = rng.uniform(0.5, duration_s - 0.5, size=max(1, int(3 * activity_scale)))
                    for ch in range(n_channels):
                        # Intentional QC edge case: noisy channel ch3 on 1.0 uM rep 2 d14
                        if drug == "NeuroMod-X" and conc == 1.0 and rep == 2 and tp == "d14" and ch == 3:
                            signals[:, ch] = rng.normal(0.0, 95.0, size=n_samples)
                            continue
                        n_spikes = rng.poisson(base_rate_hz * duration_s)
                        spike_idx = rng.integers(50, n_samples - 50, size=n_spikes)
                        for bt in burst_times:
                            b_idx = int(bt * fs_hz) + rng.integers(-200, 200, size=3)
                            spike_idx = np.concatenate([spike_idx, b_idx[(b_idx > 20) & (b_idx < n_samples - 30)]])
                        # Negative biphasic spike waveform (-75 uV)
                        wf = np.array([-15, -45, -75, -40, 15, 25, 10, 0], dtype=np.float64)
                        for idx in spike_idx:
                            if idx + len(wf) < n_samples:
                                signals[idx : idx + len(wf), ch] += wf

                    with mea_path.open("w", newline="") as f:
                        writer = csv.writer(f)
                        writer.writerow(["time_s", "ch0_uV", "ch1_uV", "ch2_uV", "ch3_uV"])
                        for i in range(n_samples):
                            writer.writerow([f"{t[i]:.6f}"] + [f"{signals[i, c]:.3f}" for c in range(n_channels)])

                records.append(
                    {
                        "modality": "multimodal_synthetic_benchmark",
                        "is_synthetic": True,
                        "source": "Synthetic Benchmark (Matched Organoid Simulation)",
                        "experiment_name": "NeuroMod-X Dose-Response & Timecourse (Synthetic)",
                        "sample_id": sample_id,
                        "treatment": drug,
                        "concentration": conc,
                        "concentration_unit": unit,
                        "timepoint": tp,
                        "biological_replicate": rep,
                        "image_path": str(img_path.relative_to(ROOT)),
                        "pixel_size_um": px_um,
                        "mea_path": str(mea_path.relative_to(ROOT)),
                        "sampling_rate_hz": fs_hz,
                        "duration_s": duration_s,
                        "n_channels": n_channels,
                    }
                )
    return records


def main() -> None:
    print("1/4 Fetching curated Zenodo 10301912 organoid subset...")
    org_records = fetch_zenodo_subset()
    print(f"    -> {len(org_records)} organoid image+mask pairs ready.")

    print("2/4 Exporting 2-channel fluorescence cell TIFFs...")
    cell_records = create_fluorescence_cell_samples()
    print(f"    -> {len(cell_records)} cellular fluorescence TIFFs ready.")

    print("3/4 Inspecting public MEA HDF5 sample...")
    mea_records = inspect_public_mea()
    print(f"    -> {len(mea_records)} public MEA HDF5 file(s) inspected.")

    print("4/4 Generating clearly-labeled synthetic matched benchmark...")
    synth_records = generate_synthetic_matched_benchmark()
    print(f"    -> {len(synth_records)} matched multimodal samples ready.")

    manifest = {
        "schema_version": "1.0.0",
        "note": "Real public microscopy and MEA datasets are kept strictly separate in provenance. Synthetic matched pairs are explicitly marked is_synthetic=True.",
        "real_organoid_microscopy": org_records,
        "real_cell_fluorescence": cell_records,
        "real_mea_electrophysiology": mea_records,
        "synthetic_matched_benchmark": synth_records,
    }
    manifest_path = ROOT / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Manifest written to {manifest_path}")


if __name__ == "__main__":
    main()
