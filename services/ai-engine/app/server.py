"""Lightweight HTTP service entrypoint for the TrustLayer AI engine."""

from __future__ import annotations

import base64
import hmac
import json
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

MAX_REQUEST_BYTES = 50 * 1024 * 1024  # 50 MiB

from app.assessment.synthesizer import synthesize_assessment
from app.audio.analyzer import analyze_audio
from app.audio.transcription import transcribe_media_locally
from app.common.config import AiEngineConfig, load_config
from app.common.models import (
    AnalysisResponse,
    CorrelationResponse,
    EpistemicFindingResult,
    ExtractedEntityResult,
    Modality,
)
from app.correlation.correlator import correlate_evidence
from app.document.analyzer import analyze_document
from app.document.text_analyzer import analyze_text
from app.image.analyzer import analyze_image
from app.video.analyzer import analyze_video


def run_analysis(payload: dict[str, Any], config: AiEngineConfig) -> AnalysisResponse:
    """Dispatch modality analysis and synthesize an epistemic assessment."""
    investigation_id = str(payload["investigationId"])
    evidence_id = str(payload["evidenceId"])
    modality: Modality = payload["modality"]
    mime_type = str(payload["mimeType"])
    display_name = str(payload.get("displayName") or "evidence.bin")
    raw_b64 = str(payload["contentBase64"])
    data = base64.b64decode(raw_b64, validate=True)

    requested_external = bool(payload.get("allowExternalInference", False))
    permitted_external = bool(
        requested_external and config.external_inference.enabled
    )

    findings: list[EpistemicFindingResult]
    entities: list[ExtractedEntityResult] = []
    if modality == "image":
        findings = analyze_image(
            data, mime_type, display_name, allow_external_inference=permitted_external
        )
        pipeline_name = "image-deterministic-v1"
    elif modality == "audio":
        findings = analyze_audio(
            data, mime_type, display_name, allow_external_inference=permitted_external
        )
        suffix = ".wav" if "wav" in mime_type else ".mp3"
        asr = transcribe_media_locally(data, suffix, evidence_id)
        findings.extend(asr.findings)
        entities.extend(asr.entities)
        pipeline_name = "audio-deterministic-v1"
    elif modality == "video":
        findings = analyze_video(
            data, mime_type, display_name, allow_external_inference=permitted_external
        )
        asr = transcribe_media_locally(data, ".mp4", evidence_id)
        findings.extend(asr.findings)
        entities.extend(asr.entities)
        pipeline_name = "video-deterministic-v1"
    elif modality == "document":
        findings = analyze_document(
            data, mime_type, display_name, allow_external_inference=permitted_external
        )
        pipeline_name = "document-deterministic-v1"
    elif modality == "text":
        findings, entities = analyze_text(
            data,
            mime_type,
            display_name,
            evidence_id,
            allow_external_inference=permitted_external,
        )
        pipeline_name = "text-deterministic-v1"
    else:
        raise ValueError(f"Unsupported modality: {modality}")

    assessment = synthesize_assessment(
        findings,
        used_external_inference=permitted_external,
    )

    return AnalysisResponse(
        contract_version="1.0.0",
        investigation_id=investigation_id,
        evidence_id=evidence_id,
        modality=modality,
        pipeline_name=pipeline_name,
        used_external_inference=permitted_external,
        findings=findings,
        entities=entities,
        assessment=assessment,
    )


def run_correlation(payload: dict[str, Any]) -> CorrelationResponse:
    """Run deterministic cross-evidence correlation for an investigation."""
    investigation_id = str(payload["investigationId"])
    evidence_items = list(payload.get("evidenceItems") or [])
    entities = list(payload.get("entities") or [])

    findings, relationships = correlate_evidence(evidence_items, entities)
    assessment = synthesize_assessment(findings, used_external_inference=False)

    return CorrelationResponse(
        contract_version="1.0.0",
        investigation_id=investigation_id,
        findings=findings,
        relationships=relationships,
        assessment=assessment,
    )


def create_handler(config: AiEngineConfig) -> type[BaseHTTPRequestHandler]:
    """Create an HTTP request handler bound to the loaded AI engine config."""

    class AiEngineHandler(BaseHTTPRequestHandler):
        def _send_json(self, status: int, body: dict[str, Any]) -> None:
            encoded = json.dumps(body).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(encoded)))
            self.end_headers()
            self.wfile.write(encoded)

        def do_GET(self) -> None:  # noqa: N802
            if self.path == "/health":
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "status": "ok",
                        "service": "trustlayer-ai-engine",
                        "externalInferenceEnabled": config.external_inference.enabled,
                    },
                )
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})

        def do_POST(self) -> None:  # noqa: N802
            try:
                if config.shared_secret:
                    provided = self.headers.get("X-TrustLayer-Internal-Secret", "")
                    if not hmac.compare_digest(provided, config.shared_secret):
                        self._send_json(
                            HTTPStatus.UNAUTHORIZED,
                            {"error": "Unauthorized internal request"},
                        )
                        return

                raw_len = self.headers.get("Content-Length")
                if raw_len is None:
                    self._send_json(
                        HTTPStatus.LENGTH_REQUIRED,
                        {"error": "Content-Length header is required"},
                    )
                    return

                length = int(raw_len)
                if length < 0 or length > MAX_REQUEST_BYTES:
                    self._send_json(
                        HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                        {"error": "Request body exceeds maximum allowed size"},
                    )
                    return

                raw = self.rfile.read(length)
                payload = json.loads(raw.decode("utf-8"))

                if self.path == "/analyze":
                    response = run_analysis(payload, config)
                    self._send_json(HTTPStatus.OK, response.to_dict())
                    return
                if self.path == "/correlate":
                    corr_response = run_correlation(payload)
                    self._send_json(HTTPStatus.OK, corr_response.to_dict())
                    return

                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            except (KeyError, ValueError, json.JSONDecodeError) as exc:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": f"Invalid request: {exc}"},
                )

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

    return AiEngineHandler


def main() -> None:
    config = load_config()
    server = ThreadingHTTPServer((config.host, config.port), create_handler(config))
    server.serve_forever()


if __name__ == "__main__":
    main()
