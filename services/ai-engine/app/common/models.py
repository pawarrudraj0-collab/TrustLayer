"""Typed domain models for AI engine analysis requests and epistemic outputs."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Literal

Modality = Literal["image", "audio", "video", "document", "text"]
EpistemicLevel = Literal[
    "OBSERVED_FACT",
    "DETECTOR_SIGNAL",
    "DERIVED_RELATION",
    "HYPOTHESIS",
    "HUMAN_ANNOTATION",
]
TrustVerdict = Literal[
    "LIKELY_AUTHENTIC",
    "LIKELY_MANIPULATED",
    "CONFLICTING_EVIDENCE",
    "INCONCLUSIVE",
]
CoordinatedSyntheticStatus = Literal[
    "NONE_DETECTED",
    "POSSIBLE_COORDINATION",
    "LIKELY_COORDINATED_SYNTHETIC",
    "INSUFFICIENT_EVIDENCE",
]


@dataclass(frozen=True, slots=True)
class EpistemicFindingResult:
    """Single epistemic finding produced by an analysis module."""

    epistemic_level: EpistemicLevel
    finding_code: str
    summary: str
    confidence: float | None
    limitations: list[str] = field(default_factory=list)
    payload: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True, slots=True)
class AssessmentResult:
    """Synthesized epistemic assessment with explicit limitations."""

    trust_verdict: TrustVerdict
    coordinated_synthetic_status: CoordinatedSyntheticStatus
    rationale: str
    limitations: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True, slots=True)
class AnalysisResponse:
    """Top-level response from the AI engine /analyze endpoint."""

    contract_version: str
    investigation_id: str
    evidence_id: str
    modality: Modality
    pipeline_name: str
    used_external_inference: bool
    findings: list[EpistemicFindingResult]
    assessment: AssessmentResult

    def to_dict(self) -> dict[str, Any]:
        return {
            "contractVersion": self.contract_version,
            "investigationId": self.investigation_id,
            "evidenceId": self.evidence_id,
            "modality": self.modality,
            "pipelineName": self.pipeline_name,
            "usedExternalInference": self.used_external_inference,
            "findings": [f.to_dict() for f in self.findings],
            "assessment": self.assessment.to_dict(),
        }
