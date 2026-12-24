"""
RSS Job Classification Multi-Provider & User-Keyword Tests.
Verifies /search/classify-job supports per-user multi-provider routing (`api_keys`, `provider`, `model`),
automatic fallback to another configured provider key, user `target_keywords` / `exclude_keywords`
injection, `<untrusted_rss_item>` delimiters, and backward-compatibility with legacy `groq_api_key`.
"""
from unittest.mock import patch, MagicMock
from job_search.models import JobClassificationResponse


class TestClassifyJobEndpoint:
    def test_supports_multi_provider_routing_with_gemini_and_user_keywords(self):
        expected = JobClassificationResponse(
            is_relevant=True,
            category="Backend",
            seniority="Mid",
            reason="Open backend role matching user keywords",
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
                "title": "Backend Engineer",
                "company": "Acme",
                "location": "",
                "url": "https://acme.com/jobs/1",
                "description": "Node.js + Postgres",
                "api_keys": {"gemini_token": "gem-123"},
                "provider": "gemini",
                "model": "gemini-3.8-flash",
                "target_keywords": ["Backend", "Python"],
                "exclude_keywords": ["Senior", "Staff"],
            })

        assert res.status_code == 200
        assert res.json()["is_relevant"] is True
        mock_get.assert_called_once_with(
            {"gemini_token": "gem-123"},
            provider="gemini",
            model="gemini-3.8-flash",
        )
        prompt_sent = structured.invoke.call_args[0][0]
        assert "<untrusted_rss_item>" in prompt_sent
        assert "</untrusted_rss_item>" in prompt_sent
        assert "Backend, Python" in prompt_sent
        assert "Senior, Staff" in prompt_sent
        assert "Junior Software Engineer (0-2 years of experience)" not in prompt_sent

    def test_falls_back_to_available_provider_when_requested_provider_key_missing(self):
        expected = JobClassificationResponse(
            is_relevant=True,
            category="Full Stack",
            seniority="Junior",
            reason="Open full stack posting",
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
                "title": "Full Stack Engineer",
                "company": "Acme",
                "url": "https://acme.com/jobs/4",
                "description": "React + Node",
                "provider": "openai",
                "api_keys": {"gemini_token": "gem-fallback"},
            })

        assert res.status_code == 200
        mock_get.assert_called_once_with(
            {"gemini_token": "gem-fallback"},
            provider="gemini",
            model=None,
        )

    def test_backward_compatible_with_legacy_groq_api_key(self):
        expected = JobClassificationResponse(
            is_relevant=False,
            category="Blog",
            seniority=None,
            reason="News article, not a job posting",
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
                "title": "Top 10 Tech Hiring Trends",
                "company": "TechBlog",
                "location": "Israel",
                "url": "https://techblog.com/trends",
                "description": "Article about hiring",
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
