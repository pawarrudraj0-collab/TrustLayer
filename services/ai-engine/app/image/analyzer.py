"""Deterministic image container and metadata forensics analyzer."""

from __future__ import annotations

import hashlib
import struct

from app.common.models import EpistemicFindingResult


def _extract_png_dimensions(data: bytes) -> tuple[int, int] | None:
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    if data[12:16] != b"IHDR":
        return None
    width, height = struct.unpack(">II", data[16:24])
    return (width, height)


def _extract_gif_dimensions(data: bytes) -> tuple[int, int] | None:
    if len(data) < 10 or data[:6] not in (b"GIF87a", b"GIF89a"):
        return None
    width, height = struct.unpack("<HH", data[6:10])
    return (width, height)


def analyze_image(
    data: bytes,
    mime_type: str,
    display_name: str,
    *,
    allow_external_inference: bool = False,
) -> list[EpistemicFindingResult]:
    """Inspect image container bytes and metadata markers without overstating conclusions."""
    sha256 = hashlib.sha256(data).hexdigest()
    findings: list[EpistemicFindingResult] = []

    dimensions: tuple[int, int] | None = None
    if mime_type == "image/png":
        dimensions = _extract_png_dimensions(data)
    elif mime_type == "image/gif":
        dimensions = _extract_gif_dimensions(data)

    findings.append(
        EpistemicFindingResult(
            epistemic_level="OBSERVED_FACT",
            finding_code="IMAGE_CONTAINER_OBSERVED",
            summary=(
                f"Inspected {mime_type} image '{display_name}' ({len(data)} bytes, "
                f"SHA-256 {sha256[:12]}...)"
                + (
                    f", dimensions {dimensions[0]}x{dimensions[1]}"
                    if dimensions
                    else ""
                )
            ),
            confidence=1.0,
            limitations=[
                "Container and byte-length inspection verifies file structure only; "
                "it does not establish visual authenticity."
            ],
            payload={
                "mimeType": mime_type,
                "byteSize": len(data),
                "sha256": sha256,
                "dimensions": (
                    {"width": dimensions[0], "height": dimensions[1]}
                    if dimensions
                    else None
                ),
            },
        )
    )

    has_exif = b"Exif\x00\x00" in data
    has_xmp = b"http://ns.adobe.com/xap" in data or b"<x:xmpmeta" in data
    has_c2pa = b"c2pa" in data.lower() or b"jumb" in data.lower()

    findings.append(
        EpistemicFindingResult(
            epistemic_level="OBSERVED_FACT",
            finding_code="IMAGE_PROVENANCE_MARKERS",
            summary=(
                f"Metadata markers: EXIF={'present' if has_exif else 'absent'}, "
                f"XMP={'present' if has_xmp else 'absent'}, "
                f"C2PA/JUMBF={'present' if has_c2pa else 'absent'}."
            ),
            confidence=1.0,
            limitations=[
                "Social platforms and messaging apps routinely strip EXIF, XMP, and C2PA "
                "metadata during re-encoding; absence of metadata is not evidence of manipulation."
            ],
            payload={
                "hasExif": has_exif,
                "hasXmp": has_xmp,
                "hasC2pa": has_c2pa,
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
                    "container and metadata checks were executed."
                ),
                confidence=None,
                limitations=[
                    "No neural/statistical pixel-level manipulation or synthetic-generation "
                    "model was invoked. Visual authenticity remains unverified."
                ],
                payload={"externalInferencePermitted": False},
            )
        )

    return findings
