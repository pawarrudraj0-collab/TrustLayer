"""Deterministic document (PDF) structural forensics analyzer."""

from __future__ import annotations

import hashlib
import re

from app.common.models import EpistemicFindingResult

_PDF_VERSION_RE = re.compile(rb"%PDF-(\d\.\d)")


def analyze_document(
    data: bytes,
    mime_type: str,
    display_name: str,
    *,
    allow_external_inference: bool = False,
) -> list[EpistemicFindingResult]:
    """Inspect PDF structure, incremental updates, and active-content markers."""
    sha256 = hashlib.sha256(data).hexdigest()
    version_match = _PDF_VERSION_RE.search(data[:64])
    pdf_version = (
        version_match.group(1).decode("ascii") if version_match else "unknown"
    )
    eof_count = data.count(b"%%EOF")
    has_encrypt = b"/Encrypt" in data
    has_js = b"/JavaScript" in data or b"/JS" in data or b"/OpenAction" in data

    findings: list[EpistemicFindingResult] = [
        EpistemicFindingResult(
            epistemic_level="OBSERVED_FACT",
            finding_code="DOCUMENT_STRUCTURE_OBSERVED",
            summary=(
                f"Inspected {mime_type} document '{display_name}' (PDF v{pdf_version}, "
                f"{len(data)} bytes, {eof_count} %%EOF marker(s), SHA-256 {sha256[:12]}...)."
            ),
            confidence=1.0,
            limitations=[
                "Structural PDF marker inspection does not validate cryptographic "
                "signatures or semantic accuracy of document text."
            ],
            payload={
                "mimeType": mime_type,
                "pdfVersion": pdf_version,
                "byteSize": len(data),
                "sha256": sha256,
                "eofMarkerCount": eof_count,
                "hasEncrypt": has_encrypt,
            },
        )
    ]

    if eof_count > 1:
        findings.append(
            EpistemicFindingResult(
                epistemic_level="DETECTOR_SIGNAL",
                finding_code="PDF_INCREMENTAL_UPDATES_PRESENT",
                summary=(
                    f"Detected {eof_count} %%EOF markers, indicating incremental updates "
                    "after initial PDF generation."
                ),
                confidence=0.65,
                limitations=[
                    "Incremental PDF updates occur legitimately during digital signing, "
                    "form filling, and PDF/A annotation; they do not prove tampering."
                ],
                payload={"eofMarkerCount": eof_count},
            )
        )

    if has_js:
        findings.append(
            EpistemicFindingResult(
                epistemic_level="DETECTOR_SIGNAL",
                finding_code="PDF_ACTIVE_CONTENT_MARKERS",
                summary=(
                    "Detected active content dictionary keys (/JavaScript, /JS, or /OpenAction) "
                    "in PDF byte stream."
                ),
                confidence=0.8,
                limitations=[
                    "Raw keyword scan does not parse PDF object streams; verify whether "
                    "the marker resides in an active action dictionary."
                ],
                payload={"hasActiveContentMarkers": True},
            )
        )

    if not allow_external_inference:
        findings.append(
            EpistemicFindingResult(
                epistemic_level="DETECTOR_SIGNAL",
                finding_code="LOCAL_STRUCTURAL_BASELINE_ONLY",
                summary=(
                    "External model inference is disabled; only deterministic local "
                    "document structure checks were executed."
                ),
                confidence=None,
                limitations=[
                    "No external LLM or OCR semantic consistency model was invoked."
                ],
                payload={"externalInferencePermitted": False},
            )
        )

    return findings
