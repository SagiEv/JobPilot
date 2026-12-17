"""
Agent 8 — Final Polish
Last pass: replaces the summary in the restructured CV with the rewritten one,
fixes tone/tense/verb strength, and produces the final CV + tailoring report.
Uses: power LLM
"""
import json
import re
from langchain_core.messages import HumanMessage, SystemMessage
from cv_tailor.state import TailoringState
from cv_tailor.agents.ats_utils import normalize_score_100, reconcile_ats_metrics
from cv_tailor.agents.focus_instructions import normalize_focus
from llm import get_power_llm, get_fast_llm, extract_text

SYSTEM = """You are a senior CV editor doing a final quality pass.
You will receive a CV draft and a rewritten summary. Your job:
1. Replace the existing summary section with the provided rewritten one
2. Fix any weak verbs (e.g. "worked on" → "Delivered", "helped with" → "Drove")
3. Ensure consistent past tense for past roles
4. Remove any filler phrases ("responsible for", "duties included", "assisted in")
5. Ensure bullet points start with strong action verbs
6. Output ONLY the final polished CV in Markdown"""

PROMPT_TEMPLATE = """Here is the restructured CV draft:

{cv_draft}

Here is the rewritten summary (use this to REPLACE the existing summary section):

{rewritten_summary}

ATS validation score: {ats_score}/10
ATS issues to fix:
{ats_issues}

Polish the CV: fix verb strength, tense consistency, remove filler, inject the new summary.
Output ONLY the final Markdown CV."""


def build_tailoring_report(state: TailoringState) -> tuple[dict, int]:
    score = state.get("cv_score", {}) or {}
    selections = state.get("profile_selections", {}) or {}
    job = state.get("job_analysis", {}) or {}
    ats_result = state.get("ats_result", {}) or {}
    cv_md = (state.get("restructured_cv") or {}).get("markdown", "")

    raw_overall = score.get("overall_score", 60)
    raw_improvement = score.get("improvement_potential", 15)
    # Handle both legacy 0-10 scale (e.g. 5.5 + 2.0 -> 55 + 20 = 75) and native 0-100 scale
    original_100 = normalize_score_100(raw_overall, default=60)
    try:
        imp_num = float(raw_improvement)
    except (TypeError, ValueError):
        imp_num = 15.0
    if float(raw_overall or 0) <= 10.0 and imp_num <= 10.0:
        imp_num = imp_num * 10.0
    projected_100 = int(round(min(100.0, max(float(original_100), original_100 + max(0.0, imp_num)))))

    target_kws = list(job.get("ats_keywords") or []) + list(job.get("required_skills") or [])
    ats_score, found_kws, missing_kws = reconcile_ats_metrics(
        cv_md,
        target_kws,
        model_ats_score=ats_result.get("ats_score"),
        model_found=ats_result.get("keyword_coverage", {}).get("found"),
        model_missing=ats_result.get("keyword_coverage", {}).get("missing"),
    )

    report = {
        "original_score": original_100,
        "projected_score": projected_100,
        "score_breakdown": score.get("breakdown", {}),
        "job_title": job.get("job_title", "Unknown"),
        "missing_skills_addressed": selections.get("skills_to_add_from_pool", []),
        "skills_highlighted": selections.get("skills_to_highlight", []),
        "skills_downplayed": selections.get("skills_to_downplay", []),
        "projects_featured": [
            p.get("name") if isinstance(p, dict) else p
            for p in selections.get("projects_to_feature", [])
        ],
        "projects_demoted": selections.get("projects_to_demote", []),
        "ats_score": ats_score,
        "ats_keywords_added": found_kws,
        "ats_keywords_still_missing": missing_kws,
        "cv_strengths": score.get("strengths", []),
        "strategy": selections.get("overall_strategy", ""),
        "tailor_focus": normalize_focus(state.get("tailor_focus")),
    }
    return report, projected_100


def final_polish_node(state: TailoringState, api_keys: dict, provider: str, model: str) -> dict:
    llm = get_power_llm(api_keys=api_keys, provider=provider, model=model)

    cv_draft = state.get("restructured_cv", {}).get("markdown", "")
    rewritten_summary = state.get("rewritten_summary", "")
    ats_result = state.get("ats_result", {})
    ats_score = ats_result.get("ats_score", 7)
    ats_issues = "\n".join([
        f"- [{i.get('severity', 'low')}] {i.get('issue', '')}"
        for i in ats_result.get("issues", [])
    ]) or "None"

    prompt = PROMPT_TEMPLATE.format(
        cv_draft=cv_draft,
        rewritten_summary=rewritten_summary or "Use the existing summary",
        ats_score=ats_score,
        ats_issues=ats_issues,
    )
    messages = [SystemMessage(content=SYSTEM), HumanMessage(content=prompt)]
    # Let network/API errors bubble up to the router / graceful-degradation wrapper
    response = llm.invoke(messages)

    try:
        final_cv = extract_text(response).strip()
    except Exception:
        final_cv = cv_draft  # Fallback — still return something

    report, projected_score = build_tailoring_report(state)
    score = state.get("cv_score", {}) or {}

    return {
        "tailored_cv_markdown": final_cv,
        "tailoring_report": report,
        "projected_score": projected_score,
        "polish_notes": f"ATS score: {ats_score}/10. Projected improvement: {score.get('overall_score', 5)} → {projected_score}",
    }
