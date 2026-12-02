"""FastAPI REST API routes for experiments, samples, analysis, QC, and comparisons."""

from __future__ import annotations

import csv
import io
import json
import shutil
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel
from sqlmodel import Session, select

from app.database.session import get_session
from app.models.entities import AnalysisRun, ArtifactBlob, Experiment, OrganoidSample
from app.services.ai_assistant import ask_research_assistant
from app.services.comparison import build_timecourse, compare_groups
from app.services.driftguard import run_driftguard
from app.services.image_analysis import analyze_microscopy_image
from app.services.mea_analysis import analyze_mea_recording
from app.services.orchestrator import orchestrate_experiment
from app.services.report_generator import generate_experiment_pdf

router = APIRouter(prefix="/api", tags=["platform"])

REPO_ROOT = Path(__file__).resolve().parents[3]
UPLOADS_DIR = REPO_ROOT / "reports" / "uploads"
ARTIFACTS_DIR = REPO_ROOT / "reports" / "artifacts"


class ExperimentCreate(BaseModel):
    name: str
    study_code: str
    description: str = ""
    cell_line: str = "iPSC-derived cortical organoid"
    is_synthetic: bool = False


class SampleCreate(BaseModel):
    sample_code: str
    treatment: str
    concentration: float = 0.0
    concentration_unit: str = "uM"
    exposure_duration_h: float = 24.0
    timepoint: str = "d14"
    biological_replicate: int = 1
    batch_id: str = "batch_1"
    observation_date: Optional[str] = None


class ReviewUpdate(BaseModel):
    review_status: str  # "approved" | "flagged" | "pending"


def _to_artifact_url(abs_path: str) -> str:
    p = Path(abs_path)
    return f"/artifacts/{p.name}"


def _persist_artifacts_to_db(artifacts_dict: dict[str, str], session: Session) -> None:
    """Persist generated PNG artifacts in PostgreSQL/SQLite so they survive ephemeral disk wipes."""
    for local_path in artifacts_dict.values():
        p = Path(local_path)
        if not p.is_file():
            continue
        raw = p.read_bytes()
        existing = session.get(ArtifactBlob, p.name)
        if existing:
            existing.data = raw
        else:
            session.add(ArtifactBlob(filename=p.name, content_type="image/png", data=raw))


def _restore_run_artifacts_from_db(runs: list[AnalysisRun], session: Session) -> None:
    """Restore any missing artifact PNGs from PostgreSQL/SQLite onto disk (e.g. before PDF export)."""
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    for run in runs:
        for url in (run.artifacts_json or {}).values():
            fname = Path(str(url)).name
            if not fname:
                continue
            disk_path = ARTIFACTS_DIR / fname
            if not disk_path.is_file():
                blob = session.get(ArtifactBlob, fname)
                if blob and blob.data:
                    disk_path.write_bytes(blob.data)


def _delete_run_artifacts(runs: list[AnalysisRun], session: Session) -> None:
    """Clean up artifact blobs and disk files for deleted runs."""
    for run in runs:
        for url in (run.artifacts_json or {}).values():
            fname = Path(str(url)).name
            if not fname:
                continue
            blob = session.get(ArtifactBlob, fname)
            if blob:
                session.delete(blob)
            disk_path = ARTIFACTS_DIR / fname
            if disk_path.is_file():
                disk_path.unlink(missing_ok=True)


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/experiments")
def list_experiments(session: Session = Depends(get_session)) -> list[Experiment]:
    return list(session.exec(select(Experiment).order_by(Experiment.id.desc())).all())


@router.post("/experiments", status_code=201)
def create_experiment(payload: ExperimentCreate, session: Session = Depends(get_session)) -> Experiment:
    existing = session.exec(select(Experiment).where(Experiment.study_code == payload.study_code)).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"study_code '{payload.study_code}' already exists.")
    exp = Experiment(**payload.model_dump())
    session.add(exp)
    session.commit()
    session.refresh(exp)
    return exp


@router.get("/experiments/{experiment_id}")
def get_experiment_detail(experiment_id: int, session: Session = Depends(get_session)) -> dict[str, Any]:
    exp = session.get(Experiment, experiment_id)
    if not exp:
        raise HTTPException(status_code=404, detail="Experiment not found")
    samples = list(
        session.exec(select(OrganoidSample).where(OrganoidSample.experiment_id == experiment_id)).all()
    )
    sample_ids = [s.id for s in samples if s.id is not None]
    runs = (
        list(session.exec(select(AnalysisRun).where(AnalysisRun.sample_id.in_(sample_ids))).all())
        if sample_ids
        else []
    )
    return {"experiment": exp, "samples": samples, "runs": runs}


@router.delete("/experiments/{experiment_id}")
def delete_experiment(experiment_id: int, session: Session = Depends(get_session)) -> dict[str, Any]:
    exp = session.get(Experiment, experiment_id)
    if not exp:
        raise HTTPException(status_code=404, detail="Experiment not found")
    exp_name = exp.name
    samples = list(
        session.exec(select(OrganoidSample).where(OrganoidSample.experiment_id == experiment_id)).all()
    )
    sample_ids = [s.id for s in samples if s.id is not None]
    if sample_ids:
        runs = list(session.exec(select(AnalysisRun).where(AnalysisRun.sample_id.in_(sample_ids))).all())
        _delete_run_artifacts(runs, session)
        for r in runs:
            session.delete(r)
        session.flush()
    for s in samples:
        session.delete(s)
    session.flush()
    session.delete(exp)
    session.commit()
    return {"status": "success", "deleted": True, "experiment_id": experiment_id, "name": exp_name}


@router.delete("/runs/{run_id}")
def delete_run(run_id: int, session: Session = Depends(get_session)) -> dict[str, Any]:
    run = session.get(AnalysisRun, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Analysis run not found")
    _delete_run_artifacts([run], session)
    session.delete(run)
    session.commit()
    return {"status": "success", "deleted": True, "run_id": run_id}


@router.post("/experiments/{experiment_id}/samples", status_code=201)
def create_sample(
    experiment_id: int, payload: SampleCreate, session: Session = Depends(get_session)
) -> OrganoidSample:
    if not session.get(Experiment, experiment_id):
        raise HTTPException(status_code=404, detail="Experiment not found")
    sample = OrganoidSample(experiment_id=experiment_id, **payload.model_dump())
    session.add(sample)
    session.commit()
    session.refresh(sample)
    return sample


@router.post("/samples/{sample_id}/analyze/microscopy", status_code=201)
def run_microscopy_analysis(
    sample_id: int,
    file: UploadFile = File(...),
    mode: str = Form("cellpose"),
    pixel_size_um: Optional[float] = Form(None),
    diameter: Optional[float] = Form(None),
    session: Session = Depends(get_session),
) -> AnalysisRun:
    sample = session.get(OrganoidSample, sample_id)
    if not sample:
        raise HTTPException(status_code=404, detail="Sample not found")

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    dest = UPLOADS_DIR / f"sample_{sample_id}_{file.filename}"
    with dest.open("wb") as out:
        shutil.copyfileobj(file.file, out)

    result = analyze_microscopy_image(
        dest,
        ARTIFACTS_DIR,
        mode=mode,
        pixel_size_um_override=pixel_size_um,
        diameter=diameter,
    )
    artifacts_urls = {k: _to_artifact_url(v) for k, v in result["artifacts"].items()}
    _persist_artifacts_to_db(result["artifacts"], session)
    run = AnalysisRun(
        sample_id=sample_id,
        modality="microscopy",
        file_name=result["file_name"],
        file_path=str(dest),
        sha256=result["sha256"],
        model_version=result["model_version"],
        parameters_json=result["parameters"],
        metrics_json=result["metrics"],
        artifacts_json=artifacts_urls,
        warnings_json=result["warnings"],
        metadata_json={
            "width_px": result["width_px"],
            "height_px": result["height_px"],
            "n_channels": result["n_channels"],
            "pixel_size_um": result["pixel_size_um"],
            "mode": result["mode"],
        },
        review_status="approved",
        processing_time_s=result["processing_time_s"],
    )
    session.add(run)
    session.commit()
    session.refresh(run)
    return run


@router.post("/samples/{sample_id}/analyze/mea", status_code=201)
def run_mea_analysis(
    sample_id: int,
    file: UploadFile = File(...),
    threshold_std: float = Form(4.5),
    refractory_ms: float = Form(2.0),
    session: Session = Depends(get_session),
) -> AnalysisRun:
    sample = session.get(OrganoidSample, sample_id)
    if not sample:
        raise HTTPException(status_code=404, detail="Sample not found")

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    dest = UPLOADS_DIR / f"sample_{sample_id}_{file.filename}"
    with dest.open("wb") as out:
        shutil.copyfileobj(file.file, out)

    result = analyze_mea_recording(
        dest,
        ARTIFACTS_DIR,
        threshold_std=threshold_std,
        refractory_ms=refractory_ms,
    )
    artifacts_urls = {k: _to_artifact_url(v) for k, v in result["artifacts"].items()}
    _persist_artifacts_to_db(result["artifacts"], session)
    run = AnalysisRun(
        sample_id=sample_id,
        modality="mea",
        file_name=result["file_name"],
        file_path=str(dest),
        sha256=result["sha256"],
        model_version=f"scipy_spike_detector:{result['filter']}",
        parameters_json=result["parameters"],
        metrics_json=result["metrics"],
        artifacts_json=artifacts_urls,
        warnings_json=result["warnings"],
        metadata_json={
            "sampling_rate_hz": result["sampling_rate_hz"],
            "duration_s": result["duration_s"],
            "n_channels": result["n_channels"],
            "valid_channels": result["valid_channels"],
            "noisy_channels": result["noisy_channels"],
            "dead_channels": result["dead_channels"],
        },
        review_status="approved",
        processing_time_s=result["processing_time_s"],
    )
    session.add(run)
    session.commit()
    session.refresh(run)
    return run


@router.patch("/runs/{run_id}/review")
def review_run(run_id: int, payload: ReviewUpdate, session: Session = Depends(get_session)) -> AnalysisRun:
    run = session.get(AnalysisRun, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    if payload.review_status not in {"approved", "flagged", "pending"}:
        raise HTTPException(status_code=400, detail="Invalid review_status")
    run.review_status = payload.review_status
    session.add(run)
    session.commit()
    session.refresh(run)
    return run


def _load_exp_data(experiment_id: int, session: Session) -> tuple[Experiment, list[OrganoidSample], list[AnalysisRun]]:
    exp = session.get(Experiment, experiment_id)
    if not exp:
        raise HTTPException(status_code=404, detail="Experiment not found")
    samples = list(
        session.exec(select(OrganoidSample).where(OrganoidSample.experiment_id == experiment_id)).all()
    )
    sample_ids = [s.id for s in samples if s.id is not None]
    runs = (
        list(session.exec(select(AnalysisRun).where(AnalysisRun.sample_id.in_(sample_ids))).all())
        if sample_ids
        else []
    )
    return exp, samples, runs


@router.get("/experiments/{experiment_id}/quality")
def get_experiment_quality(experiment_id: int, session: Session = Depends(get_session)) -> dict[str, Any]:
    exp, samples, runs = _load_exp_data(experiment_id, session)
    return run_driftguard(exp, samples, runs)


@router.get("/experiments/{experiment_id}/orchestrate")
def get_orchestrated_report(experiment_id: int, session: Session = Depends(get_session)) -> dict[str, Any]:
    try:
        return orchestrate_experiment(session, experiment_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/experiments/{experiment_id}/export/csv")
def export_experiment_csv(experiment_id: int, session: Session = Depends(get_session)) -> StreamingResponse:
    exp, samples, runs = _load_exp_data(experiment_id, session)
    sample_by_id = {s.id: s for s in samples}
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "experiment_code", "sample_code", "treatment", "concentration", "unit",
        "timepoint", "biological_replicate", "batch_id", "run_id", "modality",
        "file_name", "model_version", "review_status", "object_count", "mean_area_px",
        "mean_perimeter_px", "mean_firing_rate_hz", "total_spikes", "synchrony_index",
        "warnings", "sha256",
    ])
    for r in runs:
        s = sample_by_id.get(r.sample_id)
        m = r.metrics_json
        writer.writerow([
            exp.study_code,
            s.sample_code if s else "",
            s.treatment if s else "",
            s.concentration if s else "",
            s.concentration_unit if s else "",
            s.timepoint if s else "",
            s.biological_replicate if s else "",
            s.batch_id if s else "",
            r.id,
            r.modality,
            r.file_name,
            r.model_version,
            r.review_status,
            m.get("object_count", ""),
            m.get("mean_area_px", ""),
            m.get("mean_perimeter_px", ""),
            m.get("mean_firing_rate_hz", ""),
            m.get("total_spikes", ""),
            m.get("synchrony_index", ""),
            " | ".join(r.warnings_json),
            r.sha256,
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="experiment_{experiment_id}_{exp.study_code}.csv"'},
    )


@router.get("/validation/benchmark")
def get_model_validation_benchmark() -> dict[str, Any]:
    """Model Validation Centre: evaluate brightfield organoid pipeline against Zenodo 10301912 GT."""
    import gc
    import numpy as np
    import tifffile
    from app.services.image_analysis import _segment_brightfield_organoid, compute_mask_accuracy

    ds_root = REPO_ROOT / "datasets"
    manifest = json.loads((ds_root / "manifest.json").read_text(encoding="utf-8"))
    results = []
    for rec in manifest["real_organoid_microscopy"][:6]:
        img = tifffile.imread(ds_root / str(rec["image_path"]).replace("\\", "/"))
        gt = np.load(ds_root / str(rec["mask_path"]).replace("\\", "/"))
        pred = _segment_brightfield_organoid(img)
        acc = compute_mask_accuracy(pred, gt)
        del img, gt, pred
        gc.collect()
        results.append(
            {
                "sample_id": rec["sample_id"],
                "clone": rec["clone"],
                "timepoint": rec["timepoint"],
                "model_version": "adaptive_flatfield_local_otsu_v2",
                **acc,
            }
        )
    mean_dice = round(float(np.mean([r["dice_score"] for r in results])), 4) if results else 0.0
    mean_iou = round(float(np.mean([r["iou_score"] for r in results])), 4) if results else 0.0
    return {
        "dataset": "Zenodo 10301912 (CC-BY-4.0)",
        "model_version": "adaptive_flatfield_local_otsu_v2",
        "mean_dice": mean_dice,
        "mean_iou": mean_iou,
        "samples": results,
        "limitations": [
            "Two-pass flat-field + local Otsu handles uneven well illumination cleanly; faint translucent Day 25+ Matrigel rims may still slightly reduce recall.",
            "Evaluated on 2D brightfield whole-organoid masks; Cellpose / dual-channel fluorescence is validated separately on 2-channel cells3d.",
        ],
    }


@router.get("/experiments/{experiment_id}/validation")
def get_experiment_validation(
    experiment_id: int, session: Session = Depends(get_session)
) -> dict[str, Any]:
    """Experiment-scoped Model Validation report built strictly from this experiment's runs."""
    import numpy as np

    exp, samples, runs = _load_exp_data(experiment_id, session)
    sample_map = {s.id: s for s in samples}

    microscopy_rows: list[dict[str, Any]] = []
    mea_rows: list[dict[str, Any]] = []
    passed_count = 0

    for run in runs:
        s = sample_map.get(run.sample_id)
        m = run.metrics_json or {}
        meta = run.metadata_json or {}
        warns = run.warnings_json or []
        is_pass = run.review_status == "approved" and len(warns) == 0
        if is_pass:
            passed_count += 1

        if run.modality == "microscopy":
            w_px = float(meta.get("width_px") or 0)
            h_px = float(meta.get("height_px") or 0)
            fov_pct = (
                round((float(m.get("total_area_px") or 0) / (w_px * h_px) * 100.0), 2)
                if (w_px > 0 and h_px > 0)
                else None
            )
            microscopy_rows.append(
                {
                    "run_id": run.id,
                    "sample_code": s.sample_code if s else f"sample_{run.sample_id}",
                    "treatment": s.treatment if s else "Unknown",
                    "timepoint": s.timepoint if s else "-",
                    "file_name": run.file_name,
                    "model_version": run.model_version,
                    "object_count": m.get("object_count"),
                    "mean_solidity": m.get("mean_solidity"),
                    "mean_circularity": m.get("mean_circularity"),
                    "blur_laplacian_var": m.get("blur_laplacian_var"),
                    "fov_coverage_pct": fov_pct,
                    "dice_score": m.get("dice_score"),
                    "iou_score": m.get("iou_score"),
                    "review_status": run.review_status,
                    "warnings": warns,
                    "validation_status": "PASS" if is_pass else "REVIEW",
                }
            )
        elif run.modality == "mea":
            n_ch = int(meta.get("n_channels") or 0)
            valid_ch = len(meta.get("valid_channels") or [])
            ch_pass_pct = round((valid_ch / n_ch) * 100.0, 1) if n_ch > 0 else None
            mea_rows.append(
                {
                    "run_id": run.id,
                    "sample_code": s.sample_code if s else f"sample_{run.sample_id}",
                    "treatment": s.treatment if s else "Unknown",
                    "timepoint": s.timepoint if s else "-",
                    "file_name": run.file_name,
                    "model_version": run.model_version,
                    "total_spikes": m.get("total_spikes"),
                    "mean_firing_rate_hz": m.get("mean_firing_rate_hz"),
                    "synchrony_index": m.get("synchrony_index"),
                    "valid_channels": valid_ch,
                    "total_channels": n_ch,
                    "channel_pass_pct": ch_pass_pct,
                    "noisy_channels": len(meta.get("noisy_channels") or []),
                    "dead_channels": len(meta.get("dead_channels") or []),
                    "review_status": run.review_status,
                    "warnings": warns,
                    "validation_status": "PASS" if is_pass else "REVIEW",
                }
            )

    solidities = [float(r["mean_solidity"]) for r in microscopy_rows if r["mean_solidity"] is not None]
    blurs = [float(r["blur_laplacian_var"]) for r in microscopy_rows if r["blur_laplacian_var"] is not None]
    dices = [float(r["dice_score"]) for r in microscopy_rows if r["dice_score"] is not None]
    ious = [float(r["iou_score"]) for r in microscopy_rows if r["iou_score"] is not None]
    ch_passes = [float(r["channel_pass_pct"]) for r in mea_rows if r["channel_pass_pct"] is not None]

    return {
        "experiment_id": exp.id,
        "experiment_name": exp.name,
        "study_code": exp.study_code,
        "total_runs": len(runs),
        "passed_runs": passed_count,
        "summary": {
            "mean_solidity": round(float(np.mean(solidities)), 4) if solidities else None,
            "mean_blur_laplacian_var": round(float(np.mean(blurs)), 2) if blurs else None,
            "mean_dice": round(float(np.mean(dices)), 4) if dices else None,
            "mean_iou": round(float(np.mean(ious)), 4) if ious else None,
            "mean_mea_channel_pass_pct": round(float(np.mean(ch_passes)), 1) if ch_passes else None,
        },
        "microscopy_runs": microscopy_rows,
        "mea_runs": mea_rows,
    }


@router.get("/experiments/{experiment_id}/compare")
def get_experiment_comparison(
    experiment_id: int,
    timepoint: Optional[str] = None,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    _, samples, runs = _load_exp_data(experiment_id, session)
    return compare_groups(samples, runs, timepoint=timepoint)


@router.get("/experiments/{experiment_id}/timecourse")
def get_experiment_timecourse(experiment_id: int, session: Session = Depends(get_session)) -> dict[str, Any]:
    _, samples, runs = _load_exp_data(experiment_id, session)
    return build_timecourse(samples, runs)


class AskRequest(BaseModel):
    question: str


@router.post("/experiments/{experiment_id}/ask")
def ask_assistant(
    experiment_id: int,
    payload: AskRequest,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    exp = session.get(Experiment, experiment_id)
    if not exp:
        raise HTTPException(status_code=404, detail="Experiment not found")
    return ask_research_assistant(session, experiment_id, payload.question)


@router.get("/experiments/{experiment_id}/report")
def download_report(
    experiment_id: int,
    include_ai: bool = False,
    session: Session = Depends(get_session),
) -> FileResponse:
    exp, samples, runs = _load_exp_data(experiment_id, session)
    qc = run_driftguard(exp, samples, runs)
    cmp_data = compare_groups(samples, runs)
    ai_text: str | None = None
    if include_ai:
        ai_res = ask_research_assistant(
            session,
            experiment_id,
            "Provide a concise executive summary of the measured observations, statistical results, possible interpretations, and limitations.",
        )
        ai_text = ai_res["answer"]

    pdf_path = REPO_ROOT / "reports" / f"experiment_{experiment_id}_{exp.study_code}.pdf"
    _restore_run_artifacts_from_db(runs, session)
    generate_experiment_pdf(
        experiment=exp,
        samples=samples,
        runs=runs,
        qc_report=qc,
        comparison=cmp_data,
        artifacts_dir=ARTIFACTS_DIR,
        output_pdf_path=pdf_path,
        ai_summary=ai_text,
    )
    return FileResponse(path=str(pdf_path), media_type="application/pdf", filename=pdf_path.name)


@router.post("/demo/seed")
def seed_demo_experiment(
    fast_mode: bool = True,
    refresh: bool = False,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Seed a curated multimodal benchmark experiment from datasets/manifest.json."""
    study_code = "DEMO-NEUROMOD-01"
    existing = session.exec(select(Experiment).where(Experiment.study_code == study_code)).first()
    if existing:
        existing_samples = list(
            session.exec(select(OrganoidSample).where(OrganoidSample.experiment_id == existing.id)).all()
        )
        ex_sample_ids = [s.id for s in existing_samples if s.id is not None]
        ex_runs = (
            list(session.exec(select(AnalysisRun).where(AnalysisRun.sample_id.in_(ex_sample_ids))).all())
            if ex_sample_ids
            else []
        )
        needs_refresh = refresh or len(ex_runs) == 0
        if not needs_refresh:
            for r in ex_runs:
                if r.modality == "microscopy" and (r.metadata_json or {}).get("mode") == "organoid_brightfield":
                    needs_refresh = True
                    break
                for url in (r.artifacts_json or {}).values():
                    fname = Path(str(url)).name
                    if fname and not session.get(ArtifactBlob, fname):
                        needs_refresh = True
                        break
                if needs_refresh:
                    break

        if not needs_refresh:
            return {"experiment_id": existing.id, "status": "already_exists"}

        # Cleanly purge stale demo samples/runs so Seed Demo regenerates fresh metrics & DB images
        _delete_run_artifacts(ex_runs, session)
        for r in ex_runs:
            session.delete(r)
        session.flush()
        for s in existing_samples:
            session.delete(s)
        session.flush()
        exp = existing
    else:
        exp = Experiment(
            name="NeuroMod-X Dose-Response & Timecourse (Benchmark)",
            study_code=study_code,
            description="Curated multimodal benchmark linking 2-channel microscopy and 4-channel MEA across doses and timepoints.",
            cell_line="iPSC-derived cortical organoid (Synthetic Benchmark)",
            is_synthetic=True,
        )
        session.add(exp)
        session.commit()
        session.refresh(exp)

    manifest_path = REPO_ROOT / "datasets" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    synth = manifest["synthetic_matched_benchmark"]

    # Seed Control (d14, n=3) + NeuroMod-X 1.0 uM (d14, n=3) + NeuroMod-X 10.0 uM (d14, n=3) + d07/d21 for longitudinal
    selected = [
        r
        for r in synth
        if (r["treatment"] in {"Control", "NeuroMod-X"} and r["concentration"] in {0.0, 1.0, 10.0} and r["timepoint"] == "d14")
        or (r["treatment"] in {"Control", "NeuroMod-X"} and r["concentration"] in {0.0, 10.0} and r["timepoint"] in {"d07", "d21"} and r["biological_replicate"] == 1)
    ]

    img_mode = "cell_watershed" if fast_mode else "cellpose"
    created_samples = 0
    created_runs = 0
    for rec in selected:
        sample = OrganoidSample(
            experiment_id=exp.id,
            sample_code=rec["sample_id"],
            treatment=rec["treatment"],
            concentration=rec["concentration"],
            concentration_unit=rec["concentration_unit"],
            timepoint=rec["timepoint"],
            biological_replicate=rec["biological_replicate"],
        )
        session.add(sample)
        session.commit()
        session.refresh(sample)
        created_samples += 1

        img_src = REPO_ROOT / "datasets" / str(rec["image_path"]).replace("\\", "/")
        img_res = analyze_microscopy_image(img_src, ARTIFACTS_DIR, mode=img_mode)
        _persist_artifacts_to_db(img_res["artifacts"], session)
        session.add(
            AnalysisRun(
                sample_id=sample.id,
                modality="microscopy",
                file_name=img_res["file_name"],
                file_path=str(img_src),
                sha256=img_res["sha256"],
                model_version=img_res["model_version"],
                parameters_json=img_res["parameters"],
                metrics_json=img_res["metrics"],
                artifacts_json={k: _to_artifact_url(v) for k, v in img_res["artifacts"].items()},
                warnings_json=img_res["warnings"],
                metadata_json={"pixel_size_um": img_res["pixel_size_um"], "mode": img_mode},
                review_status="approved",
                processing_time_s=img_res["processing_time_s"],
            )
        )
        created_runs += 1

        mea_src = REPO_ROOT / "datasets" / str(rec["mea_path"]).replace("\\", "/")
        mea_res = analyze_mea_recording(mea_src, ARTIFACTS_DIR)
        _persist_artifacts_to_db(mea_res["artifacts"], session)
        session.add(
            AnalysisRun(
                sample_id=sample.id,
                modality="mea",
                file_name=mea_res["file_name"],
                file_path=str(mea_src),
                sha256=mea_res["sha256"],
                model_version=f"scipy_spike_detector:{mea_res['filter']}",
                parameters_json=mea_res["parameters"],
                metrics_json=mea_res["metrics"],
                artifacts_json={k: _to_artifact_url(v) for k, v in mea_res["artifacts"].items()},
                warnings_json=mea_res["warnings"],
                metadata_json={"sampling_rate_hz": mea_res["sampling_rate_hz"], "duration_s": mea_res["duration_s"]},
                review_status="approved",
                processing_time_s=mea_res["processing_time_s"],
            )
        )
        created_runs += 1

    session.commit()
    return {"experiment_id": exp.id, "samples": created_samples, "runs": created_runs, "status": "seeded"}
