"""
Tests for dynamic live model auto-discovery and OpenAIProvider timeout kwarg.
"""
from unittest.mock import MagicMock, patch

from providers.model_discovery import (
    clear_discovery_cache,
    discover_live_models,
    get_cached_discovered_models,
    is_model_not_found_error,
    rank_claude_models,
    rank_gemini_models,
    rank_groq_models,
    rank_openai_models,
)


class TestModelNotFoundDetection:
    def test_detects_not_found_and_deprecated_errors(self):
        assert is_model_not_found_error(Exception("Error code: 404 - model_not_found")) is True
        assert is_model_not_found_error(Exception("not_found_error: model: claude-sonnet-5")) is True
        assert is_model_not_found_error(Exception("The model does not exist")) is True
        assert is_model_not_found_error(Exception("This model has been deprecated")) is True

    def test_ignores_auth_quota_and_overload_errors(self):
        assert is_model_not_found_error(Exception("401 invalid_api_key")) is False
        assert is_model_not_found_error(Exception("403 forbidden")) is False
        assert is_model_not_found_error(Exception("429 RESOURCE_EXHAUSTED")) is False
        assert is_model_not_found_error(Exception("503 UNAVAILABLE")) is False
        assert is_model_not_found_error(Exception("529 overloaded_error")) is False


class TestModelRanking:
    def test_rank_openai_models_filters_non_chat_and_prefers_newest(self):
        raw = [
            "text-embedding-3-large",
            "whisper-1",
            "tts-1-hd",
            "dall-e-3",
            "gpt-4o-realtime-preview",
            "ft:gpt-4o:my-org:custom:123",
            "gpt-4o-2024-08-06",
            "gpt-4o-mini",
            "gpt-4.1",
            "gpt-6.1-terra",
            "gpt-6.1-terra-2026-09-01",
            "gpt-6.2-sol",
            "gpt-6-luna",
        ]
        ranked = rank_openai_models(raw)
        # Excludes non-chat models
        for bad in (
            "text-embedding-3-large",
            "whisper-1",
            "tts-1-hd",
            "dall-e-3",
            "gpt-4o-realtime-preview",
            "ft:gpt-4o:my-org:custom:123",
        ):
            assert bad not in ranked

        # Prefers non-dated aliases over dated snapshots, and newest versions first
        assert ranked[0] == "gpt-6.2-sol"
        assert ranked[1] == "gpt-6.1-terra"
        assert ranked.index("gpt-6.1-terra") < ranked.index("gpt-6.1-terra-2026-09-01")
        assert ranked.index("gpt-6-luna") < ranked.index("gpt-4.1")

    def test_rank_claude_models_prefers_sonnet_then_haiku_then_opus(self):
        raw = [
            "claude-opus-5-6",
            "claude-haiku-5-5-20260301",
            "claude-haiku-5-5",
            "claude-sonnet-5-5",
            "claude-sonnet-5-6",
            "claude-sonnet-5-6-20260401",
            "other-non-claude-model",
        ]
        ranked = rank_claude_models(raw)
        assert "other-non-claude-model" not in ranked
        assert ranked[0] == "claude-sonnet-5-6"
        assert ranked.index("claude-sonnet-5-6") < ranked.index("claude-sonnet-5-6-20260401")
        assert ranked.index("claude-sonnet-5-5") < ranked.index("claude-haiku-5-5")
        assert ranked.index("claude-haiku-5-5") < ranked.index("claude-opus-5-6")

    def test_rank_gemini_and_groq_filter_non_chat(self):
        gemini = rank_gemini_models([
            "models/text-embedding-004",
            "models/imagen-3.0",
            "models/gemini-3.8-flash",
            "models/gemini-3.5-flash-lite",
        ])
        assert gemini == ["gemini-3.8-flash", "gemini-3.5-flash-lite"]

        groq = rank_groq_models([
            "whisper-large-v3",
            "llama-guard-3-8b",
            "openai/gpt-oss-120b",
            "llama-3.3-70b-versatile",
        ])
        assert groq == ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"]


class TestDiscoverLiveModels:
    def setup_method(self):
        clear_discovery_cache()

    def test_caches_live_results_and_excludes_failed_models(self):
        mock_resp = MagicMock()
        mock_resp.raise_for_status.return_value = None
        mock_resp.json.return_value = {
            "data": [
                {"id": "claude-sonnet-5-6"},
                {"id": "claude-haiku-5-5"},
                {"id": "claude-opus-5-6"},
            ]
        }

        with patch("providers.model_discovery.httpx.get", return_value=mock_resp) as mock_get:
            # First call fetches live endpoint and caches
            found1 = discover_live_models(
                "claude",
                "sk-ant-test-key",
                key_scope="scopeA",
                exclude_models={"claude-sonnet-5-6"},
                max_results=2,
            )
            # Second call hits cache without another HTTP request
            found2 = discover_live_models(
                "claude",
                "sk-ant-test-key",
                key_scope="scopeA",
                exclude_models=(),
                max_results=2,
            )

        assert mock_get.call_count == 1
        assert found1 == ["claude-haiku-5-5", "claude-opus-5-6"]
        assert found2 == ["claude-sonnet-5-6", "claude-haiku-5-5"]
        assert get_cached_discovered_models("claude", "scopeA") == [
            "claude-sonnet-5-6",
            "claude-haiku-5-5",
            "claude-opus-5-6",
        ]

    def test_returns_empty_list_on_http_error(self):
        with patch("providers.model_discovery.httpx.get", side_effect=Exception("network down")):
            found = discover_live_models("openai", "sk-test-key", key_scope="scopeErr")
        assert found == []


class TestOpenAIProviderTimeoutKwarg:
    def test_uses_timeout_not_deprecated_request_timeout(self):
        from providers.openai_provider import OpenAIProvider

        with patch("providers.openai_provider.ChatOpenAI") as mock_cls:
            OpenAIProvider().get_model(model_name="gpt-6.1-terra", api_key="sk-test", timeout=42)

        kwargs = mock_cls.call_args.kwargs
        assert kwargs["timeout"] == 42
        assert "request_timeout" not in kwargs
