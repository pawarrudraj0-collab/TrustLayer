"""Unit tests for typed AI engine configuration loading."""

import pytest

from app.common.config import load_config


def test_load_config_defaults_without_secrets_or_model_assumptions() -> None:
    cfg = load_config({})

    assert cfg.app_env == "local"
    assert cfg.host == "0.0.0.0"
    assert cfg.port == 8000
    assert cfg.log_level == "INFO"
    assert cfg.shared_secret is None
    assert cfg.supabase_url is None

    assert cfg.external_inference.enabled is False
    assert cfg.external_inference.provider is None
    assert cfg.external_inference.endpoint is None
    assert cfg.external_inference.model_id is None
    assert cfg.external_inference.api_key is None


def test_load_config_parses_explicit_values() -> None:
    cfg = load_config(
        {
            "APP_ENV": "staging",
            "AI_ENGINE_HOST": "127.0.0.1",
            "AI_ENGINE_PORT": "9001",
            "AI_ENGINE_LOG_LEVEL": "debug",
            "EXTERNAL_INFERENCE_ENABLED": "true",
            "EXTERNAL_INFERENCE_PROVIDER": "custom-provider",
            "EXTERNAL_INFERENCE_MODEL_ID": "custom-model",
        }
    )

    assert cfg.app_env == "staging"
    assert cfg.host == "127.0.0.1"
    assert cfg.port == 9001
    assert cfg.log_level == "DEBUG"
    assert cfg.external_inference.enabled is True
    assert cfg.external_inference.provider == "custom-provider"
    assert cfg.external_inference.model_id == "custom-model"


def test_load_config_rejects_invalid_port() -> None:
    with pytest.raises(ValueError, match="AI_ENGINE_PORT"):
        load_config({"AI_ENGINE_PORT": "99999"})
