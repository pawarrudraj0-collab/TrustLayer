"""Deterministic document (PDF & OOXML) structural forensics analyzer."""

from __future__ import annotations

import hashlib
import re

from app.common.models import EpistemicFindingResult

_PDF_VERSION_RE = re.compile(rb"%PDF-(\d\.\d)")
_PRODUCER_RE = re.compile(rb"/Producer\s*\(([^)]{1,120})\)")
_CREATOR_RE = re.compile(rb"/Creator\s*\(([^)]{1,120})\)")


def analyze_document(
    data: bytes,
    mime_type: str,
    display_name: str,
    *,
    allow_external_inference: bool = False,
) -> list[EpistemicFindingResult]:
    """Inspect PDF/OOXML structure, counts, metadata, and active-content markers."""
    sha256 = hashlib.sha256(data).hexdigest()

    if data[:4] == b"PK\x03\x04":
        return [
            EpistemicFindingResult(
                epistemic_level="OBSERVED_FACT",
                finding_code="DOCUMENT_OOXML_OBSERVED",
                summary=(
                    f"Inspected ZIP/OOXML container '{display_name}' ({mime_type}, "
                    f"{len(data)} bytes, SHA-256 {sha256[:12]}...)."
                ),
                confidence=1.0,
                limitations=[
                    "ZIP/OOXML header inspection does not parse embedded XML parts or macros."
                ],
                payload={
                    "mimeType": mime_type,
                    "byteSize": len(data),
                    "sha256": sha256,
                    "isZipContainer": True,
                },
            )
        ]

    version_match = _PDF_VERSION_RE.search(data[:64])
    pdf_version = (
        version_match.group(1).decode("ascii") if version_match else "unknown"
    )
    eof_count = data.count(b"%%EOF")
    obj_count = len(re.findall(rb"\b\d+\s+\d+\s+obj\b", data))
    page_count = data.count(b"/Type /Page") - data.count(b"/Type /Pages")
    annot_count = data.count(b"/Subtype /")
    js_count = data.count(b"/JavaScript") + data.count(b"/JS")
    launch_count = data.count(b"/Launch")
    embedded_count = data.count(b"/EmbeddedFile")
    has_encrypt = b"/Encrypt" in data
    has_open_action = b"/OpenAction" in data

    prod_m = _PRODUCER_RE.search(data)
    crea_m = _CREATOR_RE.search(data)
    producer = prod_m.group(1).decode("latin1", errors="replace") if prod_m else None
    creator = crea_m.group(1).decode("latin1", errors="replace") if crea_m else None

    findings: list[EpistemicFindingResult] = [
        EpistemicFindingResult(
            epistemic_level="OBSERVED_FACT",
            finding_code="DOCUMENT_STRUCTURE_OBSERVED",
            summary=(
                f"Inspected {mime_type} document '{display_name}' (PDF v{pdf_version}, "
                f"{len(data)} bytes, {obj_count} obj(s), {max(page_count, 0)} page(s), "
                f"{eof_count} %%EOF marker(s))."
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
                "objectCount": obj_count,
                "pageCount": max(page_count, 0),
                "annotationCount": annot_count,
                "eofMarkerCount": eof_count,
                "hasEncrypt": has_encrypt,
                "producer": producer,
                "creator": creator,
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

    if js_count > 0 or launch_count > 0 or embedded_count > 0 or has_open_action:
        findings.append(
            EpistemicFindingResult(
                epistemic_level="DETECTOR_SIGNAL",
                finding_code="PDF_ACTIVE_CONTENT_MARKERS",
                summary=(
                    f"Detected active/embedded PDF keys (js={js_count}, launch={launch_count}, "
                    f"embedded={embedded_count}, openAction={has_open_action})."
                ),
                confidence=0.8,
                limitations=[
                    "Raw keyword scan does not parse PDF object streams; verify whether "
                    "the marker resides in an active action dictionary."
                ],
                payload={
                    "jsCount": js_count,
                    "launchCount": launch_count,
                    "embeddedFileCount": embedded_count,
                    "hasOpenAction": has_open_action,
                },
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
