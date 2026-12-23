"""
LLM Router & Rate Limiter Tests.
Tests provider routing, API key validation, rate limiting, and Redis failure handling.
"""
import pytest
from unittest.mock import patch, MagicMock
from fastapi import HTTPException


# ── LLM Router ───────────────────────────────────────────────────────────────

class TestLLMRouter:
    @patch("router.llm_router.rate_limiter")
    def test_unsupported_provider_raises_400(self, mock_limiter):
        mock_limiter.is_limited.return_value = False

        from router.llm_router import LLMRouter

        with pytest.raises(HTTPException) as exc_info:
            LLMRouter.get_model(
                provider="nonexistent_provider",
                model=None,
                api_keys={"nonexistent_provider_token": "key"},
            )
        assert exc_info.value.status_code == 400
        assert "Unsupported" in str(exc_info.value.detail)

    @patch("router.llm_router.rate_limiter")
    def test_missing_api_key_raises_400(self, mock_limiter):
        mock_limiter.is_limited.return_value = False

        from router.llm_router import LLMRouter

        with pytest.raises(HTTPException) as exc_info:
            LLMRouter.get_model(
                provider="groq",
                model=None,
                api_keys={},  # No groq_token
            )
        assert exc_info.value.status_code == 400
        assert "API key" in str(exc_info.value.detail)

    @patch("router.llm_router.rate_limiter")
    def test_rate_limited_raises_429(self, mock_limiter):
        mock_limiter.is_limited.return_value = True
        mock_limiter.get_alternative_provider.return_value = "openai"

        from router.llm_router import LLMRouter

        with pytest.raises(HTTPException) as exc_info:
            LLMRouter.get_model(
                provider="groq",
                model=None,
                api_keys={"groq_token": "key"},
            )
        assert exc_info.value.status_code == 429
        assert exc_info.value.detail["suggested_model"] == "openai"

    @patch("router.llm_router.rate_limiter")
    def test_runtime_fallback_on_503_unavailable(self, mock_limiter):
        """When primary model raises 503 UNAVAILABLE on invoke(), falls back to next model."""
        mock_limiter.is_limited.return_value = False

        from router.llm_router import LLMRouter
        from langchain_core.messages import AIMessage

        primary_llm = MagicMock()
        primary_llm.invoke.side_effect = Exception("503 UNAVAILABLE. This model is currently experiencing high demand.")

        fallback_llm = MagicMock()
        fallback_llm.invoke.return_value = AIMessage(content="Fallback model succeeded!")

        mock_provider = MagicMock()
        mock_provider.get_model.side_effect = [primary_llm, fallback_llm, fallback_llm]

        with patch.dict(LLMRouter._providers, {"gemini": mock_provider}):
            llm = LLMRouter.get_model(
                provider="gemini",
                model=None,
                api_keys={"gemini_token": "test-gemini-key"},
            )
            res = llm.invoke(["Hello"])

        assert res.content == "Fallback model succeeded!"
        assert primary_llm.invoke.call_count == 1
        assert fallback_llm.invoke.call_count == 1

    @patch("router.llm_router.time.sleep")
    @patch("router.llm_router.rate_limiter")
    def test_cross_provider_fallback_when_primary_provider_exhausted(self, mock_limiter, mock_sleep):
        """When all Gemini models fail with 503, falls back to another configured provider (e.g. Groq)."""
        mock_limiter.is_limited.return_value = False

        from router.llm_router import LLMRouter, clear_model_cooldowns
        from langchain_core.messages import AIMessage

        clear_model_cooldowns()

        failing_gemini = MagicMock()
        failing_gemini.invoke.side_effect = Exception("503 UNAVAILABLE high demand")

        healthy_groq = MagicMock()
        healthy_groq.invoke.return_value = AIMessage(content="Groq rescued the request!")

        mock_gemini_provider = MagicMock()
        mock_gemini_provider.get_model.return_value = failing_gemini

        mock_groq_provider = MagicMock()
        mock_groq_provider.get_model.return_value = healthy_groq

        with patch.dict(LLMRouter._providers, {"gemini": mock_gemini_provider, "groq": mock_groq_provider}):
            llm = LLMRouter.get_model(
                provider="gemini",
                model=None,
                api_keys={"gemini_token": "g-key", "groq_token": "q-key"},
            )
            res = llm.invoke(["Tailor this CV"])

        assert res.content == "Groq rescued the request!"
        assert llm.last_used_provider == "groq"
        mock_sleep.assert_not_called()

    @patch("router.llm_router.time.sleep")
    @patch("router.llm_router.rate_limiter")
    def test_structured_output_retries_transient_503_with_backoff(self, mock_limiter, mock_sleep):
        """Structured output uses the resilient loop and retries after transient 503 spike."""
        mock_limiter.is_limited.return_value = False

        from router.llm_router import LLMRouter, clear_model_cooldowns

        clear_model_cooldowns()

        structured_primary = MagicMock()
        structured_primary.invoke.side_effect = [
            Exception("503 UNAVAILABLE"),
            {"ok": True},
        ]
        primary_llm = MagicMock()
        primary_llm.with_structured_output.return_value = structured_primary

        failing_fb = MagicMock()
        failing_fb_structured = MagicMock()
        failing_fb_structured.invoke.side_effect = Exception("504 DEADLINE_EXCEEDED")
        failing_fb.with_structured_output.return_value = failing_fb_structured

        mock_provider = MagicMock()
        mock_provider.get_model.side_effect = [primary_llm, failing_fb, failing_fb]

        with patch.dict(LLMRouter._providers, {"gemini": mock_provider}):
            llm = LLMRouter.get_model(
                provider="gemini",
                model=None,
                api_keys={"gemini_token": "g-key"},
            )
            structured = llm.with_structured_output(dict)
            res = structured.invoke(["Tailor CV"])

        assert res == {"ok": True}
        assert mock_sleep.call_count == 1

    @patch("router.llm_router.rate_limiter")
    def test_lcel_pipe_with_fallback_models_and_structured_output(self, mock_limiter):
        """Both _FallbackChatModel and _FallbackStructuredRunnable work with LCEL pipe syntax."""
        mock_limiter.is_limited.return_value = False

        from langchain_core.messages import AIMessage
        from langchain_core.prompts import ChatPromptTemplate
        from role_fit.models import FitAnalysisResponse
        from router.llm_router import LLMRouter, clear_model_cooldowns

        clear_model_cooldowns()

        primary_llm = MagicMock()
        primary_llm.invoke.side_effect = Exception("503 UNAVAILABLE")
        primary_structured = MagicMock()
        primary_structured.invoke.side_effect = Exception("503 UNAVAILABLE")
        primary_llm.with_structured_output.return_value = primary_structured

        fallback_llm = MagicMock()
        fallback_llm.invoke.return_value = AIMessage(content="LCEL fallback ok")
        fallback_structured = MagicMock()
        expected_fit = FitAnalysisResponse(
            ai_score=78,
            short_summary="Solid skills alignment.",
            percentage_matches={"Skills Match": "85%", "Experience Match": "70%"},
        )
        fallback_structured.invoke.return_value = expected_fit
        fallback_llm.with_structured_output.return_value = fallback_structured

        mock_provider = MagicMock()
        mock_provider.get_model.side_effect = [primary_llm, fallback_llm, fallback_llm]

        with patch.dict(LLMRouter._providers, {"groq": mock_provider}):
            llm = LLMRouter.get_model(
                provider="groq",
                model=None,
                api_keys={"groq_token": "test-groq-key"},
            )
            prompt = ChatPromptTemplate.from_template("Analyze {role}")

            chat_res = (prompt | llm).invoke({"role": "Backend Engineer"})
            assert chat_res.content == "LCEL fallback ok"

            clear_model_cooldowns()
            structured_chain = prompt | llm.with_structured_output(FitAnalysisResponse)
            fit_res = structured_chain.invoke({"role": "Backend Engineer"})
            assert fit_res == expected_fit
            assert primary_structured.invoke.call_count == 1
            assert fallback_structured.invoke.call_count == 1

    def test_gemini_provider_respects_custom_timeout_and_thinking_budget(self):
        """GeminiProvider applies custom timeout and caps thinking_budget on non-lite models only."""
        from providers.gemini_provider import GeminiProvider

        with patch("providers.gemini_provider.ChatGoogleGenerativeAI") as mock_cls:
            GeminiProvider().get_model(
                model_name="gemini-3.7-flash",
                api_key="test-key",
                timeout=45,
                thinking_budget=0,
            )
        assert mock_cls.call_args.kwargs["timeout"] == 45
        assert mock_cls.call_args.kwargs["thinking_budget"] == 0

        with patch("providers.gemini_provider.ChatGoogleGenerativeAI") as mock_cls:
            GeminiProvider().get_model(
                model_name="gemini-3.5-flash-lite",
                api_key="test-key",
                timeout=45,
                thinking_budget=0,
            )
        assert "thinking_budget" not in mock_cls.call_args.kwargs

    @patch("router.llm_router.rate_limiter")
    def test_daily_quota_429_hard_skips_exhausted_model_on_subsequent_calls(self, mock_limiter):
        """Daily quota 429 (retryDelay: 65641s) skips the exhausted model on subsequent calls."""
        mock_limiter.is_limited.return_value = False

        from router.llm_router import LLMRouter, clear_model_cooldowns
        from langchain_core.messages import AIMessage

        clear_model_cooldowns()

        exhausted_llm = MagicMock()
        exhausted_llm.invoke.side_effect = Exception(
            "429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel-FreeTier, retryDelay: '65641s'"
        )
        healthy_llm = MagicMock()
        healthy_llm.invoke.return_value = AIMessage(content="Healthy reply")

        mock_provider = MagicMock()
        mock_provider.get_model.side_effect = [exhausted_llm, healthy_llm, healthy_llm]

        with patch.dict(LLMRouter._providers, {"gemini": mock_provider}):
            llm = LLMRouter.get_model(
                provider="gemini",
                model=None,
                api_keys={"gemini_token": "g-key"},
            )
            res1 = llm.invoke(["Call 1"])
            res2 = llm.invoke(["Call 2"])

        assert res1.content == "Healthy reply"
        assert res2.content == "Healthy reply"
        # Exhausted model was called once on Call 1, and completely skipped on Call 2!
        assert exhausted_llm.invoke.call_count == 1
        assert healthy_llm.invoke.call_count == 2

    @patch("router.llm_router.rate_limiter")
    def test_daily_quota_cooldown_is_isolated_per_api_key(self, mock_limiter):
        """User A hitting Gemini daily quota does NOT skip Gemini for User B's different API key."""
        mock_limiter.is_limited.return_value = False

        from router.llm_router import LLMRouter, clear_model_cooldowns
        from langchain_core.messages import AIMessage

        clear_model_cooldowns()

        user_a_primary = MagicMock()
        user_a_primary.invoke.side_effect = Exception(
            "429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel-FreeTier, retryDelay: '65641s'"
        )
        user_a_fallback = MagicMock()
        user_a_fallback.invoke.return_value = AIMessage(content="User A fallback")

        user_b_primary = MagicMock()
        user_b_primary.invoke.return_value = AIMessage(content="User B primary ok")
        user_b_fallback = MagicMock()

        mock_provider = MagicMock()
        mock_provider.get_model.side_effect = [
            user_a_primary, user_a_fallback, user_a_fallback,
            user_b_primary, user_b_fallback, user_b_fallback,
        ]

        with patch.dict(LLMRouter._providers, {"gemini": mock_provider}):
            llm_a = LLMRouter.get_model(provider="gemini", model=None, api_keys={"gemini_token": "user-a-key"})
            res_a = llm_a.invoke(["Call A"])

            llm_b = LLMRouter.get_model(provider="gemini", model=None, api_keys={"gemini_token": "user-b-key"})
            res_b = llm_b.invoke(["Call B"])

        assert res_a.content == "User A fallback"
        assert res_b.content == "User B primary ok"
        assert user_b_primary.invoke.call_count == 1
        assert user_b_fallback.invoke.call_count == 0

    @patch("cv_tailor.graph._apply_delay")
    @patch("cv_tailor.graph.ats_polish_node")
    @patch("cv_tailor.graph.cv_restructurer_node")
    @patch("cv_tailor.graph.strategy_planner_node")
    def test_full_pipeline_gracefully_degrades_when_ats_polish_503s(
        self,
        mock_strategy,
        mock_restruct,
        mock_polish,
        mock_delay,
    ):
        """If ats_polish fails after cv_restructurer succeeded, returns restructured CV instead of crashing."""
        from cv_tailor.graph import build_graph

        mock_strategy.return_value = {
            "job_analysis": {"job_title": "Developer Support Engineer"},
            "cv_score": {"overall_score": 7.0, "improvement_potential": 1.5},
            "profile_selections": {"skills_to_highlight": ["Linux"]},
            "keyword_injections": {"must_include": ["Linux"]},
        }
        mock_restruct.return_value = {"restructured_cv": {"markdown": "# Sagi\n## Summary\nTailored draft"}}
        mock_polish.side_effect = Exception("503 UNAVAILABLE")

        graph = build_graph({"gemini_token": "g-key"}, "gemini", None)
        result = graph.invoke({
            "job_description_raw": "Support Engineer",
            "base_cv": "# Sagi",
            "cv_data": {},
            "skills_pool": [],
            "projects_pool": [],
            "experience_text": "",
            "ats_retry_count": 0,
        })

        assert result["tailored_cv_markdown"] == "# Sagi\n## Summary\nTailored draft"
        assert result["tailoring_report"]["job_title"] == "Developer Support Engineer"
        assert result["projected_score"] == 85
        assert result["tailoring_report"]["ats_score"] >= 1

    @patch("router.llm_router.discover_live_models")
    @patch("router.llm_router.rate_limiter")
    def test_dynamic_discovery_recovers_when_all_static_claude_models_404(
        self, mock_limiter, mock_discover
    ):
        """When all static Claude models return 404, auto-discovers live model and recovers for both plain and structured calls."""
        mock_limiter.is_limited.return_value = False
        mock_discover.return_value = ["claude-sonnet-6-0"]

        from providers.model_discovery import clear_discovery_cache
        from router.llm_router import LLMRouter, clear_model_cooldowns
        from langchain_core.messages import AIMessage
        from role_fit.models import FitAnalysisResponse

        clear_model_cooldowns()
        clear_discovery_cache()

        static_404 = MagicMock()
        static_404.invoke.side_effect = Exception("Error code: 404 - not_found_error: model not found")
        static_404_structured = MagicMock()
        static_404_structured.invoke.side_effect = Exception("Error code: 404 - not_found_error: model not found")
        static_404.with_structured_output.return_value = static_404_structured

        live_ok = MagicMock()
        live_ok.invoke.return_value = AIMessage(content="Recovered via live Claude model!")
        expected_fit = FitAnalysisResponse(
            ai_score=84,
            short_summary="Recovered structured output.",
            percentage_matches={"Skills Match": "90%"},
        )
        live_ok_structured = MagicMock()
        live_ok_structured.invoke.return_value = expected_fit
        live_ok.with_structured_output.return_value = live_ok_structured

        def fake_get_model(model_name, api_key, **kwargs):
            return live_ok if model_name == "claude-sonnet-6-0" else static_404

        mock_claude_provider = MagicMock()
        mock_claude_provider.get_model.side_effect = fake_get_model

        with patch.dict(LLMRouter._providers, {"claude": mock_claude_provider}):
            llm = LLMRouter.get_model(
                provider="claude",
                model=None,
                api_keys={"claude_token": "sk-ant-test-key"},
            )
            plain_res = llm.invoke(["Hello"])
            assert plain_res.content == "Recovered via live Claude model!"
            assert llm.last_used_provider == "claude"
            assert llm.last_used_model == "claude-sonnet-6-0"

            structured_res = llm.with_structured_output(FitAnalysisResponse).invoke(["Score fit"])
            assert structured_res == expected_fit
            assert llm.last_used_model == "claude-sonnet-6-0"

        assert mock_discover.call_count == 2

    @patch("router.llm_router.discover_live_models")
    @patch("router.llm_router.rate_limiter")
    def test_happy_path_never_calls_live_discovery(self, mock_limiter, mock_discover):
        """Normal successful invoke incurs zero calls to live model discovery."""
        mock_limiter.is_limited.return_value = False

        from providers.model_discovery import clear_discovery_cache
        from router.llm_router import LLMRouter, clear_model_cooldowns
        from langchain_core.messages import AIMessage

        clear_model_cooldowns()
        clear_discovery_cache()

        ok_llm = MagicMock()
        ok_llm.invoke.return_value = AIMessage(content="All good")
        mock_openai_provider = MagicMock()
        mock_openai_provider.get_model.return_value = ok_llm

        with patch.dict(LLMRouter._providers, {"openai": mock_openai_provider}):
            llm = LLMRouter.get_model(
                provider="openai",
                model=None,
                api_keys={"openai_token": "sk-test-key"},
            )
            res = llm.invoke(["Hi"])

        assert res.content == "All good"
        mock_discover.assert_not_called()


# ── Rate Limiter ─────────────────────────────────────────────────────────────

class TestRateLimiter:
    def test_fail_open_on_redis_down(self):
        """Redis ConnectionError → is_limited() returns False (fail open)."""
        import redis as redis_lib

        mock_redis = MagicMock()
        mock_redis.exists.side_effect = redis_lib.ConnectionError("Connection refused")
        mock_redis.get.side_effect = redis_lib.ConnectionError("Connection refused")

        from router.rate_limiter import RateLimiter
        limiter = RateLimiter.__new__(RateLimiter)
        limiter.redis_client = mock_redis
        limiter.limits = {"groq": {"rpm": 30}}

        assert limiter.is_limited("groq") is False
        # Circuit breaker trips on first error so subsequent check does NOT hit Redis again
        assert limiter.is_limited("groq") is False
        assert mock_redis.exists.call_count == 1

    def test_get_alternative_provider(self):
        """Finds an unlisted provider when current is limited."""
        from router.rate_limiter import RateLimiter

        mock_redis = MagicMock()
        # First provider (groq) is limited, second (openai) is not
        mock_redis.exists.return_value = False
        mock_redis.get.return_value = None

        limiter = RateLimiter.__new__(RateLimiter)
        limiter.redis_client = mock_redis
        limiter.limits = {"groq": {"rpm": 30}, "openai": {"rpm": 60}}

        # is_limited for openai will check redis and return False
        result = limiter.get_alternative_provider("groq", ["groq", "openai"])
        assert result == "openai"

    def test_scoped_rate_limit_keys_isolate_api_keys(self):
        """Passing scope isolates Redis RPM and cooldown keys per BYOK API key."""
        from router.rate_limiter import RateLimiter

        mock_redis = MagicMock()
        mock_redis.exists.return_value = False
        mock_redis.get.side_effect = lambda key: "60" if key.endswith(":userA") else "1"

        limiter = RateLimiter.__new__(RateLimiter)
        limiter.redis_client = mock_redis
        limiter.limits = {"gemini": {"rpm": 60}}

        assert limiter.is_limited("gemini", scope="userA") is True
        assert limiter.is_limited("gemini", scope="userB") is False
        mock_redis.get.assert_any_call("rate_limit:rpm:gemini:userA")
        mock_redis.get.assert_any_call("rate_limit:rpm:gemini:userB")
