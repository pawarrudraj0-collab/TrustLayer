"""Lightweight HTTP service entrypoint for the TrustLayer AI engine."""

from __future__ import annotations

import base64
import json
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from app.assessment.synthesizer import synthesize_assessment
from app.common.config import AiEngineConfig, load_config
from app.common.models import AnalysisResponse, EpistemicFindingResult, Modality
from app.document.analyzer import analyze_document
from app.image.analyzer import analyze_image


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
    if modality == "image":
        findings = analyze_image(
            data,
            mime_type,
            display_name,
            allow_external_inference=permitted_external,
        )
        pipeline_name = "image-deterministic-v1"
    elif modality == "document":
        findings = analyze_document(
            data,
            mime_type,
            display_name,
            allow_external_inference=permitted_external,
        )
        pipeline_name = "document-deterministic-v1"
    else:
        raise ValueError(f"Unsupported modality for Slice 2 AI engine: {modality}")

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
            if self.path != "/analyze":
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length)
                payload = json.loads(raw.decode("utf-8"))
                response = run_analysis(payload, config)
                self._send_json(HTTPStatus.OK, response.to_dict())
            except (KeyError, ValueError, json.JSONDecodeError) as exc:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": f"Invalid analysis request: {exc}"},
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
