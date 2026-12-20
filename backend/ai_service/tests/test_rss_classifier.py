"""
RSS Job Classification Multi-Provider Tests.
Verifies /search/classify-job supports per-user multi-provider routing (`api_keys`, `provider`, `model`)
while staying backward-compatible with legacy `groq_api_key`.
"""
from unittest.mock import patch, MagicMock
from job_search.models import JobClassificationResponse


class TestClassifyJobEndpoint:
    def test_supports_multi_provider_routing_with_gemini(self):
        expected = JobClassificationResponse(
            is_relevant=True,
            category="Backend",
            seniority="Junior",
            reason="Entry-level Node.js role",
        )
        structured = MagicMock()
        structured.invoke.return_value = expected
        mock_llm = MagicMock()
        mock_llm.with_structured_output.return_value = structured

        with patch("router.rate_limiter.redis.Redis"), patch("llm.get_fast_llm", return_value=mock_llm) as mock_get:
            from fastapi.testclient import TestClient
            from main import app
            client = TestClient(app)

            res = client.post("/search/classify-job", json={
                "title": "Junior Backend Engineer",
                "company": "Acme",
                "location": "Israel",
                "url": "https://acme.com/jobs/1",
                "description": "Node.js + Postgres",
                "api_keys": {"gemini_token": "gem-123"},
                "provider": "gemini",
                "model": "gemini-3.8-flash",
            })

        assert res.status_code == 200
        assert res.json()["is_relevant"] is True
        mock_get.assert_called_once_with(
            {"gemini_token": "gem-123"},
            provider="gemini",
            model="gemini-3.8-flash",
        )

    def test_backward_compatible_with_legacy_groq_api_key(self):
        expected = JobClassificationResponse(
            is_relevant=False,
            category="Sales",
            seniority="Senior",
            reason="Non-engineering role",
        )
        structured = MagicMock()
        structured.invoke.return_value = expected
        mock_llm = MagicMock()
        mock_llm.with_structured_output.return_value = structured

        with patch("router.rate_limiter.redis.Redis"), patch("llm.get_fast_llm", return_value=mock_llm) as mock_get:
            from fastapi.testclient import TestClient
            from main import app
            client = TestClient(app)

            res = client.post("/search/classify-job", json={
                "title": "Account Executive",
                "company": "Acme",
                "location": "Israel",
                "url": "https://acme.com/jobs/2",
                "description": "Enterprise sales",
                "groq_api_key": "legacy-groq-key",
            })

        assert res.status_code == 200
        assert res.json()["is_relevant"] is False
        mock_get.assert_called_once_with(
            {"groq_token": "legacy-groq-key"},
            provider="groq",
            model=None,
        )

    def test_missing_api_key_returns_400(self):
        with patch("router.rate_limiter.redis.Redis"):
            from fastapi.testclient import TestClient
            from main import app
            client = TestClient(app)

            res = client.post("/search/classify-job", json={
                "title": "Backend Engineer",
                "company": "Acme",
                "location": "Israel",
                "url": "https://acme.com/jobs/3",
                "description": "Python",
                "provider": "gemini",
                "api_keys": {},
            })

        assert res.status_code == 400
