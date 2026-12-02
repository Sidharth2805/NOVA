"""MEA electrophysiology analysis service using SciPy, h5py, and Matplotlib.

Supports:
- CSV exports (time_s + channel columns in uV)
- MultiChannel Systems (MCS) HDF5 (.h5) files
"""

from __future__ import annotations

import csv
import gc
import hashlib
import os
import time
from pathlib import Path
from typing import Any

import h5py
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from scipy import signal


def compute_sha256(file_path: Path) -> str:
    h = hashlib.sha256()
    with file_path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _load_mea_csv(file_path: Path) -> tuple[np.ndarray, float, list[str]]:
    with file_path.open("r", encoding="utf-8") as f:
        reader = csv.reader(f)
        header = next(reader)
        rows = list(reader)
    if len(rows) < 10:
        raise ValueError("MEA CSV file has too few samples (< 10).")
    arr = np.asarray(rows, dtype=np.float32)
    # First column is time if named 'time' or monotonically increasing
    if "time" in header[0].lower():
        if arr.shape[1] < 2:
            raise ValueError("MEA CSV must contain at least one electrode voltage column alongside time.")
        t = arr[:, 0]
        dt = float(np.median(np.diff(t)))
        fs_hz = round(1.0 / dt, 3) if dt > 0 else 10000.0
        data = arr[:, 1:]
        ch_names = header[1:]
    else:
        fs_hz = 10000.0
        data = arr
        ch_names = header
    return data, fs_hz, ch_names


def _load_mea_h5(file_path: Path, max_samples: int | None = None) -> tuple[np.ndarray, float, list[str]]:
    """Load MultiChannel Systems (MCS) or generic HDF5 MEA recording."""
    if max_samples is None:
        max_samples = 150000 if os.environ.get("RENDER", "").lower() == "true" else 300000
    with h5py.File(file_path, "r") as f:
        if "Data/Recording_0/AnalogStream/Stream_0/ChannelData" in f:
            ds = f["Data/Recording_0/AnalogStream/Stream_0/ChannelData"]
            # MCS stores (n_channels, n_samples); use float32 + in-place scaling for 512 MB RAM safety
            raw = ds[:, :max_samples].astype(np.float32)
            fs_hz = 10000.0
            scale_uv = 1.0
            info_path = "Data/Recording_0/AnalogStream/Stream_0/InfoChannel"
            if info_path in f:
                info = f[info_path][:]
                if "Tick" in info.dtype.names and info["Tick"][0] > 0:
                    # Tick is in microseconds
                    fs_hz = round(1_000_000.0 / float(info["Tick"][0]), 3)
                if "ConversionFactor" in info.dtype.names and "Exponent" in info.dtype.names:
                    cf = float(info["ConversionFactor"][0])
                    exp = int(info["Exponent"][0])
                    # Convert to microvolts (10^6)
                    scale_uv = cf * (10.0 ** (exp + 6))
            raw *= np.float32(scale_uv)
            data = raw.T  # view, no copy -> (n_samples, n_channels)
            ch_names = [f"ch{i}" for i in range(data.shape[1])]
            return data, fs_hz, ch_names

        # Generic HDF5 fallback: first 2D dataset
        for k in f.keys():
            obj = f[k]
            if isinstance(obj, h5py.Dataset) and obj.ndim == 2:
                arr = obj[:max_samples].astype(np.float32)
                if arr.shape[0] < arr.shape[1]:
                    arr = arr.T
                return arr, 10000.0, [f"ch{i}" for i in range(arr.shape[1])]
    raise ValueError(f"Unsupported HDF5 MEA layout in {file_path.name}")


def _bandpass_filter(data: np.ndarray, fs_hz: float) -> tuple[np.ndarray, str]:
    nyq = 0.5 * fs_hz
    if fs_hz >= 7000.0:
        sos = signal.butter(3, [300.0 / nyq, 3000.0 / nyq], btype="bandpass", output="sos")
        return signal.sosfiltfilt(sos, data, axis=0), "bandpass_300_3000Hz"
    if fs_hz >= 1000.0:
        high = min(nyq * 0.85, 3000.0)
        sos = signal.butter(3, [100.0 / nyq, high / nyq], btype="bandpass", output="sos")
        return signal.sosfiltfilt(sos, data, axis=0), f"bandpass_100_{int(high)}Hz"
    return data - np.median(data, axis=0), "median_centered_only"


def _detect_bursts(spike_times_s: np.ndarray, max_isi_s: float = 0.1, min_spikes: int = 3) -> int:
    if len(spike_times_s) < min_spikes:
        return 0
    isis = np.diff(spike_times_s)
    bursts = 0
    in_burst = False
    count = 1
    for isi in isis:
        if isi <= max_isi_s:
            count += 1
            if not in_burst and count >= min_spikes:
                bursts += 1
                in_burst = True
        else:
            in_burst = False
            count = 1
    return bursts


def analyze_mea_recording(
    file_path: str | Path,
    artifacts_dir: str | Path,
    threshold_std: float = 4.5,
    refractory_ms: float = 2.0,
) -> dict[str, Any]:
    """Run deterministic MEA preprocessing, channel QC, spike/burst detection, and plotting."""
    t0 = time.perf_counter()
    path = Path(file_path)
    out_dir = Path(artifacts_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    checksum = compute_sha256(path)
    suffix = path.suffix.lower()
    if suffix == ".csv":
        raw_data, fs_hz, ch_names = _load_mea_csv(path)
    elif suffix in {".h5", ".hdf5"}:
        raw_data, fs_hz, ch_names = _load_mea_h5(path)
    else:
        raise ValueError(f"Unsupported MEA format: {suffix}")

    n_samples, n_channels = raw_data.shape
    duration_s = round(n_samples / fs_hz, 4)
    warnings: list[str] = []

    if fs_hz < 5000.0:
        warnings.append(
            f"Low sampling rate ({fs_hz} Hz < 5000 Hz); extracellular spike detection may be unreliable."
        )
    if duration_s < 2.0:
        warnings.append(f"Short recording duration ({duration_s}s < 2.0s); firing rate estimates may be noisy.")

    filtered, filter_desc = _bandpass_filter(raw_data, fs_hz)
    del raw_data
    refractory_samples = max(1, int((refractory_ms / 1000.0) * fs_hz))

    noisy_channels: list[str] = []
    dead_channels: list[str] = []
    valid_channels: list[str] = []
    spike_trains: dict[str, np.ndarray] = {}
    channel_rates: list[float] = []
    total_bursts = 0

    for idx, ch in enumerate(ch_names):
        trace = filtered[:, idx]
        sigma = float(np.median(np.abs(trace)) / 0.6745)
        if sigma > 40.0:
            noisy_channels.append(ch)
            continue
        if sigma < 0.5:
            dead_channels.append(ch)
            continue

        valid_channels.append(ch)
        thresh = threshold_std * sigma
        # Detect negative extracellular spikes
        peaks, _ = signal.find_peaks(-trace, height=thresh, distance=refractory_samples)
        spike_t = peaks / fs_hz
        spike_trains[ch] = spike_t
        channel_rates.append(len(spike_t) / duration_s if duration_s > 0 else 0.0)
        total_bursts += _detect_bursts(spike_t)

    if noisy_channels:
        warnings.append(f"Excluded noisy MEA channel(s) (MAD sigma > 40 uV): {', '.join(noisy_channels)}.")
    if dead_channels:
        warnings.append(f"Excluded flatline/dead MEA channel(s) (MAD sigma < 0.5 uV): {', '.join(dead_channels)}.")
    if not valid_channels:
        warnings.append("No valid MEA channels passed quality control.")

    total_spikes = int(sum(len(v) for v in spike_trains.values()))
    mean_firing_rate_hz = float(np.mean(channel_rates)) if channel_rates else 0.0
    burst_rate_hz = float(total_bursts / (len(valid_channels) * duration_s)) if valid_channels and duration_s > 0 else 0.0

    # Cross-channel synchrony (50 ms bins)
    synchrony_index = 0.0
    if len(valid_channels) >= 2 and total_spikes > 0:
        bins = np.linspace(0.0, duration_s, max(10, int(duration_s / 0.05) + 1))
        binned = np.array([np.histogram(spike_trains[ch], bins=bins)[0] for ch in valid_channels], dtype=np.float64)
        active_rows = binned[np.std(binned, axis=1) > 0]
        if len(active_rows) >= 2:
            corr = np.corrcoef(active_rows)
            upper = corr[np.triu_indices_from(corr, k=1)]
            if len(upper) > 0 and not np.isnan(upper).all():
                synchrony_index = float(np.nanmean(upper))

    # Save 3-panel diagnostic figure (trace + raster + channel firing-rate heatmap)
    plot_path = out_dir / f"{path.stem}_{checksum[:8]}_mea.png"
    fig, (ax1, ax2, ax3) = plt.subplots(
        3, 1, figsize=(9, 6.2), gridspec_kw={"height_ratios": [2.2, 2.2, 1.0]}, dpi=120
    )
    fig.patch.set_facecolor("#031c22")
    for ax in (ax1, ax2, ax3):
        ax.set_facecolor("#062932")
        ax.tick_params(colors="#d8cbbb")
        ax.xaxis.label.set_color("#ede3ce")
        ax.yaxis.label.set_color("#ede3ce")
        ax.title.set_color("#fbf7ee")
        for spine in ax.spines.values():
            spine.set_edgecolor("#0f4b59")

    t_axis = np.arange(n_samples) / fs_hz
    plot_ch = valid_channels[0] if valid_channels else ch_names[0]
    plot_idx = ch_names.index(plot_ch)
    ax1.plot(t_axis, filtered[:, plot_idx], lw=0.6, color="#f97316")
    if plot_ch in spike_trains and len(spike_trains[plot_ch]) > 0:
        sp_idx = (spike_trains[plot_ch] * fs_hz).astype(int)
        ax1.scatter(spike_trains[plot_ch], filtered[sp_idx, plot_idx], s=14, color="#2dd4bf", zorder=3)
    ax1.set_ylabel("uV")
    ax1.set_title(f"Filtered Trace ({plot_ch}, {filter_desc})")

    step = max(1, len(ch_names) // 12)
    for row_i, ch in enumerate(ch_names):
        if ch in spike_trains and len(spike_trains[ch]) > 0:
            ax2.vlines(spike_trains[ch], row_i + 0.6, row_i + 1.4, color="#2dd4bf", lw=0.8)
    ax2.set_yticks(range(1, len(ch_names) + 1, step))
    ax2.set_yticklabels(ch_names[::step], fontsize=8)
    ax2.set_xlabel("Time (s)")
    ax2.set_title(f"Spike Raster ({len(valid_channels)}/{n_channels} valid channels)")

    ch_rate_vec = np.array(
        [
            (len(spike_trains[ch]) / duration_s) if (ch in spike_trains and duration_s > 0) else 0.0
            for ch in ch_names
        ],
        dtype=np.float64,
    ).reshape(1, -1)
    im = ax3.imshow(ch_rate_vec, aspect="auto", cmap="magma")
    ax3.set_xticks(range(0, len(ch_names), step))
    ax3.set_xticklabels(ch_names[::step], fontsize=8)
    ax3.set_yticks([0])
    ax3.set_yticklabels(["Hz"], fontsize=8)
    ax3.set_title("Channel Firing-Rate Heatmap (Hz)")
    cbar = fig.colorbar(im, ax=ax3, orientation="vertical", fraction=0.02, pad=0.02)
    cbar.ax.yaxis.set_tick_params(color="#d8cbbb")
    cbar.ax.yaxis.label.set_color("#ede3ce")
    plt.setp(plt.getp(cbar.ax.axes, 'yticklabels'), color="#d8cbbb")

    fig.tight_layout()
    fig.savefig(plot_path, facecolor=fig.get_facecolor(), edgecolor="none")
    plt.close(fig)
    del filtered
    gc.collect()

    return {
        "file_name": path.name,
        "sha256": checksum,
        "sampling_rate_hz": fs_hz,
        "duration_s": duration_s,
        "n_channels": n_channels,
        "valid_channels": valid_channels,
        "noisy_channels": noisy_channels,
        "dead_channels": dead_channels,
        "filter": filter_desc,
        "parameters": {"threshold_std": threshold_std, "refractory_ms": refractory_ms},
        "metrics": {
            "total_spikes": total_spikes,
            "mean_firing_rate_hz": round(mean_firing_rate_hz, 4),
            "active_channel_count": sum(1 for r in channel_rates if r > 0),
            "total_bursts": total_bursts,
            "burst_rate_hz": round(burst_rate_hz, 4),
            "synchrony_index": round(synchrony_index, 4),
        },
        "artifacts": {"mea_plot_png": str(plot_path)},
        "warnings": warnings,
        "processing_time_s": round(time.perf_counter() - t0, 3),
    }


def analyze_preprocessed_spike_dir(
    recording_dir: str | Path,
    default_fs_hz: float = 25000.0,
    default_duration_s: float = 300.0,
) -> dict[str, Any]:
    """Analyze pre-processed Zenodo 14363732 MEA electrode spike-index CSVs.

    Gracefully skips empty (0-spike) electrode CSVs and reads metadata TSV if present.
    """
    rec_path = Path(recording_dir)
    if not rec_path.is_dir():
        raise ValueError(f"Expected directory of electrode CSVs: {rec_path}")

    fs_hz = default_fs_hz
    duration_s = default_duration_s
    # Check for metadata TSV/CSV in recording_dir or parent
    for candidate in list(rec_path.glob("*.csv")) + list(rec_path.parent.glob("*.csv")):
        if "electrode" in candidate.name.lower():
            continue
        try:
            lines = candidate.read_text(encoding="utf-8", errors="replace").splitlines()
            if len(lines) >= 2 and "sampling_fr_hz" in lines[0]:
                hdr = lines[0].split("\t")
                vals = lines[1].split("\t")
                row = dict(zip(hdr, vals))
                fs_hz = float(row.get("sampling_fr_hz", fs_hz))
                duration_s = float(row.get("recording_duration_sec", duration_s))
                break
        except Exception:
            pass

    electrode_files = sorted(rec_path.glob("electrode*.csv"))
    active_electrodes = 0
    inactive_electrodes = 0
    total_spikes = 0
    total_bursts = 0
    rates: list[float] = []

    for ef in electrode_files:
        lines = [ln.strip() for ln in ef.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()]
        if len(lines) <= 1:
            inactive_electrodes += 1
            continue
        indices = np.array([float(x) for x in lines[1:]], dtype=np.float64)
        spike_t = indices / fs_hz
        active_electrodes += 1
        total_spikes += len(spike_t)
        rates.append(len(spike_t) / duration_s if duration_s > 0 else 0.0)
        total_bursts += _detect_bursts(spike_t)

    warnings: list[str] = []
    if inactive_electrodes > 0:
        warnings.append(f"{inactive_electrodes} silent/empty electrode CSV(s) had 0 spikes and were excluded from active rate.")

    return {
        "recording_name": rec_path.name,
        "sampling_rate_hz": fs_hz,
        "duration_s": duration_s,
        "total_electrodes": len(electrode_files),
        "active_electrodes": active_electrodes,
        "inactive_electrodes": inactive_electrodes,
        "metrics": {
            "total_spikes": total_spikes,
            "mean_firing_rate_hz": round(float(np.mean(rates)) if rates else 0.0, 4),
            "total_bursts": total_bursts,
        },
        "warnings": warnings,
    }
