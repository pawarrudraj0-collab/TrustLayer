"""Unit tests for Slice 2 image, document, assessment, and server dispatch."""

from __future__ import annotations

import base64

from app.assessment.synthesizer import synthesize_assessment
from app.common.config import load_config
from app.document.analyzer import analyze_document
from app.image.analyzer import analyze_image
from app.server import run_analysis


def test_image_analyzer_produces_observed_facts_and_limitations() -> None:
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        b"\x00\x00\x00\x0dIHDR"
        b"\x00\x00\x00\x10\x00\x00\x00\x20\x08\x02\x00\x00\x00"
    )
    findings = analyze_image(png_bytes, "image/png", "sample.png")
    assert any(f.epistemic_level == "OBSERVED_FACT" for f in findings)
    assert findings[0].payload["dimensions"] == {"width": 16, "height": 32}
    assert all(len(f.limitations) > 0 for f in findings)


def test_document_analyzer_detects_incremental_updates_and_active_markers() -> None:
    pdf_bytes = b"%PDF-1.7\n/OpenAction << /JS () >>\n%%EOF\n%%EOF\n"
    findings = analyze_document(pdf_bytes, "application/pdf", "contract.pdf")
    codes = {f.finding_code for f in findings}
    assert "DOCUMENT_STRUCTURE_OBSERVED" in codes
    assert "PDF_INCREMENTAL_UPDATES_PRESENT" in codes
    assert "PDF_ACTIVE_CONTENT_MARKERS" in codes

    assessment = synthesize_assessment(findings, used_external_inference=False)
    assert assessment.trust_verdict == "INCONCLUSIVE"
    assert assessment.coordinated_synthetic_status == "INSUFFICIENT_EVIDENCE"
    assert len(assessment.limitations) > 0


def test_run_analysis_respects_external_inference_opt_in() -> None:
    cfg = load_config({"EXTERNAL_INFERENCE_ENABLED": "false"})
    png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00").decode("ascii")
    res = run_analysis(
        {
            "investigationId": "11111111-1111-4111-8111-111111111111",
            "evidenceId": "22222222-2222-4222-8222-222222222222",
            "modality": "image",
            "mimeType": "image/png",
            "displayName": "pixel.png",
            "contentBase64": png_b64,
            "allowExternalInference": True,
        },
        cfg,
    )
    assert res.used_external_inference is False
    assert res.assessment.trust_verdict == "INCONCLUSIVE"
