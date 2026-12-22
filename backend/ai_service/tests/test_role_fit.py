"""
Role Fit Analysis endpoint tests.
Covers LCEL composition with _FallbackStructuredRunnable, HTTPException passthrough,
and error logging on unexpected 500 failures.
"""
import logging
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from main import app
from role_fit.models import FitAnalysisResponse
from router.llm_router import LLMRouter, clear_model_cooldowns

client = TestClient(app)


class TestRoleFitEndpoint:
    @patch("router.llm_router.rate_limiter")
    def test_analyze_fit_succeeds_with_fallback_structured_runnable(self, mock_limiter):
        """POST /role-fit/analyze works with multi-model _FallbackChatModel + LCEL pipe."""
        mock_limiter.is_limited.return_value = False
        clear_model_cooldowns()

        expected = FitAnalysisResponse(
            ai_score=82,
            short_summary="Strong Python and backend experience matches the role.",
            percentage_matches={"Skills Match": "90%", "Experience Match": "75%"},
        )

        primary_llm = MagicMock()
        primary_structured = MagicMock()
        primary_structured.invoke.side_effect = Exception("503 UNAVAILABLE")
        primary_llm.with_structured_output.return_value = primary_structured

        fallback_llm = MagicMock()
        fallback_structured = MagicMock()
        fallback_structured.invoke.return_value = expected
        fallback_llm.with_structured_output.return_value = fallback_structured

        mock_provider = MagicMock()
        mock_provider.get_model.side_effect = [primary_llm, fallback_llm, fallback_llm]

        with patch.dict(LLMRouter._providers, {"groq": mock_provider}):
            res = client.post(
                "/role-fit/analyze",
                json={
                    "job_description": "Backend Engineer requiring 2+ years Python and FastAPI.",
                    "candidate_data": {"skills": [{"name": "Python"}], "experiences": [{"years": 2}]},
                    "api_keys": {"groq_token": "test-groq-key"},
                    "provider": "groq",
                },
            )

        assert res.status_code == 200
        body = res.json()
        assert body["ai_score"] == 82
        assert body["short_summary"] == expected.short_summary
        assert body["percentage_matches"] == expected.percentage_matches

    @patch("router.llm_router.rate_limiter")
    def test_analyze_fit_preserves_http_exception_status(self, mock_limiter):
        """HTTPException from LLMRouter (e.g. 400 missing key) is not masked as 500."""
        mock_limiter.is_limited.return_value = False

        res = client.post(
            "/role-fit/analyze",
            json={
                "job_description": "Backend Engineer",
                "candidate_data": {},
                "api_keys": {},
                "provider": "groq",
            },
        )

        assert res.status_code == 400
        assert "API key" in res.json()["detail"]

    @patch("router.llm_router.rate_limiter")
    def test_analyze_fit_logs_exception_on_500(self, mock_limiter, caplog):
        """Unexpected errors log traceback and return 500 with detail."""
        mock_limiter.is_limited.return_value = False
        clear_model_cooldowns()

        failing_llm = MagicMock()
        failing_structured = MagicMock()
        failing_structured.invoke.side_effect = ValueError("Malformed schema payload")
        failing_llm.with_structured_output.return_value = failing_structured

        mock_provider = MagicMock()
        mock_provider.get_model.return_value = failing_llm

        with caplog.at_level(logging.ERROR, logger="role_fit.router"):
            with patch.dict(LLMRouter._providers, {"groq": mock_provider}):
                res = client.post(
                    "/role-fit/analyze",
                    json={
                        "job_description": "Backend Engineer",
                        "candidate_data": {},
                        "api_keys": {"groq_token": "test-groq-key"},
                        "provider": "groq",
                    },
                )

        assert res.status_code == 500
        detail = res.json()["detail"]
        assert detail["error_code"] == "AI_ERROR"
        assert "Malformed schema payload" in detail["raw_error"]
        assert any("Role-fit analysis failed" in rec.message for rec in caplog.records)
