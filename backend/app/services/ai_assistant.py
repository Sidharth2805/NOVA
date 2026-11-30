"""Evidence-grounded AI Research Assistant using Gemini API tool-calling."""

from __future__ import annotations

import os
from typing import Any

from google import genai
from google.genai import types
from sqlmodel import Session, select

from app.models.entities import AnalysisRun, Experiment, OrganoidSample
from app.services.comparison import build_timecourse, compare_groups
from app.services.driftguard import run_driftguard
from app.services.orchestrator import orchestrate_experiment

SYSTEM_INSTRUCTION = """You are a scientific brain-organoid research assistant.
Rules:
1. ALWAYS call the provided deterministic tools to read actual experiment data before answering.
2. NEVER invent, estimate, or extrapolate measurements not returned by the tools.
3. Be to-the-point, detailed, and free of conversational fluff.
4. Structure EVERY analytical answer with these exact four headings:
   - **Measured Observation**: exact numbers, units, and biological replicate counts (n).
   - **Statistical Result**: stated statistical method, p-values, and % changes (or state if unavailable).
   - **Possible Interpretation**: cautious biological context without overclaiming toxicity/efficacy.
   - **Limitation**: QC warnings, missing calibrations, low replicates, or synthetic benchmark status.
"""


def _load_context(session: Session, experiment_id: int) -> tuple[Experiment, list[OrganoidSample], list[AnalysisRun]]:
    exp = session.get(Experiment, experiment_id)
    if not exp:
        raise ValueError(f"Experiment {experiment_id} not found")
    samples = list(
        session.exec(select(OrganoidSample).where(OrganoidSample.experiment_id == experiment_id)).all()
    )
    s_ids = [s.id for s in samples if s.id is not None]
    runs = (
        list(session.exec(select(AnalysisRun).where(AnalysisRun.sample_id.in_(s_ids))).all())
        if s_ids
        else []
    )
    return exp, samples, runs


def ask_research_assistant(
    session: Session,
    experiment_id: int,
    question: str,
) -> dict[str, Any]:
    """Run Gemini with deterministic tool-calling over verified database outputs."""
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured.")
    model_name = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")

    tool_calls_used: list[str] = []

    def get_experiment_results(exp_id: int) -> dict[str, Any]:
        """Return experiment metadata, samples, and computed microscopy/MEA run metrics."""
        tool_calls_used.append("get_experiment_results")
        exp, samples, runs = _load_context(session, exp_id)
        return {
            "experiment": {
                "id": exp.id,
                "name": exp.name,
                "study_code": exp.study_code,
                "cell_line": exp.cell_line,
                "is_synthetic": exp.is_synthetic,
            },
            "sample_count": len(samples),
            "runs": [
                {
                    "run_id": r.id,
                    "sample_id": r.sample_id,
                    "modality": r.modality,
                    "file_name": r.file_name,
                    "model_version": r.model_version,
                    "review_status": r.review_status,
                    "metrics": r.metrics_json,
                    "warnings": r.warnings_json,
                }
                for r in runs
            ],
        }

    def get_quality_report(exp_id: int) -> dict[str, Any]:
        """Return DriftGuard quality-control assessment, blur, outlier, and batch warnings."""
        tool_calls_used.append("get_quality_report")
        exp, samples, runs = _load_context(session, exp_id)
        return run_driftguard(exp, samples, runs)

    def get_orchestrated_insights(exp_id: int) -> dict[str, Any]:
        """Return NeuroMismatch disagreements, NeuroTimeline trends, NextBestExperiment recommendations, and EvidenceTrace."""
        tool_calls_used.append("get_orchestrated_insights")
        return orchestrate_experiment(session, exp_id)

    def compare_experiment_groups(exp_id: int, timepoint: str = "") -> dict[str, Any]:
        """Compare control vs. drug-treated groups for structural and functional metrics."""
        tool_calls_used.append("compare_experiment_groups")
        _, samples, runs = _load_context(session, exp_id)
        return compare_groups(samples, runs, timepoint=timepoint or None)

    def get_timecourse(exp_id: int) -> dict[str, Any]:
        """Return longitudinal trajectories across timepoints for each treatment group."""
        tool_calls_used.append("get_timecourse")
        _, samples, runs = _load_context(session, exp_id)
        return build_timecourse(samples, runs)

    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(api_version="v1beta"),
    )
    prompt = f"Experiment ID: {experiment_id}\nUser Question: {question}"
    chat = client.chats.create(
        model=model_name,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            tools=[
                get_experiment_results,
                get_quality_report,
                compare_experiment_groups,
                get_timecourse,
                get_orchestrated_insights,
            ],
            temperature=0.2,
        ),
    )
    response = chat.send_message(prompt)
    return {
        "experiment_id": experiment_id,
        "model": model_name,
        "tool_calls_used": tool_calls_used,
        "answer": response.text or "No response generated.",
    }
