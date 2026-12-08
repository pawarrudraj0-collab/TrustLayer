"""Deterministic audio container forensics analyzer."""

from __future__ import annotations

import hashlib
import struct

from app.common.models import EpistemicFindingResult


def _parse_wav_header(data: bytes) -> dict[str, int] | None:
    if len(data) < 36 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return None
    if data[12:16] != b"fmt ":
        return None
    channels, sample_rate = struct.unpack("<HI", data[22:28])
    bits_per_sample = struct.unpack("<H", data[34:36])[0]
    return {
        "channels": channels,
        "sampleRateHz": sample_rate,
        "bitsPerSample": bits_per_sample,
    }


def analyze_audio(
    data: bytes,
    mime_type: str,
    display_name: str,
    *,
    allow_external_inference: bool = False,
) -> list[EpistemicFindingResult]:
    """Inspect audio container headers without overstating voice-cloning claims."""
    sha256 = hashlib.sha256(data).hexdigest()
    wav_info = _parse_wav_header(data) if "wav" in mime_type else None
    has_id3 = data[:3] == b"ID3"

    findings: list[EpistemicFindingResult] = [
        EpistemicFindingResult(
            epistemic_level="OBSERVED_FACT",
            finding_code="AUDIO_CONTAINER_OBSERVED",
            summary=(
                f"Inspected {mime_type} audio '{display_name}' ({len(data)} bytes, "
                f"SHA-256 {sha256[:12]}...)"
                + (
                    f", {wav_info['channels']}ch @ {wav_info['sampleRateHz']}Hz"
                    if wav_info
                    else ""
                )
            ),
            confidence=1.0,
            limitations=[
                "Audio container inspection verifies header structure only; it does not "
                "detect neural voice cloning or splicing."
            ],
            payload={
                "mimeType": mime_type,
                "byteSize": len(data),
                "sha256": sha256,
                "wavHeader": wav_info,
                "hasId3Tag": has_id3,
            },
        )
    ]

    if not allow_external_inference:
        findings.append(
            EpistemicFindingResult(
                epistemic_level="DETECTOR_SIGNAL",
                finding_code="LOCAL_AUDIO_BASELINE_ONLY",
                summary=(
                    "External audio inference is disabled; only deterministic container "
                    "and metadata checks were executed."
                ),
                confidence=None,
                limitations=[
                    "No acoustic spoofing or speaker-verification model was invoked."
                ],
                payload={"externalInferencePermitted": False},
            )
        )

    return findings
