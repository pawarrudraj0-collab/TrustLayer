"""Deterministic plain-text / JSON / Markdown forensics and entity extractor."""

from __future__ import annotations

import hashlib
import re

from app.common.models import EpistemicFindingResult, ExtractedEntityResult

_URL_RE = re.compile(r"https?://([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:/[^\s]*)?")
_EMAIL_RE = re.compile(r"\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b")


def analyze_text(
    data: bytes,
    mime_type: str,
    display_name: str,
    evidence_id: str,
    *,
    allow_external_inference: bool = False,
) -> tuple[list[EpistemicFindingResult], list[ExtractedEntityResult]]:
    """Inspect text payload metrics and extract deterministic domain/email entities."""
    sha256 = hashlib.sha256(data).hexdigest()
    text = data.decode("utf-8", errors="replace")
    lines = text.splitlines()
    words = text.split()

    domains = sorted({m.group(1).lower() for m in _URL_RE.finditer(text)})
    emails = sorted({m.group(0).lower() for m in _EMAIL_RE.finditer(text)})

    entities: list[ExtractedEntityResult] = [
        ExtractedEntityResult(
            evidence_id=evidence_id,
            entity_type="domain",
            entity_value=domain,
            confidence=1.0,
        )
        for domain in domains
    ] + [
        ExtractedEntityResult(
            evidence_id=evidence_id,
            entity_type="email",
            entity_value=email,
            confidence=1.0,
        )
        for email in emails
    ]

    findings: list[EpistemicFindingResult] = [
        EpistemicFindingResult(
            epistemic_level="OBSERVED_FACT",
            finding_code="TEXT_CONTENT_OBSERVED",
            summary=(
                f"Inspected {mime_type} text '{display_name}' ({len(data)} bytes, "
                f"{len(lines)} line(s), {len(words)} word(s), {len(entities)} extracted entity/entities)."
            ),
            confidence=1.0,
            limitations=[
                "Deterministic text inspection measures lexical counts and regex entities only; "
                "it does not verify factual truthfulness or authorship."
            ],
            payload={
                "mimeType": mime_type,
                "byteSize": len(data),
                "sha256": sha256,
                "lineCount": len(lines),
                "wordCount": len(words),
            },
        )
    ]

    if not allow_external_inference:
        findings.append(
            EpistemicFindingResult(
                epistemic_level="DETECTOR_SIGNAL",
                finding_code="LOCAL_TEXT_BASELINE_ONLY",
                summary=(
                    "External NLP inference is disabled; only deterministic lexical "
                    "and entity checks were executed."
                ),
                confidence=None,
                limitations=[
                    "No stylometry or AI-text provenance classifier was invoked."
                ],
                payload={"externalInferencePermitted": False},
            )
        )

    return findings, entities
