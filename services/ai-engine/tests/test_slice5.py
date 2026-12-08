"""Unit tests for Slice 5 enriched deterministic forensics and correlation."""

from __future__ import annotations

import struct

from app.audio.analyzer import analyze_audio
from app.correlation.correlator import correlate_evidence
from app.document.analyzer import analyze_document
from app.image.analyzer import analyze_image
from app.video.analyzer import analyze_video


def test_enriched_image_and_document_analyzers() -> None:
    png = (
        b"\x89PNG\r\n\x1a\n"
        b"\x00\x00\x00\x0dIHDR"
        b"\x00\x00\x00\x04\x00\x00\x00\x04\x08\x02\x00\x00\x00"
        b"\x00\x00\x00\x00"
        b"\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    img_findings = analyze_image(png, "image/png", "test.png")
    assert "IHDR" in img_findings[0].payload["pngChunks"]
    assert "entropyBitsPerByte" in img_findings[0].payload

    pdf = b"%PDF-1.7\n1 0 obj\n<< /Type /Page /Producer (AcmePDF) >>\nendobj\n%%EOF\n"
    doc_findings = analyze_document(pdf, "application/pdf", "doc.pdf")
    assert doc_findings[0].payload["objectCount"] == 1
    assert doc_findings[0].payload["producer"] == "AcmePDF"


def test_enriched_audio_video_and_correlation() -> None:
    wav = (
        b"RIFF"
        + struct.pack("<I", 44)
        + b"WAVE"
        + b"fmt "
        + struct.pack("<IHHIIHH", 16, 1, 1, 16000, 32000, 2, 16)
        + b"data"
        + struct.pack("<I", 32000)
    )
    aud_findings = analyze_audio(wav, "audio/wav", "clip.wav")
    assert aud_findings[0].payload["wavHeader"]["durationSeconds"] == 1.0

    mp4 = b"\x00\x00\x00\x18ftypmp42moovtrakmdat"
    vid_findings = analyze_video(mp4, "video/mp4", "vid.mp4")
    assert "trak" in vid_findings[0].payload["observedBoxes"]

    corr_findings, rels = correlate_evidence(
        [
            {
                "id": "ev-1",
                "sha256": "deadbeef",
                "metadataSignature": "AcmePDF",
                "createdAt": "2026-12-08T10:00:00Z",
            },
            {
                "id": "ev-2",
                "sha256": "deadbeef",
                "metadataSignature": "AcmePDF",
                "createdAt": "2026-12-08T10:05:00Z",
            },
        ],
        [],
    )
    rel_types = {r.relationship_type for r in rels}
    assert "EXACT_HASH_MATCH" in rel_types
    assert "SHARED_METADATA_SIGNATURE" in rel_types
    assert "TIMELINE_SEQUENCE" in rel_types
    assert any(f.finding_code == "SHARED_METADATA_SIGNATURE" for f in corr_findings)
