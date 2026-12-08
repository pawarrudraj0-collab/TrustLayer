"""Conservative epistemic assessment synthesizer."""

from __future__ import annotations

from app.common.models import AssessmentResult, EpistemicFindingResult


def synthesize_assessment(
    findings: list[EpistemicFindingResult],
    *,
    used_external_inference: bool = False,
) -> AssessmentResult:
    """Synthesize a non-overstated TrustVerdict and CoordinatedSyntheticStatus."""
    limitations: list[str] = []
    for finding in findings:
        for item in finding.limitations:
            if item not in limitations:
                limitations.append(item)

    if not findings:
        return AssessmentResult(
            trust_verdict="INCONCLUSIVE",
            coordinated_synthetic_status="INSUFFICIENT_EVIDENCE",
            rationale="No epistemic findings were available to assess.",
            limitations=limitations,
        )

    codes = {f.finding_code for f in findings}
    if not used_external_inference:
        limitations.append(
            "Assessment is based solely on deterministic local structural/metadata "
            "checks without calibrated ML manipulation detectors."
        )

    if "PDF_ACTIVE_CONTENT_MARKERS" in codes and "PDF_INCREMENTAL_UPDATES_PRESENT" in codes:
        return AssessmentResult(
            trust_verdict="INCONCLUSIVE",
            coordinated_synthetic_status="INSUFFICIENT_EVIDENCE",
            rationale=(
                "Document exhibits incremental updates and active-content markers; "
                "human review and object-level inspection are required before concluding tampering."
            ),
            limitations=limitations,
        )

    return AssessmentResult(
        trust_verdict="INCONCLUSIVE",
        coordinated_synthetic_status="INSUFFICIENT_EVIDENCE",
        rationale=(
            f"Recorded {len(findings)} epistemic finding(s) from deterministic baseline "
            "inspection. Available evidence is insufficient to assert authenticity or manipulation."
        ),
        limitations=limitations,
    )
