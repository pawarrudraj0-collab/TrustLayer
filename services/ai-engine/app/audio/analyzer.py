"""Deterministic audio container and frame-header forensics analyzer."""

from __future__ import annotations

import hashlib
import struct

from app.common.models import EpistemicFindingResult


def _parse_wav_header(data: bytes) -> dict[str, float | int] | None:
    if len(data) < 36 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return None
    if data[12:16] != b"fmt ":
        return None
    channels, sample_rate, byte_rate = struct.unpack("<HII", data[22:32])
    bits_per_sample = struct.unpack("<H", data[34:36])[0]
    data_idx = data.find(b"data", 36)
    duration_seconds: float | None = None
    if data_idx != -1 and data_idx + 8 <= len(data) and byte_rate > 0:
        data_size = struct.unpack("<I", data[data_idx + 4 : data_idx + 8])[0]
        duration_seconds = round(data_size / byte_rate, 3)
    return {
        "channels": channels,
        "sampleRateHz": sample_rate,
        "bitsPerSample": bits_per_sample,
        **({"durationSeconds": duration_seconds} if duration_seconds is not None else {}),
    }


def _parse_mp3_frame(data: bytes) -> dict[str, int | bool] | None:
    start = 0
    if data[:3] == b"ID3" and len(data) >= 10:
        tag_size = (
            ((data[6] & 0x7F) << 21)
            | ((data[7] & 0x7F) << 14)
            | ((data[8] & 0x7F) << 7)
            | (data[9] & 0x7F)
        )
        start = min(len(data), 10 + tag_size)
    if start + 4 > len(data):
        return None
    if data[start] == 0xFF and (data[start + 1] & 0xE0) == 0xE0:
        return {"hasFrameSync": True, "frameOffset": start}
    return None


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
    mp3_info = _parse_mp3_frame(data) if "mpeg" in mime_type else None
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
                "mp3Frame": mp3_info,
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
                    "and frame-header checks were executed."
                ),
                confidence=None,
                limitations=[
                    "No acoustic spoofing or speaker-verification model was invoked."
                ],
                payload={"externalInferencePermitted": False},
            )
        )

    return findings
