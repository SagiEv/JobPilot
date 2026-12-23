"""
LangGraph 3-Stage CV Tailoring Pipeline:
  1. strategy_planner — unified Job Analysis, CV Scoring, Profile Selection & Keyword Plan (fast_llm)
  2. cv_restructurer  — full tailored Markdown CV with tailored Summary (power_llm)
  3. ats_polish       — ATS keyword audit + verb/tense polish (fast_llm, with graceful degradation)
"""
import logging
import time
from langgraph.graph import StateGraph, END
from cv_tailor.state import TailoringState

from cv_tailor.agents.strategy_planner import strategy_planner_node
from cv_tailor.agents.cv_restructurer import cv_restructurer_node
from cv_tailor.agents.ats_polish import ats_polish_node
from cv_tailor.agents.final_polish import build_tailoring_report
from router.progress_events import emit_progress
from router.prompt_security import audit_and_sanitize_experience_claims

logger = logging.getLogger(__name__)

# Retained for backward-compatible test exports
MAX_ATS_RETRIES = 1

# Minimal inter-stage pacing for strict free-tier RPM providers
PROVIDER_DELAYS = {
    "groq": 3,
    "gemini": 1,
    "openai": 0,
    "claude": 0,
}


def _apply_delay(provider: str):
    delay = PROVIDER_DELAYS.get((provider or "").lower(), 0)
    if delay > 0:
        time.sleep(delay)


def build_graph(api_keys: dict, provider: str, model: str):
    """Build and compile the 3-stage LangGraph pipeline."""

    def node_strategy_planner(state):
        emit_progress({
            "type": "status",
            "step": 1,
            "total_steps": 3,
            "label": "Analyzing job requirements & scoring match…",
        })
        return strategy_planner_node(state, api_keys, provider, model)

    def node_cv_restructurer(state):
        emit_progress({
            "type": "status",
            "step": 2,
            "total_steps": 3,
            "label": "Tailoring CV sections to fit the role…",
        })
        _apply_delay(provider)
        return cv_restructurer_node(state, api_keys, provider, model)

    def node_ats_polish(state):
        emit_progress({
            "type": "status",
            "step": 3,
            "total_steps": 3,
            "label": "Running ATS keyword check & final polish…",
        })
        _apply_delay(provider)
        try:
            return ats_polish_node(state, api_keys, provider, model)
        except Exception as e:
            cv_draft = (state.get("restructured_cv") or {}).get("markdown", "").strip()
            if not cv_draft:
                raise
            logger.warning(
                f"ATS polish failed after retries ({e}); returning restructured CV draft with report."
            )
            cv_draft, _ = audit_and_sanitize_experience_claims(
                cv_draft,
                base_cv=state.get("base_cv") or "",
                experience_text=state.get("experience_text") or "",
                career_profile=state.get("career_profile"),
            )
            report, projected_score = build_tailoring_report(state)
            return {
                "tailored_cv_markdown": cv_draft,
                "tailoring_report": report,
                "projected_score": projected_score,
                "polish_notes": "ATS final polish skipped due to temporary LLM unavailability; returned restructured CV.",
            }

    workflow = StateGraph(TailoringState)

    workflow.add_node("strategy_planner", node_strategy_planner)
    workflow.add_node("cv_restructurer", node_cv_restructurer)
    workflow.add_node("ats_polish", node_ats_polish)

    workflow.set_entry_point("strategy_planner")
    workflow.add_edge("strategy_planner", "cv_restructurer")
    workflow.add_edge("cv_restructurer", "ats_polish")
    workflow.add_edge("ats_polish", END)

    return workflow.compile()
