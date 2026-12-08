"""Deterministic video container forensics analyzer."""

from __future__ import annotations

import hashlib

from app.common.models import EpistemicFindingResult


def analyze_video(
    data: bytes,
    mime_type: str,
    display_name: str,
    *,
    allow_external_inference: bool = False,
) -> list[EpistemicFindingResult]:
    """Inspect video container atoms/headers without overstating deepfake claims."""
    sha256 = hashlib.sha256(data).hexdigest()
    major_brand: str | None = None
    if len(data) >= 12 and data[4:8] == b"ftyp":
        major_brand = data[8:12].decode("ascii", errors="replace")

    has_moov = b"moov" in data
    has_mdat = b"mdat" in data
    is_ebml = len(data) >= 4 and data[:4] == b"\x1a\x45\xdf\xa3"

    findings: list[EpistemicFindingResult] = [
        EpistemicFindingResult(
            epistemic_level="OBSERVED_FACT",
            finding_code="VIDEO_CONTAINER_OBSERVED",
            summary=(
                f"Inspected {mime_type} video '{display_name}' ({len(data)} bytes, "
                f"SHA-256 {sha256[:12]}...)"
                + (f", brand={major_brand}" if major_brand else "")
            ),
            confidence=1.0,
            limitations=[
                "Video container inspection verifies atom/EBML structure only; it does not "
                "analyze frame-level facial reenactment or temporal artifacts."
            ],
            payload={
                "mimeType": mime_type,
                "byteSize": len(data),
                "sha256": sha256,
                "majorBrand": major_brand,
                "hasMoovAtom": has_moov,
                "hasMdatAtom": has_mdat,
                "isEbml": is_ebml,
            },
        )
    ]

    if not allow_external_inference:
        findings.append(
            EpistemicFindingResult(
                epistemic_level="DETECTOR_SIGNAL",
                finding_code="LOCAL_VIDEO_BASELINE_ONLY",
                summary=(
                    "External video inference is disabled; only deterministic container "
                    "and atom checks were executed."
                ),
                confidence=None,
                limitations=[
                    "No frame-level deepfake or audio-visual lip-sync model was invoked."
                ],
                payload={"externalInferencePermitted": False},
            )
        )

    return findings
