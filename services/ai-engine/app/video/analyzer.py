"""Deterministic video container and MP4 box-tree forensics analyzer."""

from __future__ import annotations

import hashlib

from app.common.models import EpistemicFindingResult

_MP4_BOXES = (b"ftyp", b"moov", b"trak", b"udta", b"meta", b"mdat")


def analyze_video(
    data: bytes,
    mime_type: str,
    display_name: str,
    *,
    allow_external_inference: bool = False,
) -> list[EpistemicFindingResult]:
    """Inspect video container box tree/headers without overstating deepfake claims."""
    sha256 = hashlib.sha256(data).hexdigest()
    major_brand: str | None = None
    if len(data) >= 12 and data[4:8] == b"ftyp":
        major_brand = data[8:12].decode("ascii", errors="replace")

    observed_boxes = [box.decode("ascii") for box in _MP4_BOXES if box in data]
    is_ebml = len(data) >= 4 and data[:4] == b"\x1a\x45\xdf\xa3"

    findings: list[EpistemicFindingResult] = [
        EpistemicFindingResult(
            epistemic_level="OBSERVED_FACT",
            finding_code="VIDEO_CONTAINER_OBSERVED",
            summary=(
                f"Inspected {mime_type} video '{display_name}' ({len(data)} bytes, "
                f"boxes={','.join(observed_boxes) or 'none'}, SHA-256 {sha256[:12]}...)"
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
                "observedBoxes": observed_boxes,
                "hasMoovAtom": "moov" in observed_boxes,
                "hasMdatAtom": "mdat" in observed_boxes,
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
                    "and box-tree checks were executed."
                ),
                confidence=None,
                limitations=[
                    "No frame-level deepfake or audio-visual lip-sync model was invoked."
                ],
                payload={"externalInferencePermitted": False},
            )
        )

    return findings
