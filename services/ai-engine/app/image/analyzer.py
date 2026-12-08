"""Deterministic image container, chunk/marker, and entropy forensics analyzer."""

from __future__ import annotations

import hashlib
import math
import struct
from collections import Counter

from app.common.models import EpistemicFindingResult


def _shannon_entropy(data: bytes) -> float:
    if not data:
        return 0.0
    counts = Counter(data)
    length = len(data)
    return -sum((c / length) * math.log2(c / length) for c in counts.values())


def _inspect_png_chunks(data: bytes) -> tuple[tuple[int, int] | None, list[str]]:
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        return None, []
    offset = 8
    chunks: list[str] = []
    dimensions: tuple[int, int] | None = None
    while offset + 8 <= len(data):
        chunk_len = struct.unpack(">I", data[offset : offset + 4])[0]
        chunk_type = data[offset + 4 : offset + 8].decode("ascii", errors="replace")
        chunks.append(chunk_type)
        if chunk_type == "IHDR" and offset + 16 <= len(data):
            dimensions = struct.unpack(">II", data[offset + 8 : offset + 16])
        offset += 12 + chunk_len
        if chunk_type == "IEND" or len(chunks) >= 64:
            break
    return dimensions, chunks


def _inspect_jpeg_markers(data: bytes) -> list[str]:
    if len(data) < 4 or data[:2] != b"\xff\xd8":
        return []
    markers: list[str] = ["SOI"]
    i = 2
    while i + 1 < len(data) and len(markers) < 64:
        if data[i] != 0xFF:
            i += 1
            continue
        marker = data[i + 1]
        if marker == 0xFF:
            i += 1
            continue
        if marker == 0xD9:
            markers.append("EOI")
            break
        if marker == 0xDA:
            markers.append("SOS")
            break
        if 0xE0 <= marker <= 0xEF:
            markers.append(f"APP{marker - 0xE0}")
        elif marker == 0xDB:
            markers.append("DQT")
        elif marker in (0xC0, 0xC2):
            markers.append(f"SOF{marker - 0xC0}")
        if i + 3 < len(data) and marker not in (0x00, 0x01) and not (0xD0 <= marker <= 0xD7):
            seg_len = struct.unpack(">H", data[i + 2 : i + 4])[0]
            i += 2 + max(seg_len, 2)
        else:
            i += 2
    return markers


def _inspect_webp_chunks(data: bytes) -> list[str]:
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return []
    chunks: list[str] = []
    offset = 12
    while offset + 8 <= len(data) and len(chunks) < 32:
        tag = data[offset : offset + 4].decode("ascii", errors="replace")
        size = struct.unpack("<I", data[offset + 4 : offset + 8])[0]
        chunks.append(tag)
        offset += 8 + size + (size % 2)
    return chunks


def analyze_image(
    data: bytes,
    mime_type: str,
    display_name: str,
    *,
    allow_external_inference: bool = False,
) -> list[EpistemicFindingResult]:
    """Inspect image container chunks/markers and entropy without overstating conclusions."""
    sha256 = hashlib.sha256(data).hexdigest()
    entropy = round(_shannon_entropy(data[:65536]), 3)
    dimensions: tuple[int, int] | None = None
    png_chunks: list[str] = []
    jpeg_markers: list[str] = []
    webp_chunks: list[str] = []

    if mime_type == "image/png":
        dimensions, png_chunks = _inspect_png_chunks(data)
    elif mime_type == "image/jpeg":
        jpeg_markers = _inspect_jpeg_markers(data)
    elif mime_type == "image/webp":
        webp_chunks = _inspect_webp_chunks(data)
    elif mime_type == "image/gif" and len(data) >= 10 and data[:6] in (b"GIF87a", b"GIF89a"):
        dimensions = struct.unpack("<HH", data[6:10])

    findings: list[EpistemicFindingResult] = [
        EpistemicFindingResult(
            epistemic_level="OBSERVED_FACT",
            finding_code="IMAGE_CONTAINER_OBSERVED",
            summary=(
                f"Inspected {mime_type} image '{display_name}' ({len(data)} bytes, "
                f"entropy={entropy} bits/byte, SHA-256 {sha256[:12]}...)"
                + (f", dimensions {dimensions[0]}x{dimensions[1]}" if dimensions else "")
            ),
            confidence=1.0,
            limitations=[
                "Container, marker, and entropy inspection verifies file structure only; "
                "it does not establish visual authenticity."
            ],
            payload={
                "mimeType": mime_type,
                "byteSize": len(data),
                "sha256": sha256,
                "entropyBitsPerByte": entropy,
                "dimensions": (
                    {"width": dimensions[0], "height": dimensions[1]}
                    if dimensions
                    else None
                ),
                "pngChunks": png_chunks,
                "jpegMarkers": jpeg_markers,
                "webpChunks": webp_chunks,
            },
        )
    ]

    has_exif = b"Exif\x00\x00" in data or "eXIf" in png_chunks or "EXIF" in webp_chunks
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
                    "container, marker, and entropy checks were executed."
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
