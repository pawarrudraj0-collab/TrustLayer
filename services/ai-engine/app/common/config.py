"""Typed configuration loader for the TrustLayer AI engine.

Loads runtime settings from environment variables without hardcoded secrets
or hardcoded model assumptions.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

_TRUTHY_VALUES = frozenset({"1", "true", "yes", "on"})
_FALSY_VALUES = frozenset({"0", "false", "no", "off", ""})


def _parse_bool(raw: str | None, *, default: bool = False) -> bool:
    if raw is None:
        return default
    normalized = raw.strip().lower()
    if normalized in _TRUTHY_VALUES:
        return True
    if normalized in _FALSY_VALUES:
        return False
    raise ValueError(f"Invalid boolean environment value: {raw!r}")


def _parse_int(raw: str | None, *, default: int, name: str) -> int:
    if raw is None or raw.strip() == "":
        return default
    try:
        return int(raw.strip())
    except ValueError as exc:
        raise ValueError(f"Invalid integer for {name}: {raw!r}") from exc


def _parse_optional_str(raw: str | None) -> str | None:
    if raw is None:
        return None
    stripped = raw.strip()
    return stripped if stripped else None


@dataclass(frozen=True, slots=True)
class ExternalInferenceConfig:
    """Configuration for optional external model inference."""

    enabled: bool = False
    provider: str | None = None
    endpoint: str | None = None
    model_id: str | None = None
    api_key: str | None = None


@dataclass(frozen=True, slots=True)
class AiEngineConfig:
    """Top-level typed configuration for the AI engine service."""

    app_env: str
    host: str
    port: int
    log_level: str
    shared_secret: str | None
    supabase_url: str | None
    external_inference: ExternalInferenceConfig


def _load_dotenv_into_environ() -> None:
    """Load .env from service or monorepo root without overwriting existing env vars."""
    here = Path(__file__).resolve()
    for parent in list(here.parents)[:5]:
        env_file = parent / ".env"
        if not env_file.is_file():
            continue
        for raw_line in env_file.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key:
                os.environ.setdefault(key, val)


def load_config(env: Mapping[str, str] | None = None) -> AiEngineConfig:
    """Load and validate AI engine configuration from an environment mapping."""
    if env is None:
        _load_dotenv_into_environ()
    source = os.environ if env is None else env

    port = _parse_int(
        source.get("AI_ENGINE_PORT"),
        default=8000,
        name="AI_ENGINE_PORT",
    )
    if port < 1 or port > 65535:
        raise ValueError(f"AI_ENGINE_PORT must be between 1 and 65535, got {port}")

    external_inference = ExternalInferenceConfig(
        enabled=_parse_bool(source.get("EXTERNAL_INFERENCE_ENABLED"), default=False),
        provider=_parse_optional_str(source.get("EXTERNAL_INFERENCE_PROVIDER")),
        endpoint=_parse_optional_str(source.get("EXTERNAL_INFERENCE_ENDPOINT")),
        model_id=_parse_optional_str(source.get("EXTERNAL_INFERENCE_MODEL_ID")),
        api_key=_parse_optional_str(source.get("EXTERNAL_INFERENCE_API_KEY")),
    )

    return AiEngineConfig(
        app_env=_parse_optional_str(source.get("APP_ENV")) or "local",
        host=_parse_optional_str(source.get("AI_ENGINE_HOST")) or "0.0.0.0",
        port=port,
        log_level=(_parse_optional_str(source.get("AI_ENGINE_LOG_LEVEL")) or "INFO").upper(),
        shared_secret=_parse_optional_str(source.get("AI_ENGINE_SHARED_SECRET")),
        supabase_url=_parse_optional_str(source.get("SUPABASE_URL")),
        external_inference=external_inference,
    )
