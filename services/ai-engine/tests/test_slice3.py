"""Unit tests for Slice 3 audio, video, text, correlation, and consent gating."""

from __future__ import annotations

import base64
import struct

from app.audio.analyzer import analyze_audio
from app.common.config import load_config
from app.correlation.correlator import correlate_evidence
from app.document.text_analyzer import analyze_text
from app.server import run_analysis, run_correlation
from app.video.analyzer import analyze_video


def test_audio_analyzer_parses_wav_header() -> None:
    wav_header = (
        b"RIFF"
        + struct.pack("<I", 36)
        + b"WAVE"
        + b"fmt "
        + struct.pack("<IHHIIHH", 16, 1, 2, 44100, 176400, 4, 16)
    )
    findings = analyze_audio(wav_header, "audio/wav", "voice.wav")
    assert findings[0].epistemic_level == "OBSERVED_FACT"
    assert findings[0].payload["wavHeader"]["sampleRateHz"] == 44100
    assert any(f.finding_code == "LOCAL_AUDIO_BASELINE_ONLY" for f in findings)


def test_video_analyzer_parses_mp4_ftyp() -> None:
    mp4 = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isommp41moovmdat"
    findings = analyze_video(mp4, "video/mp4", "clip.mp4")
    assert findings[0].epistemic_level == "OBSERVED_FACT"
    assert findings[0].payload["majorBrand"] == "isom"
    assert findings[0].payload["hasMoovAtom"] is True


def test_text_analyzer_extracts_entities_and_correlator_links_them() -> None:
    text_bytes = b"Contact admin@example.org or visit https://verify.example.org/doc"
    findings, entities = analyze_text(
        text_bytes, "text/plain", "note.txt", "ev-1"
    )
    assert len(findings) >= 1
    assert {e.entity_type for e in entities} == {"domain", "email"}

    corr_findings, relationships = correlate_evidence(
        [
            {"id": "ev-1", "sha256": "abc123"},
            {"id": "ev-2", "sha256": "abc123"},
        ],
        [
            {
                "id": "ent-1",
                "evidenceId": "ev-1",
                "entityType": "domain",
                "entityValue": "verify.example.org",
            },
            {
                "id": "ent-2",
                "evidenceId": "ev-2",
                "entityType": "domain",
                "entityValue": "verify.example.org",
            },
        ],
    )
    codes = {f.finding_code for f in corr_findings}
    assert "DUPLICATE_SHA256_DETECTED" in codes
    assert "SHARED_ENTITY_ACROSS_EVIDENCE" in codes
    assert any(r.relationship_type == "EXACT_HASH_MATCH" for r in relationships)


def test_consent_gating_blocks_external_inference_by_default() -> None:
    cfg = load_config({})
    b64 = base64.b64encode(b"sample text").decode("ascii")
    res = run_analysis(
        {
            "investigationId": "inv-1",
            "evidenceId": "ev-1",
            "modality": "text",
            "mimeType": "text/plain",
            "displayName": "note.txt",
            "contentBase64": b64,
            "allowExternalInference": True,
        },
        cfg,
    )
    assert res.used_external_inference is False

    corr = run_correlation({"investigationId": "inv-1", "evidenceItems": [], "entities": []})
    assert corr.assessment.trust_verdict == "INCONCLUSIVE"
