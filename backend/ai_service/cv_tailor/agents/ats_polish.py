"""
Stage 3 — ATS Audit & Final Polish
Consolidates ATS validation + final verb/tense/summary polish into a single structured pass,
with deterministic ATS score & keyword reconciliation so ATS metrics are never 0/10 or empty.
"""
import json
from pydantic import BaseModel, Field
from typing import List
from langchain_core.messages import HumanMessage, SystemMessage
from cv_tailor.state import TailoringState
from cv_tailor.agents.final_polish import build_tailoring_report
from cv_tailor.agents.focus_instructions import get_focus_prompt_block, normalize_focus
from cv_tailor.agents.ats_utils import reconcile_ats_metrics
from llm import get_fast_llm
from router.prompt_security import (
    ANTI_HALLUCINATION_AND_SECURITY_RULES,
    audit_and_sanitize_experience_claims,
    format_career_profile,
    wrap_untrusted,
)


class AtsPolishResult(BaseModel):
    ats_score: int = Field(description="ATS compliance score from 1 to 10")
    keywords_found: List[str] = Field(description="Target ATS keywords present in the polished CV")
    keywords_missing: List[str] = Field(description="Important job keywords still missing from the CV")
    polished_cv_markdown: str = Field(
        description=(
            "The final polished CV in clean Markdown using # for candidate name and ## for standard "
            "sections (Summary, Technical Skills, Experience, Projects, Education, Additional Information)"
        )
    )


SYSTEM = f"""You are a senior ATS Auditor and CV Editor performing the final quality and truthfulness pass.
Your job in one pass:
1. Check the CV draft against the target ATS keywords and report an accurate integer ats_score (1-10) plus keywords_found and keywords_missing.
2. Respect the TAILORING FOCUS strictly (e.g., if focus is `summary`, ONLY polish ## Summary and keep all other sections verbatim; if focus is `reorder`, preserve original wording).
3. Audit the draft against `<untrusted_candidate_career_profile>`: REMOVE any hallucinated years of experience, inflated seniority claims, or invented current/past roles that contradict the candidate's Verified Experience Ceiling.
4. In editable sections, fix weak verbs ("worked on" -> "Delivered", "helped with" -> "Drove"), tense consistency, and filler phrases.
5. Ensure clean Markdown structure: # for candidate full name ONLY (no ## job-title subtitle), ## for top-level section headers (Summary, Technical Skills, Experience, Projects, Education, Additional Information), ### for roles/projects, and - for bullets.
6. Return ONLY the structured JSON matching the schema.

{ANTI_HALLUCINATION_AND_SECURITY_RULES}"""

PROMPT_TEMPLATE = """Review, fact-check against Career & Goals, and polish this restructured CV draft against the target ATS keywords.

{focus_block}

{career_profile_block}

{job_context_block}

{cv_draft_block}

Score ATS compliance (1-10), list found & missing keywords, remove any experience-year inflation or unsupported claims, and output the final polished Markdown CV."""


def ats_polish_node(state: TailoringState, api_keys: dict, provider: str, model: str) -> dict:
    cv_draft = (state.get("restructured_cv") or {}).get("markdown", "").strip()
    job_analysis = state.get("job_analysis") or {}
    focus = normalize_focus(state.get("tailor_focus"))
    ats_keywords = list(job_analysis.get("ats_keywords") or []) + list(job_analysis.get("required_skills") or [])

    llm = get_fast_llm(api_keys=api_keys, provider=provider, model=model, timeout=35, thinking_budget=0)
    structured_llm = llm.with_structured_output(AtsPolishResult)

    job_context_str = (
        f"TARGET ROLE: {job_analysis.get('job_title', 'Target Role')}\n"
        f"TARGET ATS KEYWORDS: {json.dumps(ats_keywords[:20], separators=(',', ':'))}"
    )

    prompt = PROMPT_TEMPLATE.format(
        focus_block=get_focus_prompt_block(focus),
        career_profile_block=wrap_untrusted("candidate_career_profile", format_career_profile(state.get("career_profile"))),
        job_context_block=wrap_untrusted("job_context", job_context_str),
        cv_draft_block=wrap_untrusted("cv_draft", cv_draft, "Empty draft"),
    )

    result: AtsPolishResult = structured_llm.invoke([
        SystemMessage(content=SYSTEM),
        HumanMessage(content=prompt),
    ])

    raw_final_cv = (result.polished_cv_markdown or "").strip() or cv_draft
    final_cv, hallucination_warnings = audit_and_sanitize_experience_claims(
        raw_final_cv,
        base_cv=state.get("base_cv") or "",
        experience_text=state.get("experience_text") or "",
        career_profile=state.get("career_profile"),
    )
    ats_score, found_kws, missing_kws = reconcile_ats_metrics(
        final_cv,
        ats_keywords,
        model_ats_score=result.ats_score,
        model_found=result.keywords_found,
        model_missing=result.keywords_missing,
    )

    ats_result = {
        "is_compliant": ats_score >= 7,
        "ats_score": ats_score,
        "issues": [],
        "keyword_coverage": {
            "found": found_kws,
            "missing": missing_kws,
        },
    }

    updated_state = dict(state)
    updated_state["ats_result"] = ats_result
    updated_state["restructured_cv"] = {"markdown": final_cv}
    report, projected_score = build_tailoring_report(updated_state)
    if hallucination_warnings:
        report["guardrail_warnings"] = hallucination_warnings

    provider_used = getattr(structured_llm, "last_used_provider", None)
    model_used = getattr(structured_llm, "last_used_model", None)
    if isinstance(provider_used, str) and provider_used:
        report["provider_used"] = provider_used
    if isinstance(model_used, str) and model_used:
        report["model_used"] = model_used

    return {
        "ats_result": ats_result,
        "tailored_cv_markdown": final_cv,
        "tailoring_report": report,
        "projected_score": projected_score,
        "polish_notes": f"ATS score: {ats_score}/10. Projected score: {projected_score}",
    }
