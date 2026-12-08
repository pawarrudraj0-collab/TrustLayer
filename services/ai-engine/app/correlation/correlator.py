"""Cross-evidence correlation engine producing derived graph relationships."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from app.common.models import (
    EpistemicFindingResult,
    EvidenceRelationshipResult,
)


def correlate_evidence(
    evidence_items: list[dict[str, Any]],
    entities: list[dict[str, Any]],
) -> tuple[list[EpistemicFindingResult], list[EvidenceRelationshipResult]]:
    """Derive deterministic cross-evidence relationships from hashes and shared entities."""
    findings: list[EpistemicFindingResult] = []
    relationships: list[EvidenceRelationshipResult] = []

    by_sha: dict[str, list[str]] = defaultdict(list)
    for item in evidence_items:
        sha = item.get("sha256")
        ev_id = item.get("id")
        if isinstance(sha, str) and sha and isinstance(ev_id, str):
            by_sha[sha].append(ev_id)

    for sha, ids in by_sha.items():
        if len(ids) > 1:
            for idx in range(len(ids) - 1):
                relationships.append(
                    EvidenceRelationshipResult(
                        source_node_id=ids[idx],
                        target_node_id=ids[idx + 1],
                        relationship_type="EXACT_HASH_MATCH",
                        epistemic_level="DERIVED_RELATION",
                        weight=1.0,
                        metadata={"sha256": sha},
                    )
                )
            findings.append(
                EpistemicFindingResult(
                    epistemic_level="DERIVED_RELATION",
                    finding_code="DUPLICATE_SHA256_DETECTED",
                    summary=f"Found {len(ids)} evidence items sharing identical SHA-256 {sha[:12]}...",
                    confidence=1.0,
                    limitations=[
                        "Identical SHA-256 proves byte-level duplication, not malicious intent."
                    ],
                    payload={"evidenceIds": ids, "sha256": sha},
                )
            )

    by_entity: dict[tuple[str, str], list[tuple[str, str]]] = defaultdict(list)
    for ent in entities:
        ev_id = ent.get("evidenceId")
        ent_id = ent.get("id")
        ent_type = ent.get("entityType")
        ent_val = ent.get("entityValue")
        if (
            isinstance(ev_id, str)
            and isinstance(ent_id, str)
            and isinstance(ent_type, str)
            and isinstance(ent_val, str)
        ):
            relationships.append(
                EvidenceRelationshipResult(
                    source_node_id=ev_id,
                    target_node_id=ent_id,
                    relationship_type="EXTRACTED_ENTITY",
                    epistemic_level="OBSERVED_FACT",
                    weight=1.0,
                    metadata={"entityType": ent_type, "entityValue": ent_val},
                )
            )
            by_entity[(ent_type, ent_val)].append((ev_id, ent_id))

    for (ent_type, ent_val), refs in by_entity.items():
        distinct_ev = sorted({r[0] for r in refs})
        if len(distinct_ev) > 1:
            findings.append(
                EpistemicFindingResult(
                    epistemic_level="DERIVED_RELATION",
                    finding_code="SHARED_ENTITY_ACROSS_EVIDENCE",
                    summary=(
                        f"Entity ({ent_type}: {ent_val}) appears across "
                        f"{len(distinct_ev)} evidence items."
                    ),
                    confidence=0.95,
                    limitations=[
                        "Shared entity references indicate co-occurrence only; causal "
                        "coordination requires investigator verification."
                    ],
                    payload={
                        "entityType": ent_type,
                        "entityValue": ent_val,
                        "evidenceIds": distinct_ev,
                    },
                )
            )

    return findings, relationships
