"""Microscopy image analysis service using Cellpose, OpenCV, and scikit-image.

Memory-safe for CPU-only 8 GB environments:
- Single-model lazy cache + sequential lock
- Explicit garbage collection after inference
- Preserves original files untouched and records SHA-256 checksums
"""

from __future__ import annotations

import gc
import hashlib
import math
import os
import threading
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import tifffile
from scipy import ndimage as ndi
from skimage import feature, filters, measure, morphology, segmentation

_MODEL_LOCK = threading.Lock()
_CELLPOSE_MODEL: Any = None
_CELLPOSE_VERSION: str = "unknown"


def _get_cellpose_model() -> Any:
    global _CELLPOSE_MODEL, _CELLPOSE_VERSION
    if _CELLPOSE_MODEL is None:
        from cellpose import models, version as cellpose_version

        _CELLPOSE_VERSION = str(cellpose_version)
        _CELLPOSE_MODEL = models.CellposeModel(gpu=False)
    return _CELLPOSE_MODEL


def compute_sha256(file_path: Path) -> str:
    h = hashlib.sha256()
    with file_path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _extract_pixel_size_um(file_path: Path) -> float | None:
    """Read physical pixel size (um/px) only when genuine microscopy calibration tags exist."""
    if file_path.suffix.lower() not in {".tif", ".tiff"}:
        return None
    try:
        with tifffile.TiffFile(file_path) as tf:
            page = tf.pages[0]
            tags = page.tags
            if "XResolution" in tags:
                num, den = tags["XResolution"].value
                if num > 0 and den > 0:
                    px_per_unit = num / den
                    unit = tags.get("ResolutionUnit")
                    desc = str(tags.get("ImageDescription").value) if "ImageDescription" in tags else ""
                    if "unit=um" in desc or "unit=\\u00b5m" in desc or "unit=micron" in desc.lower():
                        return round(1.0 / px_per_unit, 6)
                    # Only accept cm (3) if it reflects realistic microscopy (>= 100 px/cm)
                    if unit and unit.value == 3 and px_per_unit >= 100.0:
                        return round(10000.0 / px_per_unit, 6)
    except Exception:
        return None
    return None


def _load_image_array(file_path: Path) -> tuple[np.ndarray, int]:
    """Load microscopy image as (C, H, W) or (H, W) array and return channel count."""
    suffix = file_path.suffix.lower()
    if suffix in {".tif", ".tiff"}:
        arr = tifffile.imread(file_path)
        if arr.ndim == 2:
            return arr, 1
        if arr.ndim == 3:
            # Heuristic: (C, H, W) if first dim <= 4, else (H, W, C)
            if arr.shape[0] <= 4 and arr.shape[1] > 16 and arr.shape[2] > 16:
                return arr, int(arr.shape[0])
            if arr.shape[2] <= 4:
                return np.moveaxis(arr, -1, 0), int(arr.shape[2])
        return arr, 1
    bgr = cv2.imread(str(file_path), cv2.IMREAD_UNCHANGED)
    if bgr is None:
        raise ValueError(f"Could not decode image file: {file_path}")
    if bgr.ndim == 2:
        return bgr, 1
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    return np.moveaxis(rgb, -1, 0), int(rgb.shape[2])


def _normalize_to_uint8(img2d: np.ndarray) -> np.ndarray:
    arr = img2d.astype(np.float32)
    p1, p99 = np.percentile(arr, (1, 99.5))
    if p99 <= p1:
        return np.zeros(arr.shape, dtype=np.uint8)
    scaled = np.clip((arr - p1) / (p99 - p1) * 255.0, 0, 255)
    return scaled.astype(np.uint8)


def _segment_brightfield_organoid(img: np.ndarray) -> np.ndarray:
    """Two-pass adaptive whole-organoid segmentation for brightfield microscopy.

    Pass 1 (Fast Global Otsu): Optimal on clean, uniformly illuminated wells.
    Pass 2 (Flat-Field Illumination Normalization + Core-Centered Local Otsu):
      Triggered automatically when Global Otsu bleeds into uneven well shading
      or translucent Matrigel halos (>22% FOV or low solidity <0.72).
    """
    if img.ndim == 3:
        if img.shape[0] <= 4 and img.shape[1] > 16:
            gray = np.mean(img[:3].astype(np.float32), axis=0)
        else:
            gray = np.mean(img[:, :, :3].astype(np.float32), axis=-1)
    else:
        gray = img
    g8 = _normalize_to_uint8(gray)

    # Pass 1: Fast Global Otsu
    blur0 = cv2.GaussianBlur(g8, (7, 7), 0)
    _, bin0 = cv2.threshold(blur0, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    m0 = morphology.remove_small_objects(bin0 > 0, max_size=500)
    m0 = morphology.remove_small_holes(m0, max_size=1000)
    int0 = segmentation.clear_border(m0)
    if np.any(int0):
        m0 = int0
    lbl0 = measure.label(m0)
    if lbl0.max() > 1:
        vals, counts = np.unique(lbl0[lbl0 > 0], return_counts=True)
        lbl0 = (lbl0 == int(vals[np.argmax(counts)])).astype(np.int32)

    fov0 = float(np.mean(lbl0 > 0))
    props0 = measure.regionprops(lbl0.astype(np.int32))
    sol0 = float(props0[0].solidity) if props0 else 0.0
    if 0.005 <= fov0 <= 0.22 and sol0 >= 0.72:
        return lbl0.astype(np.int32)

    # Pass 2: Flat-Field Illumination Correction + Core-Centered Local Otsu
    small_w = max(64, g8.shape[1] // 4)
    small_h = max(64, g8.shape[0] // 4)
    small = cv2.resize(g8, (small_w, small_h), interpolation=cv2.INTER_AREA)
    bg_small = cv2.morphologyEx(
        small, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (65, 65))
    )
    bg_small = cv2.GaussianBlur(bg_small, (31, 31), 0)
    bg = cv2.resize(bg_small, (g8.shape[1], g8.shape[0]), interpolation=cv2.INTER_LINEAR).astype(
        np.float32
    )
    proc = np.clip((g8.astype(np.float32) / np.maximum(bg, 1.0)) * float(np.median(bg)), 0, 255).astype(
        np.uint8
    )
    blur = cv2.GaussianBlur(proc, (7, 7), 0)

    try:
        t_low, _ = filters.threshold_multiotsu(blur, classes=3)
    except Exception:
        t_low = float(filters.threshold_otsu(blur))
    seed = morphology.remove_small_objects(blur <= t_low, max_size=300)
    seed_int = segmentation.clear_border(seed)
    if np.any(seed_int):
        seed = seed_int
    if not np.any(seed):
        _, binary = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        seed = morphology.remove_small_objects(binary > 0, max_size=300)
        seed_int = segmentation.clear_border(seed)
        if np.any(seed_int):
            seed = seed_int

    s_lbl = measure.label(seed)
    if s_lbl.max() > 1:
        cy_img, cx_img = blur.shape[0] * 0.5, blur.shape[1] * 0.5
        best_lbl, best_score = 1, -1.0
        for p in measure.regionprops(s_lbl):
            dist_c = math.hypot(p.centroid[0] - cy_img, p.centroid[1] - cx_img)
            sc = p.area / (1.0 + dist_c / 300.0)
            if sc > best_score:
                best_score, best_lbl = sc, p.label
        seed = s_lbl == best_lbl

    ys, xs = np.where(seed)
    if len(ys) > 0:
        h_s = max(60, int(ys.max() - ys.min()))
        w_s = max(60, int(xs.max() - xs.min()))
        pad_y, pad_x = int(1.1 * h_s), int(1.1 * w_s)
        y0, y1 = max(0, int(ys.min()) - pad_y), min(blur.shape[0], int(ys.max()) + pad_y)
        x0, x1 = max(0, int(xs.min()) - pad_x), min(blur.shape[1], int(xs.max()) + pad_x)
        t_final = float(filters.threshold_otsu(blur[y0:y1, x0:x1]))
    else:
        t_final = float(filters.threshold_otsu(blur))

    mask_bool = blur <= t_final
    mask_bool = morphology.remove_small_objects(mask_bool, max_size=500)
    mask_bool = morphology.remove_small_holes(mask_bool, max_size=1000)
    interior = segmentation.clear_border(mask_bool)
    if np.any(interior):
        mask_bool = interior

    labels = measure.label(mask_bool)
    if labels.max() > 1 and np.any(seed):
        overlap_vals = labels[seed & (labels > 0)]
        if len(overlap_vals) > 0:
            vals, counts = np.unique(overlap_vals, return_counts=True)
            labels = (labels == int(vals[np.argmax(counts)])).astype(np.int32)
        else:
            vals, counts = np.unique(labels[labels > 0], return_counts=True)
            labels = (labels == int(vals[np.argmax(counts)])).astype(np.int32)
    return labels.astype(np.int32)


def _segment_cells_lightweight(img: np.ndarray) -> np.ndarray:
    """Memory-light dual-channel Nuclei-Seeded Watershed cell segmentation (<20 MB RAM).

    For 2-channel fluorescence (cytoplasm ch0 + DAPI nuclei ch1), detects each
    separated nucleus peak in the nuclei channel and expands cell boundaries via
    watershed on the cytoplasm + distance map. Falls back gracefully for 1-channel images.
    """
    has_nuclei_ch = False
    if img.ndim == 3:
        if img.shape[0] <= 4 and img.shape[1] > 16:
            cyto = img[0].astype(np.float32)
            if img.shape[0] >= 2 and float(img[1].max()) > 0:
                nuclei = img[1].astype(np.float32)
                has_nuclei_ch = True
            else:
                nuclei = cyto
            fg_raw = np.max(img.astype(np.float32), axis=0)
        else:
            cyto = img[:, :, 1].astype(np.float32) if img.shape[2] >= 2 else img[:, :, 0].astype(np.float32)
            if img.shape[2] >= 3 and float(img[:, :, 2].max()) > 0 and not np.array_equal(img[:, :, 1], img[:, :, 2]):
                nuclei = img[:, :, 2].astype(np.float32)
                has_nuclei_ch = True
            else:
                nuclei = np.max(img[:, :, :3].astype(np.float32), axis=-1)
            fg_raw = np.max(img[:, :, :3].astype(np.float32), axis=-1)
    else:
        cyto = img.astype(np.float32)
        nuclei = cyto
        fg_raw = cyto

    g8 = _normalize_to_uint8(fg_raw)
    h_img, w_img = g8.shape
    min_dim = min(h_img, w_img)
    scaled_min_dist = max(7, min_dim // 36)

    # Detect bright-background / colorful RGB images (non-darkfield) so background is not segmented as cells
    border_px = np.concatenate([g8[0, :], g8[-1, :], g8[:, 0], g8[:, -1]])
    border_med = float(np.median(border_px))

    blur = cv2.GaussianBlur(g8, (3, 3), 0)
    _, binary = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    fg = morphology.remove_small_objects(binary > 0, max_size=15)

    if border_med > 100.0 or float(np.mean(fg)) > 0.45:
        # Bright-background / RGB illustration fallback: segment objects distinct from background color/luminance
        if img.ndim == 3 and img.shape[2] >= 3 and img.shape[0] > 16:
            rgb_f = img[:, :, :3].astype(np.float32)
            b_px = np.concatenate([rgb_f[0, :], rgb_f[-1, :], rgb_f[:, 0], rgb_f[:, -1]], axis=0)
            bg_col = np.median(b_px, axis=0)
            diff = np.linalg.norm(rgb_f - bg_col, axis=-1)
        else:
            lum = g8.astype(np.float32)
            diff = np.abs(lum - border_med)
        diff_u8 = _normalize_to_uint8(diff)
        diff_blur = cv2.GaussianBlur(diff_u8, (5, 5), 0)
        _, bin_diff = cv2.threshold(diff_blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        min_obj = max(30, (h_img * w_img) // 2500)
        fg = morphology.remove_small_objects(bin_diff > 0, max_size=min_obj)
        fg = morphology.remove_small_holes(fg, max_size=min_obj * 2)
        if not np.any(fg):
            return np.zeros_like(g8, dtype=np.int32)
        dist_fg = ndi.distance_transform_edt(fg)
        obj_min_dist = max(12, min_dim // 18)
        coords = feature.peak_local_max(
            cv2.GaussianBlur(dist_fg.astype(np.float32), (0, 0), 2.0),
            min_distance=obj_min_dist,
            threshold_rel=0.25,
            exclude_border=False,
            labels=fg.astype(np.int32),
        )
        if len(coords) == 0:
            return measure.label(fg).astype(np.int32)
        markers = np.zeros(g8.shape, dtype=np.int32)
        for idx, (r, c) in enumerate(coords, start=1):
            markers[r, c] = idx
        return segmentation.watershed(-dist_fg, markers, mask=fg).astype(np.int32)

    if not np.any(fg):
        return np.zeros_like(g8, dtype=np.int32)

    if has_nuclei_ch:
        nuc_u8 = _normalize_to_uint8(nuclei)
        _, bin_nuc = cv2.threshold(cv2.GaussianBlur(nuc_u8, (3, 3), 0), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        seed_mask = morphology.remove_small_objects(bin_nuc > 0, max_size=6) & fg
        # Smooth with sigma=2.0 and min_distance>=7 to prevent noisy double-peaks inside a single nucleus
        seed_score = cv2.GaussianBlur(nuclei, (0, 0), 2.0)
        min_dist = scaled_min_dist
    else:
        seed_mask = fg
        seed_score = cv2.GaussianBlur(cyto, (0, 0), 2.0)
        min_dist = scaled_min_dist

    coords = feature.peak_local_max(
        seed_score,
        min_distance=min_dist,
        threshold_rel=0.2,
        exclude_border=False,
        labels=seed_mask.astype(np.int32) if np.any(seed_mask) else fg.astype(np.int32),
    )
    if len(coords) == 0:
        return measure.label(fg).astype(np.int32)

    markers = np.zeros(g8.shape, dtype=np.int32)
    for idx, (r, c) in enumerate(coords, start=1):
        markers[r, c] = idx

    # Ensure every foreground component has at least one seed so no cytoplasm-only cell is dropped
    fg_cc = measure.label(fg)
    next_id = len(coords) + 1
    for prop in measure.regionprops(fg_cc):
        if np.max(markers[fg_cc == prop.label]) == 0:
            rr, cc = map(int, prop.centroid)
            markers[rr, cc] = next_id
            next_id += 1

    # Partition touching cells cleanly along the midpoint between their nucleus seeds
    dist_to_seed = ndi.distance_transform_edt(markers == 0)
    labels = segmentation.watershed(dist_to_seed, markers, mask=fg)
    return labels.astype(np.int32)


def compute_mask_accuracy(pred_mask: np.ndarray, gt_mask: np.ndarray) -> dict[str, float]:
    """Compute Dice, IoU, and relative area error (%) against a binary ground-truth mask."""
    pred = pred_mask > 0
    gt = gt_mask > 0
    inter = float(np.sum(pred & gt))
    pred_sum = float(np.sum(pred))
    gt_sum = float(np.sum(gt))
    union = float(np.sum(pred | gt))
    dice = (2.0 * inter / (pred_sum + gt_sum)) if (pred_sum + gt_sum) > 0 else 0.0
    iou = (inter / union) if union > 0 else 0.0
    precision = (inter / pred_sum) if pred_sum > 0 else 0.0
    recall = (inter / gt_sum) if gt_sum > 0 else 0.0
    area_err_pct = (abs(pred_sum - gt_sum) / gt_sum * 100.0) if gt_sum > 0 else 0.0
    return {
        "dice_score": round(dice, 4),
        "iou_score": round(iou, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "area_error_pct": round(area_err_pct, 2),
    }


def _save_visualizations(
    img: np.ndarray,
    masks: np.ndarray,
    out_dir: Path,
    stem: str,
) -> dict[str, str]:
    out_dir.mkdir(parents=True, exist_ok=True)

    if img.ndim == 3 and img.shape[0] >= 2:
        # Composite RGB: Green=ch0 (membrane/cyto), Blue=ch1 (nuclei)
        h, w = img.shape[1], img.shape[2]
        rgb = np.zeros((h, w, 3), dtype=np.uint8)
        rgb[:, :, 1] = _normalize_to_uint8(img[0])
        rgb[:, :, 0] = _normalize_to_uint8(img[1])  # BGR for cv2 -> Blue
        if img.shape[0] >= 3:
            rgb[:, :, 2] = _normalize_to_uint8(img[2])
        preview_bgr = rgb
    else:
        g = _normalize_to_uint8(img[0] if img.ndim == 3 else img)
        preview_bgr = cv2.cvtColor(g, cv2.COLOR_GRAY2BGR)

    orig_path = out_dir / f"{stem}_original.png"
    cv2.imwrite(str(orig_path), preview_bgr)

    # Colorized mask
    mask_vis = np.zeros_like(preview_bgr)
    rng = np.random.default_rng(0)
    max_id = int(masks.max())
    if max_id > 0:
        palette = rng.integers(50, 255, size=(max_id + 1, 3), dtype=np.uint8)
        palette[0] = [0, 0, 0]
        mask_vis = palette[masks]
    mask_path = out_dir / f"{stem}_mask.png"
    cv2.imwrite(str(mask_path), mask_vis)

    # Overlay contours on original
    overlay = preview_bgr.copy()
    boundaries = segmentation.find_boundaries(masks, mode="inner")
    overlay[boundaries] = [0, 255, 255]  # Yellow boundaries in BGR
    overlay_path = out_dir / f"{stem}_overlay.png"
    cv2.imwrite(str(overlay_path), overlay)

    return {
        "original_png": str(orig_path),
        "mask_png": str(mask_path),
        "overlay_png": str(overlay_path),
    }


def analyze_microscopy_image(
    file_path: str | Path,
    artifacts_dir: str | Path,
    mode: str = "cellpose",
    pixel_size_um_override: float | None = None,
    diameter: float | None = None,
    ground_truth_mask_path: str | Path | None = None,
) -> dict[str, Any]:
    """Run deterministic microscopy segmentation and morphology quantification."""
    t0 = time.perf_counter()
    path = Path(file_path)
    out_dir = Path(artifacts_dir)

    checksum = compute_sha256(path)
    img, n_channels = _load_image_array(path)
    height, width = (img.shape[1], img.shape[2]) if img.ndim == 3 else (img.shape[0], img.shape[1])

    detected_px_um = _extract_pixel_size_um(path)
    pixel_size_um = pixel_size_um_override if pixel_size_um_override is not None else detected_px_um

    warnings: list[str] = []
    if pixel_size_um is None:
        warnings.append("Missing physical pixel calibration (um/px); area reported in pixels only.")

    with _MODEL_LOCK:
        if mode == "cellpose":
            if (
                os.environ.get("RENDER", "").lower() == "true"
                and os.environ.get("ALLOW_CELLPOSE_ON_RENDER", "").lower() != "true"
            ):
                masks = _segment_cells_lightweight(img)
                model_used = "opencv_watershed_cloud_fallback"
                warnings.append(
                    "Used lightweight OpenCV watershed cell segmentation on cloud free tier (512 MB RAM limit)."
                )
            else:
                model = _get_cellpose_model()
                eval_img = img
                # Downscale oversized images (>1024px) to stay safe on 8 GB RAM CPU
                scale_factor = 1.0
                max_dim = max(height, width)
                if max_dim > 1024:
                    scale_factor = 1024.0 / max_dim
                    warnings.append(
                        f"Image ({width}x{height}) downscaled by {scale_factor:.3f} for CPU memory safety."
                    )
                    if img.ndim == 3:
                        eval_img = np.stack(
                            [
                                cv2.resize(
                                    img[c],
                                    (int(width * scale_factor), int(height * scale_factor)),
                                    interpolation=cv2.INTER_AREA,
                                )
                                for c in range(img.shape[0])
                            ],
                            axis=0,
                        )
                    else:
                        eval_img = cv2.resize(
                            img,
                            (int(width * scale_factor), int(height * scale_factor)),
                            interpolation=cv2.INTER_AREA,
                        )

                ch_axis = 0 if eval_img.ndim == 3 else None
                masks, _, _ = model.eval(eval_img, channel_axis=ch_axis, diameter=diameter)
                if scale_factor != 1.0:
                    masks = cv2.resize(
                        masks.astype(np.int32), (width, height), interpolation=cv2.INTER_NEAREST
                    )
                model_used = f"cellpose:{_CELLPOSE_VERSION}"
                gc.collect()
        elif mode == "cell_watershed":
            masks = _segment_cells_lightweight(img)
            model_used = "opencv_nuclei_watershed_v2"
        elif mode == "organoid_brightfield":
            masks = _segment_brightfield_organoid(img)
            model_used = "adaptive_flatfield_local_otsu_v2"
        else:
            raise ValueError(f"Unsupported segmentation mode: {mode}")

    props = measure.regionprops(masks.astype(np.int32))
    # Filter tiny noise fragments (< 15 px)
    valid_props = [p for p in props if p.area >= 15]
    areas_px = [float(p.area) for p in valid_props]
    perimeters_px = [float(p.perimeter) for p in valid_props]
    circularities = [
        min(1.0, float(4.0 * math.pi * p.area / (p.perimeter**2))) if p.perimeter > 0 else 0.0
        for p in valid_props
    ]
    solidities = [float(p.solidity) for p in valid_props]

    # Image quality diagnostics for DriftGuard (blur & illumination)
    gray_q = _normalize_to_uint8(img[0] if img.ndim == 3 else img)
    blur_laplacian_var = round(float(cv2.Laplacian(gray_q, cv2.CV_64F).var()), 2)
    mean_brightness = round(float(np.mean(gray_q)), 2)

    object_count = len(valid_props)
    if object_count == 0:
        warnings.append("No segmented objects >= 15 px detected; review segmentation quality.")

    total_area_px = float(sum(areas_px))
    fov_ratio = total_area_px / float(width * height) if width * height > 0 else 0.0
    if mode == "organoid_brightfield" and fov_ratio > 0.30:
        warnings.append(
            f"Segmented region covers {fov_ratio * 100:.1f}% of FOV (>30%); uneven well illumination may affect thresholding — review mask."
        )

    accuracy_metrics: dict[str, float] = {}
    if ground_truth_mask_path is not None and Path(ground_truth_mask_path).exists():
        gt_mask = np.load(ground_truth_mask_path)
        accuracy_metrics = compute_mask_accuracy(masks, gt_mask)
    mean_area_px = float(np.mean(areas_px)) if areas_px else 0.0
    median_area_px = float(np.median(areas_px)) if areas_px else 0.0
    std_area_px = float(np.std(areas_px)) if areas_px else 0.0
    mean_circ = float(np.mean(circularities)) if circularities else 0.0
    mean_solidity = float(np.mean(solidities)) if solidities else 0.0

    px_area_um2 = (pixel_size_um**2) if pixel_size_um is not None else None
    artifacts = _save_visualizations(img, masks, out_dir, f"{path.stem}_{checksum[:8]}")
    del img, masks
    gc.collect()

    return {
        "file_name": path.name,
        "sha256": checksum,
        "width_px": width,
        "height_px": height,
        "n_channels": n_channels,
        "pixel_size_um": pixel_size_um,
        "mode": mode,
        "model_version": model_used,
        "parameters": {"diameter": diameter, "min_object_area_px": 15},
        "metrics": {
            "object_count": object_count,
            "total_area_px": round(total_area_px, 2),
            "mean_area_px": round(mean_area_px, 2),
            "median_area_px": round(median_area_px, 2),
            "std_area_px": round(std_area_px, 2),
            "mean_perimeter_px": round(float(np.mean(perimeters_px)) if perimeters_px else 0.0, 2),
            "mean_circularity": round(mean_circ, 4),
            "mean_solidity": round(mean_solidity, 4),
            "blur_laplacian_var": blur_laplacian_var,
            "mean_brightness": mean_brightness,
            "total_area_um2": round(total_area_px * px_area_um2, 2) if px_area_um2 else None,
            "mean_area_um2": round(mean_area_px * px_area_um2, 2) if px_area_um2 else None,
            **accuracy_metrics,
        },
        "artifacts": artifacts,
        "warnings": warnings,
        "processing_time_s": round(time.perf_counter() - t0, 3),
    }
