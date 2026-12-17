"""
CV Tailor Feature Tests.
Tests the FastAPI endpoint, graph compilation, node order, and response shape.
"""
import json
import pytest
from unittest.mock import patch, MagicMock
from langchain_core.messages import AIMessage


def _make_llm_returning(content: str):
    llm = MagicMock()
    llm.invoke.return_value = AIMessage(content=content)
    return llm


# ── Graph compilation ────────────────────────────────────────────────────────

class TestGraphBuild:
    @patch("cv_tailor.graph.time.sleep")  # Don't actually sleep
    def test_graph_compiles(self, mock_sleep, fake_api_keys):
        """build_graph() returns a compiled StateGraph without errors."""
        from cv_tailor.graph import build_graph
        graph = build_graph(fake_api_keys, "groq", None)
        assert graph is not None

    @patch("cv_tailor.graph.time.sleep")
    def test_graph_has_all_nodes(self, mock_sleep, fake_api_keys):
        """Graph contains all 3 consolidated stages plus start/end."""
        from cv_tailor.graph import build_graph
        graph = build_graph(fake_api_keys, "groq", None)

        node_names = set(graph.get_graph().nodes.keys())
        expected = {
            "strategy_planner", "cv_restructurer", "ats_polish",
            "__start__", "__end__",
        }
        assert expected.issubset(node_names), f"Missing nodes: {expected - node_names}"


# ── Single shot node response shape ─────────────────────────────────────────

class TestSingleShotResponseShape:
    @patch("cv_tailor.agents.single_shot_tailor.get_power_llm")
    def test_returns_expected_keys(self, mock_get_llm, fake_api_keys):
        from cv_tailor.agents.single_shot_schema import SingleShotResult, CVScore, TailoringReport
        from cv_tailor.models import TailorRequest

        mock_result = SingleShotResult(
            tailored_cv_markdown="# CV content",
            cv_score=CVScore(overall_score=75, matching_skills=80,
                             missing_skills=20, experience_relevance=70, readability=85),
            projected_score=88,
            tailoring_report=TailoringReport(
                job_title="SWE", seniority="mid", industry="Tech",
                added_skills=["React"], missing_skills=[],
                ats_keywords_injected=["full-stack"],
            ),
        )
        llm = MagicMock()
        structured = MagicMock()
        structured.invoke.return_value = mock_result
        llm.with_structured_output.return_value = structured
        mock_get_llm.return_value = llm

        from cv_tailor.agents.single_shot_tailor import single_shot_tailor_node
        payload = TailorRequest(job_description="Test JD", api_keys=fake_api_keys)
        result = single_shot_tailor_node(payload, fake_api_keys, "groq", None)

        assert set(result.keys()) == {"success", "tailored_cv", "overall_score", "projected_score", "tailoring_report"}
        assert result["success"] is True
        assert isinstance(result["tailoring_report"], dict)


# ── Router endpoint validation ───────────────────────────────────────────────

class TestTailorEndpoint:
    @patch("cv_tailor.router.single_shot_tailor_node")
    def test_fast_mode_calls_single_shot(self, mock_single_shot):
        """POST /tailor with pipeline_mode=fast → calls single_shot_tailor_node."""
        mock_single_shot.return_value = {
            "success": True, "tailored_cv": "# CV",
            "overall_score": 80, "projected_score": 90,
            "tailoring_report": {"job_title": "SWE"},
        }

        # Use TestClient inline to avoid global redis issues
        with patch("router.rate_limiter.redis.Redis"):
            from fastapi.testclient import TestClient
            from main import app
            client = TestClient(app)

            response = client.post("/tailor", json={
                "job_description": "Senior SWE at TechCorp",
                "api_keys": {"groq_token": "test-key"},
                "provider": "groq",
                "pipeline_mode": "fast",
            })

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert mock_single_shot.called

    def test_missing_job_description_returns_400(self):
        """POST /tailor with empty job_description → 400."""
        with patch("router.rate_limiter.redis.Redis"):
            from fastapi.testclient import TestClient
            from main import app
            client = TestClient(app)

            response = client.post("/tailor", json={
                "job_description": "",
                "api_keys": {"groq_token": "test-key"},
            })

        assert response.status_code == 400

    @patch("cv_tailor.router.build_graph")
    def test_standard_mode_invokes_graph(self, mock_build):
        """POST /tailor with pipeline_mode=standard → invokes full graph."""
        mock_graph = MagicMock()
        mock_graph.invoke.return_value = {
            "tailored_cv_markdown": "# Final CV",
            "cv_score": {"overall_score": 7.5},
            "projected_score": 9.0,
            "tailoring_report": {"job_title": "SWE"},
        }
        mock_build.return_value = mock_graph

        with patch("router.rate_limiter.redis.Redis"):
            from fastapi.testclient import TestClient
            from main import app
            client = TestClient(app)

            response = client.post("/tailor", json={
                "job_description": "Senior SWE role",
                "api_keys": {"groq_token": "test-key"},
                "provider": "groq",
                "pipeline_mode": "standard",
            })

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["tailored_cv"] == "# Final CV"
        assert data["overall_score"] == 75
        assert data["projected_score"] == 90
        assert mock_graph.invoke.called

    @patch("cv_tailor.router.build_graph")
    def test_tailor_focus_passed_to_deep_graph(self, mock_build):
        """POST /tailor passes mode (summary/skills/reorder/full) as tailor_focus in Deep mode."""
        mock_graph = MagicMock()
        mock_graph.invoke.return_value = {
            "tailored_cv_markdown": "# CV",
            "cv_score": {"overall_score": 70},
            "projected_score": 82,
            "tailoring_report": {"job_title": "SWE", "tailor_focus": "summary"},
        }
        mock_build.return_value = mock_graph

        with patch("router.rate_limiter.redis.Redis"):
            from fastapi.testclient import TestClient
            from main import app
            client = TestClient(app)
            response = client.post("/tailor", json={
                "job_description": "Senior SWE role",
                "api_keys": {"groq_token": "test-key"},
                "provider": "groq",
                "mode": "summary",
                "pipeline_mode": "standard",
            })

        assert response.status_code == 200
        invoked_state = mock_graph.invoke.call_args[0][0]
        assert invoked_state["tailor_focus"] == "summary"


class TestAtsUtilsAndFocus:
    def test_reconcile_ats_metrics_fixes_zero_score_and_empty_keywords(self):
        from cv_tailor.agents.ats_utils import reconcile_ats_metrics, normalize_score_100

        assert normalize_score_100(5.5) == 55
        assert normalize_score_100(78) == 78

        cv_md = (
            "# Sagi\n## Summary\nLinux and Docker engineer.\n"
            "## Technical Skills\nPython, Docker, Linux, CI/CD\n"
            "## Experience\n- Built CI/CD pipelines with Docker and Python"
        )
        ats_score, found, missing = reconcile_ats_metrics(
            cv_md,
            ["Linux", "Docker", "Python", "CI/CD", "LDAP", "NGINX"],
            model_ats_score=0,
            model_found=[],
            model_missing=[],
        )
        assert 1 <= ats_score <= 10
        assert "Linux" in found
        assert "Docker" in found
        assert "CI/CD" in found
        assert "LDAP" in missing
        assert "NGINX" in missing

    def test_focus_instructions_cover_all_modes(self):
        from cv_tailor.agents.focus_instructions import get_focus_prompt_block, normalize_focus

        assert normalize_focus("unknown") == "full"
        assert "VERBATIM" in get_focus_prompt_block("summary")
        assert "Technical Skills" in get_focus_prompt_block("skills")
        assert "Re-rank" in get_focus_prompt_block("reorder")

    @patch("cv_tailor.router.single_shot_tailor_node")
    def test_tailor_stream_emits_ndjson_complete_event(self, mock_single_shot):
        from router.progress_events import emit_progress

        def _fake_single_shot(payload, api_keys, provider, model):
            emit_progress({"type": "status", "step": 1, "total_steps": 1, "label": "Tailoring…"})
            emit_progress({"type": "fallback", "scope": "provider", "from_provider": "gemini", "to_provider": "groq", "label": "Gemini busy — switched to Groq…"})
            return {
                "success": True,
                "tailored_cv": "# CV",
                "overall_score": 65,
                "projected_score": 85,
                "tailoring_report": {"job_title": "SWE", "fallback_used": True, "provider_used": "groq"},
            }

        mock_single_shot.side_effect = _fake_single_shot

        with patch("router.rate_limiter.redis.Redis"):
            from fastapi.testclient import TestClient
            from main import app
            client = TestClient(app)
            resp = client.post("/tailor/stream", json={
                "job_description": "Senior SWE",
                "api_keys": {"gemini_token": "g-key", "groq_token": "q-key"},
                "provider": "gemini",
                "pipeline_mode": "fast",
            })

        assert resp.status_code == 200
        lines = [json.loads(line) for line in resp.text.strip().splitlines() if line.strip()]
        types = [ev["type"] for ev in lines]
        assert types == ["status", "fallback", "complete"]
        assert lines[1]["to_provider"] == "groq"
        assert lines[2]["data"]["tailored_cv"] == "# CV"
