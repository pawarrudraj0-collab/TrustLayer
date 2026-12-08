"""Optional local speech-to-text transcription using faster-whisper."""

from __future__ import annotations

import importlib
import importlib.util
import os
import shutil
import tempfile
from dataclasses import dataclass, field

from app.common.models import EpistemicFindingResult, ExtractedEntityResult
from app.document.text_analyzer import analyze_text


@dataclass(frozen=True, slots=True)
class TranscriptionResult:
    """Outcome of local ASR transcription without fabricated outputs."""

    available: bool
    engine: str | None
    transcript_text: str | None
    language: str | None
    findings: list[EpistemicFindingResult] = field(default_factory=list)
    entities: list[ExtractedEntityResult] = field(default_factory=list)
    limitations: list[str] = field(default_factory=list)


def transcribe_media_locally(
    data: bytes,
    suffix: str,
    evidence_id: str,
    *,
    model_size: str | None = None,
) -> TranscriptionResult:
    """Attempt local speech-to-text transcription if faster-whisper is installed.

    Never fabricates transcripts or confidence scores when ASR or ffmpeg is absent.
    """
    has_faster_whisper = importlib.util.find_spec("faster_whisper") is not None
    has_ffmpeg = shutil.which("ffmpeg") is not None

    if not has_faster_whisper:
        limitation = (
            "Local ASR engine (faster-whisper) is not installed; no speech-to-text "
            "transcript was generated."
        )
        return TranscriptionResult(
            available=False,
            engine=None,
            transcript_text=None,
            language=None,
            findings=[
                EpistemicFindingResult(
                    epistemic_level="DETECTOR_SIGNAL",
                    finding_code="ASR_UNAVAILABLE_LOCAL_ONLY",
                    summary="Local speech-to-text skipped because faster-whisper is not installed.",
                    confidence=None,
                    limitations=[limitation],
                    payload={"asrAvailable": False, "ffmpegAvailable": has_ffmpeg},
                )
            ],
            entities=[],
            limitations=[limitation],
        )

    if suffix != ".wav" and not has_ffmpeg:
        limitation = (
            "ffmpeg is not installed in PATH; compressed audio/video cannot be "
            "decoded for local ASR."
        )
        return TranscriptionResult(
            available=False,
            engine="faster-whisper",
            transcript_text=None,
            language=None,
            findings=[
                EpistemicFindingResult(
                    epistemic_level="DETECTOR_SIGNAL",
                    finding_code="ASR_FFMPEG_UNAVAILABLE",
                    summary="Local speech-to-text skipped because ffmpeg is not available.",
                    confidence=None,
                    limitations=[limitation],
                    payload={"asrAvailable": True, "ffmpegAvailable": False},
                )
            ],
            entities=[],
            limitations=[limitation],
        )

    resolved_model = model_size or os.environ.get("TRUSTLAYER_WHISPER_MODEL", "base")
    fw_module = importlib.import_module("faster_whisper")
    whisper_model_cls = fw_module.WhisperModel

    tmp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(data)
            tmp_path = tmp.name

        model = whisper_model_cls(resolved_model, device="cpu", compute_type="int8")
        segments, info = model.transcribe(tmp_path, beam_size=1)
        transcript_parts = [seg.text.strip() for seg in segments if getattr(seg, "text", "").strip()]
        transcript_text = " ".join(transcript_parts).strip()
        detected_language = getattr(info, "language", None)

        limitation = (
            "Automated local ASR transcripts may contain word/entity errors and must "
            "be verified against the source recording."
        )
        findings = [
            EpistemicFindingResult(
                epistemic_level="OBSERVED_FACT",
                finding_code="LOCAL_ASR_TRANSCRIPT_EXTRACTED",
                summary=(
                    f"Extracted local ASR transcript ({len(transcript_text)} chars, "
                    f"language={detected_language or 'unknown'})."
                ),
                confidence=None,
                limitations=[limitation],
                payload={
                    "asrEngine": "faster-whisper",
                    "model": resolved_model,
                    "language": detected_language,
                    "transcriptText": transcript_text,
                },
            )
        ]

        entities: list[ExtractedEntityResult] = []
        if transcript_text:
            _, entities = analyze_text(
                transcript_text.encode("utf-8"),
                "text/plain",
                "asr-transcript.txt",
                evidence_id,
                allow_external_inference=False,
            )

        return TranscriptionResult(
            available=True,
            engine="faster-whisper",
            transcript_text=transcript_text,
            language=detected_language,
            findings=findings,
            entities=entities,
            limitations=[limitation],
        )
    except Exception as exc:  # noqa: BLE001
        limitation = f"Local ASR execution failed safely: {exc}"
        return TranscriptionResult(
            available=False,
            engine="faster-whisper",
            transcript_text=None,
            language=None,
            findings=[
                EpistemicFindingResult(
                    epistemic_level="DETECTOR_SIGNAL",
                    finding_code="ASR_EXECUTION_FAILED",
                    summary="Local speech-to-text did not complete; falling back to container analysis.",
                    confidence=None,
                    limitations=[limitation],
                    payload={"asrAvailable": False},
                )
            ],
            entities=[],
            limitations=[limitation],
        )
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)
