import json
import re
from langchain_core.messages import HumanMessage, SystemMessage
from llm import get_power_llm
from .single_shot_schema import SingleShotResult
from .focus_instructions import normalize_focus, get_focus_prompt_block
from .ats_utils import normalize_score_100, reconcile_ats_metrics
from router.progress_events import emit_progress
from router.prompt_security import (
    ANTI_HALLUCINATION_AND_SECURITY_RULES,
    audit_and_sanitize_experience_claims,
    format_career_profile,
    wrap_untrusted,
)

SYSTEM = f"""You are an elite Job Analyst and Expert CV Restructurer.
Your task is to analyze the provided Job Description, score the original CV, and restructure the candidate's ACTUAL CV to match the job requirements while maintaining 100% truthfulness.

{ANTI_HALLUCINATION_AND_SECURITY_RULES}
- Use the candidate's real personal info, real work history, real projects, and real education from the provided data.
- Reorder, emphasize, and rephrase real achievements to highlight relevance and weave in truthful ATS keywords.

You will be provided with:
1. Job Description
2. The Candidate's Base CV (and/or structured Profile CV Data)
3. Candidate Career & Goals (Target Roles, Current Position, Past Positions, and Verified Experience Ceiling)
4. Candidate Experience Details (raw background notes)
5. A Pool of available Projects the candidate has worked on
6. A Pool of available Skills the candidate has

Follow these instructions to formulate your response:
1. Analyze the job description to identify the title, seniority, required skills, and ATS keywords.
2. Score the original CV against these requirements (0-100).
3. Select the most relevant skills and projects from the provided pools.
4. Restructure the Experience section, highlighting bullet points that prove the required skills without inflating tenure or seniority.
5. Generate the final tailored CV in clean Markdown format:
   - Use `#` ONLY for the candidate's full name (do NOT put a job title subtitle as `##`)
   - Use `##` ONLY for top-level section headers: `## Summary`, `## Technical Skills`, `## Experience`, `## Projects`, `## Education`, `## Additional Information`
   - Use `###` for individual roles/projects inside sections
   - Start bullets (`- `) with strong action verbs
   - Keep it concise and impactful
6. Return the output STRICTLY matching the requested JSON schema."""


def _strip_html(raw: str) -> str:
    if not raw or not isinstance(raw, str):
        return ""
    text = re.sub(r"<br\s*/?>", "\n", raw, flags=re.IGNORECASE)
    text = re.sub(r"<li[^>]*>", "\n- ", text, flags=re.IGNORECASE)
    text = re.sub(r"</(?:p|div|h[1-6]|ul|ol|li)>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = (
        text.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", '"')
        .replace("&#39;", "'")
    )
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _format_cv_data(cv_data: dict) -> str:
    if not cv_data or not isinstance(cv_data, dict):
        return ""
    section_titles = [
        ("summary", "Summary"),
        ("technicalSkills", "Technical Skills"),
        ("experience", "Experience"),
        ("projects", "Projects"),
        ("education", "Education"),
        ("additionalInformation", "Additional Information"),
    ]
    parts = []
    for key, title in section_titles:
        val = _strip_html(cv_data.get(key, ""))
        if val:
            parts.append(f"## {title}\n{val}")
    return "\n\n".join(parts).strip()


def single_shot_tailor_node(payload, api_keys: dict, provider: str, model: str) -> dict:
    llm = get_power_llm(api_keys=api_keys, provider=provider, model=model, thinking_budget=0)
    structured_llm = llm.with_structured_output(SingleShotResult)

    base_cv = (payload.base_cv or "").strip()
    formatted_cv_data = _format_cv_data(payload.cv_data or {})

    # Always prefer/include structured profile CV data if base_cv is missing or looks like a short header/filename
    if formatted_cv_data:
        if not base_cv:
            base_cv = formatted_cv_data
        elif len(base_cv) < 200 and "## " not in base_cv:
            base_cv = f"{base_cv}\n\n{formatted_cv_data}"

    experience_text = (payload.experience_text or "").strip()

    projects_compact = (
        json.dumps(payload.projects_pool, separators=(",", ":"))
        if payload.projects_pool
        else "No projects available."
    )
    skills_compact = (
        json.dumps(payload.skills_pool, separators=(",", ":"))
        if payload.skills_pool
        else "No skills available."
    )

    career_profile = getattr(payload, "career_profile", None)
    career_profile_block = format_career_profile(career_profile)

    focus = normalize_focus(getattr(payload, "mode", "full"))
    focus_block = get_focus_prompt_block(focus)

    prompt = f"""
--- TAILORING FOCUS ---
{focus_block}

{wrap_untrusted("job_description", payload.job_description, "No job description provided.")}

{wrap_untrusted("candidate_career_profile", career_profile_block)}

{wrap_untrusted("candidate_cv", base_cv, "No base CV provided.")}

{wrap_untrusted("candidate_experience", experience_text, "No additional experience details provided.")}

{wrap_untrusted("candidate_projects", projects_compact, "No projects available.")}

{wrap_untrusted("candidate_skills", skills_compact, "No skills available.")}

Perform the full analysis and restructuring strictly honoring the TAILORING FOCUS, using ONLY the candidate's real background and respecting the Career & Goals Verified Experience Ceiling above. Include a concise 2-3 sentence `strategy` and an `ats_score` (1-10) in `tailoring_report`. Return the structured response.
"""
    messages = [
        SystemMessage(content=SYSTEM),
        HumanMessage(content=prompt),
    ]

    try:
        emit_progress({
            "type": "status",
            "step": 1,
            "total_steps": 1,
            "label": "Analyzing role & tailoring your CV…",
        })
        response: SingleShotResult = structured_llm.invoke(messages)
        provider_used = getattr(structured_llm, "last_used_provider", None)
        model_used = getattr(structured_llm, "last_used_model", None)
        overall_100 = normalize_score_100(response.cv_score.overall_score, default=65)
        projected_100 = normalize_score_100(response.projected_score, default=min(100, overall_100 + 15))
        if projected_100 < overall_100:
            projected_100 = overall_100

        sanitized_cv, hallucination_warnings = audit_and_sanitize_experience_claims(
            response.tailored_cv_markdown,
            base_cv=base_cv,
            experience_text=experience_text,
            career_profile=career_profile,
        )

        raw_report = response.tailoring_report.model_dump()
        target_kws = list(raw_report.get("ats_keywords_injected") or []) + list(raw_report.get("missing_skills") or [])
        ats_score, kws_found, kws_missing = reconcile_ats_metrics(
            sanitized_cv,
            target_kws,
            model_ats_score=raw_report.get("ats_score"),
            model_found=raw_report.get("ats_keywords_injected"),
            model_missing=raw_report.get("missing_skills"),
        )

        report_dict = {
            **raw_report,
            "original_score": overall_100,
            "projected_score": projected_100,
            "ats_score": ats_score,
            "strategy": (raw_report.get("strategy") or "").strip(),
            "skills_highlighted": list(raw_report.get("added_skills") or []),
            "missing_skills_addressed": list(raw_report.get("added_skills") or []),
            "ats_keywords_added": kws_found,
            "ats_keywords_still_missing": kws_missing,
            "tailor_focus": focus,
        }
        if hallucination_warnings:
            report_dict["guardrail_warnings"] = hallucination_warnings
        if isinstance(provider_used, str) and provider_used:
            report_dict["provider_used"] = provider_used
            report_dict["requested_provider"] = provider
            report_dict["fallback_used"] = provider_used.lower() != (provider or "").lower()
        if isinstance(model_used, str) and model_used:
            report_dict["model_used"] = model_used
        return {
            "success": True,
            "tailored_cv": sanitized_cv,
            "overall_score": overall_100,
            "projected_score": projected_100,
            "tailoring_report": report_dict,
        }
    except Exception as e:
        raise Exception(f"Single-Shot pipeline failed: {str(e)}")
