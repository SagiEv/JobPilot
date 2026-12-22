"""
Unit tests for centralized LLM error classification and LLMRouter auth-error handling.
"""
import pytest
from unittest.mock import patch, MagicMock
from langchain_core.messages import AIMessage

from router.error_classifier import (
    classify_llm_error,
    is_auth_error,
    extract_retry_after_seconds,
    build_http_exception,
    extract_llm_meta,
    ERROR_CODE_INVALID_API_KEY,
    ERROR_CODE_DAILY_QUOTA,
    ERROR_CODE_RATE_LIMIT,
    ERROR_CODE_OVERLOADED,
    ERROR_CODE_CONTEXT_TOO_LARGE,
    ERROR_CODE_AI_ERROR,
)


class TestErrorClassifier:
    @pytest.mark.parametrize(
        "err_msg",
        [
            "Error code: 401 - {'error': {'message': 'Invalid API Key', 'code': 'invalid_api_key'}}",
            "403 PERMISSION_DENIED: API key not valid. Please pass a valid API key.",
            "authentication_error: invalid x-api-key",
            "Incorrect API key provided: sk-xxx",
        ],
    )
    def test_detects_invalid_api_key_across_providers(self, err_msg):
        exc = Exception(err_msg)
        assert is_auth_error(exc) is True
        status, detail = classify_llm_error(
            exc,
            "gemini",
            api_keys={"gemini_token": "bad", "groq_token": "good"},
        )
        assert status == 401
        assert detail["error_code"] == ERROR_CODE_INVALID_API_KEY
        assert detail["provider"] == "gemini"
        assert detail["suggested_provider"] == "groq"

    def test_detects_daily_quota_exceeded_with_retry_delay(self):
        exc = Exception(
            "429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel-FreeTier, retryDelay: '3600s'"
        )
        status, detail = classify_llm_error(exc, "gemini", api_keys={"gemini_token": "g", "openai_token": "o"})
        assert status == 429
        assert detail["error_code"] == ERROR_CODE_DAILY_QUOTA
        assert detail["retry_after_seconds"] == 3600
        assert detail["suggested_provider"] == "openai"

    def test_detects_short_rpm_rate_limit(self):
        exc = Exception("429 Too Many Requests: Rate limit reached, try again in 45s")
        status, detail = classify_llm_error(exc, "groq")
        assert status == 429
        assert detail["error_code"] == ERROR_CODE_RATE_LIMIT
        assert detail["retry_after_seconds"] == 45

    def test_detects_provider_overloaded(self):
        exc = Exception("503 UNAVAILABLE: This model is currently experiencing high demand.")
        status, detail = classify_llm_error(exc, "gemini")
        assert status == 503
        assert detail["error_code"] == ERROR_CODE_OVERLOADED

    def test_detects_context_too_large(self):
        exc = Exception("413 Payload Too Large: context_length_exceeded")
        status, detail = classify_llm_error(exc, "groq")
        assert status == 413
        assert detail["error_code"] == ERROR_CODE_CONTEXT_TOO_LARGE

    def test_extract_retry_after_hm_format(self):
        exc = Exception("Please retry in 1h30m15s")
        assert extract_retry_after_seconds(exc) == 5415

    def test_generic_error_falls_back_to_ai_error(self):
        exc = ValueError("Unexpected JSON format")
        status, detail = classify_llm_error(exc, "openai")
        assert status == 500
        assert detail["error_code"] == ERROR_CODE_AI_ERROR

    @patch("router.llm_router.time.sleep")
    @patch("router.llm_router.rate_limiter")
    def test_invalid_key_fails_fast_without_retries_when_no_other_provider(self, mock_limiter, mock_sleep):
        mock_limiter.is_limited.return_value = False
        from router.llm_router import LLMRouter, clear_model_cooldowns

        clear_model_cooldowns()
        bad_primary = MagicMock()
        bad_primary.invoke.side_effect = Exception("401 invalid_api_key")
        bad_backup = MagicMock()

        mock_provider = MagicMock()
        mock_provider.get_model.side_effect = [bad_primary, bad_backup, bad_backup]

        with patch.dict(LLMRouter._providers, {"groq": mock_provider}):
            llm = LLMRouter.get_model(provider="groq", model=None, api_keys={"groq_token": "gsk_bad"})
            with pytest.raises(Exception) as exc_info:
                llm.invoke(["Hi"])

        # Same provider's backup model should NOT be invoked after 401 invalid key
        assert bad_primary.invoke.call_count == 1
        assert bad_backup.invoke.call_count == 0
        mock_sleep.assert_not_called()

        http_exc = build_http_exception(exc_info.value, "groq", api_keys={"groq_token": "gsk_bad"}, llm=llm)
        assert http_exc.status_code == 401
        assert http_exc.detail["error_code"] == ERROR_CODE_INVALID_API_KEY

    @patch("router.llm_router.time.sleep")
    @patch("router.llm_router.rate_limiter")
    def test_invalid_primary_key_falls_back_to_other_provider_and_records_warning(self, mock_limiter, mock_sleep):
        mock_limiter.is_limited.return_value = False
        from router.llm_router import LLMRouter, clear_model_cooldowns

        clear_model_cooldowns()
        bad_gemini = MagicMock()
        bad_gemini.invoke.side_effect = Exception("403 API_KEY_INVALID: API key not valid")

        good_groq = MagicMock()
        good_groq.invoke.return_value = AIMessage(content="Saved by Groq")

        mock_gemini = MagicMock()
        mock_gemini.get_model.return_value = bad_gemini
        mock_groq = MagicMock()
        mock_groq.get_model.return_value = good_groq

        with patch.dict(LLMRouter._providers, {"gemini": mock_gemini, "groq": mock_groq}):
            llm = LLMRouter.get_model(
                provider="gemini",
                model=None,
                api_keys={"gemini_token": "AIza_bad", "groq_token": "gsk_good"},
            )
            res = llm.invoke(["Hello"])

        assert res.content == "Saved by Groq"
        meta = extract_llm_meta(llm, "gemini")
        assert meta["provider_used"] == "groq"
        assert meta["fallback_used"] is True
        assert meta["fallback_reason"] == ERROR_CODE_INVALID_API_KEY
        assert any(w["provider"] == "gemini" and w["error_code"] == ERROR_CODE_INVALID_API_KEY for w in meta["warnings"])
        mock_sleep.assert_not_called()
