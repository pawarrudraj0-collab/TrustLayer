"""Unit tests for Slice 6 local Whisper transcription hook and graceful fallback."""

from __future__ import annotations

import base64
import importlib.util
from types import SimpleNamespace

from app.audio.transcription import transcribe_media_locally
from app.common.config import load_config
from app.server import run_analysis


def test_transcription_gracefully_reports_unavailable_without_fabricating() -> None:
    if importlib.util.find_spec("faster_whisper") is not None:
        return
    res = transcribe_media_locally(b"RIFF\x00\x00\x00\x00WAVEfmt ", ".wav", "ev-1")
    assert res.available is False
    assert res.transcript_text is None
    assert res.findings[0].finding_code == "ASR_UNAVAILABLE_LOCAL_ONLY"
    assert len(res.limitations) >= 1


def test_transcription_with_mocked_faster_whisper(monkeypatch: object) -> None:
    fake_model = SimpleNamespace(
        transcribe=lambda _path, beam_size=1: (
            [SimpleNamespace(text="Contact analyst@example.org about https://verify.example.org")],
            SimpleNamespace(language="en"),
        )
    )
    fake_fw = SimpleNamespace(WhisperModel=lambda *_args, **_kwargs: fake_model)

    mp = monkeypatch  # type: ignore[attr-defined]
    mp.setattr(importlib.util, "find_spec", lambda name: object() if name == "faster_whisper" else None)
    mp.setattr("importlib.import_module", lambda _name: fake_fw)

    res = transcribe_media_locally(b"RIFF\x00\x00\x00\x00WAVEfmt ", ".wav", "ev-2")
    assert res.available is True
    assert res.transcript_text == "Contact analyst@example.org about https://verify.example.org"
    assert res.language == "en"
    assert res.findings[0].finding_code == "LOCAL_ASR_TRANSCRIPT_EXTRACTED"
    assert {e.entity_type for e in res.entities} == {"domain", "email"}


def test_run_analysis_audio_includes_asr_status_without_external_inference() -> None:
    cfg = load_config({})
    wav_b64 = base64.b64encode(b"RIFF\x24\x00\x00\x00WAVEfmt ").decode("ascii")
    res = run_analysis(
        {
            "investigationId": "inv-1",
            "evidenceId": "ev-1",
            "modality": "audio",
            "mimeType": "audio/wav",
            "displayName": "sample.wav",
            "contentBase64": wav_b64,
            "allowExternalInference": False,
        },
        cfg,
    )
    assert res.used_external_inference is False
    codes = {f.finding_code for f in res.findings}
    assert "AUDIO_CONTAINER_OBSERVED" in codes
    assert any(c.startswith("ASR_") or c == "LOCAL_ASR_TRANSCRIPT_EXTRACTED" for c in codes)
