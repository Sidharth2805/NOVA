"""Traceable PDF report generator using ReportLab."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Image as RLImage
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.models.entities import AnalysisRun, Experiment, OrganoidSample


def generate_experiment_pdf(
    experiment: Experiment,
    samples: list[OrganoidSample],
    runs: list[AnalysisRun],
    qc_report: dict[str, Any],
    comparison: dict[str, Any],
    artifacts_dir: Path,
    output_pdf_path: Path,
    ai_summary: str | None = None,
) -> Path:
    """Build a traceable scientific PDF report with metadata, metrics, plots, QC, and checksums."""
    output_pdf_path.parent.mkdir(parents=True, exist_ok=True)
    doc = SimpleDocTemplate(str(output_pdf_path), pagesize=letter, topMargin=0.6 * inch, bottomMargin=0.6 * inch)
    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("H1", parent=styles["Heading1"], fontSize=16, spaceAfter=8, textColor=colors.HexColor("#0f172a"))
    h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=12, spaceBefore=12, spaceAfter=6, textColor=colors.HexColor("#1e293b"))
    body = ParagraphStyle("Body", parent=styles["BodyText"], fontSize=9.5, leading=13)
    mono = ParagraphStyle("Mono", parent=styles["Code"], fontSize=7.5, leading=10)

    story: list[Any] = []
    story.append(Paragraph("Brain Organoid Drug Screening — Traceable Analysis Report", h1))
    story.append(
        Paragraph(
            f"<b>Experiment:</b> {experiment.name} ({experiment.study_code})<br/>"
            f"<b>Cell Line / Model:</b> {experiment.cell_line}<br/>"
            f"<b>Dataset Provenance:</b> {'SYNTHETIC BENCHMARK (for validation)' if experiment.is_synthetic else 'Experimental / Public Dataset'}<br/>"
            f"<b>Generated (UTC):</b> {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}<br/>"
            f"<b>Total Samples:</b> {len(samples)} | <b>Total Analysis Runs:</b> {len(runs)}",
            body,
        )
    )
    story.append(Spacer(1, 8))

    # 1. Quality Control
    story.append(Paragraph("1. Quality-Control Assessment", h2))
    story.append(
        Paragraph(
            f"<b>Suitability Status:</b> {qc_report.get('suitability_status', 'unknown').upper()}<br/>"
            f"<b>Summary:</b> {qc_report.get('summary', '')}",
            body,
        )
    )
    issues = qc_report.get("issues", [])
    if issues:
        issue_rows = [["Severity", "Code", "Message"]]
        for iss in issues[:12]:
            issue_rows.append([iss["severity"].upper(), iss["code"], Paragraph(iss["message"], body)])
        t_qc = Table(issue_rows, colWidths=[0.8 * inch, 1.8 * inch, 4.4 * inch])
        t_qc.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e2e8f0")),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]
            )
        )
        story.append(Spacer(1, 4))
        story.append(t_qc)

    # 2. Group Comparison
    story.append(Paragraph("2. Multimodal Group Comparison (Structural + Functional)", h2))
    groups = comparison.get("groups", [])
    if groups:
        cmp_rows = [["Group", "n", "Object Count", "Mean Area (px)", "MFR (Hz)", "p-val (MFR)"]]
        for g in groups:
            lbl = f"{g['treatment']} ({g['concentration']} {g['concentration_unit']})"
            obj_m = g["structural"]["object_count"]["mean"]
            area_m = g["structural"]["mean_area_px"]["mean"]
            mfr_m = g["functional"]["mean_firing_rate_hz"]["mean"]
            pval = g.get("vs_control", {}).get("mean_firing_rate_hz_p_value")
            cmp_rows.append(
                [
                    lbl,
                    str(g["n_biological_replicates"]),
                    str(obj_m) if obj_m is not None else "-",
                    str(area_m) if area_m is not None else "-",
                    str(mfr_m) if mfr_m is not None else "-",
                    str(pval) if pval is not None else "ref/na",
                ]
            )
        t_cmp = Table(cmp_rows, colWidths=[2.0 * inch, 0.4 * inch, 1.1 * inch, 1.2 * inch, 1.1 * inch, 1.2 * inch])
        t_cmp.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dbeafe")),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ]
            )
        )
        story.append(t_cmp)

    # 3. Sample Visuals (first available overlay & MEA plot)
    story.append(Paragraph("3. Representative Microscopy & MEA Visuals", h2))
    embedded = 0
    for r in runs:
        if embedded >= 4:
            break
        for key in ("overlay_png", "mea_plot_png"):
            if key in r.artifacts_json:
                fname = Path(r.artifacts_json[key]).name
                img_file = artifacts_dir / fname
                if img_file.exists():
                    story.append(Paragraph(f"{r.modality.upper()} — {r.file_name} ({key})", body))
                    story.append(RLImage(str(img_file), width=5.6 * inch, height=2.9 * inch, kind="proportional"))
                    story.append(Spacer(1, 4))
                    embedded += 1

    # 4. AI Summary (if provided)
    if ai_summary:
        story.append(Paragraph("4. Evidence-Grounded AI Interpretation", h2))
        clean_text = ai_summary.replace("\n", "<br/>")
        story.append(Paragraph(clean_text, body))

    # 5. Reproducibility & Traceability Log
    story.append(Paragraph("5. Reproducibility & Checksum Log", h2))
    trace_rows = [["Run", "Modality", "File", "Model / Pipeline", "SHA-256 (prefix)"]]
    for r in runs[:20]:
        trace_rows.append(
            [
                str(r.id),
                r.modality,
                Paragraph(r.file_name, mono),
                Paragraph(r.model_version, mono),
                r.sha256[:16] + "...",
            ]
        )
    t_tr = Table(trace_rows, colWidths=[0.4 * inch, 0.8 * inch, 2.2 * inch, 2.1 * inch, 1.5 * inch])
    t_tr.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
            ]
        )
    )
    story.append(t_tr)
    story.append(Spacer(1, 8))
    story.append(
        Paragraph(
            "<i>Disclaimer: This report summarizes computational measurements from user-supplied files. "
            "It does not establish clinical safety, efficacy, or toxicity without domain-expert biological validation.</i>",
            body,
        )
    )

    doc.build(story)
    return output_pdf_path
